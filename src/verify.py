#!/usr/bin/env python3
"""End-to-end verification for the built site.

Drives headless Chrome over the DevTools Protocol using only the standard
library (no playwright, no websocket-client): launches Chrome, navigates each
route, records every network request the page makes, forces presenter / pin
state, and writes a PNG per state to out/.

Usage: python3 src/verify.py [base_url] [outdir]
Writes: <outdir>/*.png and <outdir>/report.json
"""
import argparse
import atexit
import base64
import json
import os
import pathlib
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "http://localhost:8321/index.html"
OUT = (ROOT / "out" / "verify").resolve()
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PORT = 0        # set by launch(): OUR ephemeral port, never a shared one
PROC = None     # the Chrome we spawned, retained so _reap() can kill it
PROFILE = None  # its throwaway --user-data-dir


# ---------------------------------------------------------------- CDP plumbing
class WS:
    """Just enough RFC6455: masked text frames out, unmasked frames in."""

    def __init__(self, url):
        _, rest = url.split("://", 1)
        hostport, path = rest.split("/", 1)
        host, port = hostport.split(":")
        self.s = socket.create_connection((host, int(port)), timeout=30)
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((
            f"GET /{path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\n"
            f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n").encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            buf += self.s.recv(4096)
        if b"101" not in buf.split(b"\r\n")[0]:
            raise RuntimeError("handshake failed: " + buf.split(b"\r\n")[0].decode())
        self.buf = buf.split(b"\r\n\r\n", 1)[1]
        self.next_id = 0
        self.events = []

    def _recv(self, n):
        while len(self.buf) < n:
            chunk = self.s.recv(65536)
            if not chunk:
                raise RuntimeError("socket closed")
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def send(self, method, **params):
        self.next_id += 1
        mid = self.next_id
        payload = json.dumps({"id": mid, "method": method, "params": params}).encode()
        n = len(payload)
        if n < 126:
            head = struct.pack("!BB", 0x81, 0x80 | n)
        elif n < 65536:
            head = struct.pack("!BBH", 0x81, 0x80 | 126, n)
        else:
            head = struct.pack("!BBQ", 0x81, 0x80 | 127, n)
        mask = os.urandom(4)
        self.s.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))
        return mid

    def wait(self, mid, timeout=60):
        end = time.time() + timeout
        while time.time() < end:
            frame = self._read_frame()
            if frame is None:
                continue
            if frame.get("id") == mid:
                if "error" in frame:
                    raise RuntimeError(f"CDP error: {frame['error']}")
                return frame.get("result", {})
            if "method" in frame:
                self.events.append(frame)
        raise TimeoutError(f"no reply to id {mid}")

    def _read_frame(self):
        b0, b1 = self._recv(2)
        opcode = b0 & 0x0F
        n = b1 & 0x7F
        if n == 126:
            n = struct.unpack("!H", self._recv(2))[0]
        elif n == 127:
            n = struct.unpack("!Q", self._recv(8))[0]
        data = self._recv(n)
        if opcode == 0x8:
            raise RuntimeError("ws closed by peer")
        if opcode == 0x9:
            return None
        if opcode not in (0x1, 0x2):
            return None
        return json.loads(data)

    def call(self, method, **params):
        return self.wait(self.send(method, **params))

    def eval(self, expr, timeout=30):
        r = self.call("Runtime.evaluate", expression=expr, returnByValue=True,
                      awaitPromise=True, timeout=timeout * 1000)
        res = r.get("result", {})
        if r.get("exceptionDetails"):
            raise RuntimeError("JS: " + json.dumps(r["exceptionDetails"].get("text", ""))[:200])
        return res.get("value")


def _free_port():
    """Ask the OS for a port nobody is using. Hardcoding 9333 means a run can
    silently attach to a stale Chrome left behind by an earlier run."""
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def _reap():
    """Kill the Chrome we started and remove its profile. Idempotent, and safe
    to call from atexit AND from a signal handler."""
    global PROC, PROFILE
    if PROC is not None:
        if PROC.poll() is None:
            PROC.terminate()
            try:
                PROC.wait(timeout=5)
            except subprocess.TimeoutExpired:
                PROC.kill()
                PROC.wait(timeout=5)
        PROC = None
    if PROFILE is not None:
        shutil.rmtree(PROFILE, ignore_errors=True)
        PROFILE = None


def launch():
    """Start OUR OWN Chrome on a private port with a throwaway profile, and
    keep the handle so it can be reaped. Never reuse a browser we did not
    start: that is how two harnesses end up driving the same tab."""
    global PORT, PROC, PROFILE
    PORT = _free_port()
    PROFILE = tempfile.mkdtemp(prefix="verify-chrome-")
    PROC = subprocess.Popen(
        [CHROME, "--headless=new", "--disable-gpu", "--no-first-run",
         f"--remote-debugging-port={PORT}", f"--user-data-dir={PROFILE}",
         "--hide-scrollbars", "--window-size=1280,900", "about:blank"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(120):
        if PROC.poll() is not None:
            raise RuntimeError(f"Chrome exited early (rc={PROC.returncode})")
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json/version", timeout=2).read()
            return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError("Chrome did not expose the debugging port")


def new_tab():
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}/json/new?about:blank", method="PUT")
    return json.loads(urllib.request.urlopen(req, timeout=10).read())["webSocketDebuggerUrl"]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    launch()
    # Every exit path must take the browser down with it: a leaked headless
    # Chrome outlives the script by hours and holds a port and a profile.
    atexit.register(_reap)
    for _sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(_sig, lambda *_: (_reap(), sys.exit(143)))
    report = {"base": BASE, "states": [], "hosts": {}, "errors": [], "console": []}
    ws = WS(new_tab())
    ws.call("Page.enable")
    ws.call("Runtime.enable")
    ws.call("Network.enable")

    load_n = [0]

    def load(url, settle=1.6, fresh=True):
        """Navigate. A hash-only change does NOT reload the document, so every
        state gets a unique query param to force a real load — otherwise
        body.talk and pinned state leak from one screenshot into the next."""
        ws.events.clear()
        if fresh:
            load_n[0] += 1
            base, _, hash_ = url.partition("#")
            url = f"{base}?n={load_n[0]}#{hash_}"
        ws.call("Page.navigate", url=url)
        time.sleep(settle)
        for ev in ws.events:
            m = ev["method"]
            if m == "Network.requestWillBeSent":
                host = ev["params"]["request"]["url"].split("/")[2] if "://" in ev["params"]["request"]["url"] else "?"
                report["hosts"][host] = report["hosts"].get(host, 0) + 1
            elif m == "Runtime.exceptionThrown":
                d = ev["params"]["exceptionDetails"]
                report["errors"].append((d.get("text", "") + " " + json.dumps(d.get("exception", {}).get("description", ""))[:200]).strip())
            elif m == "Runtime.consoleAPICalled" and ev["params"]["type"] == "error":
                report["console"].append(" ".join(str(a.get("value", a.get("description", ""))) for a in ev["params"]["args"])[:300])

    def shot(name, w=None, h=None, touch=False):
        if w:
            # mobile:true alone does NOT flip `pointer: coarse` — only the touch
            # emulation does. Without it the phone screenshot silently renders
            # the desktop pointer layout, i.e. it verifies nothing about phones.
            ws.call("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=1,
                    mobile=w < 600, screenWidth=w, screenHeight=h)
            ws.call("Emulation.setTouchEmulationEnabled", enabled=touch, maxTouchPoints=5 if touch else 1)
            time.sleep(0.7)
        data = ws.call("Page.captureScreenshot", format="png", captureBeyondViewport=False)["data"]
        p = OUT / f"{name}.png"
        p.write_bytes(base64.b64decode(data))
        info = ws.eval("""(()=>{const s=document.getElementById('stage'),c=document.querySelector('#stage canvas');
            const r=s?s.getBoundingClientRect():{width:0,height:0};
            let painted=0,tot=0;
            if(c){const g=c.getContext('2d');const d=g.getImageData(0,0,c.width,c.height).data;
              for(let i=3;i<d.length;i+=4*997){tot++;if(d[i]>0)painted++;}}
            return {stage:[Math.round(r.width),Math.round(r.height)],canvas:c?[c.width,c.height]:null,
                    painted:tot?Math.round(100*painted/tot):0, h1:(document.querySelector('h1,h2')||{}).textContent||'',
                    theme:document.body.dataset.theme||'dark', talk:document.body.classList.contains('talk'),
                    /* rendered visibility, not the hidden attribute: an author display rule
                       can paint a "hidden" element, which is exactly the bug we just fixed */
                    mlegend:!!(document.getElementById('mlegend')&&!document.getElementById('mlegend').hidden
                      &&document.getElementById('mlegend').getBoundingClientRect().height>2),
                    chip_on_visible:(()=>{const b=document.getElementById('lensbar');if(!b||!b.clientWidth)return null;
                      const on=b.querySelector('.lchip.on');if(!on)return null;
                      return on.offsetLeft>=b.scrollLeft-2&&on.offsetLeft+on.offsetWidth<=b.scrollLeft+b.clientWidth+2;})(),
                    overlays:['modal','pin-card','caption'].filter(id=>{const el=document.getElementById(id);
                      if(!el)return false;const r=el.getBoundingClientRect();
                      return r.width>2&&r.height>2&&getComputedStyle(el).display!=='none';})};})()""")
        info["png"] = str(p.relative_to(ROOT)) if ROOT in p.parents else str(p)
        info["bytes"] = p.stat().st_size
        report["states"].append({"name": name, **info})
        print(f"  {name:22s} stage={info['stage']} canvas={info['canvas']} painted={info['painted']}% "
              f"talk={info['talk']} overlays={info['overlays'] or '-'} "
              f"mlegend={info['mlegend']} chip={info['chip_on_visible']} {info['bytes']//1024}KB")
        return info

    routes = [("overview", "#/overview"), ("map-retail", "#/map?lens=retail"),
              ("map-transport", "#/map?lens=transport"), ("map-health", "#/map?lens=health"),
              ("map-floods", "#/map?lens=floods"), ("map-agriculture", "#/map?lens=agriculture"),
              ("map-schools", "#/map?lens=schools"), ("map-growth", "#/map?lens=growth"),
              ("try", "#/try"), ("careful", "#/careful"), ("start", "#/start"),
              ("methods", "#/methods")]

    print("== desktop 1280x900 ==")
    for name, h in routes:
        load(BASE + h)
        shot(name)

    print("== presenter mode (P) ==")
    load(BASE + "#/overview")
    # press P for real: body.talk alone bypasses toggleTalk and leaves the caption hidden
    ws.eval("window.dispatchEvent(new KeyboardEvent('keydown',{key:'p',bubbles:true}))")
    time.sleep(0.8)
    for _ in range(3):
        ws.eval("window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))")
        time.sleep(0.5)
    pres = shot("presenter")
    report["presenter"] = {
        "caption_visible": ws.eval("(()=>{const c=document.getElementById('caption');if(!c)return null;"
                                   "const r=c.getBoundingClientRect();return !c.hidden&&r.height>2;})()"),
        "caption_text": ws.eval("(document.getElementById('caption')||{}).innerText||''"),
        "step_lens": ws.eval("(document.querySelector('#left .lens.on')||{}).innerText||''"),
    }
    print("   caption:", report["presenter"]["caption_visible"],
          "| step lens:", report["presenter"]["step_lens"].split(chr(10))[0])

    print("== pin drop (#/try) ==")
    load(BASE + "#/try")
    ws.eval("""(()=>{const c=document.querySelector('#stage canvas');const r=c.getBoundingClientRect();
      const x=r.left+r.width*0.52,y=r.top+r.height*0.44;
      const o={bubbles:true,clientX:x,clientY:y,pointerId:1,pointerType:'mouse',isPrimary:true};
      c.dispatchEvent(new PointerEvent('pointerdown',o));c.dispatchEvent(new PointerEvent('pointerup',o));return 1;})()""")
    time.sleep(1.0)
    shot("pin")
    report["pin_text"] = ws.eval("(document.getElementById('panel')||{}).innerText||''")

    print("== light theme ==")
    load(BASE + "#/map?lens=health")
    ws.eval("document.getElementById('btn-theme').click()")
    time.sleep(0.6)
    shot("light-theme")
    ws.eval("document.getElementById('btn-theme').click()")

    print("== mobile 390x844 (touch emulated -> pointer:coarse) ==")
    for name, h in [("overview", "#/overview"), ("map-agriculture", "#/map?lens=agriculture"), ("try", "#/try")]:
        load(BASE + h)
        shot("m-" + name, 390, 844, touch=True)
    # assert the phone-only affordances actually switched over
    report["mobile"] = ws.eval("""(()=>({coarse:matchMedia('(pointer: coarse)').matches,
        zoomIn:getComputedStyle(document.getElementById('zoom-in')).display,
        zoomOut:getComputedStyle(document.getElementById('zoom-out')).display,
        zoomFit:getComputedStyle(document.getElementById('zoom-fit')).display,
        fitBox:(()=>{const r=document.getElementById('zoom-fit').getBoundingClientRect();
                     return [Math.round(r.width),Math.round(r.height)];})(),
        footSrcClipped:(()=>{const e=document.getElementById('foot-src');
                     return e.scrollWidth>e.clientWidth+1;})(),
        overflowX:document.documentElement.scrollWidth>innerWidth+1}))()""")
    print("   ", report["mobile"])
    ws.call("Emulation.setTouchEmulationEnabled", enabled=False)
    ws.call("Emulation.clearDeviceMetricsOverride")

    print("== keyboard ==")
    load(BASE + "#/map?lens=retail")
    keys = {}
    ws.eval("window.dispatchEvent(new KeyboardEvent('keydown',{key:'?',bubbles:true}))")
    time.sleep(0.5)
    keys["help_open"] = ws.eval("!document.getElementById('modal').hidden")
    ws.eval("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
    time.sleep(0.4)
    keys["help_closed_by_esc"] = ws.eval("document.getElementById('modal').hidden")
    keys["talk_before"] = ws.eval("document.body.classList.contains('talk')")
    ws.eval("window.dispatchEvent(new KeyboardEvent('keydown',{key:'p',bubbles:true}))")
    time.sleep(0.4)
    keys["talk_on"] = ws.eval("document.body.classList.contains('talk')")
    ws.eval("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
    time.sleep(0.4)
    keys["talk_off"] = ws.eval("!document.body.classList.contains('talk')")
    report["keys"] = keys
    print("  ", keys)

    own = BASE.split("/")[2]  # whatever host we are testing IS first-party
    report["hosts_thirdparty"] = [h for h in report["hosts"] if h != own]
    report["total_requests"] = sum(report["hosts"].values())
    (OUT / "report.json").write_text(json.dumps(report, indent=1))
    print("\nhosts:", report["hosts"])
    print("third-party hosts:", report["hosts_thirdparty"] or "NONE")
    print("total requests:", report["total_requests"], "| errors:", report["errors"] or "none",
          "| console errors:", report["console"] or "none")
    print("report:", OUT / "report.json")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(
        description="End-to-end verification: drives headless Chrome over CDP "
                    "across every route, presenter mode, pin drop, light theme "
                    "and mobile viewport, and records every network request.")
    ap.add_argument("base_url", nargs="?", default=BASE,
                    help="site URL to test (default: %(default)s)")
    ap.add_argument("outdir", nargs="?", default=str(OUT),
                    help="where to write screenshots and report.json")
    a = ap.parse_args()
    BASE = a.base_url
    OUT = pathlib.Path(a.outdir).resolve()
    main()

/* CDP driver: emulate a real phone and measure the responsive layout.
   Usage: node cdp_phone.js <url> <outPrefix>
*/
const fs = require('fs');
const PORT = 9333;

const url = process.argv[2];
const outPrefix = process.argv[3] || '/tmp/phone';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  // find or create a target for the url
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const host = new URL(url).host;
  let target = list.find(t => t.type === 'page' && t.url.includes(host));
  if (!target) {
    target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const events = [];
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else events.push(m);
  };
  const send = (method, params = {}) => new Promise(res => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.error || r.result?.exceptionDetails) {
      return { __error: JSON.stringify(r.error || r.result.exceptionDetails).slice(0, 400) };
    }
    return r.result?.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');

  // --- emulate an iPhone 14 ---
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 3, mobile: true,
    screenWidth: 390, screenHeight: 844
  });
  await send('Emulation.setUserAgentOverride', {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    platform: 'iPhone'
  });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });

  // fresh load at the emulated size (cache-buster must go BEFORE the hash,
  // otherwise it becomes part of the route and the server never sees it)
  const [base, hash] = url.split('#');
  const sep = base.includes('?') ? '&' : '?';
  const nav = base + sep + 'phone=' + Date.now() + (hash ? '#' + hash : '');
  await send('Page.navigate', { url: nav });
  await sleep(2500);

  const probe = await evalJs(`(() => {
    const g = s => document.querySelector(s);
    const cs = s => { const e = g(s); return e ? getComputedStyle(e) : null; };
    const box = s => { const e = g(s); if (!e) return null; const r = e.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top),
               vis: cs(s).display !== 'none' && cs(s).visibility !== 'hidden' && cs(s).opacity !== '0' }; };
    const overlaps = (a, b) => { const ra = g(a), rb = g(b); if (!ra || !rb) return null;
      const x = ra.getBoundingClientRect(), y = rb.getBoundingClientRect();
      return x.right > y.left && y.right > x.left && x.bottom > y.top && y.bottom > x.top; };
    const fitIcon = g('#zoom-fit svg');
    const grid = cs('#layout') ? cs('#layout').gridTemplateColumns : null;
    return {
      vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio,
      pointerCoarse: matchMedia('(pointer: coarse)').matches,
      pointerFine: matchMedia('(pointer: fine)').matches,
      hoverNone: matchMedia('(hover: none)').matches,
      layoutGrid: grid,
      zoombar: box('#zoombar'), zoombarDisplay: cs('#zoombar') && cs('#zoombar').display,
      zoomIn: box('#zoom-in'), zoomOut: box('#zoom-out'),
      zoomFit: box('#zoom-fit'), zoomFitDisplay: cs('#zoom-fit') && cs('#zoom-fit').display,
      fitIconSvg: !!fitIcon,
      fitIconBox: fitIcon ? (r => ({ w: Math.round(r.width), h: Math.round(r.height) }))(fitIcon.getBoundingClientRect()) : null,
      canvas: box('#map'),
      lensbar: box('#lensbar'), lensbarDisplay: cs('#lensbar') && cs('#lensbar').display,
      bodyScrollW: document.documentElement.scrollWidth,
      overflowX: document.documentElement.scrollWidth > innerWidth,
      lensRows: document.querySelectorAll('.lens-row').length,
      route: location.hash,
      panelH: box('#right') ? box('#right').h : null,
      bottombar: box('#bottombar'),
      footerOverlapsPanel: overlaps('#bottombar', '#right'),
      hudOverlapsLegend: overlaps('#map-hud', '#mlegend'),
      hudOverlapsCanvas: overlaps('#map-hud', '#map'),
      zoomFitPos: (() => { const e = g('#zoom-fit'); if (!e) return null; const r = e.getBoundingClientRect();
        const s = g('#stage') ? g('#stage').getBoundingClientRect() : null;
        return { x: Math.round(r.left - (s ? s.left : 0)), y: Math.round(r.top - (s ? s.top : 0)),
                 cornerX: r.left < (s ? s.left + s.width / 2 : 0) ? 'left' : 'right',
                 cornerY: r.top < (s ? s.top + s.height / 2 : 0) ? 'top' : 'bottom' }; })(),
      countyBoxAtFit: (() => { fit(); draw();
        // the real test: every vertex of the county outline on screen
        let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
        for (const p of D.county) {
          const x = px(p[0]), y = py(p[1]);
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
        const cw = Math.round(cv.getBoundingClientRect().width), ch = Math.round(cv.getBoundingClientRect().height);
        return { minX: Math.round(minX), maxX: Math.round(maxX), minY: Math.round(minY), maxY: Math.round(maxY),
                 w: Math.round(maxX - minX), h: Math.round(maxY - minY), canvasW: cw, canvasH: ch,
                 fullyVisible: minX >= 0 && maxX <= cw && minY >= 0 && maxY <= ch,
                 vertices: D.county.length };
      })(),
    };
  })()`);

  // --- pinch inside the emulated phone viewport ---
  const pinch = await evalJs(`(async () => {
    const cv = document.getElementById('map');
    const r = cv.getBoundingClientRect();
    const PE = (type, id, x, y) => cv.dispatchEvent(new PointerEvent(type, {
      pointerId: id, clientX: r.left + x, clientY: r.top + y,
      bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: id === 1 }));
    const ground = (x, y) => ({ lon: invx(x), lat: invy(y) });
    fit(); draw();
    const s0 = cam.scale;
    const G1 = ground(70, 120), G2 = ground(320, 120);
    PE('pointerdown', 1, 70, 120); PE('pointerdown', 2, 320, 120);
    PE('pointermove', 1, 40, 120); PE('pointermove', 2, 350, 120);
    const s1 = cam.scale;
    const mid = ground(195, 120);
    const M0lon = (G1.lon+G2.lon)/2, M0lat = (G1.lat+G2.lat)/2;
    PE('pointerup', 1, 40, 120); PE('pointerup', 2, 350, 120);
    return { scaleRatio: +(s1/s0).toFixed(5),
             expected: +((350-40)/(320-70)).toFixed(5),
             midDriftLon: +(mid.lon-M0lon).toFixed(9), midDriftLat: +(mid.lat-M0lat).toFixed(9),
             canvasH: Math.round(r.height) };
  })()`);

  // --- the two touch affordances that replace the dead +/- buttons ---
  const gestures = await evalJs(`(async () => {
    const cv = document.getElementById('map');
    const r = cv.getBoundingClientRect();
    const sleep = ms => new Promise(res => setTimeout(res, ms));
    const frame = () => new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
    const PE = (type, id, x, y) => cv.dispatchEvent(new PointerEvent(type, {
      pointerId: id, clientX: r.left + x, clientY: r.top + y,
      bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true }));
    const out = {};

    // a single tap must NOT zoom
    fit(); draw();
    const s0 = cam.scale;
    PE('pointerdown', 1, 195, 200); PE('pointerup', 1, 195, 200);
    await sleep(400); await frame();
    out.singleTap = { scaleUnchanged: Math.abs(cam.scale - s0) < 1e-6 };

    // a double tap zooms in around the tap
    PE('pointerdown', 1, 195, 200); PE('pointerup', 1, 195, 200);
    await sleep(80);
    PE('pointerdown', 1, 195, 200); PE('pointerup', 1, 195, 200);
    await sleep(400); await frame();
    out.doubleTap = { zoomedIn: cam.scale > s0 * 1.2, scale: +cam.scale.toFixed(2), from: +s0.toFixed(2) };

    // a second double tap must return to where the first one zoomed from
    const before = cam.scale;
    PE('pointerdown', 1, 195, 200); PE('pointerup', 1, 195, 200);
    await sleep(80);
    PE('pointerdown', 1, 195, 200); PE('pointerup', 1, 195, 200);
    await sleep(400); await frame();
    out.doubleTapToggle = { zoomedBackOut: cam.scale < before, scale: +cam.scale.toFixed(2),
                            returnedToStart: Math.abs(cam.scale - s0) < 1e-6 };

    // the fit button brings it back
    const btn = document.getElementById('zoom-fit');
    out.fitButton = { visible: !!btn && getComputedStyle(btn).display !== 'none' };
    if (btn) { btn.click(); await frame(); }
    // "fit" means the whole county is in view -- that is the promise on the
    // button, and it is what a phone needs as its way home.
    const fitTarget = fitScale();
    const countyW = Math.round(Math.abs(px(G.E) - px(G.W)));
    out.afterFitButton = { atFit: Math.abs(cam.scale - fitTarget) < 1e-6,
                           scale: +cam.scale.toFixed(2), fitScale: +fitTarget.toFixed(2),
                           countyWidth: countyW, canvasWidth: Math.round(r.width),
                           wholeCountyVisible: countyW <= Math.round(r.width) };
    return out;
  })()`);

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (shot.result?.data) fs.writeFileSync(outPrefix + '.png', Buffer.from(shot.result.data, 'base64'));

  console.log(JSON.stringify({ probe, pinch, gestures }, null, 2));
  ws.close();
}
main().catch(e => { console.error('FAIL', e); process.exit(1); });

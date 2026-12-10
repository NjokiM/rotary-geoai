#!/usr/bin/env python3
"""Static audit of the site JS (no browser, no deps):
  1. call sites whose target is never declared          -> typo / missing function
  2. Math.<member> / Number.<member> that don't exist   -> the Math.radians bug class
  3. DOM ids selected by JS but not present anywhere    -> dead $() returning null
  4. keys used by JS that aren't in the baked data     -> silent undefined surfaces
  5. classes selected by JS with no CSS rule            -> invisible UI
Run: python3 src/audit_js.py   (exit 1 on any hard problem)
Audits the LIVE site in site/ (js/, index.html, css/, data/).
"""
import re, sys, json, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
JS = SITE / "js"
ORDER = ["core.js", "qr.js", "routes.js", "ui.js", "app.js"]
tpl = (SITE / "index.html").read_text()
css = (SITE / "css" / "style.css").read_text()
files = {f: (JS / f).read_text() for f in ORDER}
tpl_js = "\n".join(re.findall(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", tpl, flags=re.S))
raw = "\n".join(files[f] for f in ORDER) + "\n" + tpl_js


def lex(s):
    """Comments/strings out, code (incl. ${} inside template literals) kept."""
    out, i, n = [], 0, len(s)

    def prev_sig():
        for ch in reversed(out):
            if ch.strip():
                return ch
        return "("
    while i < n:
        c = s[i]
        if c == "/" and i + 1 < n and s[i + 1] == "/":
            while i < n and s[i] != "\n":
                i += 1
        elif c == "/" and i + 1 < n and s[i + 1] == "*":
            j = s.find("*/", i + 2)
            i = n if j < 0 else j + 2
            out.append(" ")
        elif c == "/" and prev_sig() in "(,=:[!&|?{};+~%^<>":       # regex literal
            i += 1
            cls = False
            while i < n:
                ch = s[i]
                if ch == "\\":
                    i += 2
                    continue
                if ch == "[":
                    cls = True
                elif ch == "]":
                    cls = False
                elif ch == "/" and not cls:
                    break
                i += 1
            i += 1
            while i < n and s[i].isalpha():
                i += 1
            out.append(" 0 ")
        elif c in "\"'":
            q, i = c, i + 1
            while i < n:
                if s[i] == "\\":
                    i += 2
                elif s[i] == q:
                    i += 1
                    break
                else:
                    i += 1
            out.append(' "" ')
        elif c == "`":
            i += 1
            out.append(" ")
            while i < n:
                if s[i] == "\\":
                    i += 2
                elif s[i] == "`":
                    i += 1
                    break
                elif s[i] == "$" and i + 1 < n and s[i + 1] == "{":
                    depth, j, buf = 1, i + 2, []
                    while j < n:
                        if s[j] == "{":
                            depth += 1
                        elif s[j] == "}":
                            depth -= 1
                            if not depth:
                                break
                        buf.append(s[j])
                        j += 1
                    i = j + 1
                    out.append("(" + lex("".join(buf)) + ")")
                else:
                    i += 1
        else:
            out.append(c)
            i += 1
    return "".join(out)


code = lex(raw)

declared = set(re.findall(r"\bfunction\s+([A-Za-z_$][\w$]*)", code))
declared |= set(re.findall(r"\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)", code))
declared |= set(re.findall(r"\b([A-Za-z_$][\w$]*)\s*=>", code))
for stmt in re.findall(r"\b(?:const|let|var)\s+([^;\n]{0,400})", code):
    for seg in re.split(r"[=(,]", stmt.split(";", 1)[0]):
        m = re.match(r"\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*$", seg)
        if m:
            declared.add(m.group(1))
for m in re.finditer(r"(?<![\w$.])([A-Za-z_$][\w$]*)\s*=(?!=|>|<)", code):
    declared.add(m.group(1))
for pat in (r"(?:const|let|var)\s*\{([^}]*)\}", r"(?:const|let|var)\s*\[([^\]]*)\]"):
    for m in re.finditer(pat, code):
        declared |= set(re.findall(r"[A-Za-z_$][\w$]*", m.group(1)))
for plist in re.findall(r"(?:function\s*[\w$]*\s*)?\(([^()]*)\)\s*(?:=>|\{)", code):
    declared |= set(re.findall(r"[A-Za-z_$][\w$]*", plist))
for m in re.finditer(r"\bcatch\s*\(\s*([A-Za-z_$][\w$]*)", code):
    declared.add(m.group(1))

GLOBALS = set("""
Math JSON Object Array String Number Boolean Date RegExp Map Set WeakMap WeakSet Symbol Error
console window document localStorage sessionStorage location navigator history performance
setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame
Infinity NaN undefined null true false this typeof instanceof in of new return if else for while do
switch case break continue function var let const class extends super import export default
try catch finally throw delete void await async yield globalThis structuredClone queueMicrotask
parseInt parseFloat isNaN isFinite encodeURI encodeURIComponent decodeURI decodeURIComponent
fetch alert prompt confirm Blob URL File FileReader Image Audio Worker CryptoJS require module exports
Uint8Array Int8Array Uint16Array Int16Array Uint32Array Int32Array Float32Array Float64Array
BigInt64Array BigUint64Array ArrayBuffer DataView SharedArrayBuffer BigInt
TextEncoder TextDecoder URLSearchParams matchMedia requestIdleCallback
""".split())
KW = set("""if for while switch catch return typeof new function do else case delete void in of
instanceof await yield""".split())
MATH_MEMBERS = set("""PI E LN2 LN10 LOG2E LOG10E SQRT2 MAX_VALUE MIN_VALUE abs acos acosh asin
asinh atan atan2 atanh cbrt ceil clz32 cos cosh exp expm1 floor fround hypot imul log log1p log2
log10 max min pow random round sign sin sinh sqrt tan tanh trunc""".split())
ALLOWED = {
    "Number": "isInteger isFinite isNaN parseFloat parseInt MAX_SAFE_INTEGER MIN_SAFE_INTEGER EPSILON",
    "String": "fromCharCode raw fromCodePoint",
    "Array": "isArray from of",
    "Object": "keys values entries assign freeze fromEntries getOwnPropertyNames create defineProperty hasOwn getPrototypeOf",
    "JSON": "parse stringify",
}

problems, soft = [], []
for m in re.finditer(r"(?<![\w.$])([A-Za-z_$][\w$]*)\s*\(", code):
    n = m.group(1)
    if n in GLOBALS or n in declared or n in KW:
        continue
    where = [f for f in ORDER if re.search(r"(?<![\w.$])" + re.escape(n) + r"\s*\(", files[f])]
    if re.search(r"(?<![\w.$])" + re.escape(n) + r"\s*\(", tpl_js):
        where.append("template")
    problems.append("UNDEFINED CALL  %s()  used in %s" % (n, where))

for m in re.finditer(r"Math\.([A-Za-z_$][\w$]*)", code):
    if m.group(1) not in MATH_MEMBERS:
        problems.append("BAD Math.%s" % m.group(1))
for m in re.finditer(r"\b(Number|String|Array|Object|JSON)\.([A-Za-z_$][\w$]*)", code):
    if m.group(2) not in ALLOWED[m.group(1)].split():
        problems.append("BAD %s.%s" % (m.group(1), m.group(2)))

ids = set(re.findall(r'id="([^"]+)"', tpl))
ids |= set(re.findall(r'id=\'([^\']+)\'', tpl))
ids |= set(re.findall(r'id="([^"]+)"', raw))            # ids minted inside JS strings
ids |= set(re.findall(r"id='([^']+)'", raw))
sel = set(re.findall(r"""getElementById\(\s*['"]([^'"]+)['"]""", raw))
sel |= set(re.findall(r"""\$\(\s*['"]#([\w-]+)['"]""", raw))
sel |= set(re.findall(r"""\$\$\(\s*['"]#([\w-]+)""", raw))
for i in sorted(sel - ids):
    problems.append("MISSING DOM ID  #%s" % i)

selc = set(re.findall(r"""\$\(\s*['"]\.([\w-]+)['"]""", raw))
selc |= set(re.findall(r"""querySelectorAll\(\s*['"]\.([\w-]+)""", raw))
css_cls = set(re.findall(r"\.([A-Za-z][\w-]*)", css))
for c in sorted(selc - css_cls):
    soft.append("NO CSS RULE     .%s" % c)

def load_baked(path, var):
    """site/data/*.js assigns window.<VAR> = {...}; parse that JSON back out."""
    txt = path.read_text()
    m = re.search(r"window\.%s\s*=\s*" % var, txt)
    if not m:
        sys.exit("cannot find window.%s in %s" % (var, path))
    blob = txt[m.end():].strip()
    if blob.endswith(";"):
        blob = blob[:-1]
    return json.loads(blob)


grid = load_baked(SITE / "data" / "meta.js", "GRID_DATA")
lens = load_baked(SITE / "data" / "lens-data.js", "LENS_DATA")
grid_keys = set(grid.keys())
lens_keys = set(lens.keys())

# D.<key>  (D = window.GRID_DATA) must exist in the baked grid payload
for u in sorted(set(re.findall(r"(?<![\w.$])D\.(\w+)", code))):
    if u not in grid_keys:
        problems.append("NO SUCH DATA KEY  D.%s" % u)

# LENS_DATA.<key> must exist in the baked lens payload
for u in sorted(set(re.findall(r"(?<![\w.$])LENS_DATA\.(\w+)", code))):
    if u not in lens_keys:
        problems.append("NO SUCH LENS KEY  LENS_DATA.%s" % u)

# the lens rail order and the lens metadata must agree with the baked lenses
order_m = re.search(r"LENS_ORDER\s*=\s*\[([^\]]*)\]", raw)
order = set(re.findall(r"['\"]([\w]+)['\"]", order_m.group(1))) if order_m else set()
for u in sorted(order - lens_keys):
    problems.append("NO SUCH LENS KEY  LENS_ORDER '%s'" % u)
# LENS_DATA may also hold base layers (population, buildings) that are not rail lenses,
# so only the reverse direction is an error: a rail lens with no baked payload.

meta_m = re.search(r"LENS_META\s*=\s*\{", raw)
if meta_m:
    block, depth, i = "", 1, meta_m.end()
    while i < len(raw) and depth:
        ch = raw[i]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
        if depth:
            block += ch
        i += 1
    meta_keys = set(re.findall(r"^\s*(\w+)\s*:\s*\{", block, flags=re.M))
    for u in sorted(meta_keys - lens_keys):
        problems.append("NO SUCH LENS KEY  LENS_META.%s" % u)
    for u in sorted(order - meta_keys):
        problems.append("NO LENS_META ENTRY  %s" % u)

print("audit: %d JS lines -> %d code lines, %d declared names, %d known ids, %d lens keys"
      % (len(raw.splitlines()), len(code.splitlines()), len(declared), len(ids), len(lens_keys)))
if soft:
    print("%d warning(s):" % len(set(soft)))
    for w in sorted(set(soft)):
        print("  ~ " + w)
if problems:
    print("\n%d PROBLEM(S):" % len(set(problems)))
    for p in sorted(set(problems)):
        print("  " + p)
    sys.exit(1)
print("PASS: every call target declared, Math/Number members real, DOM ids present, lens+meta keys exist")

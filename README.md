# GeoAI, seven lenses — Nairobi county

The live companion for a 30-minute Rotary talk: **"Data-Driven Solutions: how GeoAI answers
Where? and What?"** Seven lenses over the whole of Nairobi county, built entirely from open data,
running in a browser with no server and no network at runtime.

**Live: <https://rotary-geoai.pages.dev/>** · repo: <https://github.com/NjokiM/rotary-geoai>

**Open `site/index.html`. That is the whole install.**

- Static files only — no build step at runtime, no CDN, no map library, no API key.
- **Zero network requests at runtime.** Every number and every polygon is baked into
  `site/data/*.js` at build time.
- Works from a USB stick, on venue wifi that barely works, on a phone.
- Presenter mode, live pin readout, on-device notes and an offline QR code are all inside.

| File | What it is |
|---|---|
| `site/index.html` | the app shell — 6 hash routes, one canvas map |
| `site/js/core.js` | grid maths, projection, camera, `LENS_META` (the 7 lens definitions) |
| `site/js/ui.js` | lens rail, legend, pointer/pin, theme, presenter mode, notes |
| `site/js/routes.js` | the six route panels and their decision cards |
| `site/js/qr.js` | self-contained QR encoder (v1–v10, byte mode, ECC-M) — no library |
| `site/js/app.js` | bootstrap |
| `site/data/meta.js` | baked grid, sources, stats, county outline, subcounties, roads, NDVI |
| `site/data/lens-data.js` | baked per-cell surfaces for the 7 lenses + buildings |
| `src/extract.py` | downloads/parses OSM + rasters into `data/work/` |
| `src/bake.py` | builds `site/data/*.js` **and** hash-stamps every asset in `index.html` |
| `speaker-run-sheet.md` | minute-by-minute run sheet with verbatim caption lines |
| `datasets-needed.md` | what is still missing, who holds it, what it would cost |

---

## The seven lenses

One grid for everything: **196 × 126 cells of 250 m** (0.0625 km² each); **11,313 cells** intersect
Nairobi county (COD-AB `KE047`, 2019 boundaries).

| # | Lens | Real data in the build | Confidence |
|---|---|---|---|
| 1 | **Retail** | 2,332 mapped `shop=*` features | medium |
| 2 | **Transport** | 447 mapped stages / stops / platforms | medium |
| 3 | **Health** | 1,012 facilities + network walk time at 4.8 km/h | medium |
| 4 | **Floods** | 248 cells with modelled RP100 depth > 0 (8,444 residents, 44 buildings) | **low** |
| 5 | **Agriculture** | 799 cells with mapped farmland/green land use (159 farmland-only), + county NDVI | **low** |
| 6 | **Schools** | 2,263 schools/colleges/universities + walk time | medium |
| 7 | **Growth** | GHSL built-up 80.4 km² (2000) → 95.4 km² (2020) | medium |

Supporting figures: 72,686 building centroids · **4,204,202** modelled residents (WorldPop 2020) ·
76 mapped markets · 3,805 major road segments · 164 water bodies · 188 green spaces · county NDVI
for 8 counties, latest observation **2026-11-11** (Nairobi: vim 0.453 vs long-term average 0.497,
**−8.1%**).

Every lens carries the same four fields: **the question**, **the decision it serves**, **what the
data actually says**, and **what it cannot say** (the confidence note). Nothing on the site presents
an unknown as certain.

## The six routes

| Route | Question |
|---|---|
| `#/overview` | Where? What? — the idea, the stats, and what this cannot do |
| `#/map?lens=…` | One lens at a time, e.g. `#/map?lens=health` (all seven work) |
| `#/try` | Drop a pin — nearest clinic and walk time, flood class, shops/schools within 250 m, cell population; plus a notes box |
| `#/careful` | What this map can NOT tell you, and where it could hurt someone |
| `#/start` | Five Monday-morning moves for Rotary + the QR to take away |
| `#/methods` | Every source, licence, retrieval date and method, printed on screen |

Unknown hashes fall back to `#/overview`.

## Keys

| Key | Action |
|---|---|
| `1`–`7` | jump to a lens: Retail, Transport, Health, Floods, Agriculture, Schools, Growth |
| `P` | presenter mode on/off |
| `→` / `←` | next / previous step (presenter mode; 8 steps) |
| `U` | toggle the low-evidence hatch |
| `?` | help |
| `Esc` | close card / exit presenter mode |

## On a phone

The map is meant to be used with a thumb, so the touch gestures do the work that the `+`/`−`
buttons used to do — and the buttons are hidden on touch devices, where they were 20 px slivers
you could not hit anyway.

| Gesture | Result |
|---|---|
| Pinch | zooms about the point between your fingers and keeps it there — the ground point under your fingers does not slide |
| Drag | pans |
| Double tap | zooms in around the tap; double tap again to go back where you were |
| Fit button | the 44×44 target in the bottom-left corner of the map puts the whole county back on screen |

The pinch is solved, not approximated: the ground point under each finger is recorded when the
second finger lands, and the camera is then solved so that point stays under that finger. On the
live site a symmetric spread of 1.24× lands at 1.23999× with **0** drift in longitude and latitude.

"Fit" means fit. The opening shot of every route is deliberately a little tighter than the county
so the data fills the frame, but the fit button puts the **whole** county on screen with a margin —
on a 390 px phone that is 374 px of county in a 390 px stage. They used to be the same number, which
meant the button labelled "Fit the county in view" cropped 44% of the county off each side.

## Deploy

The site is plain static files — any host works. It is deployed on GitHub + Cloudflare Pages:

- repo: <https://github.com/NjokiM/rotary-geoai> (public)
- live: <https://rotary-geoai.pages.dev/>

```bash
# 1. commit and push (the repo root is this directory)
git add site src README.md speaker-run-sheet.md datasets-needed.md
git commit -m "…"
git push

# 2. Cloudflare Pages, direct upload (no build step: everything is pre-baked).
#    Needs CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID in the environment.
npx wrangler pages deploy site --project-name rotary-geoai --branch main
```

`data/raw/` and `data/work/` are git-ignored (~590 MB, both regenerable); `site/data/*.js` is
committed, so a fresh checkout is immediately publishable.

`site/_headers` sets `Cache-Control: no-cache` for HTML and assets so a redeploy is visible
immediately. `src/bake.py` additionally appends `?v=<sha256[:10]>` to every asset reference in
`index.html` (`stamp_assets()`), so a stale CSS/JS file can never survive a deploy — this bit us
once during verification, when the browser kept an old `routes.js` and the lens list never rebuilt.

The QR on `#/start` encodes `location.origin + location.pathname` — hash and query string dropped —
so it points at whatever host serves it without inheriting a visitor's `?utm_…` parameters; from
`file://` it falls back to `https://rotary-geoai.pages.dev/`. Decoded from the live site with OpenCV
(arriving with `?utm_source=test&x=1`): `https://rotary-geoai.pages.dev/`.

## Rebuilding the data

```bash
python3 src/extract.py   # OSM + rasters -> data/work/   (~minutes, network)
python3 src/bake.py      # data/work/ -> site/data/*.js + asset stamps   (~19 s)
```

`bake.py` is deliberately server-free: no PostGIS, no database, no service to keep alive. The grid,
the aggregation (`agg_cells(...,'sum')` for population and built-up area, `'max'` for flood depth),
the walk-time Dijkstra and the NDVI extraction all run in plain Python on GeoJSON and rasters.

Two checks worth running before you publish, plus two that prove the phone story:

```bash
python3 src/audit_js.py  # static: every call target declared, Math/Number members real,
                         # DOM ids present, lens + meta keys exist  (~instant, no browser)
python3 src/verify.py    # 18 states in headless Chrome -> out/verify/*.png + report.json

# the same suite against what is actually deployed, not your working copy
python3 src/verify.py https://rotary-geoai.pages.dev out/verify-live

# a real iPhone profile over CDP (390x844, dpr 3, touch emulation, coarse pointer),
# which then drives a pinch and a double tap and fails if the ground point drifts
node src/cdp_phone.js "https://rotary-geoai.pages.dev/#/map?lens=retail" /tmp/phone
```

`cdp_phone.js` needs a Chrome started with `--remote-debugging-port=9333`; it speaks the DevTools
protocol over Node's built-in `WebSocket`, so it has no dependencies either.

`site/data/*.js` is committed on purpose: the site is a static artefact, so Cloudflare Pages serves
it with no build step and a checkout is immediately publishable. `data/raw/` and `data/work/` are
git-ignored (~590 MB, and both are regenerable).

## Honesty notes (the part that matters)

These are printed on the site, not buried here:

- **Population is modelled, not counted.** WorldPop 2020 at 100 m; it misses settlements built since.
- **Flood depth is a global river model** (GLOFAS RP100, ~90 m). It cannot see blocked drains or
  flash floods — the mechanisms behind most Nairobi flood deaths. Teal means "the model says river
  flood is possible", never "this plot is safe".
- **GHSL measures built-up surface**, not buildings, permits or occupancy.
- **Walk times** assume the mapped foot network at 4.8 km/h. Mud, security and flooding are not in
  the graph.
- **OSM is crowd-mapped.** Blank means "not mapped", not "not there" — which is why Agriculture says
  159 farmland-only cells and calls that a mapping gap, not an absence of farming.
- **No personal data.** Pins are chosen by the visitor, never stored, never sent. Notes stay in
  `localStorage` on the visitor's device.

Design after [karpathy.ai/usaciv](https://karpathy.ai/usaciv) (MIT).

## Verification

`python3 src/verify.py` drives headless Chrome over the DevTools Protocol (stdlib only — no
playwright, no websocket-client) and writes one PNG per state plus `out/verify/report.json`.
Latest run, 2026-12-09, against the **deployed** site (`https://rotary-geoai.pages.dev`):

| Check | Result |
|---|---|
| States captured | 18 PNGs — 12 desktop (6 routes + 7 lens maps), presenter, pin, light theme, 3 phone shots |
| Canvas painted | 100% of sampled alpha pixels on every state |
| Console / page errors | 0 / 0 |
| Network requests | 19, all `rotary-geoai.pages.dev` — **zero third-party hosts** |
| Presenter (`P`, `→`) | caption visible, "4 / 8 — Modelled river flooding…" after three steps |
| Pin drop (`#/try`) | "Brightstar Medical Centre — 825 m away, ≈ 33 min walk" + flood status line |
| Keyboard | `?` opens help, `Esc` closes it, `P` toggles presenter both ways |
| Phone 390×844 | stage 390×547, legend strip visible, active lens chip scrolled into view |
| Touch | `+`/`−` hidden, 44×44 fit button shown, no horizontal overflow, attribution not clipped |
| Pinch (live site) | requested 1.24× → got 1.23999×, ground point under the fingers drifted **0** |
| Double tap | zooms in 1.9×; a second double tap returns to exactly where it started |
| Payload | `site/` 1.0 MB / 10 files — `meta.js` 587 KB, `lens-data.js` 396 KB |

- 12 route states (`#/overview`, 7 × `#/map?lens=…`, `#/try`, `#/careful`, `#/start`, `#/methods`)
  render with **zero console errors**; the canvas is fully painted on every one.
- Lens chips, the left rail and the legend stay in sync when the lens changes (they did not, once —
  `applyHash()` rendered the panel but never rebuilt the pickers).
- Presenter mode: `P` toggles, `→` steps 1/8 → 8/8, `←` steps back, `Esc` exits.
- Pin drop on `#/try` returns clinic + walk time + flood class + shops/schools + population.
- The QR canvas decodes (OpenCV, 4× nearest-neighbour upscale) to the exact served URL.
- Notes survive a route change via `localStorage`, with a visible fallback message when storage is
  unavailable.

Bugs the screenshot pass caught, all fixed: a `hidden` help modal that `#modal{display:flex}` kept
painting over the map; `Esc` unable to close that modal because the typing guard ran first; no
colour legend on phones at all (`#legend` lives inside the hidden `#left`); the ODbL/CC-BY credit
squeezed to width 0 by the keyboard-hint span; four of six routes unreachable in a 109 px nav with
nothing scrolled into view.

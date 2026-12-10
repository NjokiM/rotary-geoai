/* Core: state, canvas renderer, camera. No libraries. */
'use strict';
/* eslint-disable no-unused-vars */

const D = window.GRID_DATA;
const L = window.LENS_DATA;
const G = D.grid;
const STATS = D.stats;
const SRC = D.sources;

const state = {
  lens: 'retail',
  route: '/overview',
  hatch: false,
  pinMode: false,
  pin: null,          // {lat, lon}
  theme: localStorage.getItem('gn-theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'),
  talk: false,
  talkStep: 0,
};

const LENS_ORDER = ['retail','transport','health','floods','agriculture','schools','growth'];
const LENS_META = {
  retail:    { n:1, title:'Retail',     sw:'#ffb020', avail:true,
               q:'Where would a new shop actually have customers nearby — and what does the map still not know?',
               decision:'Open a duka or stall where shops already cluster',
               where:'Densest mapped-shop cells (golden), away from overserved clusters',
               what:'Mapped shop density from OpenStreetMap — presence, not profit',
               data:'OSM shop=* points and building centroids (ODbL)',
               action:'Before renting anywhere, count passing foot traffic for one hour on two different days. The map ranks sites; the pavement prices them.',
               conf:'mid',
               confNote:'Shops are crowd-mapped and incomplete — especially informal stalls. Density shows where retail is mapped, not where demand is highest. Use it as a starting map, never a site ranking on its own.',
               srcKey:'osm' },
  transport: { n:2, title:'Transport',  sw:'#4aa8ff', avail:true,
               q:'Which corners are well served by matatu stages — and which neighbourhoods are stranded?',
               decision:'Locate a business or service within walking reach of transit',
               where:'Blue cells have the most mapped stages, stops and platforms nearby',
               what:'Mapped stop density — not vehicle frequency, fares or hours',
               data:'OSM public_transport=*, highway=bus_stop, amenity=bus_station (ODbL)',
               action:'If your site is in a pale cell, ask: is it really unserved, or just unmapped? Then time the actual wait at rush hour — that number decides, not the map.',
               conf:'mid',
               confNote:'Stops are mapped far more reliably than schedules. Two stops can look identical here while one has 40 matatus an hour and the other four. Route frequencies are simply not open data.',
               srcKey:'osm' },
  health:    { n:3, title:'Health',     sw:'#ff5c5c', avail:true,
               q:'Who can reach a clinic on foot in minutes — and who cannot?',
               decision:'Choose where outreach or a new facility closes a real gap',
               where:'Dark red cells are many walk-minutes from the nearest mapped facility',
               what:'Network walk time to the nearest mapped clinic, pharmacy or hospital',
               data:'OSM health facilities + OSM foot network, Dijkstra shortest path at 4.8 km/h (ODbL)',
               action:'Take the worst walk-time pocket to a community health volunteer meeting and ask what care they already improvised there. Facilities follow foot traffic — this map shows where to ask first.',
               conf:'mid',
               confNote:'Straight from mapped facility locations: a private pharmacy that closed last year still counts, and services offered (lab? maternity?) are unknown. Walk time assumes the foot network is passable — flooding changes that daily.',
               srcKey:'osm' },
  floods:    { n:4, title:'Floods',     sw:'#2dd4bf', avail:true,
               q:'Where does modelled river flooding put people and buildings in the water path?',
               decision:'Prioritise drainage maintenance and flood-aware siting',
               where:'Teal cells have modelled river-flood depth for a 1-in-100-year event',
               what:'Modelled water depth (metres) for river flooding, from a global hydrological model',
               data:'JRC GLOFAS flood hazard RP100, 3-arcsec grid (CC-BY 4.0) + OSM buildings + WorldPop',
               action:'Before the next long rains, check the council drainage schedule against the highest-depth cells. One cleared drain in the right cell beats ten in the wrong one.',
               conf:'lo',
               confNote:'This is a GLOBAL MODEL at ~90 m resolution — it captures river and major stream flooding only. Nairobi\u2019s worst floods are usually flash floods from blocked drains and short intense storms, which this layer CANNOT see. Treat teal as "model says river flood possible", never as "this plot is safe" or "this plot will flood".',
               srcKey:'glofas' },
  agriculture: { n:5, title:'Agriculture', sw:'#6ee7a0', avail:true,
               q:'Where is land actually used to grow something \u2014 and is the county greener or browner than its own history?',
               decision:'Target urban-farm support, market gardens or green-space protection',
               where:'Green cells are mapped farmland, orchards, parks, forest and grassland',
               what:'Mapped land use (not crop type or yield) plus a county-level vegetation index',
               data:'OSM landuse=farmland/orchard/nursery/grassland and green space (ODbL); FEWS NET county NDVI (CC-BY 4.0)',
               action:'Take the largest mapped farm cluster and walk it in the dry season. If the ground contradicts the map, fixing the map is the Rotary project.',
               conf:'lo',
               confNote:'Two resolutions are stacked here and neither is a crop census. The cells are crowd-mapped OSM land use \u2014 only 159 county cells hold mapped farmland, so blank means "not mapped", not "not farmed". The trend line is county NDVI: it cannot tell maize from bush, says nothing about yield or crop choice, and lags the season it summarises.',
               srcKey:'ndvi' },
  schools:   { n:6, title:'Schools',    sw:'#a78bfa', avail:true,
               q:'Which children live far from any mapped school?',
               decision:'Target school-placement advocacy or a new ECDE centre',
               where:'Purple cells are many walk-minutes from the nearest mapped school',
               what:'Network walk time to the nearest mapped school (any level)',
               data:'OSM schools/colleges/universities + foot network + WorldPop 2020 residents (ODbL / CC-BY 4.0)',
               action:'Cross the dark-purple cells with the local education officer\u2019s enrolment list. Where both agree there\u2019s a gap, that\u2019s where a classroom case writes itself.',
               conf:'mid',
               confNote:'Population is the 2020 modelled estimate; children per cell are not counted separately here. School capacity, fee level and public/private split are not in the data. A nearby school with no space is still "nearby".',
               srcKey:'osm' },
  growth:    { n:7, title:'Growth',     sw:'#f472b6', avail:true,
               q:'Where did built-up surface grow between 2000 and 2020?',
               decision:'Anticipate where pressure on services will land next',
               where:'Pink intensity = added built-up surface per cell over 20 years',
               what:'Satellite-derived built-up area change, not building permits',
               data:'JRC GHSL GHS-BUILT-S epochs 2000 and 2020, ~100 m pixels (CC-BY 4.0)',
               action:'Pick the fastest-growing fringe cells and ask the county what infrastructure was planned there in 2000. The answer explains most of today\u2019s water and road gaps.',
               conf:'mid',
               confNote:'GHSL measures built-up SURFACE from satellites — a big warehouse and ten kiosks can add the same pixels. Permits, occupancy and informal settlements are only partly visible. Use it for the pattern, not the parcels.',
               srcKey:'ghsl' },
};

/* ---------------- canvas camera ---------------- */
const cv = document.getElementById('map');
const ctx = cv.getContext('2d');
const cam = { cx: (G.W + G.E) / 2, cy: (G.S + G.N) / 2, scale: 0, min: 0, max: 0 };

function resize() {
  const r = cv.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  cv.width = r.width * dpr;
  cv.height = r.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!cam.scale) frameDefault();
  else { recomputeLimits(); clamp(); clampCenter(); }
  draw();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));
// The window resize event is not enough. The stage can change height with the
// window size unchanged -- the mobile footer grows when the source credit
// wraps, the browser chrome collapses, a panel reflows -- and the canvas
// backing store then keeps its old size: the drawing is squashed and the
// bottom of the map is cut off where nobody can pan to it. Watch the canvas
// box itself, not the window.
if (window.ResizeObserver) {
  let pending = false;
  new ResizeObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; resize(); });
  }).observe(cv);
}

function recomputeLimits() {
  const r = cv.getBoundingClientRect();
  const sx = r.width / (G.E - G.W), sy = r.height / (G.N - G.S);
  cam.min = Math.min(sx, sy) * 0.9;
  cam.max = Math.max(sx, sy) * 24;
}
/* Two framings, and they are NOT the same thing.
   frameDefault() is the opening shot: a little tighter than the county, so the
   data fills the frame instead of floating in it.
   fit() is the promise on the button -- the whole county, edge to edge -- and
   it is what a phone needs as its way home.
   These used to be one number, which meant "fit the county in view" cropped 44%
   of the county off each side on a portrait phone: at 1.44x the county was 561px
   wide on a 390px stage. */
function frameDefault() {
  recomputeLimits();
  cam.scale = cam.min * 1.6;
  clamp();
  clampCenter();
}
/* The scale at which the whole county fits the stage, with a 4% margin. The
   projection shrinks longitude by cos(lat), so the horizontal fit accounts for
   it. The county is wider than it is tall, so on a portrait stage the width is
   what binds and there is room to spare above and below. */
function fitScale() {
  const r = cv.getBoundingClientRect();
  const m = Math.cos(((G.S + G.N) / 2) * Math.PI / 180);
  const s = Math.min(r.width / ((G.E - G.W) * m), r.height / (G.N - G.S)) * 0.96;
  return s > 0 ? s : cam.min;
}
function fit() {
  recomputeLimits();
  cam.scale = fitScale();
  clamp();
  clampCenter();
}
function clamp() { cam.scale = Math.max(cam.min, Math.min(cam.max, cam.scale)); }

/* Keep the county in sight. Without this a pan can fling the map into empty
   space and there is no way back except the zoom-out button, which phones
   hide. The centre is allowed to leave the county by at most one viewport
   worth on each side, so the map always has something on it. */
function clampCenter() {
  const r = cv.getBoundingClientRect();
  const halfW = (r.width / 2) / (cam.scale * M2X());
  const halfH = (r.height / 2) / cam.scale;
  const padX = Math.max(halfW, (G.E - G.W) * 0.05);
  const padY = Math.max(halfH, (G.N - G.S) * 0.05);
  cam.cx = Math.max(G.W - padX, Math.min(G.E + padX, cam.cx));
  cam.cy = Math.max(G.S - padY, Math.min(G.N + padY, cam.cy));
}

const px = lon => (lon - cam.cx) * cam.scale * M2X() + cv.getBoundingClientRect().width / 2;
const py = lat => (cam.cy - lat) * cam.scale + cv.getBoundingClientRect().height / 2;
const invx = x => cam.cx + (x - cv.getBoundingClientRect().width / 2) / (cam.scale * M2X());
const invy = y => cam.cy - (y - cv.getBoundingClientRect().height / 2) / cam.scale;
function M2X() {
  return Math.cos(cam.cy * Math.PI / 180);  // lon degrees shrink with latitude
}

/* ---------------- decode lenses ---------------- */
const B64D = s => {
  const bin = atob(s);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
};
const DEC = {};
for (const k of Object.keys(L)) {
  DEC[k] = L[k].enc === 'u16' ? new Uint16Array(B64D(L[k].b64).buffer) : B64D(L[k].b64);
}
const cellVal = (k, i) => {
  const v = DEC[k][i];
  return v === L[k].nodata ? null : v;
};

function lensColor(k, i) {
  const v = cellVal(k, i);
  if (v === null) return null;
  const scale = L[k].scale[1] || 1;
  const t = Math.min(1, v / scale);
  switch (k) {
    case 'retail':    return `rgba(255,176,32,${0.15 + t * 0.85})`;
    case 'transport': return `rgba(74,168,255,${0.15 + t * 0.85})`;
    case 'health':    return t > 0.75 ? `rgba(255,92,92,${0.4 + (t - 0.75) * 2})`
                        : `rgba(255,140,110,${0.1 + t})`;
    case 'schools':   return `rgba(167,139,250,${0.15 + t * 0.8})`;
    case 'floods':    return `rgba(45,212,191,${0.25 + t * 0.7})`;
    case 'agriculture': return `rgba(110,231,160,${0.15 + t * 0.8})`;
    case 'growth':    return `rgba(244,114,182,${0.15 + Math.min(1, t) * 0.8})`;
    case 'population':return `rgba(255,255,255,${t * 0.12})`;
    default:          return null;
  }
}

/* ---------------- draw ---------------- */
let needsDraw = true;
function draw() { needsDraw = true; }
function render() {
  if (!needsDraw) return;
  needsDraw = false;
  const cssW = cv.getBoundingClientRect().width, cssH = cv.getBoundingClientRect().height;
  ctx.clearRect(0, 0, cssW, cssH);
  const body = getComputedStyle(document.body);
  ctx.fillStyle = body.getPropertyValue('--bg3');
  ctx.fillRect(0, 0, cssW, cssH);

  // water
  ctx.fillStyle = 'rgba(74,168,255,0.22)';
  for (const rings of D.water) polyPath(rings), ctx.fill();
  // green
  ctx.fillStyle = document.body.dataset.theme === 'light' ? 'rgba(60,160,90,0.16)' : 'rgba(60,160,90,0.13)';
  for (const rings of D.green) polyPath(rings), ctx.fill();

  // active lens cells
  const k = state.lens;
  if (LENS_META[k] && LENS_META[k].avail) {
    const dlon = G.dlon, dlat = G.dlat;
    for (let iy = 0; iy < G.ny; iy++) {
      const y0 = py(G.S + iy * dlat), y1 = py(G.S + (iy + 1) * dlat);
      if (y1 < -30 || y0 > cssH + 30) continue;
      for (let ix = 0; ix < G.nx; ix++) {
        const i = iy * G.nx + ix;
        const c = lensColor(k, i);
        if (!c) continue;
        const x0 = px(G.W + ix * dlon), x1 = px(G.W + (ix + 1) * dlon);
        if (x1 < -30 || x0 > cssW + 30) continue;
        ctx.fillStyle = c;
        ctx.fillRect(x0, y1, Math.max(1, x1 - x0), Math.max(1, y0 - y1));
      }
    }
    // low-evidence hatch
    if (state.hatch && (k === 'retail' || k === 'transport')) {
      ctx.strokeStyle = 'rgba(255,92,92,0.5)';
      ctx.lineWidth = 1;
      for (let iy = 0; iy < G.ny; iy += 2) for (let ix = 0; ix < G.nx; ix += 2) {
        const i = iy * G.nx + ix;
        const v = cellVal(k, i);
        if (v === null || v < 3) continue;
        const x = px(G.W + (ix + 0.5) * dlon), y = py(G.S + (iy + 0.5) * dlat);
        if (x < 0 || x > cssW || y < 0 || y > cssH) continue;
        ctx.beginPath(); ctx.moveTo(x - 4, y + 4); ctx.lineTo(x + 4, y - 4); ctx.stroke();
      }
    }
  }

  // roads
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = document.body.dataset.theme === 'light' ? 'rgba(30,45,60,0.5)' : 'rgba(210,225,240,0.34)';
  for (const r of D.roads_major) linePath(r.p), ctx.stroke();

  // subcounty borders
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = document.body.dataset.theme === 'light' ? 'rgba(80,100,120,0.5)' : 'rgba(160,180,200,0.28)';
  for (const f of D.subcounties) for (const rings of f.geometry.coordinates) polyPath(rings), ctx.stroke();

  // POIs
  drawPts(D.health_pts, '#ff5c5c', 3);
  drawPts(D.school_pts, '#a78bfa', 3);

  // pin
  if (state.pin) {
    const x = px(state.pin.lon), y = py(state.pin.lat);
    ctx.strokeStyle = '#ffb020'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fillStyle = '#ffb020'; ctx.fill();
  }
}
function polyPath(rings) {
  ctx.beginPath();
  for (const ring of rings) {
    ring.forEach((p, j) => j ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1])));
    ctx.closePath();
  }
}
function linePath(pts) {
  ctx.beginPath();
  pts.forEach((p, j) => j ? ctx.lineTo(px(p[0]), py(p[1])) : ctx.moveTo(px(p[0]), py(p[1])));
}
function drawPts(arr, color, r) {
  ctx.fillStyle = color;
  const w = cv.getBoundingClientRect();
  for (const [lat, lon] of arr) {
    const x = px(lon), y = py(lat);
    if (x < -8 || x > w.width + 8 || y < -8 || y > w.height + 8) continue;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
}
(function loop(){ render(); requestAnimationFrame(loop); })();

/* UI: lens list, legend, interactions, pin, theme, presenter, help modal. */
'use strict';

/* ---------------- lens list ---------------- */
function buildLensList() {
  const box = document.getElementById('lenslist');
  box.innerHTML = '';
  const bar = document.getElementById('lensbar');
  if (bar) bar.innerHTML = '';
  for (const id of Object.keys(LENS_META)) {
    const m = LENS_META[id];
    const b = document.createElement('button');
    b.className = 'lens-row' + (state.lens === id ? ' on' : '');
    b.setAttribute('role', 'tab');
    b.innerHTML = `<span class="num">${m.n}</span>
      <span class="sw" style="background:${m.sw}"></span>
      <span class="nm">${m.title}</span>
      <span class="avail ${m.avail ? 'ok' : 'no'}">${m.avail ? 'data' : 'none'}</span>`;
    b.onclick = () => setLens(id);
    box.appendChild(b);

    if (bar) {
      const c = document.createElement('button');
      c.className = 'lchip' + (state.lens === id ? ' on' : '') + (m.avail ? '' : ' no');
      c.setAttribute('role', 'tab');
      c.setAttribute('aria-selected', state.lens === id ? 'true' : 'false');
      c.innerHTML = `<span class="num">${m.n}</span><span class="sw" style="background:${m.sw}"></span>${m.title}`;
      c.onclick = () => setLens(id);
      bar.appendChild(c);
    }
  }
  /* Keep the active chip visible: on a phone the bar scrolls, so selecting lens 5
     from a URL or the presenter keys would otherwise leave the highlight off-screen. */
  if (bar) {
    const on = bar.querySelector('.lchip.on');
    if (on && bar.scrollWidth > bar.clientWidth) {
      bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
    }
  }
}

function buildLegend() {
  const box = document.getElementById('legend');
  const ml = document.getElementById('mlegend');
  const m = LENS_META[state.lens];
  const l = L[state.lens];
  if (!m || !l || !m.avail) {
    box.innerHTML = '<i>No surface for this lens — see Methods.</i>';
    if (ml) ml.hidden = true;
    return;
  }
  const grad = `linear-gradient(90deg, ${m.sw}22, ${m.sw})`;
  const unit = l.legend;
  box.innerHTML = `<b>${m.title}</b><div class="lg-bar" style="background:${grad}"></div>
    <div style="display:flex;justify-content:space-between"><span>low</span><span>high</span></div>
    <div style="margin-top:6px">${esc(unit)}</div>`;
  /* Compact copy for phones, where #left (and its legend) is hidden. */
  if (ml) {
    ml.hidden = false;
    ml.innerHTML = `<b>${m.title}</b><div class="lg-bar" style="background:${grad}"></div>
      <div class="lg-ends"><span>low</span><span>high</span></div>`;
  }
}

/* ---------------- pin ---------------- */
const pinCard = document.getElementById('pin-card');
function hidePinCard() { pinCard.hidden = true; }

function showPin(lat, lon) {
  state.pin = { lat, lon };
  const m = LENS_META[state.lens];
  const rows = [];
  // nearest clinic + walk time
  let best = null, bd = Infinity;
  for (const [la, lo, name, type] of D.health_pts) {
    const d = distM(lat, lon, la, lo);
    if (d < bd) { bd = d; best = { name, type, d, la, lo }; }
  }
  if (best) {
    const i = cellIdxOf(lat, lon);
    const walk = i !== null ? cellVal('health', i) : null;
    rows.push(['Nearest clinic', `${esc(best.name || best.type)} — ${fmtM(best.d)} away`,
      walk !== null ? `≈ ${walk} min walk` : 'walk time unavailable here']);
  }
  // flood
  const fi = cellIdxOf(lat, lon);
  const fv = fi !== null ? cellVal('floods', fi) : null;
  rows.push(['Flood (modelled)', fv === null ? 'Unknown — outside model coverage' :
    fv === 0 ? 'No modelled river-flood depth (RP100)' : `≈ ${fv} cm depth for a 1-in-100-year river flood`,
    'Model sees river flooding only — never a guarantee of safety']);
  // shops nearby
  let shops = 0, schools = 0;
  // shops come from the retail density as proxy count
  const ri = cellIdxOf(lat, lon);
  if (ri !== null) {
    const rv = cellVal('retail', ri);
    if (rv !== null) shops = Math.round(rv * STATS.shops / 100);
    const sv = cellVal('schools', ri);
    if (sv !== null) rows.push(['Nearest school walk', `≈ ${sv} min`, 'mapped schools only']);
  }
  rows.push(['Shops nearby', `~${shops} mapped shops in this cell (density-derived)`, 'informal stalls mostly unmapped']);
  const pv = ri !== null ? cellVal('population', ri) : null;
  rows.push(['Population (2020)', pv === null ? 'unknown' : `≈ ${pv.toLocaleString()} people in this ${G.cell_m} m cell`, 'modelled, not counted']);

  pinCard.innerHTML = `
    <button class="x" onclick="hidePinCard()" aria-label="Close pin card">×</button>
    <h3>📍 ${lat.toFixed(5)}, ${lon.toFixed(5)}</h3>
    ${rows.map(([k, v, c]) => `
      <div class="kv"><b>${k}</b><span>${v}<br><span style="font-size:10px;color:var(--fg3)">${c}</span></span></div>`).join('')}
    <div class="src">Straight-line distances; walk times from the OSM foot network at 4.8 km/h.</div>`;
  pinCard.hidden = false;
  draw();
}
window.hidePinCard = hidePinCard;

/* ---------------- pointer ----------------
   One pointer pans. Two pointers pinch-zoom.

   The pinch is solved exactly, not approximated: when the second finger lands
   we record the GROUND point under each finger. From then on the camera is
   solved so that ground point 1 stays under finger 1 and ground point 2
   stays under finger 2. That is what keeps the map pinned under your hands
   while you spread them. Zooming about a moving midpoint instead lets the
   map slide sideways, which is the classic broken pinch.

   All geometry here is in CANVAS-LOCAL pixels; screen coords appear only
   where an event handler has to read them.
*/
const pointers = new Map();      // pointerId -> {x, y} in client coords
let moved = 0;                   // total movement of the primary pointer
let panLast = null;              // last position of the single pan pointer
let pinchA = null;               // ground points under each finger

function pointerList() { return [...pointers.values()]; }

/** Freeze the ground point under each finger for the life of the pinch. */
function capturePinch() {
  const ps = pointerList();
  if (ps.length !== 2) return;
  const r = cv.getBoundingClientRect();
  const lon1 = invx(ps[0].x - r.left), lat1 = invy(ps[0].y - r.top);
  const lon2 = invx(ps[1].x - r.left), lat2 = invy(ps[1].y - r.top);
  // Fingers on the same spot give a degenerate solve: refuse, treat as a pan.
  if (Math.abs(lon1 - lon2) < 1e-9 && Math.abs(lat1 - lat2) < 1e-9) return;
  pinchA = { lon1, lat1, lon2, lat2 };
}

/**
 * Solve the camera so ground point 1 lands under finger 1 and ground point 2
 * lands under finger 2. Scale comes from both axes independently (lon carries
 * the cos(lat) factor, lat does not) and is reconciled geometrically; the
 * centre then follows from finger 1.
 */
/**
 * Solve the camera so the two captured ground points land under the two
 * current fingers as closely as a uniform, north-up zoom allows.
 *
 * The camera has three free parameters (centre lon, centre lat, scale) but
 * two fingers impose four constraints, so one has to give. The least-squares
 * compromise that pins the MIDPOINT of the gesture splits that error evenly
 * between the two fingers -- and the midpoint is what every good map app
 * anchors on, which is what makes the map feel welded to your hands.
 *
 * With a symmetric spread both fingers land dead on their captured ground
 * points; with one finger held still the map pivots around the midpoint
 * instead of sliding sideways under your hands.
 */
function applyPinch() {
  if (!pinchA) return;
  const ps = pointerList();
  if (ps.length !== 2) return;
  const r = cv.getBoundingClientRect();
  const x1 = ps[0].x - r.left, y1 = ps[0].y - r.top;
  const x2 = ps[1].x - r.left, y2 = ps[1].y - r.top;
  const A = pinchA;

  // Screen and ground vectors between the two touches. A pure zoom gives
  // dX = dLon*s*m and dY = -dLat*s (m = cos(lat) shrinks the lon axis).
  const dX = x1 - x2, dY = y1 - y2;
  const dLon = A.lon1 - A.lon2, dLat = A.lat1 - A.lat2;
  const meanLon = (A.lon1 + A.lon2) / 2, meanLat = (A.lat1 + A.lat2) / 2;
  const meanX = (x1 + x2) / 2 - r.width / 2;
  const meanY = (y1 + y2) / 2 - r.height / 2;

  // Least-squares uniform scale: minimise
  //   (dX - dLon*s*m)^2 + (dY + dLat*s)^2
  // which gives s = (m*dLon*dX - dLat*dY) / (m^2*dLon^2 + dLat^2).
  // m depends on the centre latitude, which depends on s, so iterate.
  let s = cam.scale, cy = cam.cy, m = M2X();
  for (let i = 0; i < 4; i++) {
    const num = m * dLon * dX - dLat * dY;
    const den = m * m * dLon * dLon + dLat * dLat;
    if (!(den > 0) || !isFinite(num)) return;
    s = num / den;
    if (!(s > 0)) return;
    s = Math.max(cam.min, Math.min(cam.max, s));
    cy = meanLat + meanY / s;
    m = Math.cos(cy * Math.PI / 180);
  }

  // Centre that puts the captured ground midpoint under the gesture midpoint.
  cam.scale = s;
  cam.cy = cy;
  cam.cx = meanLon - meanX / (s * m);
  clampCenter();
  draw();
}

cv.addEventListener('pointerdown', e => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
  try { cv.setPointerCapture(e.pointerId); } catch (_) { /* capture is best-effort */ }

  if (pointers.size === 1) {
    moved = 0;
    panLast = { x: e.clientX, y: e.clientY };
    pinchA = null;
  } else if (pointers.size === 2) {
    // A second finger cancels the pan: from here on the gesture is a pinch.
    panLast = null;
    moved = 999;                          // a pinch is never a tap
    capturePinch();
  }
});

cv.addEventListener('pointermove', e => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  p.x = e.clientX; p.y = e.clientY;

  if (pointers.size === 2) {
    applyPinch();
    return;
  }

  if (!panLast) return;
  const dx = e.clientX - panLast.x, dy = e.clientY - panLast.y;
  moved += Math.abs(dx) + Math.abs(dy);
  if (moved > 6) {
    cam.cx -= dx / (cam.scale * M2X());
    cam.cy += dy / cam.scale;
    clampCenter();
    panLast = { x: e.clientX, y: e.clientY };
    draw();
  }
});

function endPointer(e) {
  const p = pointers.get(e.pointerId);
  pointers.delete(e.pointerId);
  try { cv.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  if (pointers.size === 1) {
    // Lifting one finger out of a pinch: resume panning from the remaining
    // finger's current position, so the map does not jump.
    const [only] = pointerList();
    panLast = { x: only.x, y: only.y };
    pinchA = null;
    moved = 999;
  } else if (pointers.size === 0) {
    const tap = p && moved <= 6;
    panLast = null;
    pinchA = null;
    if (tap && state.pinMode) {
      const r = cv.getBoundingClientRect();
      showPin(invy(e.clientY - r.top), invx(e.clientX - r.left));
    } else if (tap) {
      registerTap(e.clientX, e.clientY);
    }
  }
}
cv.addEventListener('pointerup', endPointer);
cv.addEventListener('pointercancel', endPointer);
cv.addEventListener('lostpointercapture', e => { pointers.delete(e.pointerId); });

cv.addEventListener('wheel', e => {
  e.preventDefault();
  const f = Math.exp(-e.deltaY * 0.0015);
  zoomAt(e.clientX, e.clientY, f);
}, { passive: false });

/* Zoom about a point given in CLIENT coordinates (as the event handlers
   receive them). The point under the cursor keeps its ground position. */
function zoomAt(cx, cy, f) {
  const r = cv.getBoundingClientRect();
  const lon0 = invx(cx - r.left), lat0 = invy(cy - r.top);
  cam.scale = Math.max(cam.min, Math.min(cam.max, cam.scale * f));
  const lon1 = invx(cx - r.left), lat1 = invy(cy - r.top);
  cam.cx += lon0 - lon1; cam.cy += lat0 - lat1;
  clampCenter();
  draw();
}
document.getElementById('zoom-in').onclick = () => { cam.scale = Math.min(cam.max, cam.scale * 1.5); clampCenter(); draw(); };
document.getElementById('zoom-out').onclick = () => { cam.scale = Math.max(cam.min, cam.scale / 1.5); clampCenter(); draw(); };
const fitBtn = document.getElementById('zoom-fit');
if (fitBtn) fitBtn.onclick = () => { preZoomCam = null; fit(); draw(); };

/* ---------------- double tap ----------------
   Two quick taps zoom in; a third double-tap (or one when you are already
   deep) zooms back out to the fit view. This is the gesture that replaces the
   zoom buttons on a phone, so it has to work without any UI at all.
*/
let lastTap = { t: 0, x: 0, y: 0 };
let tapTimer = null;
let lastZoomAt = 0;
let preZoomCam = null;        // camera before the last zoom-in, so we can undo it
const TAP_MS = 300;
const TAP_SLOP = 24;      // px; a "tap" that wandered further is a drag

function registerTap(x, y) {
  const now = Date.now();
  const near = Math.hypot(x - lastTap.x, y - lastTap.y) < TAP_SLOP;
  const quick = now - lastTap.t < TAP_MS;
  if (near && quick) {
    lastTap.t = 0;                        // consume, so a triple tap is one zoom
    if (tapTimer) { clearTimeout(tapTimer); tapTimer = null; }
    doubleTapZoom(x, y);
    return;
  }
  lastTap = { t: now, x, y };
  if (tapTimer) clearTimeout(tapTimer);
  tapTimer = setTimeout(() => { tapTimer = null; }, TAP_MS);
}

function doubleTapZoom(x, y) {
  const fitScale = cam.min * 1.6;
  lastZoomAt = Date.now();
  if (cam.scale > fitScale * 1.08) {
    // Already zoomed in: go back to exactly where we were before the zoom-in.
    if (preZoomCam) {
      cam.cx = preZoomCam.cx; cam.cy = preZoomCam.cy;
      cam.scale = Math.max(cam.min, Math.min(cam.max, preZoomCam.scale));
      preZoomCam = null;
    } else {
      cam.scale = fitScale;
      cam.cx = (G.W + G.E) / 2;
      cam.cy = (G.S + G.N) / 2;
    }
    clampCenter();
    draw();
    return;
  }
  preZoomCam = { cx: cam.cx, cy: cam.cy, scale: cam.scale };
  zoomAt(x, y, 1.9);      // client coords, same as the wheel handler
}

cv.addEventListener('dblclick', e => {
  e.preventDefault();
  // A mouse double-click also fires two pointerup taps, which already zoomed.
  // Ignore the native event when that just happened, or the view jumps twice.
  if (Date.now() - lastZoomAt < 400) return;
  doubleTapZoom(e.clientX, e.clientY);
});

/* ---------------- theme ---------------- */
document.getElementById('btn-theme').onclick = () => {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  document.body.dataset.theme = state.theme;
  localStorage.setItem('gn-theme', state.theme);
  draw();
};
document.body.dataset.theme = state.theme;

/* ---------------- help modal ---------------- */
const modal = document.getElementById('modal');
document.getElementById('btn-help').onclick = () => {
  document.getElementById('modal-body').innerHTML = `
    <h2>About this site</h2>
    <p><b>GeoAI Nairobi</b> — the live companion for Njoki Maureen's 30-minute Rotary talk,
    <i>"Data-Driven Solutions: how GeoAI answers Where? and What?"</i></p>
    <p>Seven lenses over Nairobi county built entirely from open data — OpenStreetMap, WorldPop, the JRC flood model and GHSL, and county NDVI — plus the honest limits of each. No personal data is collected; pins stay in your browser.</p>
    <p>Design after karpathy.ai/usaciv (MIT). Static single-page app; it makes zero network requests at runtime, so it works on venue wifi that barely works.</p>
    <p><a href="#/methods">Full methods & sources →</a></p>`;
  modal.hidden = false;
};
document.getElementById('modal-x').onclick = () => modal.hidden = true;
modal.addEventListener('click', e => { if (e.target === modal) modal.hidden = true; });

/* ---------------- keyboard ---------------- */
window.addEventListener('keydown', e => {
  const t = e.target;
  const typing = (t instanceof Element && t.matches('input,textarea'));
  /* Escape first: it must work even while the help modal is open. */
  if (e.key === 'Escape') {
    modal.hidden = true; hidePinCard();
    if (state.talk) toggleTalk();
    return;
  }
  if (typing || modal.hidden === false) return;
  const ids = Object.keys(LENS_META);
  if (e.key >= '1' && e.key <= '7') {
    const id = ids[+e.key - 1];
    if (id) setLens(id);
  } else if (e.key === 'u' || e.key === 'U') {
    state.hatch = !state.hatch; draw();
  } else if (e.key === 'f' || e.key === 'F') {
    fit(); draw();
  } else if (e.key === 'p' || e.key === 'P') {
    toggleTalk();
  } else if (state.talk && e.key === 'ArrowRight') {
    talkStep(1);
  } else if (state.talk && e.key === 'ArrowLeft') {
    talkStep(-1);
  } else if (e.key === '?' || e.key === '/') {
    document.getElementById('btn-help').click();
  }
});

/* ---------------- presenter ---------------- */
const TALK_STEPS = [
  { lens: 'retail',    line: 'Where would you open a shop? GeoAI answers "where" from open data — and admits what it cannot see.' },
  { lens: 'transport', line: 'Same city, new question: who can reach a matatu stage? Watch the blue change your answer.' },
  { lens: 'health',    line: 'Who lives an hour\u2019s walk from a clinic? Walk time, not distance, decides.' },
  { lens: 'floods',    line: 'Modelled river flooding. It cannot see a blocked drain — that is exactly why you ask how confident we are.' },
  { lens: 'agriculture', line: 'Where is land actually farmed? Only 159 cells here — mapping is the gap — and greenness is county-wide, not per field.' },
  { lens: 'schools',   line: 'Children far from any mapped school — the purple is where advocacy starts.' },
  { lens: 'growth',    line: 'Twenty years of built-up growth. The pattern is public; the permits are not.' },
  { lens: 'growth',    line: 'Which decision would YOU change? Open the site, drop a pin, find out.', final: true },
];
function toggleTalk() {
  state.talk = !state.talk;
  document.body.classList.toggle('talk', state.talk);
  const cap = document.getElementById('caption');
  if (!state.talk) { cap.hidden = true; applyHash(); return; }
  state.talkStep = 0;
  cap.hidden = false;
  applyTalkStep();
}
function talkStep(d) {
  state.talkStep = Math.max(0, Math.min(TALK_STEPS.length - 1, state.talkStep + d));
  applyTalkStep();
}
function applyTalkStep() {
  const s = TALK_STEPS[state.talkStep];
  setLensFromTalk(s.lens);
  const cap = document.getElementById('caption');
  cap.innerHTML = `<span class="step">${state.talkStep + 1} / ${TALK_STEPS.length}${s.final ? ' — scan the QR' : ''}</span>${esc(s.line)}`;
  if (s.final) {
    cap.insertAdjacentHTML('beforeend', `<canvas id="qr-talk" width="150" height="150" style="background:#fff;border-radius:8px;margin-top:10px;pointer-events:auto"></canvas>`);
    drawQR('qr-talk', null);
  }
}
function setLensFromTalk(id) { state.lens = id; buildLensList(); buildLegend(); draw(); }
document.getElementById('btn-present').onclick = toggleTalk;

/* ---------------- notes (localStorage) ---------------- */
function initNote() {
  const box = document.getElementById('note-box');
  if (!box) return;
  box.value = localStorage.getItem('gn-note') || '';
  const status = document.getElementById('note-status');
  let ok = true;
  try { localStorage.setItem('gn-t', '1'); localStorage.removeItem('gn-t'); } catch { ok = false; }
  status.textContent = ok ? 'Saved on this device only.' : 'Storage unavailable — copy your note out before leaving this page.';
  box.oninput = () => {
    if (!ok) return;
    try { localStorage.setItem('gn-note', box.value); } catch {}
  };
}

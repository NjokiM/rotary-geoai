/* Routes, panel rendering, decision cards, modals, hash navigation. */
'use strict';

const ROUTES = {
  '/overview': { label: 'Overview' },
  '/map':      { label: 'Map', lens: true },
  '/try':      { label: 'Try it' },
  '/careful':  { label: 'Careful' },
  '/start':    { label: 'Start' },
  '/methods':  { label: 'Methods' },
};

function esc(s) { const d = document.createElement('div'); d.textContent = s ?? ''; return d.innerHTML; }

function confBadge(conf, note) {
  const word = { hi: 'High confidence', mid: 'Medium confidence', lo: 'Low confidence', none: 'No data' }[conf];
  return `<span class="conf ${conf}" title="${esc(note)}">● ${word}</span>`;
}

function srcLine(key) {
  const s = SRC[key];
  return `<div class="src"><b>Source:</b> ${esc(s.name)} · ${esc(s.licence)} · retrieved ${s.retrieved}${s.note ? '<br>' + esc(s.note) : ''}</div>`;
}

function decisionCard(m) {
  return `
  <div class="card">
    <h3>Decision card</h3>
    <div class="q">${esc(m.q)}</div>
    <div class="dec-row"><b>Decision</b><span>${esc(m.decision)}</span></div>
    <div class="dec-row"><b>Where?</b><span>${esc(m.where)}</span></div>
    <div class="dec-row"><b>What?</b><span>${esc(m.what)}</span></div>
    <div class="dec-row"><b>Data</b><span>${esc(m.data)}</span></div>
    <div class="dec-row"><b>Monday</b><span>${esc(m.action)}</span></div>
  </div>
  <div class="card">
    <h3>How confident are we?</h3>
    ${confBadge(m.conf, m.confNote)}
    <p style="margin:8px 0 0">${esc(m.confNote)}</p>
  </div>
  <div class="card">${srcLine(m.srcKey)}</div>`;
}

function statsPills() {
  return `<div class="pill-row">
    <span class="pill">${STATS.shops.toLocaleString()} shops</span>
    <span class="pill">${STATS.transport.toLocaleString()} transit points</span>
    <span class="pill">${STATS.health.toLocaleString()} health POIs</span>
    <span class="pill">${STATS.schools.toLocaleString()} schools</span>
    <span class="pill">${STATS.buildings.toLocaleString()} buildings</span>
    <span class="pill">${STATS.population.toLocaleString()} residents (modelled)</span>
  </div>`;
}

function panelOverview() {
  return `
  <h2>Where? What?</h2>
  <div class="sub">Seven questions about one city — and an honest account of what each can answer.</div>
  <div class="card">
    <h3>The idea</h3>
    <p>Every lens here is one everyday decision: where to open a shop, who lives far from a clinic, where floods could reach. GeoAI answers <b>Where?</b> (which places) and <b>What?</b> (what's there) — from open data, on your phone, right now.</p>
    <p>What it cannot do is nearly as important: it can't see tomorrow, it can't see the informal economy, and it can't be trusted blindly. Every lens carries a confidence note that says exactly where the map goes dark.</p>
    ${statsPills()}
  </div>
  <div class="card">
    <h3>Explore</h3>
    <p>Pick a lens on the left, or drop a pin in <a href="#/try">Try it</a> and get answers for that exact spot. Everything runs in your browser — nothing is sent anywhere.</p>
  </div>
  ${decisionCard(LENS_META.retail)}`;
}

function ndviCard() {
  const ser = D.ndvi_series || [];
  if (ser.length < 2) return '';
  const last = ser[ser.length - 1];
  const pct = last[2] ? ((last[1] / last[2]) - 1) * 100 : null;
  const w = 220, h = 54, pad = 3;
  const vals = ser.map(r => r[1]);
  const mn = Math.min(...vals), mx = Math.max(...vals);
  const sx = i => pad + (i / (ser.length - 1)) * (w - pad * 2);
  const sy = v => h - pad - ((v - mn) / ((mx - mn) || 1)) * (h - pad * 2);
  const pts = ser.map((r, i) => `${sx(i).toFixed(1)},${sy(r[1]).toFixed(1)}`).join(' ');
  const avgPts = ser.map((r, i) => `${sx(i).toFixed(1)},${sy(r[2]).toFixed(1)}`).join(' ');
  return `<div class="card">
    <h3>County vegetation, ${ser[0][0]}–${last[0]}</h3>
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img"
         aria-label="Nairobi county NDVI ${ser[0][0]} to ${last[0]}">
      <polyline points="${avgPts}" fill="none" stroke="var(--fg3)" stroke-width="1" stroke-dasharray="3 3"/>
      <polyline points="${pts}" fill="none" stroke="#6ee7a0" stroke-width="1.8"/>
    </svg>
    <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--fg3)">
      <span>${ser[0][0]}</span><span>${last[0]}</span></div>
    <div class="kv">
      <b>Latest (${last[0]})</b><span>${last[1].toFixed(3)}</span>
      <b>Long-term avg</b><span>${last[2].toFixed(3)}</span>
      <b>Anomaly</b><span>${pct === null ? 'unknown' : (pct >= 0 ? '+' : '') + pct.toFixed(1) + '%'}</span>
    </div>
    <p style="font-size:11px;color:var(--fg3)">Solid = annual mean NDVI, dashed = long-term average for the same years. Greenness tracks rainfall and season, not harvests — a dip here is a question to ask, not a crop failure.</p>
  </div>`;
}

function panelMap(lensId) {
  const m = LENS_META[lensId];
  if (!m) return panelOverview();
  return `
  <h2>${m.n}. ${m.title}</h2>
  <div class="sub">${esc(L[lensId]?.legend || '')}</div>
  ${decisionCard(m)}
  ${lensId === 'agriculture' ? ndviCard() : ''}
  <div class="card">
    <h3>Pin readout</h3>
    <p>Open <a href="#/try">Try it</a> and tap anywhere for lens values at that spot.</p>
  </div>`;
}

function panelTry() {
  return `
  <h2>Try it</h2>
  <div class="sub">Drop a pin — get the answers for that exact spot.</div>
  <div class="card">
    <p><b>Tap the map</b> (or click). The pin card shows: nearest mapped clinic and its walk time, modelled flood exposure at the spot, mapped shops and schools within 250 m, and the 2020 modelled population of the surrounding 250 m cell.</p>
    <p>Where a value cannot be known from the data, the card says so instead of guessing.</p>
  </div>
  <div class="card">
    <h3>Which decision would you change?</h3>
    <textarea id="note-box" rows="4" placeholder="Write it here — it stays on your device only. No accounts, no server."></textarea>
    <div style="margin-top:6px"><span id="note-status" class="mono" style="color:var(--fg3)"></span></div>
  </div>`;
}

function panelCareful() {
  return `
  <h2>Careful</h2>
  <div class="sub">What this map can NOT tell you — and where it could hurt someone.</div>
  <div class="card">
    <h3>Model outputs are not measurements</h3>
    <ul class="tight">
      <li><b>Population</b> (WorldPop) is modelled from satellite and census data — it does not count people, and 2020 estimates already miss new settlements.</li>
      <li><b>Flood depth</b> (GLOFAS) is a global river-flood model at ~90 m. It cannot see blocked drains or flash floods — the mechanisms behind most Nairobi flood deaths.</li>
      <li><b>Built-up growth</b> (GHSL) measures surface change, not buildings, permits or occupancy.</li>
      <li><b>Walk times</b> assume 4.8 km/h on the mapped network — mud, security, and flooding are not in the graph.</li>
      <li><b>Shops and facilities</b> are crowd-mapped: incomplete, sometimes stale, biased toward formal and central places.</li>
    </ul>
  </div>
  <div class="card">
    <h3>Ethics</h3>
    <ul class="tight">
      <li>No personal location data is used or collected. Pins are chosen by the visitor and never stored or sent.</li>
      <li>A "modelled" number in a landlord's pitch deck is still a model. Ask for the confidence note every time.</li>
      <li>Maps decide budgets. Presenting an unknown as certain is how the poorest neighbourhoods get under-counted twice.</li>
    </ul>
  </div>
  <div class="card">${srcLine('ndvi')}</div>`;
}

function panelStart() {
  return `
  <h2>How Rotary starts</h2>
  <div class="sub">Cheap, local, Monday-morning moves.</div>
  <div class="card">
    <ol class="tight" style="padding-left:18px">
      <li><b>Map a gap, don't model it.</b> Adopt one lens — clinic walk-time is the easiest — for your neighbourhood. The pipeline in <span class="mono">src/</span> reruns for any county.</li>
      <li><b>Fill the map.</b> A Saturday mapathon adds the missing shops, schools and clinics the model needs. OpenStreetMap editing is free and teaches the volunteers the area.</li>
      <li><b>Pair every map with ground truth.</b> One hour of pavement counting beats any kernel density. The map narrows the choice; you confirm it on foot.</li>
      <li><b>Ask the county for the closed data.</b> Drainage plans, school placement records and clinic registers exist — an FOI letter turns the weakest lens into the strongest.</li>
      <li><b>Teach the confidence note.</b> Anyone can open the site; the habit worth spreading is asking "how confident are we?" before acting on any map.</li>
    </ol>
  </div>
  <div class="card">
    <h3>Take this with you</h3>
    <p>Scan the QR on the closing screen (or press <kbd>P</kbd> then <kbd>→</kbd> to the end). The URL works on any phone; nothing to install.</p>
    <canvas id="qr-canvas" width="180" height="180" style="background:#fff;border-radius:8px"></canvas>
    <div id="qr-url" class="mono" style="margin-top:6px;color:var(--fg3)"></div>
  </div>`;
}

function panelMethods() {
  const rows = Object.values(SRC).map(s => `
    <tr><td>${esc(s.name)}</td><td>${esc(s.licence)}</td><td>${s.retrieved}</td><td>${esc(s.note || '—')}</td></tr>`).join('');
  return `
  <h2>Methods & sources</h2>
  <div class="sub">Every number on this site, and where it came from.</div>
  <div class="card">
    <h3>Grid</h3>
    <p>${G.nx} × ${G.ny} cells of ${G.cell_m} m (${G.cell_km2} km² each); ${G.cells_in_county.toLocaleString()} cells intersect Nairobi county (COD-AB KE047, 2019 boundaries).</p>
    <div class="kv">
      <b>Shops</b><span>${STATS.shops.toLocaleString()} mapped shop features</span>
      <b>Transit</b><span>${STATS.transport.toLocaleString()} stages/stops/platforms</span>
      <b>Health</b><span>${STATS.health.toLocaleString()} facilities (clinics, pharmacies, hospitals, doctors)</span>
      <b>Schools</b><span>${STATS.schools.toLocaleString()} mapped schools/colleges/universities</span>
      <b>Buildings</b><span>${STATS.buildings.toLocaleString()} building centroids</span>
      <b>Population</b><span>${STATS.population.toLocaleString()} modelled residents (2020)</span>
      <b>Flood</b><span>${STATS.flood_cells.toLocaleString()} cells with modelled RP100 depth &gt; 0</span>
      <b>Growth</b><span>${(STATS.built_2020_m2/1e6).toFixed(1)} km² built-up 2020 vs ${(STATS.built_2000_m2/1e6).toFixed(1)} km² in 2000</span>
      <b>NDVI</b><span>${STATS.ndvi_counties} counties, latest obs ${STATS.ndvi_date}</span>
    </div>
  </div>
  <div class="card">
    <h3>Methods</h3>
    <ul class="tight">
      <li><b>Density lenses</b> (retail, transport): per-cell counts smoothed with a 3×3 box kernel, scaled to the county max. Presence, not demand.</li>
      <li><b>Walk-time lenses</b> (health, schools): Dijkstra multi-source shortest path over the OSM foot network (${(D.non_walkable || []).length} road classes excluded), 80 m/min, snapped to the nearest node.</li>
      <li><b>Floods</b>: GLOFAS RP100 depth sampled at cell centres; population and buildings summed over depth &gt; 0 cells. Coverage gaps read as UNKNOWN, not dry.</li>
      <li><b>Growth</b>: GHSL epoch delta per cell (2020 − 2000), metres² of built-up surface.</li>
      <li><b>NDVI</b>: county-level MODIS vim vs long-term vim_avg (HDX); shown by county, latest observation.</li>
      <li><b>Agriculture</b>: percent of each 250 m cell inside a mapped farm/green polygon, by 5x5 sub-point sampling (a smaller parcel never disappears between cell centres). Farmland alone covers ${(STATS.farm_only_cells || 0).toLocaleString()} county cells; the rest of the green is parks, forest and grassland.</li>
    </ul>
  </div>
  <div class="card">
    <h3>Sources</h3>
    <table><tr><th>Dataset</th><th>Licence</th><th>Retrieved</th><th>Caveats</th></tr>${rows}</table>
    <p style="font-size:11px;color:var(--fg3)">Design after karpathy.ai/usaciv (MIT). Built as a single-page static site; no network requests at runtime.</p>
  </div>`;
}

/* ---------------- routing ---------------- */
function applyHash() {
  const h = location.hash || '#/overview';
  const [path, query] = h.slice(1).split('?');
  const route = ROUTES[path] ? path : '/overview';
  state.route = route;
  if (ROUTES[route].lens) {
    const q = new URLSearchParams(query || '');
    const l = q.get('lens');
    state.lens = LENS_META[l] ? l : 'retail';
  }
  state.pinMode = route === '/try';
  cv.classList.toggle('pin', state.pinMode);

  document.querySelectorAll('#nav a').forEach(a =>
    a.classList.toggle('on', a.getAttribute('href').startsWith('#' + route)));
  /* On a phone the route bar scrolls; keep the current route in view.
     offsetLeft is relative to the nearest POSITIONED ancestor (#topbar), not to the
     scroll container, so measure with rects or the scroll lands on the wrong link. */
  const navOn = document.querySelector('#nav a.on');
  const navBox = document.getElementById('nav');
  if (navOn && navBox && navBox.scrollWidth > navBox.clientWidth) {
    const nr = navBox.getBoundingClientRect(), or = navOn.getBoundingClientRect();
    const rel = (or.left - nr.left) + navBox.scrollLeft;
    navBox.scrollLeft = Math.max(0, rel - (navBox.clientWidth - or.width) / 2);
  }

  const R = document.getElementById('panel');
  if (route === '/overview') R.innerHTML = panelOverview();
  else if (route === '/map') R.innerHTML = panelMap(state.lens);
  else if (route === '/try') { R.innerHTML = panelTry(); initNote(); }
  else if (route === '/careful') R.innerHTML = panelCareful();
  else if (route === '/start') { R.innerHTML = panelStart(); drawQR('qr-canvas', 'qr-url'); }
  else if (route === '/methods') R.innerHTML = panelMethods();

  document.getElementById('map-note').textContent =
    route === '/try' ? 'Tap the map to drop a pin'
    : route === '/map' ? LENS_META[state.lens].title + ' lens — ' + (L[state.lens]?.legend || '')
    : '';
  const srcKey = route === '/map' ? LENS_META[state.lens].srcKey : null;
  document.getElementById('foot-src').textContent = srcKey
    ? `${SRC[srcKey].name} · ${SRC[srcKey].licence}`
    : 'Open data · no network requests at runtime';
  if (route !== '/try') hidePinCard();
  buildLensList();
  buildLegend();
  draw();
}

window.addEventListener('hashchange', applyHash);

function setLens(id) {
  state.lens = id;
  if (state.route === '/map') {
    history.replaceState(null, '', `#/map?lens=${id}`);
    applyHash();
  } else {
    location.hash = `#/map?lens=${id}`;
  }
}

/* Helpers: distance, cell lookups, and a real offline QR encoder (byte mode, ECC L, v1-10). */
'use strict';

function distM(lat1, lon1, lat2, lon2) {
  const dx = (lon2 - lon1) * 111320 * Math.cos((lat1 + lat2) / 2 * Math.PI / 180);
  const dy = (lat2 - lat1) * 110574;
  return Math.hypot(dx, dy);
}
function fmtM(d) { return d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(1)} km`; }

function cellIdxOf(lat, lon) {
  const ix = Math.floor((lon - G.W) / G.dlon);
  const iy = Math.floor((lat - G.S) / G.dlat);
  if (ix < 0 || ix >= G.nx || iy < 0 || iy >= G.ny) return null;
  return iy * G.nx + ix;
}

/* ------------------------------------------------------------------
   QR encoder: byte mode, error-correction level L, versions 1-10.
   Standard algorithm (ISO/IEC 18004). Everything computed locally.
   ------------------------------------------------------------------ */
const QR = (() => {
  // [version][level L] -> data codewords, ecc codewords per block, num blocks
  const L_TABLE = {
    1:  { data: 19,  ecc: 7,  blocks: 1 },
    2:  { data: 34,  ecc: 10, blocks: 1 },
    3:  { data: 55,  ecc: 15, blocks: 1 },
    4:  { data: 80,  ecc: 20, blocks: 1 },
    5:  { data: 108, ecc: 26, blocks: 1 },
    6:  { data: 136, ecc: 18, blocks: 2 },
    7:  { data: 156, ecc: 20, blocks: 2 },
    8:  { data: 194, ecc: 24, blocks: 2 },
    9:  { data: 232, ecc: 30, blocks: 2 },
    10: { data: 274, ecc: 18, blocks: 4 },
  };
  const ALIGN = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
    6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
  };
  const EC_L_BITS = 0b01; // format-info bits for level L

  const gf = (() => {
    const exp = new Uint8Array(512), log = new Uint8Array(256);
    let x = 1;
    for (let i = 0; i < 255; i++) {
      exp[i] = x; log[x] = i;
      x <<= 1; if (x & 0x100) x ^= 0x11D;
    }
    for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
    return {
      mul: (a, b) => (a === 0 || b === 0) ? 0 : exp[log[a] + log[b]],
    };
  })();

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gf.mul(poly[j], gfExp(i));
      }
      poly = next;
    }
    return poly;
  }
  const gfExp = i => { let x = 1; for (let k = 0; k < i; k++) { x <<= 1; if (x & 0x100) x ^= 0x11D; } return x; };

  function rsRemainder(data, degree) {
    const gen = rsGenerator(degree);
    const res = new Array(data.length + degree).fill(0);
    data.forEach((b, i) => res[i] = b);
    for (let i = 0; i < data.length; i++) {
      const factor = res[i];
      if (factor === 0) continue;
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gf.mul(gen[j], factor);
      }
    }
    return res.slice(data.length);
  }

  function encodeBytes(bytes) {
    let ver = 0;
    for (let v = 1; v <= 10; v++) {
      const t = L_TABLE[v];
      const capBits = t.data * 8;
      const needed = 4 + (v <= 9 ? 8 : 16) + bytes.length * 8;
      if (needed <= capBits) { ver = v; break; }
    }
    if (!ver) return null;
    const t = L_TABLE[ver];
    // ---- bit stream
    const bits = [];
    const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    push(0b0100, 4);
    push(bytes.length, ver <= 9 ? 8 : 16);
    for (const b of bytes) push(b, 8);
    const capBits = t.data * 8;
    push(0, Math.min(4, capBits - bits.length));
    while (bits.length % 8) bits.push(0);
    const dataCw = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      dataCw.push(v);
    }
    const pad = [0xEC, 0x11];
    for (let i = 0; dataCw.length < t.data; i++) dataCw.push(pad[i % 2]);

    // ---- split into blocks, compute ECC, interleave
    const numBlocks = t.blocks, eccLen = t.ecc;
    const totalData = t.data;
    const shortLen = Math.floor(totalData / numBlocks);
    const numLong = totalData % numBlocks;
    const blocks = [];
    let k = 0;
    for (let i = 0; i < numBlocks; i++) {
      const dlen = shortLen + (i >= numBlocks - numLong ? 1 : 0);
      const d = dataCw.slice(k, k + dlen); k += dlen;
      blocks.push({ d, e: rsRemainder(d, eccLen) });
    }
    const inter = [];
    const maxD = shortLen + (numLong ? 1 : 0);
    for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.d.length) inter.push(b.d[i]);
    for (let i = 0; i < eccLen; i++) for (const b of blocks) inter.push(b.e[i]);

    return buildMatrix(ver, inter);
  }

  function buildMatrix(ver, codewords) {
    const size = ver * 4 + 17;
    const mod = Array.from({ length: size }, () => new Array(size).fill(false));
    const fn = Array.from({ length: size }, () => new Array(size).fill(false));

    const setF = (x, y, dark) => { if (x >= 0 && y >= 0 && x < size && y < size) { mod[y][x] = dark; fn[y][x] = true; } };

    // finder patterns + separators
    const finder = (cx, cy) => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        setF(cx + dx, cy + dy, d !== 2 && d !== 4);
      }
    };
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);

    // timing patterns
    for (let i = 8; i < size - 8; i++) { setF(i, 6, i % 2 === 0); setF(6, i, i % 2 === 0); }

    // alignment patterns
    const al = ALIGN[ver];
    const alLast = al[al.length - 1];
    for (const ay of al) for (const ax of al) {
      // lib-exact rule: skip when the center module is already occupied
      // (finder/timing) — i.e. any center on row 6 or column 6, including
      // (6,6), (6,alLast) and (alLast,6).
      if (ax === 6 || ay === 6) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        setF(ax + dx, ay + dy, d !== 1);
      }
    }

    // dark module
    setF(8, size - 8, true);

    // reserve format info — but NOT the two timing modules at (8,6) and (6,8),
    // which belong to the timing patterns and stay dark (index 6 is even).
    for (let i = 0; i < 9; i++) { if (i === 6) continue; setF(8, i, false); setF(i, 8, false); }
    for (let i = 0; i < 8; i++) { setF(8, size - 1 - i, false); setF(size - 1 - i, 8, false); }

    // version info (v >= 7)
    if (ver >= 7) {
      let rem = ver;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      const bitsV = (ver << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = ((bitsV >>> i) & 1) === 1;
        const a = size - 11 + (i % 3), b = Math.floor(i / 3);
        setF(a, b, bit); setF(b, a, bit);
      }
    }

    // ---- place data with zigzag
    let idx = 0;
    const totalBits = codewords.length * 8;
    const bitAt = i => ((codewords[i >> 3] >>> (7 - (i & 7))) & 1) === 1;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? size - 1 - vert : vert;
          if (!fn[y][x]) {
            mod[y][x] = idx < totalBits ? bitAt(idx) : false;
            idx++;
          }
        }
      }
    }

    // ---- choose the mask with the lowest penalty
    const MASKS = [
      (x, y) => (x + y) % 2 === 0,
      (x, y) => y % 2 === 0,
      (x, y) => x % 3 === 0,
      (x, y) => (x + y) % 3 === 0,
      (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
      (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
      (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
      (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
    ];
    let best = null, bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const g = mod.map(r => r.slice());
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++)
        if (!fn[y][x] && MASKS[m](x, y)) g[y][x] = !g[y][x];
      drawFormat(g, size, m);
      const sc = penalty(g, size);
      if (sc < bestScore) { bestScore = sc; best = g; }
    }
    return best;
  }

  function drawFormat(g, size, mask) {
    const data = (EC_L_BITS << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = i => ((bits >>> i) & 1) === 1;
    // copy 1, around the top-left finder (standard positions, row/col):
    // bits 0-5 down column 8, bit 6 at row 7, bit 7 in the corner,
    // bit 8 at row 8 col 7, bits 9-14 leftwards along row 8.
    for (let i = 0; i <= 5; i++) g[i][8] = bit(i);
    g[7][8] = bit(6);
    g[8][8] = bit(7);
    g[8][7] = bit(8);
    for (let i = 9; i < 15; i++) g[8][14 - i] = bit(i);
    // copy 2, bottom-left and top-right
    for (let i = 0; i < 8; i++) g[8][size - 1 - i] = bit(i);
    for (let i = 8; i < 15; i++) g[size - 15 + i][8] = bit(i);
    g[size - 8][8] = true; // dark module
  }

  function penalty(g, size) {
    let p = 0;
    // rule 1: runs of 5+
    for (let y = 0; y < size; y++) {
      let run = 1;
      for (let x = 1; x < size; x++) {
        if (g[y][x] === g[y][x - 1]) { run++; if (run === 5) p += 3; else if (run > 5) p++; }
        else run = 1;
      }
    }
    for (let x = 0; x < size; x++) {
      let run = 1;
      for (let y = 1; y < size; y++) {
        if (g[y][x] === g[y - 1][x]) { run++; if (run === 5) p += 3; else if (run > 5) p++; }
        else run = 1;
      }
    }
    // rule 2: 2x2 blocks
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
      const c = g[y][x];
      if (c === g[y][x + 1] && c === g[y + 1][x] && c === g[y + 1][x + 1]) p += 3;
    }
    // rule 3: the finder-like 1:1:3:1:1 ratio pattern with 4 light modules
    // on one side (ISO/IEC 18004 sequences 10111010000 and 00001011101).
    const P1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const P2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    const hit3 = (line, i, pat) => {
      for (let k = 0; k < 11; k++) if ((line[i + k] ? 1 : 0) !== pat[k]) return false;
      return true;
    };
    const line = new Array(size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) line[x] = g[y][x];
      for (let i = 0; i <= size - 11; i++) {
        if (hit3(line, i, P1) || hit3(line, i, P2)) p += 40;
      }
    }
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) line[y] = g[y][x];
      for (let i = 0; i <= size - 11; i++) {
        if (hit3(line, i, P1) || hit3(line, i, P2)) p += 40;
      }
    }
    // rule 4: dark ratio
    let dark = 0;
    for (const row of g) for (const v of row) if (v) dark++;
    const ratio = Math.abs(dark * 100 / (size * size) - 50);
    p += Math.floor(ratio / 5) * 10;
    return p;
  }

  return { encodeBytes };
})();

function drawQR(canvasId, urlBoxId) {
  const cvQ = document.getElementById(canvasId);
  if (!cvQ) return;
  /* Encode the canonical page URL: drop the hash AND the query string, so a visitor
     who arrives with ?utm_source=… or any other param still shows a clean QR. */
  const base = location.origin + location.pathname;
  const url = /^https?:/.test(base) ? base : 'https://rotary-geoai.pages.dev/';
  const matrix = QR.encodeBytes(new TextEncoder().encode(url));
  const c = cvQ.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, cvQ.width, cvQ.height);
  if (urlBoxId) {
    const el = document.getElementById(urlBoxId);
    if (el) el.textContent = url;
  }
  if (!matrix) { c.fillStyle = '#900'; c.fillText('URL too long for QR', 8, 20); return; }
  const n = matrix.length;
  const quiet = 2;
  const scale = Math.floor(Math.min(cvQ.width, cvQ.height) / (n + quiet * 2));
  const off = Math.floor((cvQ.width - scale * (n + quiet * 2)) / 2) + quiet * scale;
  c.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (matrix[y][x]) c.fillRect(off + x * scale, off + y * scale, scale, scale);
  }
}

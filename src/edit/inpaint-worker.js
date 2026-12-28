// Classic worker: multi-scale PatchMatch image completion (Wexler-style EM voting).
// in:  { id, w, h, rgba: Uint8ClampedArray (w*h*4), mask: Uint8Array (w*h, 1 = fill) }
// out: { id, type: 'progress', p } … { id, type: 'done', rgba } | { id, type: 'error', error }
'use strict';

const PR = 3; // patch radius (7×7)

function rnd(seed) { // xorshift32
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

function dilate(m, w, h, r) {
  if (r <= 0) return m;
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let last = -1e9;
    for (let x = 0; x < w; x++) { if (m[y * w + x]) last = x; tmp[y * w + x] = x - last <= r ? 1 : 0; }
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) { if (m[y * w + x]) last = x; if (last - x <= r) tmp[y * w + x] = 1; }
  }
  for (let x = 0; x < w; x++) {
    let last = -1e9;
    for (let y = 0; y < h; y++) { if (tmp[y * w + x]) last = y; out[y * w + x] = y - last <= r ? 1 : 0; }
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) last = y; if (last - y <= r) out[y * w + x] = 1; }
  }
  return out;
}

// Masked 2× downscale: colour = mean of known pixels; hole if all four are holes.
function down(L) {
  const w = Math.max(1, L.w >> 1), h = Math.max(1, L.h >> 1);
  const img = new Float32Array(w * h * 3), hole = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, n = 0, holes = 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const xx = Math.min(L.w - 1, x * 2 + i), yy = Math.min(L.h - 1, y * 2 + j), k = yy * L.w + xx;
      if (L.hole[k]) { holes++; continue; }
      r += L.img[k * 3]; g += L.img[k * 3 + 1]; b += L.img[k * 3 + 2]; n++;
    }
    const o = y * w + x;
    if (holes) hole[o] = 1;
    if (n) { img[o * 3] = r / n; img[o * 3 + 1] = g / n; img[o * 3 + 2] = b / n; }
  }
  return { w, h, img, hole };
}

// Onion-peel diffusion fill (coarsest level initialisation).
function diffuseFill(L) {
  const { w, h, img, hole } = L;
  const known = new Uint8Array(w * h);
  let left = 0;
  for (let i = 0; i < w * h; i++) { known[i] = hole[i] ? 0 : 1; if (hole[i]) left++; }
  let guard = 0;
  while (left > 0 && guard++ < w + h) {
    const add = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (known[i]) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
        const xx = x + k, yy = y + j;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (!known[q]) continue;
        r += img[q * 3]; g += img[q * 3 + 1]; b += img[q * 3 + 2]; n++;
      }
      if (n) add.push(i, r / n, g / n, b / n);
    }
    if (!add.length) break;
    for (let a = 0; a < add.length; a += 4) {
      const i = add[a];
      img[i * 3] = add[a + 1]; img[i * 3 + 1] = add[a + 2]; img[i * 3 + 2] = add[a + 3];
      known[i] = 1; left--;
    }
  }
}

function solveLevel(L, init, iters, emIters, rand, report) {
  const { w, h, img, hole } = L;
  const r = Math.min(PR, Math.max(1, Math.floor(Math.min(w, h) / 6)));
  // valid sources: patch fully known and inside the image
  const near = dilate(hole, w, h, r);
  const srcList = [];
  const srcOK = new Uint8Array(w * h);
  for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) {
    const i = y * w + x;
    if (!near[i]) { srcOK[i] = 1; srcList.push(i); }
  }
  // targets: patch centres (inside bounds) whose patch touches the hole
  const tgt = [];
  for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) if (near[y * w + x]) tgt.push(y * w + x);
  if (!srcList.length || !tgt.length) return null;
  const nT = tgt.length, tIndex = new Int32Array(w * h).fill(-1);
  for (let k = 0; k < nT; k++) tIndex[tgt[k]] = k;
  const nnf = new Int32Array(nT), dist = new Float32Array(nT);
  const pick = () => srcList[(rand() * srcList.length) | 0];

  const pd = (t, s, cut) => {
    let d = 0;
    const tx = t % w, ty = (t / w) | 0, sx = s % w, sy = (s / w) | 0;
    for (let j = -r; j <= r; j++) {
      const to = ((ty + j) * w + tx) * 3, so = ((sy + j) * w + sx) * 3;
      for (let i = -r; i <= r; i++) {
        const a = to + i * 3, b = so + i * 3;
        const e0 = img[a] - img[b], e1 = img[a + 1] - img[b + 1], e2 = img[a + 2] - img[b + 2];
        d += e0 * e0 + e1 * e1 + e2 * e2;
      }
      if (d >= cut) return d;
    }
    return d;
  };

  for (let k = 0; k < nT; k++) {
    let s = init ? init(tgt[k]) : -1;
    if (s < 0 || !srcOK[s]) s = pick();
    nnf[k] = s; dist[k] = pd(tgt[k], s, Infinity);
  }
  const maxR = Math.max(w, h);
  const acc = new Float32Array(w * h * 4);
  for (let em = 0; em < emIters; em++) {
    for (let it = 0; it < iters; it++) {
      const fwd = (it & 1) === 0;
      for (let q = 0; q < nT; q++) {
        const k = fwd ? q : nT - 1 - q;
        const t = tgt[k], tx = t % w, ty = (t / w) | 0;
        let best = nnf[k], bd = dist[k];
        // propagation from the scan-order neighbours
        const dirs = fwd ? [-1, -w] : [1, w];
        for (const dd of dirs) {
          const nx = tx + (dd === 1 ? 1 : dd === -1 ? -1 : 0);
          const ny = ty + (dd === w ? 1 : dd === -w ? -1 : 0);
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nk = tIndex[ny * w + nx];
          if (nk < 0) continue;
          const cand = nnf[nk] - dd;
          if (cand < 0 || cand >= w * h || !srcOK[cand]) continue;
          if (Math.abs((cand % w) - (nnf[nk] % w)) > 1) continue; // wrapped a row
          const d = pd(t, cand, bd);
          if (d < bd) { bd = d; best = cand; }
        }
        // random search around the current best
        const bx = best % w, by = (best / w) | 0;
        for (let R = maxR; R >= 1; R = (R / 2) | 0) {
          const cx = Math.round(bx + (rand() * 2 - 1) * R), cy = Math.round(by + (rand() * 2 - 1) * R);
          if (cx < r || cy < r || cx >= w - r || cy >= h - r) continue;
          const cand = cy * w + cx;
          if (!srcOK[cand]) continue;
          const d = pd(t, cand, bd);
          if (d < bd) { bd = d; best = cand; }
        }
        nnf[k] = best; dist[k] = bd;
      }
    }
    // voting (weighted by patch similarity)
    let md = 0;
    for (let k = 0; k < nT; k++) md += dist[k];
    md = md / nT + 1e-6;
    acc.fill(0);
    for (let k = 0; k < nT; k++) {
      const t = tgt[k], s = nnf[k];
      const tx = t % w, ty = (t / w) | 0, sx = s % w, sy = (s / w) | 0;
      const wt = Math.exp(-dist[k] / (2 * md));
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        const p = (ty + j) * w + tx + i;
        if (!hole[p]) continue;
        const q = ((sy + j) * w + sx + i) * 3;
        acc[p * 4] += img[q] * wt; acc[p * 4 + 1] += img[q + 1] * wt; acc[p * 4 + 2] += img[q + 2] * wt; acc[p * 4 + 3] += wt;
      }
    }
    for (let p = 0; p < w * h; p++) {
      if (!hole[p] || acc[p * 4 + 3] <= 0) continue;
      const a = acc[p * 4 + 3];
      img[p * 3] = acc[p * 4] / a; img[p * 3 + 1] = acc[p * 4 + 1] / a; img[p * 3 + 2] = acc[p * 4 + 2] / a;
    }
    // patch distances refer to the old estimate; refresh them
    for (let k = 0; k < nT; k++) dist[k] = pd(tgt[k], nnf[k], Infinity);
    report((em + 1) / emIters);
  }
  return { nnf, tgt, w, h };
}

function complete(w, h, rgba, mask, onP) {
  const n = w * h;
  const img = new Float32Array(n * 3);
  const hole0 = dilate(mask, w, h, 2);
  for (let i = 0; i < n; i++) { img[i * 3] = rgba[i * 4]; img[i * 3 + 1] = rgba[i * 4 + 1]; img[i * 3 + 2] = rgba[i * 4 + 2]; }
  const levels = [{ w, h, img, hole: hole0 }];
  while (levels.length < 7) {
    const L = levels[levels.length - 1];
    if (Math.max(L.w, L.h) <= 64 || Math.min(L.w, L.h) <= 16) break;
    levels.push(down(L));
  }
  const top = levels[levels.length - 1];
  diffuseFill(top);
  const rand = rnd(0x9e3779b9);
  let prev = null;
  const nL = levels.length;
  for (let li = nL - 1; li >= 0; li--) {
    const L = levels[li];
    if (li < nL - 1) {
      // upsample previous result into this level's hole pixels; map the NNF ×2
      const P = levels[li + 1];
      for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
        const i = y * L.w + x;
        if (!L.hole[i]) continue;
        const px = Math.min(P.w - 1, x >> 1), py = Math.min(P.h - 1, y >> 1), q = (py * P.w + px) * 3;
        L.img[i * 3] = P.img[q]; L.img[i * 3 + 1] = P.img[q + 1]; L.img[i * 3 + 2] = P.img[q + 2];
      }
    }
    const coarse = prev;
    const init = coarse ? (t) => {
      const x = t % L.w, y = (t / L.w) | 0;
      const cx = Math.min(coarse.w - 1, x >> 1), cy = Math.min(coarse.h - 1, y >> 1);
      const ci = coarse.map[cy * coarse.w + cx];
      if (ci < 0) return -1;
      const s = coarse.nnf[ci], sx = (s % coarse.w) * 2 + (x & 1), sy = ((s / coarse.w) | 0) * 2 + (y & 1);
      if (sx >= L.w || sy >= L.h) return -1;
      return sy * L.w + sx;
    } : null;
    const fine = li === 0;
    const res = solveLevel(L, init, fine ? 2 : 3, fine ? 2 : li === nL - 1 ? 6 : 3, rand, (p) => {
      onP(((nL - 1 - li) + p) / nL);
    });
    if (res) {
      const map = new Int32Array(L.w * L.h).fill(-1);
      for (let k = 0; k < res.tgt.length; k++) map[res.tgt[k]] = k;
      prev = { w: L.w, h: L.h, nnf: res.nnf, map };
    } else prev = null;
    if (li + 1 < nL) levels[li + 1] = null; // free the coarser level
  }
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    out[i * 4] = img[i * 3]; out[i * 4 + 1] = img[i * 3 + 1]; out[i * 4 + 2] = img[i * 3 + 2]; out[i * 4 + 3] = 255;
  }
  return out;
}

self.onmessage = (e) => {
  const m = e.data;
  if (!m || m.type !== 'inpaint') return;
  try {
    let last = 0;
    const rgba = complete(m.w, m.h, m.rgba, m.mask, (p) => {
      const now = Date.now();
      if (now - last > 120) { last = now; self.postMessage({ id: m.id, type: 'progress', p }); }
    });
    self.postMessage({ id: m.id, type: 'done', rgba }, [rgba.buffer]);
  } catch (err) {
    self.postMessage({ id: m.id, type: 'error', error: String((err && err.message) || err) });
  }
};

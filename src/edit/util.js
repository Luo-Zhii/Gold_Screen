// Shared helpers: canvases, abort/yield, colour, filters, rasterising.

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function makeCanvas(w, h, preferDom = true) {
  if (preferDom && typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Release backing store (iOS counts canvas memory until width/height = 0).
export function freeCanvas(c) {
  if (!c) return;
  try { c.width = 0; c.height = 0; } catch (_) { /* ignore */ }
}

export function ctx2d(c, readback) {
  return c.getContext('2d', readback ? { willReadFrequently: true } : { alpha: false });
}

export function abortError() {
  try { return new DOMException('Aborted', 'AbortError'); } catch (_) {
    const e = new Error('Aborted'); e.name = 'AbortError'; return e;
  }
}
export function throwIfAborted(signal) {
  if (signal && signal.aborted) throw abortError();
}
export function yieldNow() {
  return new Promise((r) => {
    if (typeof MessageChannel !== 'undefined') {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => { ch.port1.close(); r(); };
      ch.port2.postMessage(0);
    } else setTimeout(r, 0);
  });
}

export function fitSize(w, h, maxSide, maxArea = 16777216) {
  let s = 1;
  if (maxSide && Math.max(w, h) > maxSide) s = maxSide / Math.max(w, h);
  if (w * h * s * s > maxArea) s = Math.sqrt(maxArea / (w * h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)), s };
}

// Downscale with progressive halving (Safari's drawImage aliases on big ratios).
export function scaleToCanvas(src, sx, sy, sw, sh, dw, dh, readback = false) {
  let cur = src, cx = sx, cy = sy, cw = sw, chh = sh, tmp = null;
  while (cw / dw > 2.2 || chh / dh > 2.2) {
    const nw = Math.max(dw, Math.round(cw / 2)), nh = Math.max(dh, Math.round(chh / 2));
    const c = makeCanvas(nw, nh);
    const g = ctx2d(c, false);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(cur, cx, cy, cw, chh, 0, 0, nw, nh);
    if (tmp) freeCanvas(tmp);
    tmp = c; cur = c; cx = 0; cy = 0; cw = nw; chh = nh;
  }
  const out = makeCanvas(dw, dh);
  const g = ctx2d(out, readback);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(cur, cx, cy, cw, chh, 0, 0, dw, dh);
  if (tmp) freeCanvas(tmp);
  return out;
}

export function readRGBA(src, sx, sy, sw, sh, dw, dh) {
  const c = scaleToCanvas(src, sx, sy, sw, sh, dw, dh, true);
  const d = ctx2d(c, true).getImageData(0, 0, dw, dh).data;
  freeCanvas(c);
  return d;
}

// ---- colour ----
export const S2L = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  S2L[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
export function s2l(v) {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
const L2S_N = 4096;
const L2S = new Float32Array(L2S_N + 1);
for (let i = 0; i <= L2S_N; i++) {
  const v = i / L2S_N;
  L2S[i] = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}
// Extended sRGB encode (works above 1).
export function l2s(v) {
  if (v <= 0) return 0;
  if (v < 1) {
    const f = v * L2S_N, i = f | 0, t = f - i;
    return L2S[i] + (L2S[i + 1] - L2S[i]) * t;
  }
  return 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}
export const lumaOf = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// ---- filters on Float32 planes ----
// Box blur (separable running sum, clamp-to-edge). Returns new array.
export function boxBlur(src, w, h, r, out) {
  out = out || new Float32Array(w * h);
  if (r < 1) { out.set(src); return out; }
  const tmp = new Float32Array(w * h);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = src[o] * (r + 1);
    for (let i = 1; i <= r; i++) s += src[o + Math.min(i, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = s / n;
      s += src[o + Math.min(x + r + 1, w - 1)] - src[o + Math.max(x - r, 0)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = tmp[x] * (r + 1);
    for (let i = 1; i <= r; i++) s += tmp[Math.min(i, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / n;
      s += tmp[Math.min(y + r + 1, h - 1) * w + x] - tmp[Math.max(y - r, 0) * w + x];
    }
  }
  return out;
}

// Normalised (masked) blur: sum(v*m)/sum(m).
export function maskedBlur(v, m, w, h, r) {
  const vm = new Float32Array(w * h);
  for (let i = 0; i < vm.length; i++) vm[i] = v[i] * m[i];
  const a = boxBlur(boxBlur(vm, w, h, r), w, h, r);
  const b = boxBlur(boxBlur(m, w, h, r), w, h, r);
  for (let i = 0; i < a.length; i++) a[i] = b[i] > 1e-4 ? a[i] / b[i] : v[i];
  return a;
}

export function minFilter(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) {
      let m = Infinity;
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      for (let i = x0; i <= x1; i++) if (src[o + i] < m) m = src[o + i];
      tmp[o + x] = m;
    }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let m = Infinity;
      const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
      for (let i = y0; i <= y1; i++) { const v = tmp[i * w + x]; if (v < m) m = v; }
      out[y * w + x] = m;
    }
  }
  return out;
}

// Guided filter (He et al.) returning mean coefficients so q = A*I + B can be
// evaluated at any resolution with a full-res guide (fast guided filter).
export function guidedCoefs(I, p, w, h, r, eps) {
  const n = w * h;
  const II = new Float32Array(n), Ip = new Float32Array(n);
  for (let i = 0; i < n; i++) { II[i] = I[i] * I[i]; Ip[i] = I[i] * p[i]; }
  const mI = boxBlur(I, w, h, r), mp = boxBlur(p, w, h, r);
  const mII = boxBlur(II, w, h, r), mIp = boxBlur(Ip, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = mII[i] - mI[i] * mI[i];
    const c = mIp[i] - mI[i] * mp[i];
    a[i] = c / (v + eps);
    b[i] = mp[i] - a[i] * mI[i];
  }
  return { A: boxBlur(a, w, h, r), B: boxBlur(b, w, h, r) };
}

// Bilinear sample (GL texel-centre convention, clamp to edge) of channel ch.
export function sampleBilinear(arr, w, h, nc, ch, u, v) {
  let x = u * w - 0.5, y = v * h - 0.5;
  if (x < 0) x = 0; else if (x > w - 1) x = w - 1;
  if (y < 0) y = 0; else if (y > h - 1) y = h - 1;
  const x0 = x | 0, y0 = y | 0;
  const x1 = x0 + 1 < w ? x0 + 1 : x0, y1 = y0 + 1 < h ? y0 + 1 : y0;
  const fx = x - x0, fy = y - y0;
  const a = arr[(y0 * w + x0) * nc + ch], b = arr[(y0 * w + x1) * nc + ch];
  const c = arr[(y1 * w + x0) * nc + ch], d = arr[(y1 * w + x1) * nc + ch];
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

// Histogram percentiles of values in [lo, hi].
export function percentiles(vals, ps, lo = 0, hi = 1, bins = 2048, weights = null) {
  const hist = new Float64Array(bins);
  let tot = 0;
  const sc = bins / (hi - lo);
  for (let i = 0; i < vals.length; i++) {
    const wt = weights ? weights[i] : 1;
    if (wt <= 0) continue;
    let k = ((vals[i] - lo) * sc) | 0;
    if (k < 0) k = 0; else if (k >= bins) k = bins - 1;
    hist[k] += wt; tot += wt;
  }
  const out = [];
  for (const p of ps) {
    if (tot <= 0) { out.push(lo); continue; }
    const target = p * tot;
    let acc = 0, k = 0;
    for (; k < bins; k++) { acc += hist[k]; if (acc >= target) break; }
    out.push(lo + (Math.min(k, bins - 1) + 0.5) / sc);
  }
  return out;
}

export function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  upper.pop(); lower.pop();
  return lower.concat(upper);
}

// Rasterise shapes into a Float32 coverage plane via a 2D canvas.
// shapes: [{ poly:[[x,y]...] } | { ellipse:[cx,cy,rx,ry,rot] }], coords in pixels. dilate in px.
export function rasterize(w, h, shapes, dilate = 0) {
  const out = new Float32Array(w * h);
  if (!shapes.length) return out;
  const c = makeCanvas(w, h, false);
  const g = ctx2d(c, true);
  g.fillStyle = '#fff'; g.strokeStyle = '#fff';
  g.lineJoin = 'round'; g.lineCap = 'round';
  for (const s of shapes) {
    g.beginPath();
    if (s.poly) {
      if (s.poly.length < 3) continue;
      g.moveTo(s.poly[0][0], s.poly[0][1]);
      for (let i = 1; i < s.poly.length; i++) g.lineTo(s.poly[i][0], s.poly[i][1]);
      g.closePath();
    } else if (s.ellipse) {
      const [cx, cy, rx, ry, rot] = s.ellipse;
      g.ellipse(cx, cy, Math.max(0.5, rx), Math.max(0.5, ry), rot || 0, 0, Math.PI * 2);
    }
    g.fill();
    const d = s.dilate != null ? s.dilate : dilate;
    if (d > 0) { g.lineWidth = 2 * d; g.stroke(); }
  }
  const d = g.getImageData(0, 0, w, h).data;
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] / 255;
  freeCanvas(c);
  return out;
}

export function resizePlane(src, sw, sh, dw, dh) {
  const out = new Float32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const v = (y + 0.5) / dh;
    for (let x = 0; x < dw; x++) out[y * dw + x] = sampleBilinear(src, sw, sh, 1, 0, (x + 0.5) / dw, v);
  }
  return out;
}

export function median3(a, b, c) { return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c)); }

// Object removal: PatchMatch completion in a classic worker (inpaint-worker.js), on a crop around
// the mask capped at maxSide, composited back into the full-res image with a feathered edge.
import { clamp, fitSize, makeCanvas, freeCanvas, ctx2d, readRGBA, boxBlur, abortError, throwIfAborted } from './util.js';

let worker = null, seq = 0;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./inpaint-worker.js', import.meta.url)); // classic worker
  worker.onmessage = (e) => {
    const m = e.data, p = pending.get(m.id);
    if (!p) return;
    if (m.type === 'progress') { p.onProgress && p.onProgress(m.p); return; }
    pending.delete(m.id);
    if (m.type === 'done') p.res(m.rgba); else p.rej(new Error(m.error || 'inpaint failed'));
  };
  worker.onerror = (e) => {
    for (const p of pending.values()) p.rej(new Error(e.message || 'inpaint worker error'));
    pending.clear();
    worker = null;
  };
  return worker;
}

function killWorker() {
  if (!worker) return;
  worker.terminate(); worker = null;
  for (const p of pending.values()) p.rej(abortError());
  pending.clear();
}

/**
 * Normalise a mask to { data: Uint8Array (0/255), width, height }.
 * mask: Uint8Array (canvas size, or with .width/.height props), { data, width, height }, or a canvas (alpha or red > 127 = remove).
 */
function readMask(mask, W, H) {
  if (!mask) throw new TypeError('inpaint: mask required');
  if (mask.getContext || (typeof ImageBitmap !== 'undefined' && mask instanceof ImageBitmap)) {
    const w = mask.width, h = mask.height;
    const d = readRGBA(mask, 0, 0, w, h, w, h);
    const out = new Uint8Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = (d[i * 4 + 3] < 255 ? d[i * 4 + 3] : d[i * 4]) > 127 ? 255 : 0; // painted alpha, or white on black
    return { data: out, width: w, height: h };
  }
  const data = mask.data && mask.width ? mask.data : mask;
  const width = mask.width || W, height = mask.height || H;
  if (data.length !== width * height) throw new TypeError('inpaint: mask size mismatch');
  return { data, width, height };
}

function maskBox(M) {
  let x0 = M.width, y0 = M.height, x1 = -1, y1 = -1;
  for (let y = 0; y < M.height; y++) for (let x = 0; x < M.width; x++) {
    if (M.data[y * M.width + x] < 128) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x: x0 / M.width, y: y0 / M.height, w: (x1 + 1 - x0) / M.width, h: (y1 + 1 - y0) / M.height };
}

// Nearest-neighbour resample of the (normalised-rect) part of a mask to w×h, as 0..1.
function sampleMask(M, rect, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const my = Math.min(M.height - 1, Math.floor((rect.y + ((y + 0.5) / h) * rect.h) * M.height));
    for (let x = 0; x < w; x++) {
      const mx = Math.min(M.width - 1, Math.floor((rect.x + ((x + 0.5) / w) * rect.w) * M.width));
      out[y * w + x] = M.data[my * M.width + mx] > 127 ? 1 : 0;
    }
  }
  return out;
}

/**
 * Remove the masked region. Returns a new canvas at the source size.
 * @param {HTMLCanvasElement|ImageBitmap|OffscreenCanvas} canvas
 * @param mask 255 = remove (see readMask)
 * @param {{maxSide?:number, signal?:AbortSignal, onProgress?:(p:number)=>void}} opts
 */
export async function inpaint(canvas, mask, { maxSide = 1600, signal, onProgress } = {}) {
  throwIfAborted(signal);
  const W = canvas.width, H = canvas.height;
  const M = readMask(mask, W, H);
  const box = maskBox(M);
  const out = makeCanvas(W, H);
  const og = ctx2d(out, false);
  og.drawImage(canvas, 0, 0);
  if (!box) return out;
  // crop: hole box grown by its size (context for patches), clipped to the image
  const gx = Math.max(box.w * 1.2, 0.08), gy = Math.max(box.h * 1.2, 0.08);
  const cx0 = clamp(box.x - gx, 0, 1), cy0 = clamp(box.y - gy, 0, 1);
  const cx1 = clamp(box.x + box.w + gx, 0, 1), cy1 = clamp(box.y + box.h + gy, 0, 1);
  const rect = { x: cx0, y: cy0, w: cx1 - cx0, h: cy1 - cy0 };
  const px = { x: Math.floor(rect.x * W), y: Math.floor(rect.y * H) };
  px.w = Math.min(W - px.x, Math.ceil(rect.w * W)); px.h = Math.min(H - px.y, Math.ceil(rect.h * H));
  const { w, h } = fitSize(px.w, px.h, maxSide);
  const rgba = readRGBA(canvas, px.x, px.y, px.w, px.h, w, h);
  const hole = sampleMask(M, { x: px.x / W, y: px.y / H, w: px.w / W, h: px.h / H }, w, h);
  const m8 = new Uint8Array(w * h);
  for (let i = 0; i < m8.length; i++) m8[i] = hole[i] > 0.5 ? 1 : 0;

  const id = ++seq;
  const wk = getWorker();
  const filled = await new Promise((res, rej) => {
    const onAbort = () => { killWorker(); rej(abortError()); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    pending.set(id, {
      onProgress,
      res: (v) => { if (signal) signal.removeEventListener('abort', onAbort); res(v); },
      rej: (e) => { if (signal) signal.removeEventListener('abort', onAbort); rej(e); },
    });
    wk.postMessage({ type: 'inpaint', id, w, h, rgba, mask: m8 }, [rgba.buffer, m8.buffer]);
  });
  throwIfAborted(signal);

  // feathered alpha: hole (+2 px, matching the worker's dilation) fully replaced, soft 3 px edge
  const fr = Math.max(1, Math.round(Math.max(w, h) / 400));
  const grown = boxBlur(hole, w, h, 2 + fr);
  const alpha = boxBlur(grown.map((v) => (v > 0.02 ? 1 : 0)), w, h, fr);
  for (let i = 0; i < w * h; i++) filled[i * 4 + 3] = Math.round(clamp(Math.max(alpha[i], hole[i]), 0, 1) * 255);
  const fc = makeCanvas(w, h);
  const fg = ctx2d(fc, true);
  fg.putImageData(new ImageData(filled, w, h), 0, 0);
  og.imageSmoothingEnabled = true; og.imageSmoothingQuality = 'high';
  og.drawImage(fc, 0, 0, w, h, px.x, px.y, px.w, px.h);
  freeCanvas(fc);
  if (onProgress) onProgress(1);
  return out;
}

const PERSON_CATS = (c) => c >= 1 && c <= 5;

/**
 * Mask (Uint8Array at seg size, 255 = passer-by, with .width/.height set) of person regions that are not
 * the main subject. Main = component overlapping subjectMask most, else the one holding the largest face,
 * else largest × most central. Returns null when there is nobody else.
 * subjectMask: { data (0..255 or 0..1), width, height } in any size, optional.
 */
export function suggestPassersby(seg, faces = [], subjectMask = null) {
  if (!seg || !seg.categories || !(seg.width > 0)) return null;
  const w = seg.width, h = seg.height, n = w * h, cat = seg.categories;
  const lab = new Int32Array(n).fill(-1);
  const comps = [];
  const stack = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if (lab[i] >= 0 || !PERSON_CATS(cat[i])) continue;
    const id = comps.length;
    let sp = 0, area = 0, sx = 0, sy = 0;
    stack[sp++] = i; lab[i] = id;
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p / w) | 0;
      area++; sx += x; sy += y;
      if (x > 0 && lab[p - 1] < 0 && PERSON_CATS(cat[p - 1])) { lab[p - 1] = id; stack[sp++] = p - 1; }
      if (x < w - 1 && lab[p + 1] < 0 && PERSON_CATS(cat[p + 1])) { lab[p + 1] = id; stack[sp++] = p + 1; }
      if (y > 0 && lab[p - w] < 0 && PERSON_CATS(cat[p - w])) { lab[p - w] = id; stack[sp++] = p - w; }
      if (y < h - 1 && lab[p + w] < 0 && PERSON_CATS(cat[p + w])) { lab[p + w] = id; stack[sp++] = p + w; }
    }
    comps.push({ id, area, cx: sx / area / w, cy: sy / area / h, score: 0 });
  }
  const minArea = n * 0.002;
  const real = comps.filter((c) => c.area >= minArea);
  if (real.length < 2) return null;
  let main = null;
  if (subjectMask && subjectMask.data) {
    const sw = subjectMask.width, sh = subjectMask.height, sd = subjectMask.data;
    const one = sd instanceof Float32Array ? 0.5 : 127;
    const hits = new Float64Array(comps.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const l = lab[y * w + x];
      if (l < 0) continue;
      const mx = Math.min(sw - 1, Math.floor(((x + 0.5) / w) * sw)), my = Math.min(sh - 1, Math.floor(((y + 0.5) / h) * sh));
      if (sd[my * sw + mx] > one) hits[l]++;
    }
    let best = 0;
    for (const c of real) { const f = hits[c.id] / c.area; if (f > best) { best = f; main = c; } }
    if (best < 0.3) main = null;
  }
  if (!main && faces && faces.length) {
    const f = faces.filter((q) => q && q.box).sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0];
    if (f) {
      const counts = new Map();
      const b = f.box;
      for (let y = Math.floor(b.y * h); y < Math.ceil((b.y + b.h) * h); y++) for (let x = Math.floor(b.x * w); x < Math.ceil((b.x + b.w) * w); x++) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const l = lab[y * w + x];
        if (l >= 0) counts.set(l, (counts.get(l) || 0) + 1);
      }
      let bc = 0;
      for (const [l, c] of counts) if (c > bc && comps[l].area >= minArea) { bc = c; main = comps[l]; }
    }
  }
  if (!main) {
    for (const c of real) c.score = c.area * (1.2 - Math.min(1, Math.hypot(c.cx - 0.5, c.cy - 0.5) * 1.6));
    main = real.reduce((a, b) => (b.score > a.score ? b : a));
  }
  const keep = new Set(real.filter((c) => c !== main).map((c) => c.id));
  if (!keep.size) return null;
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) if (lab[i] >= 0 && keep.has(lab[i])) raw[i] = 1;
  // grow 2 px (seg edges are coarse; also catches part of the shadow) but never into the main subject
  const grown = boxBlur(raw, w, h, 2);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = grown[i] > 0.05 && lab[i] !== main.id ? 255 : 0;
  out.width = w; out.height = h;
  return out;
}

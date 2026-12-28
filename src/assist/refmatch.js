// "Nhờ chụp hộ": chủ máy ngắm sẵn khung, người lạ chụp lại cho khớp.
// So khung đang ngắm với khung mẫu: tịnh tiến bằng tương quan pha (FFT 64×64),
// tỉ lệ + góc xoay bằng dò thô (warp khung sống rồi tương quan lại), độ tin cậy = NCC sau căn.
import { makeCanvas, ctx2d, srcSize } from '../util.js';

const N = 64;          // lưới tương quan pha
const LVL0 = 128;      // cạnh dài tháp mức 0
const LVL1 = 64;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---------------------------------------------------------------- FFT radix-2
function fft1(re, im, off, stride, n, inv) {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const a = off + i * stride, b = off + j * stride;
      let t = re[a]; re[a] = re[b]; re[b] = t;
      t = im[a]; im[a] = im[b]; im[b] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inv ? 2 : -2) * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = off + (i + k) * stride, b = off + (i + k + len / 2) * stride;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
  if (inv) for (let i = 0; i < n; i++) { re[off + i * stride] /= n; im[off + i * stride] /= n; }
}
function fft2(re, im, inv) {
  for (let y = 0; y < N; y++) fft1(re, im, y * N, 1, N, inv);
  for (let x = 0; x < N; x++) fft1(re, im, x, N, N, inv);
}

const HANN = (() => {
  const w = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    w[y * N + x] = (0.5 - 0.5 * Math.cos((2 * Math.PI * (x + 0.5)) / N)) * (0.5 - 0.5 * Math.cos((2 * Math.PI * (y + 0.5)) / N));
  }
  return w;
})();

// ---------------------------------------------------------------- lấy mẫu
function bilinear(L, w, h, x, y) {
  // x, y theo px (tâm điểm ảnh ở +0.5)
  const fx = clamp(x - 0.5, 0, w - 1), fy = clamp(y - 0.5, 0, h - 1);
  const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const ax = fx - x0, ay = fy - y0;
  const a = L[y0 * w + x0], b = L[y0 * w + x1], c = L[y1 * w + x0], d = L[y1 * w + x1];
  return (a * (1 - ax) + b * ax) * (1 - ay) + (c * (1 - ax) + d * ax) * ay;
}

/**
 * Lưới N×N lấy từ ảnh (L, w, h) theo phép đồng dạng quanh tâm: điểm q (chuẩn hoá, trong khung mẫu) ↦
 * p = c + k·R(φ)·(q − c) trong ảnh nguồn, quay trong hệ px đẳng hướng (A = tỉ lệ khung). Ngoài ảnh → NaN.
 */
function sampleGrid(L, w, h, A, k, phi) {
  const out = new Float32Array(N * N);
  const cs = Math.cos(phi) * k, sn = Math.sin(phi) * k;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const qx = ((i + 0.5) / N - 0.5) * A, qy = (j + 0.5) / N - 0.5;
    const px = (cs * qx - sn * qy) / A + 0.5, py = sn * qx + cs * qy + 0.5;
    out[j * N + i] = px < 0 || px > 1 || py < 0 || py > 1 ? NaN : bilinear(L, w, h, px * w, py * h);
  }
  return out;
}

/** Chuẩn hoá (trừ trung bình, chia độ lệch), lấp NaN bằng 0, nhân cửa sổ Hann. Trả {re, im, valid, z}. */
function prep(g) {
  let s = 0, s2 = 0, n = 0;
  for (let i = 0; i < g.length; i++) { const v = g[i]; if (v === v) { s += v; s2 += v * v; n++; } }
  const m = n ? s / n : 0, sd = n ? Math.sqrt(Math.max(1e-8, s2 / n - m * m)) : 1;
  const z = new Float32Array(N * N), re = new Float64Array(N * N), im = new Float64Array(N * N);
  for (let i = 0; i < g.length; i++) {
    const v = g[i] === g[i] ? (g[i] - m) / sd : 0;
    z[i] = v; re[i] = v * HANN[i];
  }
  return { re, im, valid: n / g.length, z, sd };
}

/** Tương quan pha: trả {u, v (ô lưới, W ≈ ref dịch +u), peak 0..1}. */
function phaseCorr(R, W) {
  const re = new Float64Array(N * N), im = new Float64Array(N * N);
  for (let i = 0; i < N * N; i++) {
    // conj(Fr) · Fw
    const a = R.re[i], b = -R.im[i], c = W.re[i], d = W.im[i];
    const xr = a * c - b * d, xi = a * d + b * c;
    const mag = Math.hypot(xr, xi) || 1e-12;
    re[i] = xr / mag; im[i] = xi / mag;
  }
  fft2(re, im, true);
  let bi = 0, bv = -Infinity;
  for (let i = 0; i < N * N; i++) if (re[i] > bv) { bv = re[i]; bi = i; }
  let px = bi % N, py = (bi / N) | 0;
  const at = (x, y) => re[((y + N) % N) * N + ((x + N) % N)];
  // nội suy parabol
  const sub = (m, c0, p) => { const d = m - 2 * c0 + p; return Math.abs(d) > 1e-12 ? 0.5 * (m - p) / d : 0; };
  let u = px + clamp(sub(at(px - 1, py), bv, at(px + 1, py)), -0.5, 0.5);
  let v = py + clamp(sub(at(px, py - 1), bv, at(px, py + 1)), -0.5, 0.5);
  if (u > N / 2) u -= N;
  if (v > N / 2) v -= N;
  return { u, v, peak: bv };
}

function ncc(a, b, du, dv) {
  // a(q) so với b(q + d) (ô lưới, làm tròn)
  const iu = Math.round(du), iv = Math.round(dv);
  let s = 0, sa = 0, sb = 0, n = 0;
  for (let y = 4; y < N - 4; y++) for (let x = 4; x < N - 4; x++) {
    const X = x + iu, Y = y + iv;
    if (X < 0 || Y < 0 || X >= N || Y >= N) continue;
    const p = a[y * N + x], q = b[Y * N + X];
    if (q === 0 && p === 0) continue;
    s += p * q; sa += p * p; sb += q * q; n++;
  }
  return n > N * 4 && sa > 0 && sb > 0 ? s / Math.sqrt(sa * sb) : 0;
}

// ---------------------------------------------------------------- tham chiếu
function grayOf(src, rect, maxSide) {
  const { w, h } = srcSize(src);
  const r = rect || { x: 0, y: 0, w: 1, h: 1 };
  const sw = w * r.w, sh = h * r.h;
  const s = maxSide / Math.max(sw, sh);
  const W = Math.max(8, Math.round(sw * s)), H = Math.max(8, Math.round(sh * s));
  const c = makeCanvas(W, H), g = ctx2d(c, true);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(src, r.x * w, r.y * h, sw, sh, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  const L = new Float32Array(W * H);
  for (let i = 0, j = 0; i < L.length; i++, j += 4) L[i] = (0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2]) / 255;
  return { L, w: W, h: H, canvas: c };
}
function half(L, w, h) {
  const W = Math.max(4, w >> 1), H = Math.max(4, h >> 1), o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = Math.min(w - 1, 2 * x), b = Math.min(w - 1, 2 * x + 1), c = Math.min(h - 1, 2 * y), d = Math.min(h - 1, 2 * y + 1);
    o[y * W + x] = (L[c * w + a] + L[c * w + b] + L[d * w + a] + L[d * w + b]) / 4;
  }
  return { L: o, w: W, h: H };
}

/**
 * Tạo khung mẫu từ canvas/video (rect chuẩn hoá = vùng đang thấy). Toàn typed array → serialisable (structuredClone/IndexedDB).
 * @returns {{v:1, aspect, l0:{L,w,h}, l1:{L,w,h}, grid:{re,im} (FFT mẫu), z (lưới chuẩn hoá), ghost:{w,h,data:Uint8ClampedArray}, created}}
 */
export function makeReference(src, rect = null) {
  const g0 = grayOf(src, rect, LVL0);
  const l1 = half(g0.L, g0.w, g0.h);
  const A = g0.w / g0.h;
  const P = prep(sampleGrid(g0.L, g0.w, g0.h, A, 1, 0));
  fft2(P.re, P.im, false);
  // bóng mờ: thu nhỏ 32 px rồi phóng lại → nhoè mềm
  const { w, h } = srcSize(src);
  const r = rect || { x: 0, y: 0, w: 1, h: 1 };
  const gw = A >= 1 ? 240 : Math.round(240 * A), gh = A >= 1 ? Math.round(240 / A) : 240;
  const tiny = makeCanvas(Math.max(4, Math.round(gw / 8)), Math.max(4, Math.round(gh / 8)));
  ctx2d(tiny).drawImage(src, r.x * w, r.y * h, w * r.w, h * r.h, 0, 0, tiny.width, tiny.height);
  const gc = makeCanvas(gw, gh), gg = ctx2d(gc, true);
  gg.imageSmoothingEnabled = true; gg.imageSmoothingQuality = 'high';
  gg.drawImage(tiny, 0, 0, gw, gh);
  const ghost = { w: gw, h: gh, data: gg.getImageData(0, 0, gw, gh).data };
  tiny.width = tiny.height = 0; gc.width = gc.height = 0; g0.canvas.width = g0.canvas.height = 0;
  return {
    v: 1, aspect: A,
    l0: { L: g0.L, w: g0.w, h: g0.h }, l1,
    grid: { re: new Float32Array(P.re), im: new Float32Array(P.im) }, z: P.z,
    ghost, created: Date.now(),
  };
}

const ghostCache = new WeakMap();
/** Canvas bóng mờ để phủ lên khung ngắm (vẽ với globalAlpha ~0.35). */
export function ghostCanvas(ref) {
  if (ghostCache.has(ref)) return ghostCache.get(ref);
  const c = makeCanvas(ref.ghost.w, ref.ghost.h);
  ctx2d(c).putImageData(new ImageData(new Uint8ClampedArray(ref.ghost.data), ref.ghost.w, ref.ghost.h), 0, 0);
  ghostCache.set(ref, c);
  return c;
}

// ---------------------------------------------------------------- so khớp
/**
 * @param ref makeReference()
 * @param live {luma: Float32Array 0..1 (frame.js grab) | Uint8Array, w, h} — khung đang thấy, cùng tỉ lệ với mẫu
 * @returns {dx, dy, scale, rot, score, aligned}
 *   dx, dy: chuẩn hoá theo khung — hướng cần dời MÁY (+dx = lia phải, +dy = chúc xuống)
 *   scale: >1 = cần tiến lại gần (hoặc zoom vào) theo tỉ lệ đó; rot: độ cần xoay máy (+ = theo chiều kim đồng hồ)
 *   score: 0..1 độ tin cậy; aligned: đã khớp đủ để chụp
 */
export function matchReference(ref, live) {
  const none = { dx: 0, dy: 0, scale: 1, rot: 0, score: 0, aligned: false };
  if (!ref || !live || !live.luma || !live.w || !live.h) return none;
  const k8 = live.luma instanceof Uint8Array || live.luma instanceof Uint8ClampedArray;
  const L = k8 ? Float32Array.from(live.luma, (v) => v / 255) : live.luma;
  const A = ref.aspect;
  const R = { re: Float64Array.from(ref.grid.re), im: Float64Array.from(ref.grid.im) };
  const tryKP = (k, phi) => {
    const W = prep(sampleGrid(L, live.w, live.h, A, k, phi));
    if (W.valid < 0.55 || W.sd < 0.01) return null;
    const z = W.z;
    fft2(W.re, W.im, false);
    const pc = phaseCorr(R, W);
    return { k, phi, pc, z, valid: W.valid };
  };
  const better = (a, b) => (!b || (a && a.pc.peak > b.pc.peak) ? a || b : b);
  let best = null;
  for (const k of [0.72, 0.8, 0.88, 0.95, 1, 1.05, 1.13, 1.25, 1.39]) best = better(tryKP(k, 0), best);
  if (!best) return none;
  for (const deg of [-12, -8, -4, -2, 2, 4, 8, 12]) best = better(tryKP(best.k, (deg * Math.PI) / 180), best);
  for (const f of [0.97, 1.03]) best = better(tryKP(best.k * f, best.phi), best);

  const { k, phi, pc } = best;
  // u (lưới) → chuẩn hoá → px đẳng hướng → t = k·R·u (dịch nội dung trong khung sống)
  const ux = (pc.u / N) * A, uy = pc.v / N;
  const tx = (k * (Math.cos(phi) * ux - Math.sin(phi) * uy)) / A, ty = k * (Math.sin(phi) * ux + Math.cos(phi) * uy);
  const corr = ncc(ref.z, best.z, pc.u, pc.v);
  const score = clamp(0.55 * clamp((corr - 0.15) / 0.6, 0, 1) + 0.45 * clamp((pc.peak - 0.04) / 0.25, 0, 1), 0, 1) * clamp(best.valid / 0.8, 0, 1);
  const out = {
    dx: -tx, dy: -ty,
    scale: 1 / k,
    rot: (phi * 180) / Math.PI,
    score,
  };
  out.aligned = score > 0.55 && Math.abs(out.dx) < 0.03 && Math.abs(out.dy) < 0.03 && Math.abs(out.scale - 1) < 0.05 && Math.abs(out.rot) < 2.5;
  return out;
}

/** Một lời nhắc từ kết quả so khớp (key trong assist/strings.js). */
export function refTip(m) {
  if (!m || m.score < 0.25) return { key: 'ar.lost' };
  if (m.aligned) return { key: 'ar.hold' };
  const cand = [
    [Math.abs(m.dx) / 0.03, m.dx > 0 ? 'ar.pan_right' : 'ar.pan_left'],
    [Math.abs(m.dy) / 0.03, m.dy > 0 ? 'ar.tilt_down' : 'ar.tilt_up'],
    [Math.abs(Math.log(m.scale)) / 0.05, m.scale > 1 ? 'ar.closer' : 'ar.back'],
    [Math.abs(m.rot) / 2.5, m.rot > 0 ? 'ar.rotate_cw' : 'ar.rotate_ccw'],
  ].sort((a, b) => b[0] - a[0]);
  return { key: cand[0][1] };
}

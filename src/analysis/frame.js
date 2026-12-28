// Phân tích ảnh thuần JS trên khung nhỏ (≈128 px): sáng/tối, nét, rung, saliency, đường thẳng.
import { clamp, makeCanvas, ctx2d, srcSize } from '../util.js';

let grabCanvas = null, grabCtx = null;

/** Lấy khung thu nhỏ của vùng rect (chuẩn hoá). */
export function grab(src, rect, maxSide = 128) {
  const { w, h } = srcSize(src);
  const r = rect || { x: 0, y: 0, w: 1, h: 1 };
  const sw = w * r.w, sh = h * r.h;
  const s = maxSide / Math.max(sw, sh);
  const W = Math.max(8, Math.round(sw * s)), H = Math.max(8, Math.round(sh * s));
  if (!grabCanvas) { grabCanvas = makeCanvas(W, H); grabCtx = ctx2d(grabCanvas, false); }
  if (grabCanvas.width !== W || grabCanvas.height !== H) { grabCanvas.width = W; grabCanvas.height = H; }
  grabCtx.drawImage(src, r.x * w, r.y * h, sw, sh, 0, 0, W, H);
  const rgba = grabCtx.getImageData(0, 0, W, H).data;
  const luma = new Float32Array(W * H);
  for (let i = 0, j = 0; i < luma.length; i++, j += 4) luma[i] = (0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2]) / 255;
  return { w: W, h: H, rgba, luma };
}

/**
 * Như grab() nhưng thu nhỏ khung video bằng createImageBitmap (chạy nền/GPU) trước khi đọc điểm ảnh.
 * drawImage(video) thẳng vào canvas 2D rất chậm trên Android WebView (~200 ms/lần với khung 1440×1920,
 * làm đứng cả khung ngắm) — đo bằng profiler trên Galaxy A14 ngày 28/12.
 */
export async function grabAsync(src, rect, maxSide = 128) {
  const isVideo = typeof HTMLVideoElement !== 'undefined' && src instanceof HTMLVideoElement;
  if (!isVideo || typeof createImageBitmap !== 'function') return grab(src, rect, maxSide);
  const { w, h } = srcSize(src);
  if (!w || !h) return null;
  const r = rect || { x: 0, y: 0, w: 1, h: 1 };
  const sw = w * r.w, sh = h * r.h;
  const s = maxSide / Math.max(sw, sh);
  let bmp;
  try {
    bmp = await createImageBitmap(src, r.x * w, r.y * h, sw, sh, { resizeWidth: Math.max(8, Math.round(sw * s)), resizeHeight: Math.max(8, Math.round(sh * s)), resizeQuality: 'low' });
  } catch (_) { return grab(src, rect, maxSide); }
  try { return grab(bmp, null, maxSide); } finally { bmp.close && bmp.close(); }
}

/** Thống kê phơi sáng. faceBox (chuẩn hoá) tuỳ chọn để đo ngược sáng/mặt tối. */
export function exposure(fr, faceBox = null) {
  const { w, h, luma } = fr;
  const hist = new Uint32Array(64);
  let sum = 0, clip = 0, dark = 0;
  for (let i = 0; i < luma.length; i++) {
    const v = luma[i]; sum += v;
    hist[Math.min(63, (v * 64) | 0)]++;
    if (v > 0.97) clip++;
    if (v < 0.06) dark++;
  }
  const n = luma.length;
  const pct = (p) => { let acc = 0; for (let i = 0; i < 64; i++) { acc += hist[i]; if (acc >= p * n) return (i + 0.5) / 64; } return 1; };
  // vùng giữa (chủ thể thường ở đây) vs viền
  let cs = 0, cn = 0, bs = 0, bn = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const inC = x > w * 0.3 && x < w * 0.7 && y > h * 0.25 && y < h * 0.75;
    const v = luma[y * w + x];
    if (inC) { cs += v; cn++; } else { bs += v; bn++; }
  }
  let face = null;
  if (faceBox) {
    let fs = 0, fn = 0;
    const x0 = clamp(Math.floor((faceBox.x + faceBox.w * 0.2) * w), 0, w - 1), x1 = clamp(Math.ceil((faceBox.x + faceBox.w * 0.8) * w), 1, w);
    const y0 = clamp(Math.floor((faceBox.y + faceBox.h * 0.25) * h), 0, h - 1), y1 = clamp(Math.ceil((faceBox.y + faceBox.h * 0.85) * h), 1, h);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { fs += luma[y * w + x]; fn++; }
    face = fn ? fs / fn : null;
  }
  const mean = sum / n;
  const center = cs / Math.max(1, cn), border = bs / Math.max(1, bn);
  return {
    mean, p05: pct(0.05), p50: pct(0.5), p95: pct(0.95), clip: clip / n, dark: dark / n, center, border, face,
    // ngược sáng: viền rất sáng, chủ thể tối hơn nhiều
    backlit: (face != null ? (border > 0.6 && face < border - 0.28) : (border > 0.65 && center < border - 0.3 && clip / n > 0.04)),
    low: mean < 0.16 && pct(0.95) < 0.55,
    harsh: clip / n > 0.08 && dark / n > 0.12,
    faceDark: face != null && face < 0.28 && mean > 0.3,
  };
}

/** Độ nét: phương sai Laplacian (khung nhỏ). */
export function sharpness(luma, w, h, rect = null) {
  const x0 = rect ? Math.max(1, Math.floor(rect.x * w)) : 1, x1 = rect ? Math.min(w - 1, Math.ceil((rect.x + rect.w) * w)) : w - 1;
  const y0 = rect ? Math.max(1, Math.floor(rect.y * h)) : 1, y1 = rect ? Math.min(h - 1, Math.ceil((rect.y + rect.h) * h)) : h - 1;
  let s = 0, s2 = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = y * w + x;
    const l = luma[i - 1] + luma[i + 1] + luma[i - w] + luma[i + w] - 4 * luma[i];
    s += l; s2 += l * l; n++;
  }
  if (!n) return 0;
  const m = s / n;
  return (s2 / n - m * m) * 1e4;
}

/** Ước lượng nhiễu (MAD của high-pass ở vùng phẳng). */
export function noise(luma, w, h) {
  const vals = [];
  for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
    const i = y * w + x;
    const gx = luma[i + 1] - luma[i - 1], gy = luma[i + w] - luma[i - w];
    if (gx * gx + gy * gy > 0.004) continue;
    vals.push(Math.abs(4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - w] - luma[i + w]));
  }
  if (vals.length < 20) return 0;
  vals.sort((a, b) => a - b);
  return vals[vals.length >> 1] * 1.4826 / Math.sqrt(20);
}

/** Dịch chuyển toàn cục giữa hai khung luma (px khung nhỏ) bằng SAD tìm kiếm thô. */
export function globalShift(a, b, w, h, R = 6) {
  if (!a || !b || a.length !== b.length) return { dx: 0, dy: 0, err: 1 };
  let best = Infinity, bx = 0, by = 0;
  const step = 2;
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    let s = 0, n = 0;
    for (let y = R; y < h - R; y += step) {
      const yo = (y + dy) * w, yi = y * w;
      for (let x = R; x < w - R; x += step) { s += Math.abs(a[yi + x] - b[yo + x + dx]); n++; }
    }
    s /= n;
    if (s < best) { best = s; bx = dx; by = dy; }
  }
  return { dx: bx, dy: by, err: best };
}

// ---------------- Saliency: spectral residual (Hou & Zhang 2007) ----------------
const SN = 64;
function fft1(re, im, inv) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (2 * Math.PI / len) * (inv ? 1 : -1);
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
function fft2(re, im, inv) {
  const r = new Float64Array(SN), i = new Float64Array(SN);
  for (let y = 0; y < SN; y++) {
    for (let x = 0; x < SN; x++) { r[x] = re[y * SN + x]; i[x] = im[y * SN + x]; }
    fft1(r, i, inv);
    for (let x = 0; x < SN; x++) { re[y * SN + x] = r[x]; im[y * SN + x] = i[x]; }
  }
  for (let x = 0; x < SN; x++) {
    for (let y = 0; y < SN; y++) { r[y] = re[y * SN + x]; i[y] = im[y * SN + x]; }
    fft1(r, i, inv);
    for (let y = 0; y < SN; y++) { re[y * SN + x] = r[y]; im[y * SN + x] = i[y]; }
  }
}
function blurSep(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  const k = [];
  const sig = r / 2;
  let ks = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sig * sig)); k.push(v); ks += v; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += src[y * w + clamp(x + i, 0, w - 1)] * k[i + r];
    tmp[y * w + x] = s / ks;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += tmp[clamp(y + i, 0, h - 1) * w + x] * k[i + r];
    out[y * w + x] = s / ks;
  }
  return out;
}

/** Bản đồ saliency w×h (cùng tỉ lệ khung), chuẩn hoá 0..1, kèm trọng tâm và hộp vùng nổi bật. */
export function saliency(fr) {
  const { w, h, rgba, luma } = fr;
  // lấy mẫu về lưới 64x64 (méo tỉ lệ không sao với spectral residual)
  const re = new Float64Array(SN * SN), im = new Float64Array(SN * SN);
  for (let y = 0; y < SN; y++) for (let x = 0; x < SN; x++) {
    re[y * SN + x] = luma[Math.min(h - 1, (y * h / SN) | 0) * w + Math.min(w - 1, (x * w / SN) | 0)];
  }
  fft2(re, im, false);
  const logA = new Float32Array(SN * SN), ph = new Float32Array(SN * SN);
  for (let i = 0; i < SN * SN; i++) { logA[i] = Math.log(Math.hypot(re[i], im[i]) + 1e-9); ph[i] = Math.atan2(im[i], re[i]); }
  for (let y = 0; y < SN; y++) for (let x = 0; x < SN; x++) {
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += logA[((y + dy + SN) % SN) * SN + ((x + dx + SN) % SN)];
    const r = logA[y * SN + x] - s / 9;
    const m = Math.exp(r);
    re[y * SN + x] = m * Math.cos(ph[y * SN + x]);
    im[y * SN + x] = m * Math.sin(ph[y * SN + x]);
  }
  fft2(re, im, true);
  let S = new Float32Array(SN * SN);
  for (let i = 0; i < S.length; i++) S[i] = re[i] * re[i] + im[i] * im[i];
  S = blurSep(S, SN, SN, 4);
  // cộng tương phản màu cục bộ (giúp chủ thể lớn mà SR hay bỏ sót phần giữa)
  const col = new Float32Array(SN * SN);
  let mr = 0, mg = 0, mb = 0;
  for (let i = 0, j = 0; i < w * h; i++, j += 4) { mr += rgba[j]; mg += rgba[j + 1]; mb += rgba[j + 2]; }
  mr /= w * h; mg /= w * h; mb /= w * h;
  for (let y = 0; y < SN; y++) for (let x = 0; x < SN; x++) {
    const j = (Math.min(h - 1, (y * h / SN) | 0) * w + Math.min(w - 1, (x * w / SN) | 0)) * 4;
    col[y * SN + x] = Math.hypot(rgba[j] - mr, rgba[j + 1] - mg, rgba[j + 2] - mb) / 255;
  }
  const colB = blurSep(col, SN, SN, 3);
  let mx = 0, cmx = 0;
  for (let i = 0; i < S.length; i++) { if (S[i] > mx) mx = S[i]; if (colB[i] > cmx) cmx = colB[i]; }
  const map = new Float32Array(SN * SN);
  let sx = 0, sy = 0, st = 0;
  for (let y = 0; y < SN; y++) for (let x = 0; x < SN; x++) {
    const i = y * SN + x;
    // prior trung tâm nhẹ
    const cx = x / SN - 0.5, cy = y / SN - 0.5;
    const prior = 0.75 + 0.25 * Math.exp(-(cx * cx + cy * cy) / 0.18);
    const v = (0.6 * (S[i] / (mx || 1)) + 0.4 * (colB[i] / (cmx || 1))) * prior;
    map[i] = v; sx += v * (x + 0.5) / SN; sy += v * (y + 0.5) / SN; st += v;
  }
  let m2 = 0;
  for (let i = 0; i < map.length; i++) if (map[i] > m2) m2 = map[i];
  for (let i = 0; i < map.length; i++) map[i] /= m2 || 1;
  // hộp vùng nổi bật: ngưỡng 0.45
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0, cnt = 0;
  for (let y = 0; y < SN; y++) for (let x = 0; x < SN; x++) if (map[y * SN + x] > 0.45) {
    cnt++; x0 = Math.min(x0, x / SN); y0 = Math.min(y0, y / SN); x1 = Math.max(x1, (x + 1) / SN); y1 = Math.max(y1, (y + 1) / SN);
  }
  const box = cnt ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  // "chủ thể nổi bật rõ" khi vùng sáng saliency tập trung (không rải khắp)
  const focus = cnt ? clamp(1 - cnt / (SN * SN) / 0.35, 0, 1) : 0;
  return { width: SN, height: SN, data: map, cx: sx / (st || 1), cy: sy / (st || 1), box, focus };
}

// ---------------- Đường thẳng: Sobel + Hough ----------------
const NT = 180;
/** Trả về {horizon:{tilt,y,strength}|null, verticals:[{tilt,x}], tiltVert, lines:[{theta,rho,score}]} */
export function lines(fr) {
  const { w, h, luma } = fr;
  const mag = new Float32Array(w * h), ori = new Float32Array(w * h);
  let mmax = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = (luma[i - w + 1] + 2 * luma[i + 1] + luma[i + w + 1]) - (luma[i - w - 1] + 2 * luma[i - 1] + luma[i + w - 1]);
    const gy = (luma[i + w - 1] + 2 * luma[i + w] + luma[i + w + 1]) - (luma[i - w - 1] + 2 * luma[i - w] + luma[i - w + 1]);
    const m = Math.hypot(gx, gy);
    mag[i] = m; ori[i] = Math.atan2(gy, gx);
    if (m > mmax) mmax = m;
  }
  const thr = Math.max(0.12, mmax * 0.22);
  const diag = Math.ceil(Math.hypot(w, h));
  const NR = diag * 2 + 1;
  const acc = new Float32Array(NT * NR);
  const cosT = new Float32Array(NT), sinT = new Float32Array(NT);
  for (let t = 0; t < NT; t++) { cosT[t] = Math.cos(t * Math.PI / NT); sinT[t] = Math.sin(t * Math.PI / NT); }
  let edges = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (mag[i] < thr) continue;
    edges++;
    let th = ori[i]; if (th < 0) th += Math.PI;
    const tc = Math.round(th / Math.PI * NT);
    for (let d = -3; d <= 3; d++) {
      const t = (tc + d + NT) % NT;
      const rho = Math.round(x * cosT[t] + y * sinT[t]) + diag;
      acc[t * NR + rho] += mag[i];
    }
  }
  // tìm đỉnh (NMS thô)
  const peaks = [];
  const minScore = Math.max(w, h) * thr * 0.5;
  for (let t = 0; t < NT; t++) for (let r = 1; r < NR - 1; r++) {
    const v = acc[t * NR + r];
    if (v < minScore) continue;
    let isMax = true;
    for (let dt = -2; dt <= 2 && isMax; dt++) for (let dr = -2; dr <= 2; dr++) {
      if (!dt && !dr) continue;
      const tt = (t + dt + NT) % NT, rr = r + dr;
      if (rr < 0 || rr >= NR) continue;
      if (acc[tt * NR + rr] > v) { isMax = false; break; }
    }
    if (isMax) peaks.push({ theta: t * Math.PI / NT, rho: r - diag, score: v });
  }
  peaks.sort((a, b) => b.score - a.score);
  const top = peaks.slice(0, 12);
  // đường gần ngang = pháp tuyến gần 90°
  let horizon = null;
  for (const p of top) {
    const tiltDeg = p.theta * 180 / Math.PI - 90;
    if (Math.abs(tiltDeg) > 14) continue;
    const yAtC = (p.rho - (w / 2) * Math.cos(p.theta)) / Math.sin(p.theta);
    if (yAtC < h * 0.08 || yAtC > h * 0.92) continue;
    // độ dài đỡ ~ score / thr
    const support = p.score / (thr * 2.2 * w);
    if (support < 0.35) continue;
    // kiểm tra trời: nửa trên sáng/xanh hơn nửa dưới
    horizon = { tilt: tiltDeg, y: yAtC / h, strength: clamp(support, 0, 1.5) };
    break;
  }
  const verticals = [];
  for (const p of top) {
    let deg = p.theta * 180 / Math.PI; // 0 hoặc 180 = đường đứng
    if (deg > 90) deg -= 180;
    if (Math.abs(deg) > 20) continue;
    const xAtC = (p.rho - (h / 2) * Math.sin(p.theta)) / Math.cos(p.theta);
    if (xAtC < 0 || xAtC > w) continue;
    verticals.push({ tilt: deg, x: xAtC / w, score: p.score });
  }
  // nghiêng tổng thể từ các đường đứng (trung vị có trọng số)
  let tiltVert = null;
  if (verticals.length >= 2) {
    const s = verticals.slice().sort((a, b) => a.tilt - b.tilt);
    tiltVert = s[s.length >> 1].tilt;
  }
  // hội tụ (keystone): đường bên trái nghiêng một chiều, bên phải chiều ngược
  let keystone = 0;
  const L = verticals.filter((v) => v.x < 0.45), R = verticals.filter((v) => v.x > 0.55);
  if (L.length && R.length) {
    const la = L.reduce((a, v) => a + v.tilt, 0) / L.length, ra = R.reduce((a, v) => a + v.tilt, 0) / R.length;
    keystone = la - ra; // độ chênh
  }
  const diagonals = top.filter((p) => { const d = Math.abs(p.theta * 180 / Math.PI - 90); return d > 20 && d < 70; }).length;
  return { horizon, verticals, tiltVert, keystone, diagonals, edgeDensity: edges / (w * h), top };
}

/** Tỉ lệ "bầu trời" ở dải trên: sáng + xanh/ít bão hoà. */
export function skyness(fr) {
  const { w, h, rgba } = fr;
  let s = 0, n = 0;
  for (let y = 0; y < h * 0.3; y++) for (let x = 0; x < w; x++) {
    const j = (y * w + x) * 4;
    const r = rgba[j], g = rgba[j + 1], b = rgba[j + 2];
    const l = (r + g + b) / 3;
    if ((b > r && b > 90 && l > 100) || (l > 200 && Math.max(r, g, b) - Math.min(r, g, b) < 30)) s++;
    n++;
  }
  return s / Math.max(1, n);
}

/** Mật độ cạnh ở mép khung (rác mép). */
export function edgeClutter(fr) {
  const { w, h, luma } = fr;
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.06));
  let e = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    if (x > band && x < w - band && y > band && y < h - band) continue;
    const i = y * w + x;
    const g = Math.abs(luma[i + 1] - luma[i - 1]) + Math.abs(luma[i + w] - luma[i - w]);
    if (g > 0.18) e++;
    n++;
  }
  return e / Math.max(1, n);
}

/** Màu trung bình chủ đạo (cho phân loại món ăn: ấm/bão hoà). */
export function colorStats(fr) {
  const { rgba } = fr;
  let sat = 0, warm = 0, n = 0;
  for (let j = 0; j < rgba.length; j += 16) {
    const r = rgba[j], g = rgba[j + 1], b = rgba[j + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    sat += mx ? (mx - mn) / mx : 0;
    if (r > g && g > b && mx - mn > 40) warm++;
    n++;
  }
  return { sat: sat / n, warm: warm / n };
}

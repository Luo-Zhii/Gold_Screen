// Dọn thư viện: ảnh trùng/na ná (dHash 64 bit) và ảnh mờ (phương sai Laplacian theo ô).
// dHash: Neal Krawetz, "Kind of Like That" (hackerfactor.com, 2013) — so độ sáng điểm kề nhau trên lưới 9×8.
import { makeCanvas, ctx2d, srcSize } from '../util.js';

let work = null, wctx = null;
function grayAt(src, W, H) {
  if (!work) { work = makeCanvas(W, H); wctx = ctx2d(work, true); }
  if (work.width !== W || work.height !== H) { work.width = W; work.height = H; }
  wctx.imageSmoothingEnabled = true; wctx.imageSmoothingQuality = 'high';
  const { w, h } = srcSize(src);
  wctx.drawImage(src, 0, 0, w, h, 0, 0, W, H);
  const d = wctx.getImageData(0, 0, W, H).data;
  const g = new Float32Array(W * H);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2]) / 255;
  return g;
}

/** dHash 64 bit dạng chuỗi hex 16 ký tự (lưu IndexedDB được). Thu về 36×32 rồi lấy trung bình khối 4×4 → 9×8. */
export function dHash(src) {
  const g = grayAt(src, 36, 32);
  const m = new Float32Array(72);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) {
    let s = 0;
    for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) s += g[(y * 4 + dy) * 36 + x * 4 + dx];
    m[y * 9 + x] = s;
  }
  let hex = '';
  for (let y = 0; y < 8; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) byte = (byte << 1) | (m[y * 9 + x] > m[y * 9 + x + 1] ? 1 : 0);
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

const POP4 = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
/** Số bit khác nhau giữa hai mã (chuỗi hex hoặc BigInt). */
export function hamming(a, b) {
  if (typeof a === 'bigint' || typeof b === 'bigint') {
    let x = BigInt(a) ^ BigInt(b), n = 0;
    while (x) { n += Number(x & 1n); x >>= 1n; }
    return n;
  }
  const A = String(a), B = String(b);
  if (A.length !== B.length) return 64;
  let n = 0;
  for (let i = 0; i < A.length; i++) n += POP4[parseInt(A[i], 16) ^ parseInt(B[i], 16)];
  return n;
}

/**
 * Độ nét: phương sai Laplacian (luma 0..1, ×1e4) trên bản ~256 px, lấy theo ô 4×4 rồi chọn ô nét thứ nhì
 * (vùng trời/tường trơn không kéo điểm xuống; một ô nhiễu đơn lẻ không kéo điểm lên). Cùng thang với analysis/frame.js sharpness().
 */
export function blurScore(src) {
  const { w, h } = srcSize(src);
  if (!w || !h) return 0;
  const s = 256 / Math.max(w, h);
  const W = Math.max(16, Math.round(w * s)), H = Math.max(16, Math.round(h * s));
  const g = grayAt(src, W, H);
  const T = 4, vals = [];
  for (let ty = 0; ty < T; ty++) for (let tx = 0; tx < T; tx++) {
    const x0 = Math.max(1, Math.floor((tx * W) / T)), x1 = Math.min(W - 1, Math.floor(((tx + 1) * W) / T));
    const y0 = Math.max(1, Math.floor((ty * H) / T)), y1 = Math.min(H - 1, Math.floor(((ty + 1) * H) / T));
    let a = 0, a2 = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * W + x;
      const l = g[i - 1] + g[i + 1] + g[i - W] + g[i + W] - 4 * g[i];
      a += l; a2 += l * l; n++;
    }
    if (n) vals.push((a2 / n - (a / n) ** 2) * 1e4);
  }
  vals.sort((p, q) => q - p);
  return vals.length > 1 ? vals[1] : vals[0] || 0;
}

export const BLUR_THRESHOLD = 25;   // dưới mức này coi là mờ (thang blurScore)
export const DUP_DISTANCE = 6;      // ≤ 6/64 bit khác → cùng một cảnh

/**
 * Gom ảnh trùng và ảnh mờ để đề xuất xoá. Không xoá gì — chỉ trả danh sách.
 * @param items [{id, hash, sharp, created (ms), score?}]
 * @param o {dupDistance=6, burstDistance=10, burstMs=90000, blurThreshold=25}
 *   burst: ảnh chụp liên tiếp trong 90 s được nới ngưỡng trùng lên 10 bit.
 * @returns {duplicates:[[keepId, ...xoáId]] (phần tử đầu là ảnh nên GIỮ), blurry:[id], remove:[id] (gợi ý xoá: bản trùng + ảnh mờ không phải ảnh giữ)}
 */
export function groupForCleanup(items, { dupDistance = DUP_DISTANCE, burstDistance = 10, burstMs = 90000, blurThreshold = BLUR_THRESHOLD } = {}) {
  const list = (items || []).filter((x) => x && x.id != null);
  const parent = list.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const sorted = list.map((it, i) => ({ it, i })).sort((a, b) => (a.it.created || 0) - (b.it.created || 0));
  for (let a = 0; a < sorted.length; a++) {
    const A = sorted[a].it;
    if (!A.hash) continue;
    for (let b = a + 1; b < sorted.length; b++) {
      const B = sorted[b].it;
      if (!B.hash) continue;
      const near = Math.abs((B.created || 0) - (A.created || 0)) <= burstMs;
      const d = hamming(A.hash, B.hash);
      if (d <= dupDistance || (near && d <= burstDistance)) {
        const ra = find(sorted[a].i), rb = find(sorted[b].i);
        if (ra !== rb) parent[rb] = ra;
      }
    }
  }
  const groups = new Map();
  list.forEach((it, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(it); });
  const rank = (x) => (x.score ?? 50) + Math.min(30, (x.sharp ?? 0) / 10);
  const duplicates = [];
  const keep = new Set();
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort((p, q) => rank(q) - rank(p) || (q.created || 0) - (p.created || 0));
    duplicates.push(g.map((x) => x.id));
    keep.add(g[0].id);
  }
  const blurry = list.filter((x) => Number.isFinite(x.sharp) && x.sharp < blurThreshold).map((x) => x.id);
  const remove = new Set();
  for (const g of duplicates) for (const id of g.slice(1)) remove.add(id);
  for (const id of blurry) if (!keep.has(id)) remove.add(id);
  return { duplicates, blurry, remove: [...remove] };
}

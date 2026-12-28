// Ảnh sản phẩm bán hàng: tách nền, đặt giữa nền trắng/xám nhạt, đổ bóng tiếp xúc mềm, cân sáng.
import { makeCanvas, ctx2d, srcSize } from '../util.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * Quy định ảnh chính của sàn. margin = khoảng trống mỗi cạnh (phần cạnh ảnh); minSide = cạnh tối thiểu.
 * Nguồn (kiểm lại khi sàn đổi luật):
 *  - Amazon Seller Central "Product image requirements": ảnh chính nền trắng tinh RGB 255,255,255,
 *    sản phẩm chiếm ≥ 85 % khung, cạnh dài ≥ 1000 px để phóng to (khuyên 1600+), tối đa 10 000 px.
 *  - Shopee Seller Education Hub (Uni Shopee VN): ảnh vuông 1:1, tối thiểu 500×500, khuyên ≥ 1024×1024, ảnh bìa nền trắng/sạch.
 *  - Lazada Seller Center (Lazada University): ảnh 1:1, 330–5000 px, khuyên ≥ 800×800, ảnh chính nền trắng, sản phẩm chiếm ~80 %.
 *  - TikTok Shop Seller Center (Academy): ảnh chính 1:1, tối thiểu 600×600, nền trắng hoặc sáng, không chữ/khung.
 */
export const MARKET_PRESETS = [
  { id: 'general', label: 'Chung', out: 1200, margin: 0.1, bg: 'white', minSide: 1000, whiteBgRequired: false }, // hợp mọi sàn trên
  { id: 'shopee', label: 'Shopee', out: 1024, margin: 0.1, bg: 'white', minSide: 500, whiteBgRequired: false },
  { id: 'lazada', label: 'Lazada', out: 1000, margin: 0.1, bg: 'white', minSide: 330, whiteBgRequired: true },
  { id: 'tiktok', label: 'TikTok Shop', out: 1000, margin: 0.1, bg: 'white', minSide: 600, whiteBgRequired: false },
  { id: 'amazon', label: 'Amazon', out: 1600, margin: 0.075, bg: 'white', minSide: 1000, whiteBgRequired: true },
];
export const MARKET_BY_ID = Object.fromEntries(MARKET_PRESETS.map((m) => [m.id, m]));
const BG = { white: '#FFFFFF', lightgray: '#F2F2F2' };

/**
 * Đặt chủ thể (box px trong ảnh gốc) vào khung ra vuông/chữ nhật, giữ lề.
 * @returns {scale (px ra / px gốc), dst:{x,y,w,h} chỗ vẽ chủ thể trong ảnh ra, rect: vùng ảnh gốc ứng với toàn khung ra (chuẩn hoá, có thể vượt 0..1), W, H}
 */
export function productLayout(box, imgW, imgH, { out = 1000, margin = 0.1, square = true, aspect = 1 } = {}) {
  const W = out, H = square ? out : Math.round(out / aspect);
  const availW = W * (1 - 2 * margin), availH = H * (1 - 2 * margin);
  const scale = Math.min(availW / Math.max(1, box.w), availH / Math.max(1, box.h));
  const dw = box.w * scale, dh = box.h * scale;
  const dst = { x: (W - dw) / 2, y: (H - dh) / 2, w: dw, h: dh };
  const sx = box.x - dst.x / scale, sy = box.y - dst.y / scale;
  return { scale, dst, W, H, rect: { x: sx / imgW, y: sy / imgH, w: W / scale / imgW, h: H / scale / imgH } };
}

/** Mặt nạ → {canvas alpha (cỡ mặt nạ), box px trong ảnh nguồn, cols bottom profile}. mask: {width,height,data 0..1|0..255} hoặc canvas (alpha). */
function maskInfo(mask, sw, sh) {
  let mw, mh, A;
  if (mask && mask.data) {
    mw = mask.width; mh = mask.height;
    const k = mask.data instanceof Float32Array || mask.data instanceof Float64Array ? 255 : 1;
    A = new Uint8ClampedArray(mw * mh);
    for (let i = 0; i < A.length; i++) A[i] = clamp(mask.data[i] * k, 0, 255);
  } else {
    const s = srcSize(mask);
    mw = s.w; mh = s.h;
    const c = makeCanvas(mw, mh), g = ctx2d(c, true);
    g.drawImage(mask, 0, 0);
    const d = g.getImageData(0, 0, mw, mh).data;
    A = new Uint8ClampedArray(mw * mh);
    for (let i = 0; i < A.length; i++) A[i] = d[i * 4 + 3];
    c.width = c.height = 0;
  }
  let x0 = mw, y0 = mh, x1 = -1, y1 = -1;
  const bottom = new Int32Array(mw).fill(-1);
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    if (A[y * mw + x] < 128) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    bottom[x] = y;
  }
  if (x1 < 0) return null;
  const mc = makeCanvas(mw, mh), mg = ctx2d(mc);
  const id = mg.createImageData(mw, mh);
  for (let i = 0; i < A.length; i++) id.data[i * 4 + 3] = A[i];
  mg.putImageData(id, 0, 0);
  const fx = sw / mw, fy = sh / mh;
  return { canvas: mc, mw, mh, box: { x: x0 * fx, y: y0 * fy, w: (x1 - x0 + 1) * fx, h: (y1 - y0 + 1) * fy }, bottom, fx, fy };
}

/**
 * @param src canvas ảnh gốc
 * @param mask mặt nạ chủ thể (theo ảnh gốc, cỡ bất kỳ)
 * @param opts {preset='general'|'shopee'|'lazada'|'tiktok'|'amazon', bg='white'|'lightgray'|'#hex', shadow=true, out, margin (mặc định theo preset), gain=true}
 * @returns canvas out×out (null nếu mặt nạ rỗng)
 */
export function composeProduct(src, mask, opts = {}) {
  const P = MARKET_BY_ID[opts.preset || 'general'] || MARKET_BY_ID.general;
  const { bg = P.bg, shadow = true, out = P.out, margin = P.margin, square = true, aspect = 1, gain = true } = opts;
  const { w: sw, h: sh } = srcSize(src);
  const M = maskInfo(mask, sw, sh);
  if (!M) return null;
  const Lay = productLayout(M.box, sw, sh, { out, margin, square, aspect });
  // cắt chủ thể ở cỡ ra (đỡ tốn bộ nhớ)
  const cw = Math.max(1, Math.round(Lay.dst.w)), chh = Math.max(1, Math.round(Lay.dst.h));
  const cut = makeCanvas(cw, chh), cg = ctx2d(cut, true);
  cg.imageSmoothingEnabled = true; cg.imageSmoothingQuality = 'high';
  cg.drawImage(src, M.box.x, M.box.y, M.box.w, M.box.h, 0, 0, cw, chh);
  cg.globalCompositeOperation = 'destination-in';
  cg.drawImage(M.canvas, M.box.x / M.fx, M.box.y / M.fy, M.box.w / M.fx, M.box.h / M.fy, 0, 0, cw, chh);
  cg.globalCompositeOperation = 'source-over';
  // cân sáng: trung bình luma chủ thể → ~0,55 (đường cong mũ, nửa đường, không cháy)
  if (gain) {
    const img = cg.getImageData(0, 0, cw, chh), d = img.data;
    let s = 0, n = 0;
    for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 200) { s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++; }
    if (n > 50) {
      const m = clamp(s / n / 255, 0.04, 0.96), target = 0.55;
      const gm = clamp(Math.sqrt(Math.log(target) / Math.log(m)), 0.75, 1.3);
      if (Math.abs(gm - 1) > 0.02) {
        const lut = new Uint8ClampedArray(256);
        for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * Math.pow(v / 255, gm));
        for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
        cg.putImageData(img, 0, 0);
      }
    }
  }
  const O = makeCanvas(Lay.W, Lay.H), g = ctx2d(O);
  g.fillStyle = BG[bg] || bg || '#FFFFFF';
  g.fillRect(0, 0, Lay.W, Lay.H);
  if (shadow) {
    // mép đáy: các cột có điểm thấp nhất gần đáy chủ thể (≤ 3 % chiều cao) = vùng chạm đất
    const yb = M.box.y / M.fy + M.box.h / M.fy - 1, tol = (M.box.h / M.fy) * 0.03;
    let c0 = -1, c1 = -1;
    for (let x = 0; x < M.mw; x++) if (M.bottom[x] >= 0 && M.bottom[x] >= yb - tol) { if (c0 < 0) c0 = x; c1 = x; }
    const toOutX = (mx) => Lay.dst.x + ((mx * M.fx - M.box.x) / M.box.w) * Lay.dst.w;
    const baseY = Lay.dst.y + Lay.dst.h;
    const cx = Lay.dst.x + Lay.dst.w / 2;
    const ell = (x, y, rx, ry, a) => {
      g.save(); g.translate(x, y); g.scale(1, ry / rx);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
      gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(-rx, -rx, 2 * rx, 2 * rx); g.restore();
    };
    ell(cx, baseY, Lay.dst.w * 0.5, Math.max(4, Lay.dst.w * 0.06), 0.18);           // bóng rộng mềm
    if (c0 >= 0) {
      const x0 = toOutX(c0), x1 = toOutX(c1 + 1);
      ell((x0 + x1) / 2, baseY - 1, Math.max(6, (x1 - x0) * 0.55), Math.max(2, Lay.dst.w * 0.018), 0.35); // bóng tiếp xúc
    }
  }
  g.drawImage(cut, Lay.dst.x, Lay.dst.y, Lay.dst.w, Lay.dst.h);
  cut.width = cut.height = 0; M.canvas.width = M.canvas.height = 0;
  return O;
}

/** Tên tệp lô: "ao-thun-do_001.jpg" (bỏ dấu, ký tự lạ → '-'). i đếm từ 0. */
export function batchName(prefix, i, ext = 'jpg') {
  const slug = String(prefix || 'san-pham').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'san-pham';
  return `${slug}_${String(i + 1).padStart(3, '0')}.${String(ext).replace(/^\./, '')}`;
}

// Ảnh thẻ: cắt theo quy cách (cỡ đầu, đường mắt) và xếp nhiều ảnh lên một tờ in.
import { makeCanvas, ctx2d, srcSize } from '../util.js';
import { ID_SPEC_BY_ID, PAPERS, BG_COLORS } from './specs.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const specOf = (s) => (typeof s === 'string' ? ID_SPEC_BY_ID[s] : s) || ID_SPEC_BY_ID.vn_3x4;

/** Mốc đầu (px ảnh): đỉnh đầu ước lượng, cằm, đường mắt, tâm ngang, góc nghiêng. */
function headGeom(face, W, H) {
  const L = face.landmarks;
  if (L && L.length >= 468) {
    const p = (i) => ({ x: L[i].x * W, y: L[i].y * H });
    const t10 = p(10), c = p(152), er = p(33), el = p(263), er2 = p(133), el2 = p(362);
    const len = Math.hypot(c.x - t10.x, c.y - t10.y);
    const eye = { x: (er.x + el.x + er2.x + el2.x) / 4, y: (er.y + el.y + er2.y + el2.y) / 4 };
    const roll = Math.atan2(el.y - er.y, el.x - er.x);
    // đỉnh đầu (gồm tóc) ≈ điểm 10 lùi thêm 0,35 lần trán→cằm, dọc theo trục mặt
    const ux = (t10.x - c.x) / (len || 1), uy = (t10.y - c.y) / (len || 1);
    const crown = { x: t10.x + ux * 0.35 * len, y: t10.y + uy * 0.35 * len };
    return { crown, chin: c, eye, cx: (p(234).x + p(454).x) / 2, head: len * 1.35, roll };
  }
  const b = face.box;
  const top = (b.y - 0.35 * b.h) * H, chin = (b.y + b.h) * H;
  return { crown: { x: (b.x + b.w / 2) * W, y: top }, chin: { x: (b.x + b.w / 2) * W, y: chin }, eye: { x: (b.x + b.w / 2) * W, y: (b.y + 0.42 * b.h) * H }, cx: (b.x + b.w / 2) * W, head: chin - top, roll: 0 };
}

/**
 * Khung cắt ảnh thẻ (chuẩn hoá theo ảnh) với cỡ đầu = giữa [headMin, headMax], mắt ở eyeLine.
 * @returns {x, y, w, h, roll (độ — xoay ảnh NGƯỢC góc này trước khi cắt nếu |roll| > 1), headFrac, fits (khung nằm trọn trong ảnh), tooSmall (đầu < 300 px ở bản in 300 dpi)}
 */
export function idCrop(face, imgW, imgH, spec = 'vn_3x4') {
  const S = specOf(spec);
  if (!face || !face.box || !S) return null;
  const g = headGeom(face, imgW, imgH);
  const frac = (S.headMin + S.headMax) / 2;
  let ch = g.head / frac;
  let cw = (ch * S.w_mm) / S.h_mm;
  let y = g.eye.y - S.eyeLine * ch;
  // đỉnh đầu phải cách mép trên ≥ 4 % (tóc không chạm mép)
  const minTop = 0.04 * ch;
  if (g.crown.y - y < minTop) y = g.crown.y - minTop;
  let x = g.cx - cw / 2;
  const fits = x >= -0.5 && y >= -0.5 && x + cw <= imgW + 0.5 && y + ch <= imgH + 0.5;
  // không vừa: thu nhỏ khung tối đa 8 % (đầu to lên một chút) rồi kẹp vào ảnh
  if (!fits) {
    const k = Math.max(0.92, Math.min(1, imgW / cw, imgH / ch));
    cw *= k; ch *= k;
    y = g.eye.y - S.eyeLine * ch; x = g.cx - cw / 2;
    x = clamp(x, 0, Math.max(0, imgW - cw)); y = clamp(y, 0, Math.max(0, imgH - ch));
  }
  const pxHeadAt300 = (frac * S.h_mm / 25.4) * 300;
  return {
    x: x / imgW, y: y / imgH, w: cw / imgW, h: ch / imgH,
    roll: (g.roll * 180) / Math.PI,
    headFrac: g.head / ch,
    fits,
    tooSmall: g.head < pxHeadAt300 * 0.6,
  };
}

/**
 * Tờ in: xếp nhiều ảnh thẻ, có đường cắt. Giấy đặt ngang (10x15 @300 dpi = 1800×1200 px).
 * Tự xoay ảnh 90° nếu xếp được nhiều hơn.
 * @param photo canvas ảnh thẻ đã cắt đúng tỉ lệ (w_mm:h_mm)
 * @returns canvas
 */
export function printSheet(photo, spec = 'vn_3x4', { paper = '10x15', dpi = 300, gapMm = 2, marginMm = 3, cutLines = true, background = '#FFFFFF' } = {}) {
  const S = specOf(spec);
  const Pp = PAPERS[paper] || PAPERS['10x15'];
  const mm = dpi / 25.4;
  const W = Math.round(Pp.w_mm * mm), H = Math.round(Pp.h_mm * mm);
  const c = makeCanvas(W, H);
  const g = ctx2d(c);
  g.fillStyle = background; g.fillRect(0, 0, W, H);
  const fit = (pw, ph) => ({
    cols: Math.max(0, Math.floor((Pp.w_mm - 2 * marginMm + gapMm) / (pw + gapMm))),
    rows: Math.max(0, Math.floor((Pp.h_mm - 2 * marginMm + gapMm) / (ph + gapMm))),
  });
  const a = fit(S.w_mm, S.h_mm), b = fit(S.h_mm, S.w_mm);
  const rot = b.cols * b.rows > a.cols * a.rows;
  const { cols, rows } = rot ? b : a;
  const tw = (rot ? S.h_mm : S.w_mm) * mm, th = (rot ? S.w_mm : S.h_mm) * mm, gap = gapMm * mm;
  const gw = cols * tw + (cols - 1) * gap, gh = rows * th + (rows - 1) * gap;
  const ox = (W - gw) / 2, oy = (H - gh) / 2;
  const { w: sw, h: sh } = srcSize(photo);
  // phủ kín ô (cắt giữa nếu tỉ lệ lệch)
  const pa = S.w_mm / S.h_mm, sa = sw / sh;
  const src = sa > pa ? { x: (sw - sh * pa) / 2, y: 0, w: sh * pa, h: sh } : { x: 0, y: (sh - sw / pa) / 2, w: sw, h: sw / pa };
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    const x = ox + k * (tw + gap), y = oy + r * (th + gap);
    g.save();
    if (rot) {
      g.translate(x + tw / 2, y + th / 2); g.rotate(-Math.PI / 2);
      g.drawImage(photo, src.x, src.y, src.w, src.h, -th / 2, -tw / 2, th, tw);
    } else g.drawImage(photo, src.x, src.y, src.w, src.h, x, y, tw, th);
    g.restore();
  }
  if (cutLines && cols && rows) {
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = Math.max(1, Math.round(dpi / 300));
    g.setLineDash([Math.round(2 * mm), Math.round(1.5 * mm)]);
    g.beginPath();
    for (let k = 0; k <= cols; k++) {
      const x = k === 0 ? ox : k === cols ? ox + gw : ox + k * (tw + gap) - gap / 2;
      g.moveTo(Math.round(x) + 0.5, 0); g.lineTo(Math.round(x) + 0.5, H);
    }
    for (let r = 0; r <= rows; r++) {
      const y = r === 0 ? oy : r === rows ? oy + gh : oy + r * (th + gap) - gap / 2;
      g.moveTo(0, Math.round(y) + 0.5); g.lineTo(W, Math.round(y) + 0.5);
    }
    g.stroke();
  }
  c.count = cols * rows; // số ảnh trên tờ (thuộc tính phụ)
  return c;
}

/**
 * Ảnh thẻ hoàn chỉnh từ ảnh gốc + khung idCrop: xoay thẳng, cắt, (tuỳ chọn) thay nền bằng mặt nạ người.
 * mask: {width, height, data 0..1|0..255} theo ảnh gốc, hoặc null. pxPerMm: độ phân giải ra (300 dpi ≈ 11.81).
 */
export function renderIdPhoto(src, crop, spec = 'vn_3x4', { mask = null, bg = null, pxPerMm = 300 / 25.4 } = {}) {
  const S = specOf(spec);
  const { w: sw, h: sh } = srcSize(src);
  const W = Math.round(S.w_mm * pxPerMm), H = Math.round(S.h_mm * pxPerMm);
  const out = makeCanvas(W, H), g = ctx2d(out);
  const color = BG_COLORS[bg || S.bg[0]] || bg || '#FFFFFF';
  g.fillStyle = color; g.fillRect(0, 0, W, H);
  const draw = (gg, img) => {
    gg.save();
    gg.imageSmoothingEnabled = true; gg.imageSmoothingQuality = 'high';
    const cx = (crop.x + crop.w / 2) * sw, cy = (crop.y + crop.h / 2) * sh, s = W / (crop.w * sw);
    gg.translate(W / 2, H / 2); gg.scale(s, s);
    if (Math.abs(crop.roll || 0) > 1) gg.rotate((-(crop.roll || 0) * Math.PI) / 180);
    gg.translate(-cx, -cy);
    gg.drawImage(img, 0, 0, sw, sh);
    gg.restore();
  };
  if (!mask) { draw(g, src); return out; }
  // cắt người bằng mặt nạ rồi đặt lên nền màu
  const mc = makeCanvas(mask.width, mask.height), mg = ctx2d(mc);
  const id = mg.createImageData(mask.width, mask.height);
  const k = mask.data instanceof Float32Array || mask.data instanceof Float64Array ? 255 : 1;
  for (let i = 0; i < mask.width * mask.height; i++) id.data[i * 4 + 3] = clamp(mask.data[i] * k, 0, 255);
  mg.putImageData(id, 0, 0);
  const layer = makeCanvas(W, H), lg = ctx2d(layer);
  draw(lg, src);
  lg.globalCompositeOperation = 'destination-in';
  const scaled = makeCanvas(sw, sh);
  const sg = ctx2d(scaled); sg.imageSmoothingEnabled = true; sg.drawImage(mc, 0, 0, sw, sh);
  draw(lg, scaled);
  g.drawImage(layer, 0, 0);
  for (const t of [mc, layer, scaled]) { t.width = 0; t.height = 0; }
  return out;
}

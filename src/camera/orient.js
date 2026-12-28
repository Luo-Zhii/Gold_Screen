// Xoay đúng chiều ảnh từ ImageCapture.takePhoto (Chrome Android).
//
// Vấn đề:
//  1. JPEG có thể mang thẻ EXIF Orientation (0x0112). Theo HTML spec, createImageBitmap(blob, {imageOrientation:
//     'from-image'}) áp thẻ này; trình duyệt cũ bỏ qua tuỳ chọn → ảnh nằm ngang. Ta tự đọc thẻ (parse APP1 thuần JS)
//     để biết có cần xoay tay không.
//  2. Chrome Android: takePhoto() trả ảnh theo HƯỚNG TỰ NHIÊN của cảm biến/máy, không theo hướng màn hình
//     (luồng video thì Chrome đã xoay theo màn hình). Ghi nhận trong crbug về ImageCapture orientation; hành vi
//     khác nhau theo máy/bản Chrome nên không tin một quy tắc cố định.
// Cách làm: lấy khung video ngay trước khi chụp (đúng chiều đang ngắm) làm chuẩn, thử các góc 0/90/180/270
// trên ảnh nhỏ, chọn góc có tương quan cao nhất. Ảnh tối/đều màu (tương quan thấp) thì dùng quy tắc dự phòng:
// lệch chiều dọc/ngang so với khung video ⇒ xoay theo screen.orientation.angle.
import { makeCanvas, ctx2d, fitArea, srcSize, SAFE_EXPORT_AREA, freeCanvas } from '../util.js';

/** Đọc EXIF Orientation (1..8) từ JPEG; không có/không phải JPEG → 1. */
export async function exifOrientation(blob) {
  try {
    const buf = new DataView(await blob.slice(0, 128 * 1024).arrayBuffer());
    if (buf.getUint16(0) !== 0xffd8) return 1;
    let off = 2;
    while (off + 4 < buf.byteLength) {
      const marker = buf.getUint16(off);
      const len = buf.getUint16(off + 2);
      if (marker === 0xffe1 && buf.getUint32(off + 4) === 0x45786966) { // "Exif"
        const tiff = off + 10;
        const little = buf.getUint16(tiff) === 0x4949;
        const u16 = (o) => buf.getUint16(o, little), u32 = (o) => buf.getUint32(o, little);
        const ifd = tiff + u32(tiff + 4);
        const n = u16(ifd);
        for (let i = 0; i < n; i++) {
          const e = ifd + 2 + i * 12;
          if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
        }
        return 1;
      }
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break; // hết phần header
      off += 2 + len;
    }
  } catch (_) { /* */ }
  return 1;
}

/** Xoay nguồn k lần 90° theo chiều kim đồng hồ (giới hạn diện tích cho iOS/Android yếu). */
export function rotateQuarter(src, k) {
  k = ((k % 4) + 4) % 4;
  const { w, h } = srcSize(src);
  const f = fitArea(k % 2 ? h : w, k % 2 ? w : h, SAFE_EXPORT_AREA);
  const c = makeCanvas(f.w, f.h);
  const g = ctx2d(c);
  g.imageSmoothingQuality = 'high';
  g.translate(f.w / 2, f.h / 2);
  g.rotate((k * Math.PI) / 2);
  const s = f.s;
  g.drawImage(src, (-w * s) / 2, (-h * s) / 2, w * s, h * s);
  return c;
}

// luma nhỏ, cắt giữa theo tỉ lệ đích (ảnh chụp và video có thể khác FOV 4:3 / 16:9)
function lumaThumb(src, k, outW, outH) {
  const { w, h } = srcSize(src);
  const rw = k % 2 ? h : w, rh = k % 2 ? w : h; // kích thước sau xoay
  const a = outW / outH;
  let cw = rw, ch = rh;
  if (rw / rh > a) cw = rh * a; else ch = rw / a;
  const c = makeCanvas(outW, outH);
  const g = ctx2d(c, true);
  const s = outW / cw;
  g.translate(outW / 2, outH / 2);
  g.rotate((k * Math.PI) / 2);
  g.drawImage(src, (-w * s) / 2, (-h * s) / 2, w * s, h * s);
  const d = g.getImageData(0, 0, outW, outH).data;
  const L = new Float32Array(outW * outH);
  let m = 0;
  for (let i = 0; i < L.length; i++) { L[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; m += L[i]; }
  m /= L.length;
  let v = 0;
  for (let i = 0; i < L.length; i++) { L[i] -= m; v += L[i] * L[i]; }
  freeCanvas(c);
  return { L, sd: Math.sqrt(v / L.length) };
}

function ncc(a, b) {
  if (a.sd < 4 || b.sd < 4) return 0;
  let s = 0;
  for (let i = 0; i < a.L.length; i++) s += a.L[i] * b.L[i];
  return s / (a.L.length * a.sd * b.sd);
}

function screenAngle() {
  const a = screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : (window.orientation || 0);
  return ((a % 360) + 360) % 360;
}

/**
 * Giải mã ảnh takePhoto và xoay cho cùng chiều với khung ngắm.
 * @param blob JPEG từ takePhoto
 * @param ref canvas/bitmap khung video lúc bấm (chưa lật gương)
 * @returns {Promise<{source, turned:number, exif:number, how:'match'|'aspect'|'none'}>}
 */
export async function orientPhoto(blob, ref) {
  const exif = await exifOrientation(blob);
  let bmp;
  try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (_) { bmp = await createImageBitmap(blob); }
  if (!ref) return { source: bmp, turned: 0, exif, how: 'none' };
  const { w: rw, h: rh } = srcSize(ref);
  const { w: pw, h: ph } = srcSize(bmp);
  if (!rw || !rh || !pw || !ph) return { source: bmp, turned: 0, exif, how: 'none' };
  const refLand = rw >= rh, photoLand = pw >= ph;
  const sameOrient = refLand === photoLand || Math.abs(pw / ph - 1) < 0.05;
  // so khớp nội dung ở 48 px cạnh dài
  const TW = refLand ? 48 : Math.round(48 * rw / rh), TH = refLand ? Math.round(48 * rh / rw) : 48;
  const R = lumaThumb(ref, 0, TW, TH);
  const cands = sameOrient ? [0, 2] : [1, 3];
  let best = { k: cands[0], s: -2 }, second = -2;
  for (const k of cands) {
    const s = ncc(R, lumaThumb(bmp, k, TW, TH));
    if (s > best.s) { second = best.s; best = { k, s }; } else if (s > second) second = s;
  }
  let k = 0, how = 'none';
  if (best.s > 0.35 && best.s - second > 0.08) { k = best.k; how = 'match'; }
  else if (!sameOrient) { k = screenAngle() === 270 ? 3 : 1; how = 'aspect'; } // dự phòng: xoay theo hướng màn hình
  if (!k) return { source: bmp, turned: 0, exif, how };
  const out = rotateQuarter(bmp, k);
  if (bmp.close) bmp.close();
  return { source: out, turned: k * 90, exif, how };
}

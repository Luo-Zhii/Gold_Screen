// Chụp đêm: chồng nhiều khung video, căn theo tịnh tiến + xoay nhỏ, loại vùng chuyển động (ghost), gộp có trọng số.
// Kết quả là ảnh ít nhiễu; tone map/khử nhiễu màu/giữ đèn làm ở pipeline src/edit (scene 'night').
import { makeCanvas, ctx2d, srcSize, fitArea, clamp } from '../util.js';
import { noise as noiseEst } from '../analysis/frame.js';

const MAX_AREA_IOS = 4.2e6, MAX_AREA = 6e6;

function waitFrame(video) {
  return new Promise((r) => {
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(() => r());
    else setTimeout(r, 34);
  });
}

function lumaOf(d, n) {
  const L = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) L[i] = (d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114) / 255;
  return L;
}

function down(L, w, h, f) {
  const W = Math.floor(w / f), H = Math.floor(h / f);
  const o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) s += L[(y * f + dy) * w + x * f + dx];
    o[y * W + x] = s / (f * f);
  }
  return { L: o, w: W, h: H };
}

/** SAD trên lưới thưa trong vùng patch; tìm (dx,dy) ∈ [cx±R] tốt nhất. */
function search(ref, cur, w, h, px0, py0, px1, py1, cx, cy, R, step) {
  let best = Infinity, bx = cx, by = cy;
  for (let dy = cy - R; dy <= cy + R; dy++) for (let dx = cx - R; dx <= cx + R; dx++) {
    let s = 0, n = 0;
    for (let y = py0; y < py1; y += step) {
      const yy = y + dy; if (yy < 0 || yy >= h) continue;
      for (let x = px0; x < px1; x += step) {
        const xx = x + dx; if (xx < 0 || xx >= w) continue;
        s += Math.abs(ref[y * w + x] - cur[yy * w + xx]); n++;
      }
    }
    if (n) { s /= n; if (s < best) { best = s; bx = dx; by = dy; } }
  }
  return { dx: bx, dy: by, err: best };
}

/** Ước lượng (tx, ty, θ) đưa ảnh cur về ref. */
function estimateMotion(pyrRef, pyrCur) {
  // thô ở 1/8
  const a = pyrRef[2], b = pyrCur[2];
  let g = search(a.L, b.L, a.w, a.h, 4, 4, a.w - 4, a.h - 4, 0, 0, 6, 2);
  // 1/4 rồi 1/1 (lưới thưa) cho 4 góc phần tư để ra xoay
  const quads = [[0.12, 0.12], [0.62, 0.12], [0.12, 0.62], [0.62, 0.62]];
  const pts = [];
  for (const [qx, qy] of quads) {
    const m = pyrRef[1], c = pyrCur[1];
    const x0 = Math.floor(qx * m.w), y0 = Math.floor(qy * m.h), x1 = Math.floor((qx + 0.26) * m.w), y1 = Math.floor((qy + 0.26) * m.h);
    const r1 = search(m.L, c.L, m.w, m.h, x0, y0, x1, y1, g.dx * 2, g.dy * 2, 3, 2);
    const f = pyrRef[0], d = pyrCur[0];
    const X0 = x0 * 4, Y0 = y0 * 4, X1 = x1 * 4, Y1 = y1 * 4;
    const r2 = search(f.L, d.L, f.w, f.h, X0, Y0, X1, Y1, r1.dx * 4, r1.dy * 4, 3, 6);
    pts.push({ x: (X0 + X1) / 2, y: (Y0 + Y1) / 2, dx: r2.dx, dy: r2.dy, err: r2.err });
  }
  // khớp similarity nhỏ: d = t + θ × (p - c)
  const W = pyrRef[0].w, H = pyrRef[0].h, cx = W / 2, cy = H / 2;
  let tx = 0, ty = 0;
  for (const p of pts) { tx += p.dx; ty += p.dy; }
  tx /= pts.length; ty /= pts.length;
  let num = 0, den = 0;
  for (const p of pts) {
    const rx = p.x - cx, ry = p.y - cy;
    // dx ≈ tx - θ·ry, dy ≈ ty + θ·rx
    num += -(p.dx - tx) * ry + (p.dy - ty) * rx;
    den += rx * rx + ry * ry;
  }
  const theta = den ? clamp(num / den, -0.03, 0.03) : 0;
  const err = pts.reduce((s, p) => s + p.err, 0) / pts.length;
  return { tx, ty, theta, err };
}

/**
 * @param camera Camera
 * @param opts {frames, onProgress(i,n), signal}
 * @returns {canvas, frames, noise}
 */
export async function captureNight(camera, opts = {}) {
  const video = camera.video;
  const { w: vw, h: vh } = srcSize(video);
  const f = fitArea(vw, vh, /iP(hone|ad)/.test(navigator.userAgent) ? MAX_AREA_IOS : MAX_AREA);
  const W = f.w & ~7, H = f.h & ~7;
  const n = W * H;
  const cv = makeCanvas(W, H);
  const g = ctx2d(cv, true);
  const N = clamp(opts.frames || 8, 2, 16);
  let refRGB = null, refPyr = null, acc = null, wsum = null, sigma = 0.08;
  let used = 0;
  for (let k = 0; k < N; k++) {
    if (opts.signal && opts.signal.aborted) break;
    await waitFrame(video);
    g.drawImage(video, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data;
    const L = lumaOf(d, n);
    const p0 = { L, w: W, h: H };
    const p1 = down(L, W, H, 4);
    const p2 = down(p1.L, p1.w, p1.h, 2);
    const pyr = [p0, p1, p2];
    if (!refRGB) {
      refRGB = new Uint8ClampedArray(d);
      refPyr = pyr;
      acc = new Float32Array(n * 3);
      wsum = new Float32Array(n);
      for (let i = 0, j = 0; i < n; i++, j += 4) { acc[i * 3] = d[j]; acc[i * 3 + 1] = d[j + 1]; acc[i * 3 + 2] = d[j + 2]; wsum[i] = 1; }
      const nz = noiseEst(p1.L, p1.w, p1.h);
      sigma = clamp(0.05 + nz * 6, 0.05, 0.16);
      used = 1;
    } else {
      const m = estimateMotion(refPyr, pyr);
      if (m.err > 0.12) { opts.onProgress && opts.onProgress(k + 1, N); continue; } // khung lệch quá: bỏ
      const c = Math.cos(m.theta), s = Math.sin(m.theta), cx = W / 2, cy = H / 2;
      const inv2s = 1 / (2 * sigma * sigma);
      const refL = refPyr[0].L;
      for (let y = 0; y < H; y++) {
        const ry = y - cy;
        for (let x = 0; x < W; x++) {
          const rx = x - cx;
          // vị trí tương ứng trong khung hiện tại
          const sx = Math.round(cx + c * rx - s * ry + m.tx), sy = Math.round(cy + s * rx + c * ry + m.ty);
          if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
          const i = y * W + x, si = sy * W + sx;
          const diff = L[si] - refL[i];
          const wgt = Math.exp(-diff * diff * inv2s); // vùng chuyển động → trọng số ~0
          if (wgt < 0.05) continue;
          const j = si * 4;
          acc[i * 3] += d[j] * wgt; acc[i * 3 + 1] += d[j + 1] * wgt; acc[i * 3 + 2] += d[j + 2] * wgt;
          wsum[i] += wgt;
        }
      }
      used++;
    }
    opts.onProgress && opts.onProgress(k + 1, N);
    await new Promise((r) => setTimeout(r, 0));
  }
  if (!acc) return null;
  const out = g.createImageData(W, H);
  const o = out.data;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const wv = wsum[i];
    o[j] = acc[i * 3] / wv; o[j + 1] = acc[i * 3 + 1] / wv; o[j + 2] = acc[i * 3 + 2] / wv; o[j + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return { canvas: cv, frames: used, noise: sigma };
}

/** Số khung theo độ rung/đặt cố định. */
export function nightFrameCount(shake, tripod) {
  if (tripod) return 16;
  if (shake > 0.5) return 6;
  if (shake > 0.25) return 8;
  return 10;
}

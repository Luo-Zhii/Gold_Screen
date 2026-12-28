// Ảnh nhóm từ loạt 5 khung: chọn khung mọi người mở mắt + nét nhất; nếu không có thì ghép mặt đẹp nhất của từng người vào khung gốc.
import { makeCanvas, ctx2d, srcSize } from '../util.js';
import { grab, sharpness } from '../analysis/frame.js';
import { clamp, lm, hasMesh, iou } from './common.js';
import { expression } from './expression.js';

// Điểm ổn định để căn mặt (viền mặt + sống mũi; không dùng mắt/miệng vì đó là phần thay).
const STABLE = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
  172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 168, 6, 197, 195, 5, 4, 1];
const MAX_ERR = 0.035; // sai số căn (RMS / bề ngang mặt)

function faceSharp(canvas, box) {
  try {
    const r = { x: clamp(box.x, 0, 1), y: clamp(box.y, 0, 1) };
    r.w = clamp(box.x + box.w, 0, 1) - r.x; r.h = clamp(box.y + box.h, 0, 1) - r.y;
    if (r.w <= 0.005 || r.h <= 0.005) return 0;
    const fr = grab(canvas, r, 64);
    return sharpness(fr.luma, fr.w, fr.h);
  } catch (_) { return 0; }
}

/** Ghép người giữa các khung theo IoU box với khung tham chiếu. people[p][k] = face | null. */
function matchPeople(frames, ref) {
  const refFaces = (frames[ref].faces || []).filter((f) => f && f.box);
  return refFaces.map((rf) => frames.map((fr, k) => {
    if (k === ref) return rf;
    let best = null, bv = 0.3;
    for (const f of fr.faces || []) { if (!f || !f.box) continue; const v = iou(rf.box, f.box); if (v > bv) { bv = v; best = f; } }
    return best;
  }));
}

function refIndex(frames) {
  let ref = 0;
  frames.forEach((f, k) => { if ((f.faces || []).length > (frames[ref].faces || []).length) ref = k; });
  return ref;
}

/**
 * frames: [{canvas, faces}] (faces chuẩn hoá theo canvas). Trả {index, allOpen, scores:[number], open:[[bool]]}.
 */
export function pickBestFrame(frames) {
  if (!frames || !frames.length) return { index: -1, allOpen: false, scores: [], open: [] };
  const ref = refIndex(frames);
  const people = matchPeople(frames, ref);
  const sharp = people.map((row) => row.map((f, k) => (f ? faceSharp(frames[k].canvas, f.box) : 0)));
  const maxSharp = sharp.map((row) => Math.max(1e-6, ...row));
  const open = frames.map((_, k) => people.map((row) => { const f = row[k]; return !!f && expression(f).ready; }));
  const scores = frames.map((fr, k) => {
    const n = people.length;
    if (!n) return 0;
    let opened = 0, openness = 0, sh = 0, sm = 0;
    people.forEach((row, p) => {
      const f = row[k];
      if (!f) return;
      const e = expression(f);
      if (e.ready) opened++;
      openness += 1 - Math.max(e.closed[0], e.closed[1]);
      sh += sharp[p][k] / maxSharp[p];
      sm += e.smile;
    });
    return (opened === n ? 1000 : 0) + opened * 100 + (openness / n) * 20 + (sh / n) * 10 + (sm / n) * 3;
  });
  let index = 0;
  scores.forEach((s, k) => { if (s > scores[index]) index = k; });
  return { index, allOpen: open[index].every(Boolean) && people.length > 0, scores, open };
}

/** Biến đổi đồng dạng (Umeyama 2D) src→dst: x' = a x − b y + tx, y' = b x + a y + ty. */
function similarity(src, dst) {
  const n = src.length;
  let mx = 0, my = 0, nx = 0, ny = 0;
  for (let i = 0; i < n; i++) { mx += src[i][0]; my += src[i][1]; nx += dst[i][0]; ny += dst[i][1]; }
  mx /= n; my /= n; nx /= n; ny /= n;
  let sxx = 0, sxy = 0, ss = 0;
  for (let i = 0; i < n; i++) {
    const x = src[i][0] - mx, y = src[i][1] - my, u = dst[i][0] - nx, v = dst[i][1] - ny;
    sxx += x * u + y * v; sxy += x * v - y * u; ss += x * x + y * y;
  }
  if (!(ss > 0)) return null;
  const a = sxx / ss, b = sxy / ss;
  const tx = nx - (a * mx - b * my), ty = ny - (b * mx + a * my);
  let e = 0;
  for (let i = 0; i < n; i++) {
    const x = a * src[i][0] - b * src[i][1] + tx, y = b * src[i][0] + a * src[i][1] + ty;
    e += (x - dst[i][0]) ** 2 + (y - dst[i][1]) ** 2;
  }
  return { a, b, tx, ty, rms: Math.sqrt(e / n), scale: Math.hypot(a, b), angle: Math.atan2(b, a) };
}

function pts(face, W, H) { return STABLE.map((i) => { const p = lm(face, i); return p ? [p.x * W, p.y * H] : null; }); }

/** Dán vùng mắt-mũi-miệng của donor (đã căn) vào out, mặt nạ elip mép mềm + cân màu nhẹ. */
function pasteFace(og, W, H, donor, T, base) {
  const P = (i) => { const p = lm(base, i); return { x: p.x * W, y: p.y * H }; };
  const er = P(33), el = P(263), brow = P(9), lip = P(17), nose = P(168), cL = P(234), cR = P(454);
  const faceW = Math.hypot(cR.x - cL.x, cR.y - cL.y);
  const ang = Math.atan2(el.y - er.y, el.x - er.x);
  const cx = nose.x, cy = (brow.y + lip.y) / 2;
  const rx = 0.44 * faceW, ry = Math.max(rx * 0.8, (Math.hypot(lip.x - brow.x, lip.y - brow.y) / 2) * 1.3);
  const R = Math.max(rx, ry) + 4;
  const bx = Math.max(0, Math.floor(cx - R)), by = Math.max(0, Math.floor(cy - R));
  const bw = Math.min(W, Math.ceil(cx + R)) - bx, bh = Math.min(H, Math.ceil(cy + R)) - by;
  if (bw < 8 || bh < 8) return false;
  const tmp = makeCanvas(bw, bh);
  const tg = ctx2d(tmp, true);
  tg.imageSmoothingEnabled = true; tg.imageSmoothingQuality = 'high';
  tg.setTransform(T.a, T.b, -T.b, T.a, T.tx - bx, T.ty - by);
  tg.drawImage(donor, 0, 0);
  tg.setTransform(1, 0, 0, 1, 0, 0);
  // cân màu: trung bình lõi elip của donor về trung bình cùng vùng ở ảnh gốc
  try {
    const dI = tg.getImageData(0, 0, bw, bh), bI = og.getImageData(bx, by, bw, bh);
    const d = dI.data, q = bI.data, ca = Math.cos(-ang), sa = Math.sin(-ang);
    const sD = [0, 0, 0], sB = [0, 0, 0];
    let n = 0;
    for (let y = 0; y < bh; y += 2) for (let x = 0; x < bw; x += 2) {
      const dx = x + bx - cx, dy = y + by - cy;
      const lx = dx * ca - dy * sa, ly = dx * sa + dy * ca;
      if ((lx / (rx * 0.7)) ** 2 + (ly / (ry * 0.7)) ** 2 > 1) continue;
      const i = (y * bw + x) * 4;
      if (d[i + 3] < 250) continue;
      for (let c = 0; c < 3; c++) { sD[c] += d[i + c]; sB[c] += q[i + c]; }
      n++;
    }
    if (n > 20) {
      const gain = sD.map((v, c) => clamp(sB[c] / Math.max(1, v), 0.88, 1.12));
      if (gain.some((v) => Math.abs(v - 1) > 0.01)) {
        for (let i = 0; i < d.length; i += 4) { d[i] *= gain[0]; d[i + 1] *= gain[1]; d[i + 2] *= gain[2]; }
        tg.putImageData(dI, 0, 0);
      }
    }
  } catch (_) { /* canvas bị taint: bỏ qua cân màu */ }
  tg.globalCompositeOperation = 'destination-in';
  tg.save();
  tg.translate(cx - bx, cy - by); tg.rotate(ang); tg.scale(1, ry / rx);
  const gr = tg.createRadialGradient(0, 0, rx * 0.62, 0, 0, rx);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  tg.fillStyle = gr;
  tg.fillRect(-rx - 2, -rx - 2, 2 * rx + 4, 2 * rx + 4);
  tg.restore();
  og.drawImage(tmp, bx, by);
  tmp.width = 0; tmp.height = 0;
  return true;
}

/**
 * Ghép mặt mở mắt từ khung khác vào khung gốc cho người đang nhắm mắt.
 * Trả {canvas, replaced, needed, confidence 0..1}. Không cần ghép → canvas = canvas của khung gốc (không sao chép).
 */
export function compositeBestFaces(frames, baseIndex = null, { maxErr = MAX_ERR } = {}) {
  if (!frames || !frames.length) return { canvas: null, replaced: 0, needed: 0, confidence: 0 };
  const bi = baseIndex == null || baseIndex < 0 ? pickBestFrame(frames).index : baseIndex;
  const base = frames[bi];
  const people = matchPeople(frames, bi);
  const needIdx = people.map((row, p) => (row[bi] && !expression(row[bi]).ready ? p : -1)).filter((p) => p >= 0);
  if (!needIdx.length) return { canvas: base.canvas, replaced: 0, needed: 0, confidence: 1 };
  const { w: W, h: H } = srcSize(base.canvas);
  const out = makeCanvas(W, H);
  const og = ctx2d(out, true);
  og.drawImage(base.canvas, 0, 0, W, H);
  let replaced = 0;
  const confs = [];
  for (const p of needIdx) {
    const bf = people[p][bi];
    if (!hasMesh(bf)) continue;
    const cands = people[p].map((f, k) => ({ f, k })).filter(({ f, k }) => k !== bi && f && hasMesh(f) && expression(f).ready);
    cands.sort((u, v) => {
      const eu = expression(u.f), ev = expression(v.f);
      const ou = 1 - Math.max(...eu.closed), ov = 1 - Math.max(...ev.closed);
      return ov - ou || faceSharp(frames[v.k].canvas, v.f.box) - faceSharp(frames[u.k].canvas, u.f.box);
    });
    const bPts = pts(bf, W, H);
    const faceWpx = Math.hypot((lm(bf, 454).x - lm(bf, 234).x) * W, (lm(bf, 454).y - lm(bf, 234).y) * H) || 1;
    for (const { f, k } of cands) {
      const { w: dW, h: dH } = srcSize(frames[k].canvas);
      const dPts = pts(f, dW, dH);
      const src = [], dst = [];
      for (let i = 0; i < STABLE.length; i++) if (dPts[i] && bPts[i]) { src.push(dPts[i]); dst.push(bPts[i]); }
      if (src.length < 12) continue;
      const T = similarity(src, dst);
      if (!T) continue;
      const err = T.rms / faceWpx;
      if (err > maxErr || Math.abs(T.scale - 1) > 0.25 || Math.abs(T.angle) > 0.26) continue;
      if (pasteFace(og, W, H, frames[k].canvas, T, bf)) {
        replaced++;
        confs.push(clamp(1 - err / maxErr, 0, 1) * 0.6 + 0.4);
        break;
      }
    }
  }
  if (!replaced) { out.width = 0; out.height = 0; return { canvas: base.canvas, replaced: 0, needed: needIdx.length, confidence: 0 }; }
  const confidence = (confs.reduce((s, v) => s + v, 0) / confs.length) * (replaced / needIdx.length);
  return { canvas: out, replaced, needed: needIdx.length, confidence };
}

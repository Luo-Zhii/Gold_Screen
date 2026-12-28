// Đọc ánh sáng trên mặt từ khung luma nhỏ: hướng sáng, kiểu đánh sáng, độ tương phản, đốm sáng trong mắt, nắng gắt.
import { clamp, lm, hasMesh, hasIris, faceGeom, lumaReader } from './common.js';

// Vùng mẫu: chỉ số FaceMesh + toạ độ dự phòng theo box (fx, fy). "L"/"R" = trái/phải ẢNH.
const REG = {
  cheekL: [[50, 205, 187, 123], [0.22, 0.62]],
  cheekR: [[280, 425, 411, 352], [0.78, 0.62]],
  outerL: [[234, 93, 132], [0.08, 0.55]],
  outerR: [[454, 323, 361], [0.92, 0.55]],
  triL: [[118, 119, 100], [0.36, 0.56]],   // tam giác Rembrandt dưới mắt, cạnh mũi
  triR: [[347, 348, 329], [0.64, 0.56]],
  forehead: [[151, 108, 337, 9], [0.5, 0.16]],
  noseTip: [[1, 4], [0.5, 0.6]],
  underNose: [[164, 167, 393], [0.5, 0.72]],
  chin: [[199, 175], [0.5, 0.92]],
  underEyeL: [[230, 229, 231], [0.32, 0.46]],
  underEyeR: [[450, 449, 451], [0.68, 0.46]],
};

const st = (a, b) => Math.log2((a + 0.02) / (b + 0.02)); // chênh lệch theo stop

function sampleRegions(face, R, rPx) {
  const b = face.box, mesh = hasMesh(face);
  const out = {};
  for (const [name, [idx, [fx, fy]]] of Object.entries(REG)) {
    let s = 0, n = 0;
    if (mesh) for (const i of idx) { const p = lm(face, i); if (p) { s += R.disc(p.x, p.y, rPx); n++; } }
    out[name] = n ? s / n : R.disc(b.x + fx * b.w, b.y + fy * b.h, rPx);
  }
  return out;
}

/** Đốm sáng trong mống mắt (468–472, 473–477). null = không đủ phân giải / không có điểm mống mắt. */
function catchlight(face, luma, w, h, R) {
  if (!hasIris(face)) return null;
  let found = false, checked = 0;
  for (const [c, ring] of [[468, [469, 470, 471, 472]], [473, [474, 475, 476, 477]]]) {
    const pc = lm(face, c);
    if (!pc) continue;
    let r = 0;
    for (const i of ring) { const q = lm(face, i); if (q) r += Math.hypot((q.x - pc.x) * w, (q.y - pc.y) * h); }
    r /= ring.length;
    if (r < 1.2) continue;
    checked++;
    let mx = 0, s = 0, n = 0;
    const cx = pc.x * w, cy = pc.y * h;
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const v = R.at(cx + dx, cy + dy);
      mx = Math.max(mx, v); s += v; n++;
    }
    if (n && mx > 0.55 && mx - s / n > 0.18) found = true;
  }
  return checked ? found : null;
}

/**
 * @param luma Float32Array 0..1 (grab) hoặc Uint8Array; w,h kích thước khung luma
 * @param face { box, landmarks?, turn? } chuẩn hoá theo cùng khung
 * @returns {{dir:{x,y}, pattern, side:'broad'|'short'|null, contrast:number, catchlight:boolean|null, harsh:boolean, backlit:boolean, faceLuma:number, score:number, tip:{key,prio}|null}}
 *   dir: hướng ánh sáng ĐẾN TỪ (x>0 từ phải ảnh, y<0 từ trên). contrast: chênh hai bên mặt (stop).
 */
export function analyzeFaceLight(luma, w, h, face) {
  const g = faceGeom(face);
  if (!luma || !w || !h || !g) return null;
  const R = lumaReader(luma, w, h);
  const rPx = Math.max(0.8, g.w * w * 0.05);
  const S = sampleRegions(face, R, rPx);
  const cl = (S.cheekL * 2 + S.outerL) / 3, cr = (S.cheekR * 2 + S.outerR) / 3;
  const side = Math.abs(st(cr, cl));
  const litR = cr >= cl;
  const lower = (S.underNose + S.chin) / 2;
  const dir = { x: clamp(st(cr, cl) / 2, -1, 1), y: clamp(-st(S.forehead, lower) / 2, -1, 1) };
  const faceLuma = (S.cheekL + S.cheekR + S.forehead + S.noseTip + S.chin) / 5;

  // nền quanh đầu: dải trên đầu + hai bên
  const b = face.box;
  const bg = (R.rect(b.x - 0.5 * b.w, Math.max(0, g.top - 0.6 * b.h), b.x + 1.5 * b.w, Math.max(0.02, g.top))
    + R.rect(Math.max(0, b.x - 0.7 * b.w), b.y, Math.max(0.01, b.x - 0.1 * b.w), b.y + b.h)
    + R.rect(Math.min(0.99, b.x + 1.1 * b.w), b.y, Math.min(1, b.x + 1.7 * b.w), b.y + b.h)) / 3;
  const backlit = bg - faceLuma > 0.18 && faceLuma < bg * 0.75;
  const underEye = (S.underEyeL + S.underEyeR) / 2;
  const harsh = Math.max(S.forehead, S.noseTip) > 0.72 && st(S.forehead, underEye) > 1.0 && st(S.noseTip, S.underNose) > 0.8 && dir.y < -0.15;

  let pattern, sideKind = null;
  if (backlit) pattern = 'backlit';
  else if (side < 0.3) pattern = dir.y < -0.15 && st(S.noseTip, S.underNose) > 0.5 ? 'butterfly' : 'flat';
  else {
    const triShadow = litR ? S.triL : S.triR, outerShadow = litR ? S.outerL : S.outerR, cheekShadow = litR ? S.cheekL : S.cheekR;
    const triLit = st(triShadow, Math.min(outerShadow, cheekShadow)) > 0.5;
    if (side > 1.6 && !triLit) pattern = 'split';
    else pattern = triLit && side > 0.7 ? 'rembrandt' : 'loop';
    if (Math.abs(g.turn) > 0.2) {
      // mặt nhìn sang phải ảnh → má gần máy là má trái ảnh
      const nearIsL = g.turn > 0;
      sideKind = (litR ? !nearIsL : nearIsL) ? 'broad' : 'short';
      if (pattern === 'loop') pattern = sideKind;
    }
  }
  const catchl = catchlight(face, luma, w, h, R);

  const BASE = { flat: 70, loop: 90, rembrandt: 92, short: 92, broad: 76, butterfly: 86, split: 62, backlit: 55 };
  let score = BASE[pattern] ?? 70;
  if (harsh) score -= 25;
  if (faceLuma < 0.22) score -= 20;
  if (faceLuma > 0.85) score -= 10;
  if (catchl === false) score -= 5;

  let tip = null;
  if (backlit && faceLuma < 0.45) tip = { key: 'pt.light_backlit', prio: 45 };
  else if (harsh) tip = { key: 'pt.light_harsh', prio: 45 };
  else if (faceLuma < 0.22) tip = { key: 'pt.light_dim', prio: 35 };
  else if (pattern === 'split' && side > 2) tip = { key: 'pt.light_split', prio: 25 };
  else if (catchl === false) tip = { key: 'pt.light_catch', prio: 10 };

  return { dir, pattern, side: sideKind, contrast: side, catchlight: catchl, harsh, backlit, faceLuma, score: clamp(Math.round(score), 0, 100), tip };
}

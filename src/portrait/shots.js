// Cỡ cảnh chân dung + luật cắt khung: đường mắt, khoảng trên đầu, mép dưới, không cắt ở khớp, chừa chỗ phía mặt nhìn.
import { clamp, P, pv, inside, faceGeom, bodyLevels, yOf, cOf, CANON } from './common.js';

/**
 * Mỗi cỡ cảnh:
 *  bottom: [min, ideal, max] mép dưới theo đơn vị đầu (đỉnh đầu 0, cằm 1, vai 1.4, ngực 2, eo 2.9, hông 3.6, giữa đùi 4.4, gối 5.3, cổ chân 7.1, bàn chân 7.5)
 *  eye: [min, ideal, max] đường mắt tính từ mép trên (phần chiều cao khung) hoặc null
 *  headroom: [min, max] khoảng trống trên đỉnh đầu (phần chiều cao khung)
 *  topCut: được phép cắt tóc/đỉnh đầu (chỉ qua trán, không qua lông mày)
 *  lead: khoảng lệch tâm khi mặt quay nghiêng (phần bề ngang khung)
 */
export const SHOTS = [
  { id: 'headshot', bottom: [1.7, 1.95, 2.35], eye: [0.3, 0.36, 0.42], headroom: [0.02, 0.1], topCut: true, lead: 0.08 },
  { id: 'half', bottom: [3.1, 3.3, 3.9], eye: [0.24, 0.3, 0.36], headroom: [0.04, 0.12], topCut: false, lead: 0.12 },
  { id: 'three_quarter', bottom: [4.15, 4.6, 5.0], eye: [0.15, 0.22, 0.3], headroom: [0.04, 0.12], topCut: false, lead: 0.15 },
  { id: 'full', bottom: [7.6, 7.75, 8.3], eye: null, headroom: [0.04, 0.12], topCut: false, lead: 0.15 },
  { id: 'environment', bottom: [7.6, 9.5, 30], eye: null, headroom: [0.06, 0.6], topCut: false, lead: 0.17, maxBodyFrac: 0.6 },
];
export const SHOT_BY_ID = Object.fromEntries(SHOTS.map((s) => [s.id, s]));
export const SHOT_IDS = SHOTS.map((s) => s.id);

// Không cắt mép dưới ngang các mốc này (đơn vị đầu); dải ±0,13 đầu.
const JOINTS = [
  { c: 1.0, key: 'pt.cut_chin' }, { c: 1.2, key: 'pt.cut_neck' }, { c: CANON.waist, key: 'pt.cut_waist' },
  { c: CANON.knee, key: 'pt.cut_knee' }, { c: CANON.ankle, key: 'pt.cut_ankle' },
];
const JOINT_BAND = 0.13;
const HEADSHOT_PURPOSES = ['cv', 'linkedin', 'id', 'headshot', 'avatar', 'profile'];

const shotOf = (s) => (typeof s === 'string' ? SHOT_BY_ID[s] : s) || SHOT_BY_ID.half;

/** Gợi ý cỡ cảnh từ phần cơ thể đang thấy trong khung. */
export function suggestShot({ face, pose = null, purpose = null } = {}) {
  if (purpose && HEADSHOT_PURPOSES.includes(purpose)) return 'headshot';
  const g = faceGeom(face);
  if (!g) return pose && pv(pose, P.L_ANK) && pv(pose, P.R_ANK) ? 'full' : 'half';
  const L = bodyLevels(g, pose);
  const cBottom = cOf(L, 1);
  const headFrac = g.chin - g.top;
  if (cBottom >= 7.55) return headFrac < 0.075 ? 'environment' : 'full';
  if (cBottom >= 4.3) return 'three_quarter';
  if (cBottom >= 3.0) return 'half';
  return 'headshot';
}

function ctxOf(face, pose) {
  const g = faceGeom(face);
  if (!g) return null;
  return { g, L: bodyLevels(g, pose), pose };
}

/**
 * Chấm một khung cắt (chuẩn hoá theo ảnh). aspect = W/H của ẢNH (để quy đổi ngang/dọc ra cùng đơn vị).
 * live = true: khung là toàn bộ khung ngắm (mẹo "lùi/tiến"); false: khung cắt hậu kỳ.
 */
function evaluate(C, crop, shot, aspect, live) {
  const { g, L, pose } = C;
  const tips = [];
  let pen = 0;
  const add = (key, p, extra) => { p = Math.max(0, p); pen += p; if (key) tips.push({ key, prio: Math.round(clamp(20 + p * 2, 1, 99)), ...extra }); };
  const bottom = crop.y + crop.h;
  const headH = Math.max(1e-4, g.chin - g.top);

  // 1. đỉnh đầu / khoảng trên đầu
  const hr = (g.top - crop.y) / crop.h;
  let headTip = false;
  if (hr < 0) {
    const depth = (crop.y - g.top) / Math.max(1e-4, g.brow - g.top); // 0 đỉnh đầu → 1 lông mày
    if (shot.topCut && depth <= 0.45) add(null, 3 + depth * 8);
    else { add('pt.head_cut', 30 + 40 * Math.min(1, depth), { dir: 'up' }); headTip = true; }
  } else if (hr < shot.headroom[0]) { add('pt.headroom_less', (shot.headroom[0] - hr) * 250, { dir: 'up' }); headTip = true; }
  else if (hr > shot.headroom[1]) { add('pt.headroom_more', Math.min(30, (hr - shot.headroom[1]) * 120), { dir: 'down' }); headTip = true; }

  // 2. đường mắt ~1/3 trên
  if (shot.eye) {
    const e = (g.eyeY - crop.y) / crop.h;
    const d = e < shot.eye[0] ? shot.eye[0] - e : e > shot.eye[2] ? e - shot.eye[2] : 0;
    if (d > 0) add(headTip ? null : 'pt.eyes_third', Math.min(20, d * 150), { dir: e < shot.eye[0] ? 'up' : 'down' });
  }

  // 3. mép dưới so với cỡ cảnh
  const cb = cOf(L, bottom);
  if (cb < shot.bottom[0]) add(live ? 'pt.move_back' : null, Math.min(30, (shot.bottom[0] - cb) * 25));
  else if (cb > shot.bottom[2]) add(live ? 'pt.move_closer' : null, Math.min(30, (cb - shot.bottom[2]) * 12));
  if (shot.maxBodyFrac) {
    const frac = (yOf(L, CANON.sole) - g.top) / crop.h;
    if (frac > shot.maxBodyFrac) add(live ? 'pt.move_back' : null, Math.min(20, (frac - shot.maxBodyFrac) * 60));
  }

  // 4. không cắt ngang khớp ở mép dưới
  if (cb < CANON.sole + 0.2) {
    for (const j of JOINTS) if (Math.abs(cb - j.c) < JOINT_BAND) { add(j.key, 18, { dir: cb < j.c ? 'down' : 'up' }); break; }
  }

  // 5. khuỷu/cổ tay chạm mép; bàn tay, ngón tay bị cắt
  if (pose) {
    const bandY = JOINT_BAND * headH, bandX = bandY / Math.max(0.2, aspect);
    const near = (p) => {
      const inY = p.y >= crop.y && p.y <= bottom, inX = p.x >= crop.x && p.x <= crop.x + crop.w;
      return (inX && Math.abs(p.y - bottom) < bandY) || (inY && (Math.abs(p.x - crop.x) < bandX || Math.abs(p.x - crop.x - crop.w) < bandX));
    };
    let jointHit = tips.some((t) => t.key.startsWith('pt.cut_'));
    for (const [i, key] of [[P.L_EL, 'pt.cut_elbow'], [P.R_EL, 'pt.cut_elbow'], [P.L_WR, 'pt.cut_wrist'], [P.R_WR, 'pt.cut_wrist']]) {
      if (jointHit) break;
      const p = pv(pose, i, 0.6);
      if (p && near(p)) { add(key, 14); jointHit = true; }
    }
    let handCut = false;
    for (const side of [[P.L_EL, P.L_WR, [P.L_PINKY, P.L_INDEX, P.L_THUMB]], [P.R_EL, P.R_WR, [P.R_PINKY, P.R_INDEX, P.R_THUMB]]]) {
      if (handCut) break;
      const el = pv(pose, side[0], 0.5), wr = pv(pose, side[1], 0.5);
      const fingers = side[2].map((i) => pv(pose, i, 0.3)).filter(Boolean);
      if (wr && inside(wr, crop) && fingers.some((f) => !inside(f, crop))) handCut = true;
      else if (el && inside(el, crop) && wr && !inside(wr, crop) && inside(wr, crop, 0.08)) handCut = true;
    }
    if (handCut) add('pt.hand_cut', 12);
    if (shot.id === 'full' || shot.id === 'environment') {
      const feet = [P.L_HEEL, P.R_HEEL, P.L_FOOT, P.R_FOOT].map((i) => pv(pose, i, 0.3)).filter(Boolean);
      if (feet.some((f) => f.y > bottom - 0.005)) add('pt.feet_cut', 15, { dir: 'up' });
    }
  }

  // 6. chừa chỗ phía mặt nhìn (dir = hướng NGƯỜI cần dịch trong khung)
  const fx = (g.cx - crop.x) / crop.w;
  const s = Math.abs(g.turn) > 0.2 ? Math.sign(g.turn) : 0;
  if (s) {
    const target = 0.5 - s * shot.lead;
    const d = Math.abs(fx - target);
    if (d > 0.08) add('pt.lead_room', Math.min(20, (d - 0.08) * 80), { dir: fx > target ? 'left' : 'right' });
  } else if (shot.id === 'environment') {
    const target = fx < 0.5 ? 1 / 3 : 2 / 3;
    const d = Math.abs(fx - target);
    if (d > 0.12 && Math.abs(fx - 0.5) > 0.06) add(null, Math.min(10, (d - 0.12) * 40));
  } else {
    const d = Math.abs(fx - 0.5);
    if (d > 0.12) add('pt.center', Math.min(15, (d - 0.12) * 60), { dir: fx > 0.5 ? 'left' : 'right' });
  }
  tips.sort((a, b) => b.prio - a.prio);
  return { score: Math.round(clamp(100 - pen, 0, 100)), tips, bottomC: cb };
}

/** Chấm khung ngắm hiện tại (toàn khung). opts.aspect = W/H khung. */
export function framingScore(face, pose, shot, { aspect = 0.75 } = {}) {
  const C = ctxOf(face, pose);
  if (!C) return { score: 0, tips: [{ key: 'pt.no_face', prio: 100 }], shot: shotOf(shot).id };
  const S = shotOf(shot);
  const r = evaluate(C, { x: 0, y: 0, w: 1, h: 1 }, S, aspect, true);
  return { ...r, shot: S.id };
}

/**
 * Khung cắt đẹp nhất cho cỡ cảnh (hậu kỳ). imgAspect = W/H ảnh; opts.aspect = W/H khung ra (mặc định = ảnh).
 * Trả { x, y, w, h (chuẩn hoá theo ảnh), score, tips }.
 */
export function shotCrop(face, pose, shot, imgAspect, { aspect = imgAspect } = {}) {
  const C = ctxOf(face, pose);
  const hMax = Math.min(1, imgAspect / aspect);
  const full = { x: (1 - (hMax * aspect) / imgAspect) / 2, y: (1 - hMax) / 2, w: (hMax * aspect) / imgAspect, h: hMax };
  if (!C) return { ...full, score: 0, tips: [] };
  const S = shotOf(shot);
  const { g, L } = C;
  const headH = Math.max(1e-4, g.chin - g.top);
  const hMin = Math.min(hMax, Math.max(0.12, headH * 1.5));
  let best = null;
  const tryCrop = (hc, top) => {
    const w = (hc * aspect) / imgAspect;
    const y = clamp(top, 0, 1 - hc);
    const s = Math.abs(g.turn) > 0.2 ? Math.sign(g.turn) : 0;
    const tx = s ? 0.5 - s * S.lead : 0.5;
    const x = clamp(g.cx - tx * w, 0, 1 - w);
    const crop = { x, y, w, h: hc };
    const r = evaluate(C, crop, S, imgAspect, false);
    const sc = r.score + 4 * (hc / hMax); // ưu tiên khung lớn (giữ độ phân giải)
    if (!best || sc > best.sc) best = { sc, crop, r };
  };
  const STEPS = 28;
  for (let k = 0; k <= STEPS; k++) {
    const hc = hMax - ((hMax - hMin) * k) / STEPS;
    const tops = [
      g.top - ((S.headroom[0] + S.headroom[1]) / 2) * hc,
      yOf(L, S.bottom[1]) - hc,
      S.eye ? g.eyeY - S.eye[1] * hc : null,
    ].filter((v) => v != null);
    for (const t0 of tops) for (const d of [-0.03, 0, 0.03]) tryCrop(hc, t0 + d * hc);
  }
  return { ...best.crop, score: best.r.score, tips: best.r.tips };
}

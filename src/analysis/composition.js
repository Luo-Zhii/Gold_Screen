// Chấm điểm bố cục 0–100 + chọn lưới + một gợi ý ưu tiên + tự cắt khung.
// Ngưỡng/trọng số: docs/composition-rules.md (§2, §4.2, §4.3).
import { clamp } from '../util.js';
import { peopleOf, ASPECT_VAL, ASPECT_FOR } from './scene.js';

const T1 = 1 / 3, T2 = 2 / 3, P1 = 0.382, P2 = 0.618;
const SPIRAL = [[0.724, 0.276], [0.276, 0.276], [0.724, 0.724], [0.276, 0.724]];

const W = {
  portrait: { P: 15, H: 18, L: 10, C: 20, F: 10, T: 5, K: 0, E: 7, B: 5, X: 10, G: 0, A: 0 },
  group: { P: 8, H: 10, L: 0, C: 15, F: 10, T: 5, K: 0, E: 7, B: 5, X: 10, G: 30, A: 0 },
  selfie: { P: 10, H: 20, L: 5, C: 10, F: 20, T: 5, K: 0, E: 5, B: 0, X: 25, G: 0, A: 0 },
  landscape: { P: 20, H: 0, L: 5, C: 0, F: 5, T: 25, K: 0, E: 10, B: 20, X: 15, G: 0, A: 0 },
  object: { P: 20, H: 0, L: 0, C: 0, F: 20, T: 5, K: 0, E: 15, B: 10, X: 15, G: 0, A: 15 },
  architecture: { P: 20, H: 0, L: 0, C: 0, F: 10, T: 15, K: 30, E: 10, B: 5, X: 10, G: 0, A: 0 },
};
W.food = W.object;
W.night = { ...W.landscape, X: 5, T: 30 };
W.other = { P: 25, H: 0, L: 0, C: 0, F: 15, T: 15, K: 0, E: 15, B: 20, X: 10, G: 0, A: 0 };

const lin = (d, good, zero) => (d <= good ? 1 : d >= zero ? 0 : 1 - (d - good) / (zero - good));
const rangeScore = (v, lo, hi, fall) => (v >= lo && v <= hi ? 1 : clamp(1 - (v < lo ? lo - v : v - hi) / fall, 0, 1));

// ---------------------------------------------------------------- đặc trưng
/** Tóm tắt đặc trưng từ phân tích A (toạ độ chuẩn hoá theo khung đang xét). */
export function features(A) {
  const P = peopleOf(A);
  const persons = [];
  for (const f of P.faces) {
    const L = f.landmarks;
    let eye, mouth, chin;
    if (L && L.length > 300) {
      eye = { x: (L[33].x + L[263].x) / 2, y: (L[33].y + L[263].y) / 2 };
      mouth = { x: (L[13].x + L[14].x) / 2, y: (L[13].y + L[14].y) / 2 };
      chin = L[152];
    } else {
      eye = { x: f.box.x + f.box.w / 2, y: f.box.y + f.box.h * 0.38 };
      mouth = { x: eye.x, y: f.box.y + f.box.h * 0.75 };
      chin = { x: eye.x, y: f.box.y + f.box.h };
    }
    const headTop = eye.y - 1.45 * Math.max(0.005, mouth.y - eye.y) * 1.25;
    const pose = matchPose(P.poses, f.box);
    persons.push({ face: f, pose, eye, headTop, chin, turn: f.turn || 0, blink: f.blink || [0, 0], area: f.box.w * f.box.h });
  }
  for (const p of P.poses) {
    if (persons.some((q) => q.pose === p)) continue;
    const n = p[0];
    if ((n.v ?? 1) < 0.4 && !(p[11].v > 0.5)) continue;
    const eye = { x: (p[2].x + p[5].x) / 2 || n.x, y: (p[2].y + p[5].y) / 2 || n.y };
    const sh = Math.abs(p[11].x - p[12].x) || 0.1;
    persons.push({ face: null, pose: p, eye, headTop: eye.y - sh * 0.55, chin: { x: n.x, y: n.y + sh * 0.35 }, turn: 0, blink: [0, 0], area: sh * sh });
  }
  persons.sort((a, b) => b.area - a.area);
  for (const q of persons) {
    q.shot = shotOf(q);
    q.box = personBox(q);
  }
  // chủ thể khi không có người
  let subject = null;
  const objs = (A.objects || []).filter((o) => o.label !== 'person' && o.box.w * o.box.h > 0.01).sort((a, b) => b.score * b.box.w * b.box.h - a.score * a.box.w * a.box.h);
  if (objs.length) {
    const o = objs[0].box;
    subject = { x: o.x + o.w / 2, y: o.y + o.h / 2, box: o, src: 'object' };
  } else if (A.sal && A.sal.box) {
    const b = A.sal.box;
    subject = { x: A.sal.cx * 0.5 + (b.x + b.w / 2) * 0.5, y: A.sal.cy * 0.5 + (b.y + b.h / 2) * 0.5, box: b, src: 'saliency' };
  }
  const sensorsOk = A.sensors && A.sensors.available && Math.abs(A.sensors.pitch) < 60;
  let tilt = null, tiltSrc = null;
  if (sensorsOk) { tilt = A.sensors.roll; tiltSrc = 'sensor'; } else if (A.lines && A.lines.horizon && A.lines.horizon.strength > 0.6) { tilt = -A.lines.horizon.tilt; tiltSrc = 'image'; } else if (A.lines && A.lines.tiltVert != null) { tilt = -A.lines.tiltVert; tiltSrc = 'image'; }
  return {
    persons, subject, horizon: A.lines ? A.lines.horizon : null, lines: A.lines, tilt, tiltSrc,
    pitch: A.sensors && A.sensors.available ? A.sensors.pitch : null,
    sal: A.sal, exp: A.exp, clutter: A.clutter ?? 0, sky: A.sky ?? 0,
  };
}

function matchPose(poses, box) {
  let best = null, bd = Infinity;
  for (const p of poses || []) {
    const n = p[0];
    const d = Math.hypot(n.x - (box.x + box.w / 2), n.y - (box.y + box.h / 2));
    if (d < bd && d < Math.max(box.w, box.h)) { bd = d; best = p; }
  }
  return best;
}

function vis(p, i) { return p && p[i] && (p[i].v ?? 1) > 0.5; }
function shotOf(q) {
  const p = q.pose;
  if (p) {
    if (vis(p, 27) || vis(p, 28)) return 'full';
    if (vis(p, 23) || vis(p, 24)) return 'medium';
  }
  if (q.face && q.face.box.h > 0.22) return 'closeup';
  return p ? 'medium' : 'closeup';
}
function personBox(q) {
  let x0 = 1, y0 = q.headTop, x1 = 0, y1 = q.chin.y;
  if (q.face) { const b = q.face.box; x0 = b.x; x1 = b.x + b.w; y1 = Math.max(y1, b.y + b.h); }
  if (q.pose) for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
    const k = q.pose[i];
    if (!k || (k.v ?? 1) < 0.3) continue;
    x0 = Math.min(x0, k.x); x1 = Math.max(x1, k.x); y1 = Math.max(y1, k.y);
  }
  if (x1 < x0) { x0 = q.eye.x - 0.1; x1 = q.eye.x + 0.1; }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// ---------------------------------------------------------------- biến đổi khung
const ID = { x: 0, y: 0, w: 1, h: 1 };
function mkT(rect) {
  const r = rect || ID;
  return { x: (v) => (v - r.x) / r.w, y: (v) => (v - r.y) / r.h, sx: (v) => v / r.w, sy: (v) => v / r.h, r };
}

// ---------------------------------------------------------------- chấm điểm
/**
 * @param F  features()
 * @param scene tên cảnh
 * @param opts {rect, aspect(w/h của khung), live:boolean}
 * @returns {score, comps, tips:[{key,vars,prio,dir,from,to}], guide:{type,orient,target,horizonY}, ready}
 */
export function evaluate(F, scene, opts = {}) {
  const T = mkT(opts.rect);
  const w = W[scene] || W.other;
  const S = {};
  const tips = [];
  const tip = (key, prio, extra = {}) => tips.push({ key, prio, ...extra });
  let cap = 100;
  const people = F.persons.length ? F.persons : null;
  const q = people ? people[0] : null;
  const guide = { type: 'thirds', orient: 0, target: null, horizonY: null };

  if (q && ['portrait', 'group', 'selfie'].includes(scene)) {
    // --- vị trí theo trục ngang (mắt/ thân người)
    const ex = T.x(q.eye.x), ey = T.y(q.eye.y);
    const frontal = Math.abs(q.turn) < 0.25;
    const lines = [T1, P1, P2, T2];
    let bestX = lines[0], bd = 9;
    // nếu đang nhìn nghiêng: chỉ xét đường ở phía sau hướng nhìn (để chừa khoảng trước mặt)
    for (const lx of lines) {
      if (!frontal && q.turn > 0 && lx > 0.5) continue;
      if (!frontal && q.turn < 0 && lx < 0.5) continue;
      const d = Math.abs(ex - lx);
      if (d < bd) { bd = d; bestX = lx; }
    }
    const centerOk = frontal && (q.shot !== 'full' || scene === 'group');
    const sThird = lin(bd, 0.04, 0.15), sCenter = centerOk ? lin(Math.abs(ex - 0.5), 0.02, 0.12) : 0;
    const useCenter = scene === 'group' || (sCenter > sThird && centerOk);
    S.P = Math.max(sThird, sCenter);
    guide.type = useCenter ? 'center' : (Math.abs(bestX - 0.5) < 0.14 ? 'phi' : 'thirds');
    const tx = useCenter ? 0.5 : bestX;
    // --- headroom + đường mắt
    const ranges = { closeup: [0.02, 0.14, 0.28, 0.42], medium: [0.04, 0.12, 0.15, 0.33], full: [0.04, 0.12, 0.08, 0.22] }[q.shot];
    const head = T.y(q.headTop);
    const sHead = rangeScore(head, ranges[0], ranges[1], 0.1);
    const sEye = rangeScore(ey, ranges[2], ranges[3], 0.1);
    S.H = 0.5 * sHead + 0.5 * sEye;
    const ty = clamp(ey, ranges[2], ranges[3]);
    guide.target = { x: tx, y: q.shot === 'closeup' ? Math.min(ty, T1 + 0.03) : ty };
    if (q.shot === 'closeup' && ey > 0.45) guide.target.y = 0.36;
    // --- mặt bị cắt
    if (q.face) {
      const b = q.face.box;
      const fx0 = T.x(b.x), fx1 = T.x(b.x + b.w), fy0 = T.y(q.headTop), fy1 = T.y(b.y + b.h);
      if (fx0 < -0.01 || fx1 > 1.01 || fy1 > 1.01 || T.y(b.y) < -0.02) { cap = Math.min(cap, 40); tip('g.cut_head', 100, { dir: 'out' }); }
      else if (fy0 < -0.005) tip('g.headroom_more', 55 + w.H, { dir: 'down' });
    }
    if (head > ranges[1] + 0.05 && q.shot !== 'full') tip('g.headroom_less', 25 + w.H * (1 - sHead), { dir: 'up' });
    else if (head < ranges[0] && head > -0.005) tip('g.headroom_more', 30 + w.H * (1 - sHead), { dir: 'down' });
    // --- lead room
    if (!frontal && w.L) {
      const fx = T.x(q.face ? q.face.box.x + q.face.box.w / 2 : q.eye.x);
      const front = q.turn > 0 ? 1 - fx : fx;
      const lo = Math.abs(q.turn) > 0.6 ? 0.62 : 0.58, hi = Math.abs(q.turn) > 0.6 ? 0.75 : 0.72;
      S.L = rangeScore(front, lo, hi, 0.25);
      if (front < lo - 0.04) tip('g.lead', 20 + w.L * 2 * (1 - S.L), { dir: q.turn > 0 ? 'left' : 'right' });
    } else if (w.L) S.L = 1;
    // --- đường cắt cơ thể
    if (q.pose) {
      const c = cropLines(q.pose, T);
      S.C = c.score;
      if (c.bad) tip(c.bad, 30 + w.C * (1 - c.score) * 1.5, { dir: c.fix });
      if (q.shot === 'full' && c.feet) tip('g.cut_feet', 40, { dir: 'out' });
    } else S.C = 1;
    // --- độ lấp
    if (scene === 'selfie' && q.face) {
      const fw = T.sx(q.face.box.w);
      S.F = rangeScore(fw, 0.3, 0.55, 0.2);
      if (fw > 0.6) tip('g.selfie_far', 40 + w.F, { dir: 'out' });
      if (F.pitch != null && F.pitch < -12) tip('g.selfie_high', 18, { dir: 'up' });
    } else if (scene === 'group') {
      const gb = groupBox(people, T);
      S.F = rangeScore(gb.w, 0.6, 0.9, 0.3);
      if (gb.x0 < 0.01 || gb.x1 > 0.99) tip('g.group_fit', 60, { dir: 'out' });
      else if (gb.w < 0.45) tip('g.closer', 25, { dir: 'in' });
      S.G = groupScore(people, T);
      if (S.G < 0.6 && gb.gap > 1.6) tip('g.group_tight', 30);
      if (people.some((p) => p.face && (T.x(p.face.box.x) < 0 || T.x(p.face.box.x + p.face.box.w) > 1))) { cap = Math.min(cap, 45); tip('g.cut_person', 80, { dir: 'out' }); }
    } else {
      const bh = T.sy(q.box.h);
      const want = q.shot === 'full' ? [0.7, 0.9] : q.shot === 'medium' ? [0.55, 0.9] : [0.25, 0.45];
      const v = q.shot === 'closeup' && q.face ? T.sy(q.face.box.h) : bh;
      S.F = rangeScore(v, want[0], want[1], 0.25);
      if (v < want[0] - 0.12) tip('g.closer', 15 + w.F * (1 - S.F), { dir: 'in' });
      else if (v > want[1] + 0.08 && q.shot !== 'closeup') tip('g.back', 15 + w.F * (1 - S.F), { dir: 'out' });
    }
    // --- vị trí
    if (S.P < 0.75 && guide.target) tip('g.face_point', 18 + w.P * (1 - S.P) * 1.4, { from: { x: ex, y: ey }, to: guide.target });
    // --- mắt nhắm
    if (q.face && opts.live && (q.blink[0] + q.blink[1]) / 2 > 0.55) tip('g.eyes', 35);
  } else {
    // ----- không có người: chủ thể / chân trời / kiến trúc
    const sub = F.subject;
    const hz = F.horizon;
    if ((scene === 'landscape' || scene === 'night') && hz) {
      const y = T.y(hz.y);
      // trời nhiều chi tiết (saliency nửa trên) → chân trời thấp (2/3), ngược lại cao (1/3)
      const upper = salMass(F.sal, T, 0, 0, 1, y), lower = salMass(F.sal, T, 0, y, 1, 1);
      const wantY = upper > lower * 1.3 ? T2 : lower > upper * 1.3 ? T1 : (Math.abs(y - T1) < Math.abs(y - T2) ? T1 : T2);
      const d = Math.abs(y - wantY);
      S.P = lin(d, 0.035, 0.15);
      guide.type = 'horizon'; guide.horizonY = wantY;
      if (S.P < 0.7) tip(wantY > y ? 'g.horizon_low' : 'g.horizon_high', 20 + w.P * (1 - S.P) * 1.5, { dir: wantY > y ? 'down' : 'up', from: { x: 0.5, y }, to: { x: 0.5, y: wantY } });
      if (sub && sub.src !== 'saliency') guide.target = nearestPoint(T.x(sub.x), T.y(sub.y), [[T1, T1], [T2, T1], [T1, T2], [T2, T2]]).p;
    } else if (sub) {
      const sx = T.x(sub.x), sy = T.y(sub.y);
      const choices = [];
      const th = nearestPoint(sx, sy, [[T1, T1], [T2, T1], [T1, T2], [T2, T2]]);
      choices.push({ type: 'thirds', d: th.d, p: th.p });
      const ph = nearestPoint(sx, sy, [[P1, P1], [P2, P1], [P1, P2], [P2, P2]]);
      choices.push({ type: 'phi', d: ph.d + 0.01, p: ph.p });
      if (scene === 'food' || scene === 'object' || scene === 'other') {
        const sp = nearestPoint(sx, sy, SPIRAL);
        choices.push({ type: 'spiral', d: sp.d - 0.005, p: sp.p, orient: sp.i });
      }
      const sym = scene === 'architecture' && isSymmetric(F, T);
      const topDown = F.pitch != null && F.pitch < -65;
      if (sym || topDown || Math.abs(sx - 0.5) < 0.06) choices.push({ type: 'center', d: Math.hypot(sx - 0.5, (sy - 0.5) * 0.7) - (sym || topDown ? 0.05 : 0), p: [0.5, 0.5] });
      if (scene === 'other' && F.lines && F.lines.diagonals >= 2) choices.push({ type: 'triangle', d: th.d + 0.02, p: th.p });
      choices.sort((a, b) => a.d - b.d);
      const c = choices[0];
      guide.type = c.type; guide.orient = c.orient || 0;
      guide.target = { x: c.p[0], y: c.p[1] };
      S.P = lin(Math.max(0, c.d), 0.04, 0.15);
      if (S.P < 0.75) tip('g.subject_point', 15 + w.P * (1 - S.P) * 1.4, { from: { x: sx, y: sy }, to: guide.target });
      // độ lấp
      const area = T.sx(sub.box.w) * T.sy(sub.box.h);
      if (scene === 'object' || scene === 'food') {
        S.F = rangeScore(area, 0.25, 0.65, 0.25);
        if (area < 0.12) tip('g.closer', 15 + w.F * (1 - S.F), { dir: 'in' });
        else if (area > 0.85) tip('g.back', 15 + w.F * (1 - S.F), { dir: 'out' });
      } else S.F = rangeScore(area, 0.06, 0.6, 0.2);
      // chạm mép
      const bx0 = T.x(sub.box.x), bx1 = T.x(sub.box.x + sub.box.w), by0 = T.y(sub.box.y), by1 = T.y(sub.box.y + sub.box.h);
      const touch = (bx0 < 0.015 ? 1 : 0) + (bx1 > 0.985 ? 1 : 0) + (by0 < 0.015 ? 1 : 0) + (by1 > 0.985 ? 1 : 0);
      if (touch && area < 0.7 && sub.src === 'object') tip('g.back', 22, { dir: 'out' });
      S.E = touch ? 0.5 : 1;
    } else {
      S.P = 0.5;
      if (scene !== 'landscape') tip('g.find_subject', 6);
    }
    if (scene === 'food' && w.A) {
      if (F.pitch != null) {
        const p = F.pitch;
        S.A = p < -70 ? 1 : (p < -30 && p > -60) ? 1 : p < -15 ? 0.7 : 0.4;
        if (S.A < 0.7) tip('g.food_angle', 20, { dir: 'down' });
      }
    }
    if (scene === 'architecture') {
      if (F.pitch != null) {
        S.K = lin(Math.abs(F.pitch), 3, 15);
        if (Math.abs(F.pitch) > 3 && Math.abs(F.pitch) < 15) tip('g.keystone', 30 + w.K * (1 - S.K), { dir: F.pitch > 0 ? 'down' : 'up' });
      } else if (F.lines) {
        S.K = lin(Math.abs(F.lines.keystone || 0), 1.5, 10);
      }
    }
  }
  // ----- nghiêng
  if (F.tilt != null && w.T) {
    const a = Math.abs(F.tilt);
    S.T = a <= 0.7 ? 1 : a <= 3 ? 1 - (a - 0.7) / 2.3 * 0.7 : a < 10 ? 0 : 0.3;
    if (a > 3 && a < 10) cap = Math.min(cap, 70);
    if (a > 0.9 && a < 12 && opts.live) {
      const d = Math.round(a);
      tip(F.tilt > 0 ? 'g.tiltL' : 'g.tiltR', 22 + w.T * (1 - S.T) * 1.6, { vars: { d: Math.max(1, d) }, dir: F.tilt > 0 ? 'rotL' : 'rotR' });
    }
  }
  // ----- mép + cân bằng
  if (S.E == null) S.E = lin(F.clutter, 0.08, 0.3);
  if (F.clutter > 0.3 && opts.live && !people) tip('g.edge', 8);
  if (F.sal && w.B) {
    const l = salMass(F.sal, T, 0, 0, 0.5, 1), r = salMass(F.sal, T, 0.5, 0, 1, 1);
    const tot = l + r || 1;
    S.B = 1 - clamp(Math.abs(l - r) / tot - 0.35, 0, 0.65) / 0.65;
  }
  // ----- ánh sáng (chỉ khi xem trực tiếp; crop không đổi được)
  if (F.exp && !opts.noLight) {
    const e = F.exp;
    S.X = e.low ? 0.35 : e.backlit ? 0.4 : e.faceDark ? 0.5 : e.harsh ? 0.55 : e.clip > 0.12 ? 0.65 : 1;
    if (opts.live) {
      if (e.backlit) tip('g.backlight', 26);
      else if (e.faceDark) tip('g.face_dark', 22);
      else if (e.low && !opts.night) tip('g.dark', 20);
      else if (e.harsh && people) tip('g.harsh', 12);
    }
  }
  // ----- tổng
  let sum = 0, wsum = 0;
  const comps = {};
  for (const k in w) {
    if (!w[k] || S[k] == null || (k === 'X' && opts.noLight)) continue;
    comps[k] = S[k];
    sum += w[k] * S[k]; wsum += w[k];
  }
  let score = wsum ? Math.round((sum / wsum) * 100) : 50;
  score = Math.min(score, cap);
  tips.sort((a, b) => b.prio - a.prio);
  return { score, comps, tips, guide, cap };
}

function nearestPoint(x, y, pts) {
  let best = null, bd = Infinity, bi = 0;
  pts.forEach((p, i) => { const d = Math.hypot(x - p[0], y - p[1]); if (d < bd) { bd = d; best = p; bi = i; } });
  return { p: best, d: bd, i: bi };
}

function salMass(sal, T, x0, y0, x1, y1) {
  if (!sal) return 0;
  const { width: w, height: h, data } = sal;
  const r = T.r;
  // khung con (x0..x1 trong hệ khung) → hệ ảnh
  const X0 = r.x + x0 * r.w, X1 = r.x + x1 * r.w, Y0 = r.y + y0 * r.h, Y1 = r.y + y1 * r.h;
  let s = 0;
  for (let y = Math.max(0, Math.floor(Y0 * h)); y < Math.min(h, Math.ceil(Y1 * h)); y++)
    for (let x = Math.max(0, Math.floor(X0 * w)); x < Math.min(w, Math.ceil(X1 * w)); x++) s += data[y * w + x];
  return s;
}

function isSymmetric(F, T) {
  if (!F.sal) return false;
  const l = salMass(F.sal, T, 0, 0, 0.5, 1), r = salMass(F.sal, T, 0.5, 0, 1, 1);
  const v = F.lines ? F.lines.verticals || [] : [];
  const hasL = v.some((q) => T.x(q.x) < 0.4), hasR = v.some((q) => T.x(q.x) > 0.6);
  return Math.abs(l - r) / ((l + r) || 1) < 0.12 && hasL && hasR;
}

function groupBox(people, T) {
  let x0 = 1, x1 = 0, ws = 0, n = 0;
  const cs = [];
  for (const p of people) {
    const b = p.face ? p.face.box : p.box;
    x0 = Math.min(x0, T.x(b.x)); x1 = Math.max(x1, T.x(b.x + b.w));
    ws += T.sx(b.w); n++; cs.push(T.x(b.x + b.w / 2));
  }
  cs.sort((a, b) => a - b);
  let gap = 0;
  for (let i = 1; i < cs.length; i++) gap = Math.max(gap, (cs[i] - cs[i - 1]) / (ws / n || 0.1));
  return { x0, x1, w: x1 - x0, gap };
}

function groupScore(people, T) {
  const faces = people.filter((p) => p.face);
  if (faces.length < 2) return 0.8;
  const ys = faces.map((p) => T.y(p.eye.y));
  const hs = faces.map((p) => T.sy(p.face.box.h));
  const mh = hs.reduce((a, b) => a + b, 0) / hs.length;
  const spread = (Math.max(...ys) - Math.min(...ys)) / (mh || 0.1);
  // các tầng mắt lệch nhau vừa phải là đẹp (xếp tầng), quá lệch thì rời rạc
  const sEye = spread < 0.15 ? 0.85 : spread < 1.2 ? 1 : lin(spread - 1.2, 0, 1.5);
  const sizes = Math.max(...hs) / (Math.min(...hs) || 0.01);
  const sSize = lin(sizes - 1, 0.35, 1.2);
  const allIn = faces.every((p) => T.x(p.face.box.x) > 0.01 && T.x(p.face.box.x + p.face.box.w) < 0.99) ? 1 : 0;
  return 0.35 * sEye + 0.25 * sSize + 0.4 * allIn;
}

/** Đường cắt cơ thể: tránh cắt ngay khớp (cổ, khuỷu, cổ tay, gối, cổ chân). */
function cropLines(p, T) {
  const segs = [
    [11, 13, 'elbow'], [12, 14, 'elbow'], [13, 15, 'wrist'], [14, 16, 'wrist'],
    [23, 25, 'knee'], [24, 26, 'knee'], [25, 27, 'ankle'], [26, 28, 'ankle'],
  ];
  const inside = (k) => { const x = T.x(k.x), y = T.y(k.y); return x >= 0 && x <= 1 && y >= 0 && y <= 1; };
  let bad = 0, worst = null, fix = 'out', feet = false;
  for (const [a, b, name] of segs) {
    const A = p[a], B = p[b];
    if (!A || !B || (A.v ?? 1) < 0.3) continue;
    const ia = inside(A), ib = inside(B);
    if (ia === ib) continue;
    // tham số t chỗ cắt mép
    const ax = T.x(A.x), ay = T.y(A.y), bx = T.x(B.x), by = T.y(B.y);
    let t = 1;
    if (by > 1 && ay <= 1) t = (1 - ay) / (by - ay);
    else if (bx > 1 && ax <= 1) t = (1 - ax) / (bx - ax);
    else if (bx < 0 && ax >= 0) t = ax / (ax - bx);
    else if (by < 0 && ay >= 0) t = ay / (ay - by);
    // gần đầu khớp (A: khớp trên; B: khớp dưới)
    if (t > 0.8) { bad++; worst = worst || { elbow: 'g.cut_elbow', wrist: 'g.cut_wrist', knee: 'g.cut_knee', ankle: 'g.cut_ankle' }[name]; }
    else if (t < 0.15) {
      bad++;
      const upper = { elbow: 'g.cut_elbow', wrist: 'g.cut_elbow', knee: 'g.cut_knee', ankle: 'g.cut_knee' }[name];
      worst = worst || upper;
    }
  }
  // cổ: mép trên/dưới cắt giữa mũi và vai
  const nose = p[0], sl = p[11], sr = p[12];
  if (nose && sl && sr) {
    const ny = T.y(nose.y), sy = T.y((sl.y + sr.y) / 2);
    if (ny < 1 && sy > 1 && (1 - ny) / (sy - ny) > 0.35) { bad++; worst = worst || 'g.cut_neck'; }
  }
  for (const i of [27, 28]) {
    const k = p[i];
    if (k && (k.v ?? 1) > 0.5) { const y = T.y(k.y); if (y > 0.955 && y <= 1.02) feet = true; }
  }
  return { score: bad ? Math.max(0, 1 - bad * 0.45) : 1, bad: worst, fix, feet };
}

// ---------------------------------------------------------------- nhận xét
export function explain(res, t) {
  const c = res.comps || {};
  const keys = Object.keys(c).filter((k) => k !== 'X');
  const good = keys.filter((k) => c[k] >= 0.85).sort((a, b) => c[b] - c[a]).slice(0, 2);
  const bad = keys.filter((k) => c[k] < 0.6).sort((a, b) => c[a] - c[b]).slice(0, 2);
  const level = res.score >= 85 ? 'c.great' : res.score >= 70 ? 'c.good' : res.score >= 55 ? 'c.ok' : 'c.weak';
  let s = t(level) + '.';
  if (good.length) s += ' ' + t('c.why_good', { r: good.map((k) => t('r.' + k)).join(', ') });
  if (bad.length) s += ' ' + t('c.why_bad', { r: bad.map((k) => t('r.' + k)).join(', ') });
  return s;
}

// ---------------------------------------------------------------- tự cắt khung
/**
 * Tìm khung cắt tốt nhất (docs §4.3). F: features trên ảnh gốc (chuẩn hoá). imgAspect = w/h ảnh.
 * @returns {rect, aspect, score, base, changed, alternatives:[{rect,aspect,score}]}
 */
export function autoCrop(F, scene, imgAspect, opts = {}) {
  const sal = F.sal;
  const sat = sal ? buildSAT(sal) : null;
  const total = sat ? satSum(sat, 0, 0, 1, 1) : 1;
  const base = evaluate(F, scene, { rect: ID, noLight: true });
  const keepFull = 1;
  const J0 = 0.5 * base.score / 100 + 0.25 * keepFull + 0.15 * Math.min(1, 1 / 1.6) + 0.1 * 1;
  const landscape = imgAspect >= 1;
  let names = opts.aspects || ASPECT_FOR[scene] || ['4:5'];
  const aspects = [...new Set(names.map((a) => {
    const v = ASPECT_VAL[a] || 1;
    return landscape ? Math.max(v, 1 / v) : Math.min(v, 1 / v);
  }))];
  aspects.push(imgAspect); // giữ tỉ lệ gốc, chỉ cắt bớt
  const faces = F.persons.filter((p) => p.face).map((p) => p.face.box);
  const results = [];
  for (const asp of aspects) {
    // khung lớn nhất tỉ lệ asp trong ảnh (chuẩn hoá)
    let mw = 1, mh = 1;
    if (asp > imgAspect) mh = imgAspect / asp; else mw = asp / imgAspect;
    for (let s = 1; s >= 0.6 - 1e-9; s -= 0.05) {
      const w = mw * s, h = mh * s;
      if (w * h < 0.6 - 1e-9 && !(s === 1)) continue;
      const nx = 12, ny = 12;
      for (let iy = 0; iy <= ny; iy++) for (let ix = 0; ix <= nx; ix++) {
        const x = (1 - w) * ix / nx, y = (1 - h) * iy / ny;
        const rect = { x, y, w, h };
        // lọc cứng: không cắt mặt
        if (faces.some((b) => b.x < x - 0.002 || b.y - b.h * 0.35 < y - 0.002 || b.x + b.w > x + w + 0.002 || b.y + b.h > y + h + 0.002)) continue;
        const ev = evaluate(F, scene, { rect, noLight: true });
        let keep = 1, cover = 1;
        if (sat) {
          const inS = satSum(sat, x, y, x + w, y + h);
          keep = inS / (total || 1);
          cover = Math.min(1, ((inS / (w * h)) / (total || 1)) / 1.6);
          if (F.subject && F.subject.box && !F.persons.length) {
            const b = F.subject.box;
            const ix0 = Math.max(b.x, x), iy0 = Math.max(b.y, y), ix1 = Math.min(b.x + b.w, x + w), iy1 = Math.min(b.y + b.h, y + h);
            const inter = Math.max(0, ix1 - ix0) * Math.max(0, iy1 - iy0);
            if (inter < b.w * b.h * 0.85) continue;
          }
        }
        const J = 0.5 * ev.score / 100 + 0.25 * keep + 0.15 * cover + 0.1 * (w * h);
        results.push({ rect, aspect: asp, score: ev.score, J });
      }
    }
  }
  results.sort((a, b) => b.J - a.J);
  const best = results[0];
  if (!best || best.J - J0 < 0.03) return { rect: ID, aspect: imgAspect, score: base.score, base: base.score, changed: false, alternatives: [] };
  // 2 phương án khác tỉ lệ
  const alts = [];
  for (const r of results) {
    if (alts.length >= 2) break;
    if (Math.abs(r.aspect - best.aspect) > 0.01 && !alts.some((a) => Math.abs(a.aspect - r.aspect) < 0.01)) alts.push(r);
  }
  return { rect: best.rect, aspect: best.aspect, score: best.score, base: base.score, changed: true, alternatives: alts };
}

function buildSAT(sal) {
  const { width: w, height: h, data } = sal;
  const S = new Float64Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) {
    let row = 0;
    for (let x = 1; x <= w; x++) { row += data[(y - 1) * w + x - 1]; S[y * (w + 1) + x] = S[(y - 1) * (w + 1) + x] + row; }
  }
  return { S, w, h };
}
function satSum(T, x0, y0, x1, y1) {
  const { S, w, h } = T;
  const X0 = Math.round(clamp(x0, 0, 1) * w), X1 = Math.round(clamp(x1, 0, 1) * w), Y0 = Math.round(clamp(y0, 0, 1) * h), Y1 = Math.round(clamp(y1, 0, 1) * h);
  const W1 = w + 1;
  return S[Y1 * W1 + X1] - S[Y0 * W1 + X1] - S[Y1 * W1 + X0] + S[Y0 * W1 + X0];
}

/** Xoay đặc trưng quanh tâm ảnh (pixel-aware) khi sửa nghiêng. aspect = w/h. */
export function rotateFeatures(A, deg, aspect) {
  if (!deg) return A;
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const rp = (p) => {
    const x = (p.x - 0.5) * aspect, y = p.y - 0.5;
    return { ...p, x: (c * x - s * y) / aspect + 0.5, y: s * x + c * y + 0.5 };
  };
  const rb = (b) => {
    const pts = [rp({ x: b.x, y: b.y }), rp({ x: b.x + b.w, y: b.y }), rp({ x: b.x, y: b.y + b.h }), rp({ x: b.x + b.w, y: b.y + b.h })];
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  };
  return {
    ...A,
    faces: (A.faces || []).map((f) => ({ ...f, box: rb(f.box), landmarks: f.landmarks ? f.landmarks.map(rp) : null })),
    poses: (A.poses || []).map((p) => p.map(rp)),
    objects: (A.objects || []).map((o) => ({ ...o, box: rb(o.box) })),
    lines: A.lines ? { ...A.lines, horizon: A.lines.horizon ? { ...A.lines.horizon, tilt: A.lines.horizon.tilt + deg } : null } : null,
  };
}

/** Lưới đang vẽ: chỉ đổi khi lưới mới ổn định > 1 s (tránh nhảy). */
export class GuideKeeper {
  constructor() { this.cur = null; this.cand = null; this.since = 0; this.curSince = 0; this.tip = null; this.tipSince = 0; }
  guide(g, now = performance.now()) {
    if (!this.cur) { this.cur = g; this.curSince = now; this.cand = null; return g; }
    if (g.type === this.cur.type && g.orient === this.cur.orient) { this.cur = g; this.cand = null; return g; }
    if (!this.cand || this.cand.type !== g.type || this.cand.orient !== g.orient) { this.cand = g; this.since = now; }
    if (now - this.since > 2500 && now - this.curSince > 5000) { this.cur = g; this.curSince = now; this.cand = null; return g; }
    return { ...this.cur, target: g.type === this.cur.type ? g.target : this.cur.target, horizonY: g.horizonY ?? this.cur.horizonY };
  }
  /** Giữ một gợi ý ít nhất 1.2 s trừ khi đã hết. */
  pickTip(tips, now = performance.now()) {
    const top = tips[0] || null;
    if (!top) { this.tip = null; return null; }
    if (this.tip) {
      const same = tips.find((x) => x.key === this.tip.key);
      if (same && now - this.tipSince < 1200) { this.tip = same; return same; }
    }
    if (!this.tip || this.tip.key !== top.key) this.tipSince = now;
    this.tip = top;
    return top;
  }
}

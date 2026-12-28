// So khớp dáng người thật (MediaPipe Pose 33 điểm) với mẫu (13 khớp, src/data/poses.js).
// Chuẩn hoá theo thân (vai–hông), so góc các đoạn chi, chịu lật trái–phải; ra % khớp + 1 hướng dẫn.
import { JOINTS } from '../data/poses.js';

const IDX = {}; JOINTS.forEach((j, i) => { IDX[j] = i; });
// cặp đổi khi lật trái/phải
const SWAP = { 11: 12, 12: 11, 13: 14, 14: 13, 15: 16, 16: 15, 23: 24, 24: 23, 25: 26, 26: 25, 27: 28, 28: 27, 0: 0 };

/** Mẫu → map {jointIndex: {x,y}} (bỏ null). */
export function templatePerson(person, flip = false) {
  const m = {};
  JOINTS.forEach((j, i) => {
    const p = person.kp[i];
    if (!p) return;
    const jj = flip ? SWAP[j] : j;
    m[jj] = { x: flip ? 1 - p[0] : p[0], y: p[1] };
  });
  return m;
}

/** Người thật → map; mirror = ảnh hiển thị đang lật gương (camera trước). */
export function livePerson(lm, mirror = false) {
  const m = {};
  for (const j of JOINTS) {
    const p = lm[j];
    if (!p || (p.v ?? 1) < 0.45) continue;
    const jj = mirror ? SWAP[j] : j;
    m[jj] = { x: mirror ? 1 - p.x : p.x, y: p.y };
  }
  return m;
}

const mid = (a, b) => (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a || b || null);
const ang = (a, b) => Math.atan2(b.x - a.x, b.y - a.y); // 0 = thẳng xuống
const dAng = (a, b) => { let d = Math.abs(a - b) % (2 * Math.PI); if (d > Math.PI) d = 2 * Math.PI - d; return d * 180 / Math.PI; };

function frameOf(m) {
  const sh = mid(m[11], m[12]), hp = mid(m[23], m[24]);
  if (!sh) return null;
  const torso = hp ? Math.hypot(sh.x - hp.x, sh.y - hp.y) : (m[11] && m[12] ? Math.hypot(m[11].x - m[12].x, m[11].y - m[12].y) * 1.25 : 0.1);
  return { sh, hp, torso: Math.max(0.02, torso), shW: m[11] && m[12] ? Math.abs(m[11].x - m[12].x) : null };
}

const SEGS = [
  // [a, b, weight, nhóm]
  [11, 13, 1.2, 'armL'], [13, 15, 1.0, 'armL'], [12, 14, 1.2, 'armR'], [14, 16, 1.0, 'armR'],
  [23, 25, 1.1, 'legL'], [25, 27, 0.9, 'legL'], [24, 26, 1.1, 'legR'], [26, 28, 0.9, 'legR'],
];

/** Điểm khớp 0..100 giữa 2 map. */
function scorePair(live, tpl) {
  let s = 0, w = 0;
  const per = [];
  for (const [a, b, wt, grp] of SEGS) {
    if (!live[a] || !live[b] || !tpl[a] || !tpl[b]) continue;
    const d = dAng(ang(live[a], live[b]), ang(tpl[a], tpl[b]));
    const v = Math.max(0, 1 - d / 70);
    s += v * wt; w += wt;
    per.push({ a, b, grp, d, live, tpl });
  }
  // thân: nghiêng
  const fl = frameOf(live), ft = frameOf(tpl);
  let lean = 0, turn = 0;
  if (fl && ft && fl.hp && ft.hp) {
    lean = (ang(fl.hp, fl.sh) - ang(ft.hp, ft.sh)) * 180 / Math.PI;
    lean = ((lean + 540) % 360) - 180; // thân dựng đứng ≈ ±180° nên phải gói về [−180, 180]
    const v = Math.max(0, 1 - Math.abs(lean) / 35);
    s += v * 1.0; w += 1.0;
  }
  if (fl && ft && fl.shW != null && ft.shW != null) {
    turn = fl.shW / fl.torso - ft.shW / ft.torso; // >0: người thật mở vai hơn mẫu
    const v = Math.max(0, 1 - Math.abs(turn) / 0.5);
    s += v * 0.8; w += 0.8;
  }
  return { score: w ? (s / w) * 100 : 0, per, lean, turn, coverage: w };
}

/**
 * @param poses mảng pose sống (33 điểm, chuẩn hoá theo khung hiển thị CHƯA lật)
 * @param tpl mẫu (POSES[i])
 * @param mirror khung hiển thị lật gương
 * @returns {score, flip, tip:{key}, offset:{dx,dy,scale}} | null
 */
export function matchPose(poses, tpl, mirror = false, preferFlip = null) {
  if (!tpl || !poses || !poses.length) return null;
  const lives = poses.map((p) => livePerson(p, mirror)).filter((m) => m[11] || m[12]);
  if (!lives.length) return null;
  lives.sort((a, b) => (mid(a[11], a[12]).x - mid(b[11], b[12]).x));
  let best = null;
  for (const flip of preferFlip == null ? [false, true] : [preferFlip]) {
    const tps = tpl.people.map((p) => templatePerson(p, flip)).filter((m) => m[11] || m[12]);
    tps.sort((a, b) => (mid(a[11], a[12]).x - mid(b[11], b[12]).x));
    const n = Math.min(tps.length, lives.length);
    let tot = 0;
    const pairs = [];
    for (let i = 0; i < n; i++) {
      const r = scorePair(lives[i], tps[i]);
      tot += r.score; pairs.push({ r, live: lives[i], tpl: tps[i] });
    }
    // thiếu người so với mẫu → trừ
    const score = n ? (tot / n) * (n / tpl.people.length) ** 0.5 : 0;
    if (!best || score > best.score) best = { score, flip, pairs, missing: tpl.people.length - n };
  }
  if (!best || !best.pairs.length) return null;
  const P = best.pairs[0];
  const fl = frameOf(P.live), ft = frameOf(P.tpl);
  let offset = null;
  if (fl && ft) {
    const cl = fl.hp ? mid(fl.sh, fl.hp) : fl.sh, ct = ft.hp ? mid(ft.sh, ft.hp) : ft.sh;
    offset = { dx: cl.x - ct.x, dy: cl.y - ct.y, scale: fl.torso / ft.torso };
  }
  return { score: Math.round(best.score), flip: best.flip, tip: poseTip(best, offset, mirror), offset, missing: best.missing };
}

/*
 * TRÁI/PHẢI trong gợi ý = bên của CHÍNH người được chụp (giải phẫu).
 * - Mẫu (data/poses.js) vẽ theo góc nhìn của máy: vai trái (11) nằm bên PHẢI ảnh.
 * - Camera sau: pose sống cũng theo góc nhìn máy, nhãn 11 = tay trái thật ⇒ giữ nguyên.
 * - Camera trước (lật gương): livePerson lật x và đổi nhãn để khớp hình trên màn hình như soi gương; khi đó
 *   nhánh "L" sau đổi nhãn là tay PHẢI thật của người cầm máy, mà họ thấy nó ở cùng phía màn hình như trong
 *   gương ⇒ phải đảo chữ trái/phải trước khi nói (kể cả nghiêng người).
 */
function poseTip(best, offset, mirror = false) {
  const t = poseTipRaw(best, offset);
  if (!t || !mirror) return t;
  const sw = { l: 'r', r: 'l' };
  let key = t.key;
  let m;
  if ((m = key.match(/^(p\.(?:raise|lower|step|close))_([lr])$/))) key = m[1] + '_' + sw[m[2]];
  else if ((m = key.match(/^(p\.(?:bend|open|straight))_([lr])([ek])$/))) key = m[1] + '_' + sw[m[2]] + m[3];
  else if ((m = key.match(/^(p\.(?:lean|head))_([lr])$/))) key = m[1] + '_' + sw[m[2]];
  return { ...t, key };
}

function poseTipRaw(best, offset) {
  if (best.missing > 0) return { key: 'p.into_ghost' };
  if (offset) {
    // không bắt to đúng bằng hình mẫu (mẫu toàn thân người nhỏ ⇒ đứng xa mấy cũng "lùi xa máy"):
    // chỉ bảo lùi khi mẫu thấy chân/đầu mà người thật bị cắt mất, hoặc to gấp đôi; lại gần khi nhỏ hơn nửa
    const { live, tpl } = best.pairs[0];
    const inF = (q) => q && q.y > 0.02 && q.y < 0.98;
    const tplFeet = inF(tpl[27]) || inF(tpl[28]), liveFeet = inF(live[27]) || inF(live[28]);
    const headCut = live[0] ? live[0].y < 0.03 : !!(tpl[0] && inF(tpl[0]));
    if ((tplFeet && !liveFeet) || headCut || offset.scale > 2) return { key: 'p.farther_ghost' };
    if (offset.scale < 0.5) return { key: 'p.closer_ghost' };
    if (Math.hypot(offset.dx, offset.dy) > 0.2) return { key: 'p.into_ghost' };
  }
  // đoạn lệch nhiều nhất trong mọi cặp
  let worst = null;
  for (const { r } of best.pairs) for (const s of r.per) if (!worst || s.d > worst.d) worst = s;
  const P = best.pairs[0].r;
  if (Math.abs(P.turn) > 0.3 && (!worst || worst.d < 35)) return { key: P.turn > 0 ? 'p.turn_side' : 'p.turn_cam' };
  if (Math.abs(P.lean) > 12 && (!worst || worst.d < 30)) return { key: P.lean > 0 ? 'p.lean_l' : 'p.lean_r' };
  if (!worst || worst.d < 22) return null;
  const { a, b, grp, live, tpl } = worst;
  const side = grp.endsWith('L') ? 'l' : 'r';
  if (grp.startsWith('arm')) {
    const wr = side === 'l' ? 15 : 16, el = side === 'l' ? 13 : 14, sh = side === 'l' ? 11 : 12;
    if (b === el || !live[wr] || !tpl[wr]) {
      // tay trên: nâng/hạ
      return { key: (live[el].y > tpl[el].y ? 'p.raise_' : 'p.lower_') + side };
    }
    const bendL = live[sh] && live[el] ? dAng(ang(live[sh], live[el]), ang(live[el], live[wr])) : 0;
    const bendT = tpl[sh] && tpl[el] ? dAng(ang(tpl[sh], tpl[el]), ang(tpl[el], tpl[wr])) : 0;
    if (bendT - bendL > 30) return { key: 'p.bend_' + side + 'e' };
    if (bendL - bendT > 30) return { key: 'p.open_' + side + 'e' };
    return { key: (live[wr].y > tpl[wr].y ? 'p.raise_' : 'p.lower_') + side };
  }
  // chân
  const hp = side === 'l' ? 23 : 24, kn = side === 'l' ? 25 : 26, an = side === 'l' ? 27 : 28;
  if (live[hp] && live[kn] && live[an] && tpl[hp] && tpl[kn] && tpl[an]) {
    const bl = dAng(ang(live[hp], live[kn]), ang(live[kn], live[an]));
    const bt = dAng(ang(tpl[hp], tpl[kn]), ang(tpl[kn], tpl[an]));
    if (bt - bl > 20) return { key: 'p.bend_' + side + 'k' };
    if (bl - bt > 20) return { key: 'p.straight_' + side + 'k' };
    const sl = Math.abs(live[an].x - live[hp].x), st = Math.abs(tpl[an].x - tpl[hp].x);
    return { key: (st > sl ? 'p.step_' : 'p.close_') + side };
  }
  return { key: (live[b] && tpl[b] && Math.abs(live[b].x - live[a].x) < Math.abs(tpl[b].x - tpl[a].x) ? 'p.step_' : 'p.close_') + side };
}

/** Vẽ người que (bóng mờ hoặc hình thu nhỏ). map: {j:{x,y}} chuẩn hoá; toPx(x,y) → [px,py]. */
export function drawFigure(g, m, toPx, style = {}) {
  const { color = 'rgba(255,255,255,0.55)', width = 10, head = true, glow = false } = style;
  g.save();
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = color; g.lineWidth = width;
  if (glow) { g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = width; }
  const seg = (a, b) => {
    if (!m[a] || !m[b]) return;
    const [x1, y1] = toPx(m[a].x, m[a].y), [x2, y2] = toPx(m[b].x, m[b].y);
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  };
  // thân dạng tứ giác
  if (m[11] && m[12] && m[23] && m[24]) {
    g.beginPath();
    for (const [i, j] of [[11, 0], [12, 1], [24, 2], [23, 3]]) { const [x, y] = toPx(m[i].x, m[i].y); j ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.closePath();
    g.fillStyle = color; g.globalAlpha = 0.45; g.fill(); g.globalAlpha = 1; g.stroke();
  } else { seg(11, 12); seg(11, 23); seg(12, 24); seg(23, 24); }
  for (const [a, b] of [[11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]]) seg(a, b);
  if (head && m[0]) {
    const sh = mid(m[11], m[12]);
    const [nx, ny] = toPx(m[0].x, m[0].y);
    let r = width * 1.6;
    if (m[11] && m[12]) { const [ax] = toPx(m[11].x, m[11].y), [bx] = toPx(m[12].x, m[12].y); r = Math.max(r, Math.abs(ax - bx) * 0.32); }
    if (sh) { const [sx, sy] = toPx(sh.x, sh.y); g.beginPath(); g.moveTo(sx, sy); g.lineTo(nx, ny + r * 0.6); g.stroke(); }
    g.beginPath(); g.arc(nx, ny - r * 0.15, r, 0, Math.PI * 2); g.fillStyle = color; g.fill();
  }
  g.restore();
}

/** Giới tính từng người trong mẫu: nhóm nữ/nam; cặp đôi: người thấp hơn là nữ; còn lại trung tính. */
export function personSex(pose, i) {
  const p = pose.people[i];
  if (p && p.sex) return p.sex;
  if (pose.group === 'female') return 'f';
  if (pose.group === 'male') return 'm';
  if (pose.group === 'couple' && pose.people.length === 2) {
    const h = (q) => { const ys = q.kp.filter(Boolean).map((k) => k[1]); return Math.max(...ys) - Math.min(...ys); };
    const other = pose.people[1 - i];
    return h(p) <= h(other) ? 'f' : 'm';
  }
  return 'n';
}

let silTmp = null;
/**
 * Hình người đặc (không phải que): nữ tóc dài, eo thon, hông rộng; nam vai rộng, tóc ngắn, thân thẳng.
 * Vẽ đặc vào lớp tạm rồi phủ một lần với alpha ⇒ chỗ chồng tay/thân không đậm lên.
 */
export function drawSilhouette(g, m, toPx, { color = '#fff', alpha = 1, sex = 'n', outline = null } = {}) {
  const P = (j) => (m[j] ? toPx(m[j].x, m[j].y) : null);
  const sL = P(11), sR = P(12), hL = P(23), hR = P(24), nose = P(0);
  const W = g.canvas.width, H = g.canvas.height;
  if (!silTmp) silTmp = document.createElement('canvas');
  if (silTmp.width !== W || silTmp.height !== H) { silTmp.width = W; silTmp.height = H; }
  const t = silTmp.getContext('2d');
  t.setTransform(1, 0, 0, 1, 0, 0);
  t.clearRect(0, 0, W, H);
  t.setTransform(g.getTransform()); // cùng phép co (dpr) với canvas đích
  t.fillStyle = color; t.strokeStyle = color; t.lineCap = 'round'; t.lineJoin = 'round';
  const midp = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let L = 0;
  if (sL && sR && hL && hR) L = dist(midp(sL, sR), midp(hL, hR));
  if (!L && nose && (sL || sR)) L = dist(nose, sL || sR) * 2.2;
  if (!L) L = Math.min(W, H) * 0.15;
  const fem = sex === 'f', mal = sex === 'm';
  const limb = (a, b, w) => { const pa = P(a), pb = P(b); if (!pa || !pb) return; t.lineWidth = w; t.beginPath(); t.moveTo(pa[0], pa[1]); t.lineTo(pb[0], pb[1]); t.stroke(); };
  // chân, tay
  const thigh = L * (fem ? 0.3 : 0.28), shin = L * (fem ? 0.2 : 0.21);
  limb(23, 25, thigh); limb(24, 26, thigh); limb(25, 27, shin); limb(26, 28, shin);
  const ua = L * (mal ? 0.22 : 0.17), fa = L * (mal ? 0.17 : 0.13);
  limb(11, 13, ua); limb(12, 14, ua); limb(13, 15, fa); limb(14, 16, fa);
  // bàn tay / bàn chân tròn nhỏ
  for (const [j, r] of [[15, fa * 0.62], [16, fa * 0.62], [27, shin * 0.55], [28, shin * 0.55]]) { const q = P(j); if (q) { t.beginPath(); t.arc(q[0], q[1], r, 0, 7); t.fill(); } }
  // thân
  if (sL && sR && hL && hR) {
    const ext = (a, b, k) => [a[0] + (a[0] - b[0]) * k, a[1] + (a[1] - b[1]) * k];
    const shK = mal ? 0.22 : fem ? 0.02 : 0.12, hipK = fem ? 0.28 : mal ? 0.02 : 0.12;
    const a1 = ext(sL, sR, shK), a2 = ext(sR, sL, shK), b1 = ext(hL, hR, hipK), b2 = ext(hR, hL, hipK);
    const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    // eo: 60% từ vai xuống, nữ thắt vào
    const wk = fem ? 0.16 : mal ? 0.04 : 0.08;
    const wl = lerp(a1, b1, 0.6), wr = lerp(a2, b2, 0.6), wm = midp(wl, wr);
    const w1 = lerp(wl, wm, wk * 2), w2 = lerp(wr, wm, wk * 2);
    t.beginPath();
    t.moveTo(a1[0], a1[1]);
    t.quadraticCurveTo(w1[0], w1[1], b1[0], b1[1]);
    t.lineTo(b2[0], b2[1]);
    t.quadraticCurveTo(w2[0], w2[1], a2[0], a2[1]);
    t.closePath(); t.fill();
    t.lineWidth = L * 0.12; t.stroke(); // bo tròn góc vai/hông
  }
  // cổ + đầu + tóc
  if (nose) {
    const r = L * (fem ? 0.27 : 0.29);
    const sh = sL && sR ? midp(sL, sR) : null;
    const hc = [nose[0], nose[1] - r * 0.15];
    if (sh) { t.lineWidth = L * 0.15; t.beginPath(); t.moveTo(sh[0], sh[1]); t.lineTo(hc[0], hc[1]); t.stroke(); }
    if (fem) { // tóc dài chấm vai
      t.beginPath(); t.ellipse(hc[0], hc[1] + r * 0.9, r * 1.18, r * 1.75, 0, 0, 7); t.fill();
    }
    t.beginPath(); t.arc(hc[0], hc[1], r, 0, 7); t.fill();
    if (mal) { t.beginPath(); t.ellipse(hc[0], hc[1] - r * 0.45, r * 1.02, r * 0.7, 0, Math.PI, 0); t.fill(); } // tóc ngắn
  }
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (outline) { g.shadowColor = outline; g.shadowBlur = Math.max(2, L * 0.08); }
  g.globalAlpha = alpha;
  g.drawImage(silTmp, 0, 0);
  g.restore();
}

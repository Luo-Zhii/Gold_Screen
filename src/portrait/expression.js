// Biểu cảm: mắt mở/nhắm (blendshape + độ mở mí), nụ cười, hướng nhìn; nhóm đã sẵn sàng chưa.
import { clamp, lm, hasMesh, hasIris, dist, faceTurn } from './common.js';

// Mí trên/dưới và hai khoé: R = mắt bên phải người (trái ảnh), L = mắt trái người.
const EYES = { R: { up: 159, lo: 145, out: 33, inn: 133, iris: 468 }, L: { up: 386, lo: 374, out: 263, inn: 362, iris: 473 } };

/** Độ mở mí 0..1 theo tỉ lệ cao/rộng mắt (null nếu không có lưới điểm). */
function lidOpen(face, e) {
  if (!hasMesh(face)) return null;
  const up = lm(face, e.up), lo = lm(face, e.lo), a = lm(face, e.out), b = lm(face, e.inn);
  const wE = dist(a, b);
  if (!(wE > 0)) return null;
  const ear = dist(up, lo) / wE;
  return clamp((ear - 0.12) / (0.28 - 0.12), 0, 1);
}

function blinkScores(face) {
  const b = face.blink;
  if (Array.isArray(b)) return [b[0] ?? null, b[1] ?? null];
  if (Number.isFinite(b)) return [b, b];
  const bs = face.blendshapes;
  if (bs) return [bs.eyeBlinkLeft ?? null, bs.eyeBlinkRight ?? null];
  return [null, null];
}

/**
 * @returns {{eyesOpen, blinking, half, closed:[number,number], smile, gaze:{x}|null, lookingAtLens, ready, tip:{key,prio}|null}}
 *  opts.smile=false: không nhắc cười (ảnh thẻ); opts.lookAtLens=false: không nhắc nhìn ống kính.
 */
export function expression(face, opts = {}) {
  if (!face) return { eyesOpen: false, blinking: false, half: false, closed: [1, 1], smile: 0, gaze: null, lookingAtLens: false, ready: false, tip: null };
  const bs = blinkScores(face);
  const closed = ['R', 'L'].map((k, i) => {
    const lid = lidOpen(face, EYES[k]);
    const b = bs[i];
    if (b == null && lid == null) return 0;
    if (b == null) return 1 - lid;
    if (lid == null) return b;
    return 0.6 * b + 0.4 * (1 - lid);
  });
  const c = Math.max(closed[0], closed[1]);
  const blinking = c > 0.55;
  const half = !blinking && c > 0.35;
  const eyesOpen = c <= 0.35;

  let smile = Number.isFinite(face.smile) ? face.smile : (face.blendshapes ? ((face.blendshapes.mouthSmileLeft || 0) + (face.blendshapes.mouthSmileRight || 0)) / 2 : null);
  if (smile == null && hasMesh(face)) {
    const mw = dist(lm(face, 61), lm(face, 291)), fw = dist(lm(face, 234), lm(face, 454));
    smile = fw > 0 ? clamp((mw / fw - 0.36) / 0.12, 0, 1) : 0;
  }
  smile = smile ?? 0;

  // hướng nhìn ngang: vị trí tâm mống mắt giữa hai khoé (0 = giữa)
  let gaze = null;
  if (hasIris(face)) {
    let gx = 0, n = 0;
    for (const k of ['R', 'L']) {
      const e = EYES[k], p = lm(face, e.out), q = lm(face, e.inn), ir = lm(face, e.iris);
      const [a, b] = p.x <= q.x ? [p, q] : [q, p]; // khoé trái ảnh → khoé phải ảnh
      const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy;
      if (!(L2 > 0)) continue;
      gx += ((ir.x - a.x) * vx + (ir.y - a.y) * vy) / L2 - 0.5; n++; // >0: nhìn về phía phải ảnh
    }
    if (n) gaze = { x: gx / n };
  }
  // mặt quay nghiêng mà vẫn nhìn máy thì mống mắt lệch ngược hướng quay (ước lượng thô)
  const lookingAtLens = gaze ? Math.abs(gaze.x + 0.3 * faceTurn(face)) < 0.12 : true;

  const ready = eyesOpen && !blinking;
  let tip = null;
  if (blinking) tip = { key: 'pt.eyes_open', prio: 60 };
  else if (half) tip = { key: 'pt.eyes_half', prio: 40 };
  else if (!lookingAtLens && opts.lookAtLens !== false) tip = { key: 'pt.look_lens', prio: 20 };
  else if (smile < 0.12 && opts.smile !== false) tip = { key: 'pt.smile', prio: 10 };
  return { eyesOpen, blinking, half, closed, smile, gaze, lookingAtLens, ready, tip };
}

/** Cả nhóm mở mắt chưa. */
export function groupReady(faces, opts = {}) {
  const list = faces || [];
  const exprs = list.map((f) => expression(f, opts));
  const closedIdx = exprs.map((e, i) => (e.ready ? -1 : i)).filter((i) => i >= 0);
  const ready = list.length > 0 && closedIdx.length === 0;
  const tip = closedIdx.length ? { key: list.length > 1 ? 'pt.group_eyes' : 'pt.eyes_open', prio: 60, vars: { n: closedIdx.length } } : null;
  return { ready, n: list.length, closedIdx, exprs, tip };
}

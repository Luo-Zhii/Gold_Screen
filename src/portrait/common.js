// Hình học dùng chung cho phân tích chân dung: mặt (FaceMesh 478 điểm), dáng (Pose 33 điểm), mốc cơ thể theo chiều dọc.
// Mọi toạ độ chuẩn hoá theo khung nhìn thấy: x sang phải, y xuống dưới, 0..1.

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;

// MediaPipe Pose
export const P = {
  NOSE: 0, L_EAR: 7, R_EAR: 8, L_SH: 11, R_SH: 12, L_EL: 13, R_EL: 14, L_WR: 15, R_WR: 16,
  L_PINKY: 17, R_PINKY: 18, L_INDEX: 19, R_INDEX: 20, L_THUMB: 21, R_THUMB: 22,
  L_HIP: 23, R_HIP: 24, L_KNEE: 25, R_KNEE: 26, L_ANK: 27, R_ANK: 28, L_HEEL: 29, R_HEEL: 30, L_FOOT: 31, R_FOOT: 32,
};

/** Điểm pose nếu đủ tin cậy (v hoặc visibility ≥ t). */
export function pv(pose, i, t = 0.5) {
  const p = pose && pose[i];
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  const v = p.v ?? p.visibility ?? 1;
  return v >= t ? p : null;
}
export const inside = (p, r, m = 0) => !!p && p.x >= r.x - m && p.x <= r.x + r.w + m && p.y >= r.y - m && p.y <= r.y + r.h + m;

/** Điểm FaceMesh thứ i (hoặc null). */
export function lm(face, i) {
  const L = face && face.landmarks;
  return L && L.length > i && L[i] ? L[i] : null;
}
export const hasMesh = (face) => !!(face && face.landmarks && face.landmarks.length >= 468);
export const hasIris = (face) => !!(face && face.landmarks && face.landmarks.length >= 478);

export function meanPt(face, idx) {
  let x = 0, y = 0, n = 0;
  for (const i of idx) { const p = lm(face, i); if (p) { x += p.x; y += p.y; n++; } }
  return n ? { x: x / n, y: y / n } : null;
}
export const dist = (a, b, ax = 1) => Math.hypot((a.x - b.x) * ax, a.y - b.y);

/** Hướng mặt theo ảnh: >0 mũi lệch sang phải ẢNH (mặt nhìn về phía phải ảnh). Khoảng −1..1. */
export function faceTurn(face) {
  if (hasMesh(face)) {
    const a = lm(face, 234), b = lm(face, 454), n = lm(face, 1);
    const mid = (a.x + b.x) / 2, half = Math.abs(b.x - a.x) / 2 || 1e-3;
    return clamp((n.x - mid) / half, -1, 1);
  }
  return Number.isFinite(face && face.turn) ? face.turn : 0;
}

/**
 * Hình học mặt. top = ước lượng đỉnh đầu (gồm tóc), chin = cằm, eyeY = đường mắt, w = bề ngang mặt (2 má), cx = tâm ngang.
 * Không có lưới điểm thì suy từ box (box của lưới 468 điểm: từ trán trên đến cằm).
 */
export function faceGeom(face) {
  if (!face || !face.box) return null;
  const b = face.box;
  if (hasMesh(face)) {
    const t10 = lm(face, 10), c152 = lm(face, 152);
    const er = meanPt(face, [33, 133]), el = meanPt(face, [263, 362]);
    const len = Math.max(1e-4, c152.y - t10.y);
    const w = Math.abs(lm(face, 454).x - lm(face, 234).x) || b.w;
    return {
      cx: (lm(face, 234).x + lm(face, 454).x) / 2,
      eyeY: (er.y + el.y) / 2, eyeR: er, eyeL: el,
      top: t10.y - 0.35 * len, brow: t10.y + 0.22 * len, chin: c152.y,
      w, h: len, turn: faceTurn(face),
      roll: Math.atan2(el.y - er.y, el.x - er.x),
    };
  }
  return {
    cx: b.x + b.w / 2, eyeY: b.y + 0.42 * b.h, eyeR: null, eyeL: null,
    top: b.y - 0.35 * b.h, brow: b.y + 0.22 * b.h, chin: b.y + b.h,
    w: b.w, h: b.h, turn: faceTurn(face), roll: 0,
  };
}

// Mốc dọc cơ thể theo "đơn vị đầu" (đỉnh đầu = 0, cằm = 1), tỉ lệ người thật ~7,5 đầu.
export const CANON = { top: 0, chin: 1, shoulder: 1.4, chest: 2.0, waist: 2.9, hip: 3.6, thigh: 4.4, knee: 5.3, shin: 6.2, ankle: 7.1, sole: 7.5 };
const ORDER = Object.keys(CANON);

/**
 * Vị trí y (chuẩn hoá) của từng mốc: lấy từ pose khi thấy rõ, còn lại nội/ngoại suy theo tỉ lệ chuẩn.
 * Trả về { y: {top, chin, ...}, anchors: [[c, y]...] } — anchors tăng dần, dùng cho yOf/cOf.
 */
export function bodyLevels(g, pose) {
  const known = [[CANON.top, g.top], [CANON.chin, g.chin]];
  const avgY = (a, b, t) => {
    const p = pv(pose, a, t), q = pv(pose, b, t);
    return p && q ? (p.y + q.y) / 2 : p ? p.y : q ? q.y : null;
  };
  if (pose) {
    const sh = avgY(P.L_SH, P.R_SH, 0.6);
    const hip = avgY(P.L_HIP, P.R_HIP, 0.6);
    const knee = avgY(P.L_KNEE, P.R_KNEE, 0.6);
    const ank = avgY(P.L_ANK, P.R_ANK, 0.6);
    let sole = null;
    for (const i of [P.L_HEEL, P.R_HEEL, P.L_FOOT, P.R_FOOT]) { const p = pv(pose, i, 0.5); if (p) sole = Math.max(sole ?? -Infinity, p.y); }
    for (const [c, y] of [[CANON.shoulder, sh], [CANON.hip, hip], [CANON.knee, knee], [CANON.ankle, ank], [CANON.sole, sole]]) {
      if (y == null) continue;
      if (y > known[known.length - 1][1] + 1e-3) known.push([c, y]);
    }
  }
  const anchors = known;
  const y = {};
  for (const k of ORDER) y[k] = yOfAnchors(anchors, CANON[k]);
  return { y, anchors };
}

function yOfAnchors(A, c) {
  if (A.length === 1) return A[0][1];
  let i = 0;
  while (i < A.length - 2 && c > A[i + 1][0]) i++;
  const [c0, y0] = A[i], [c1, y1] = A[i + 1];
  return y0 + ((c - c0) * (y1 - y0)) / (c1 - c0 || 1);
}
/** Mốc c (đơn vị đầu) → y chuẩn hoá. */
export const yOf = (L, c) => yOfAnchors(L.anchors, c);
/** y chuẩn hoá → c (đơn vị đầu). */
export function cOf(L, y) {
  const A = L.anchors;
  let i = 0;
  while (i < A.length - 2 && y > A[i + 1][1]) i++;
  const [c0, y0] = A[i], [c1, y1] = A[i + 1];
  return c0 + ((y - y0) * (c1 - c0)) / (y1 - y0 || 1e-6);
}

/** IoU hai box chuẩn hoá. */
export function iou(a, b) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const u = a.w * a.h + b.w * b.h - i;
  return u > 0 ? i / u : 0;
}

/** Trình đọc luma: nhận Float32Array 0..1 (frame.js grab) hoặc Uint8Array 0..255. */
export function lumaReader(luma, w, h) {
  const k = luma instanceof Uint8Array || luma instanceof Uint8ClampedArray ? 1 / 255 : 1;
  const at = (px, py) => luma[clamp(py | 0, 0, h - 1) * w + clamp(px | 0, 0, w - 1)] * k;
  /** Trung bình trong đĩa bán kính r px quanh (x,y) chuẩn hoá. */
  const disc = (x, y, r) => {
    const cx = x * w, cy = y * h, R = Math.max(0.5, r), R2 = R * R;
    let s = 0, n = 0;
    for (let dy = -Math.ceil(R); dy <= Math.ceil(R); dy++) for (let dx = -Math.ceil(R); dx <= Math.ceil(R); dx++) {
      if (dx * dx + dy * dy > R2) continue;
      s += at(cx + dx, cy + dy); n++;
    }
    return n ? s / n : at(cx, cy);
  };
  const rect = (x0, y0, x1, y1) => {
    const a = clamp(Math.floor(x0 * w), 0, w - 1), b = clamp(Math.ceil(x1 * w), a + 1, w);
    const c = clamp(Math.floor(y0 * h), 0, h - 1), d = clamp(Math.ceil(y1 * h), c + 1, h);
    let s = 0, n = 0;
    for (let yy = c; yy < d; yy++) for (let xx = a; xx < b; xx++) { s += luma[yy * w + xx] * k; n++; }
    return n ? s / n : 0;
  };
  return { at, disc, rect, k };
}

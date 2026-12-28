// Nhận diện cảnh từ mặt/dáng/vật/saliency/đường thẳng/cảm biến. Ngưỡng theo docs/composition-rules.md §4.2.
export const FOOD = new Set(['banana', 'apple', 'sandwich', 'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'bowl', 'cup', 'wine glass', 'fork', 'knife', 'spoon', 'dining table', 'bottle']);
export const SCENES = ['portrait', 'group', 'selfie', 'landscape', 'object', 'food', 'architecture', 'night', 'other'];

/** Đếm người: ưu tiên mặt, bổ sung dáng (người quay lưng/ở xa không thấy mặt). */
export function peopleOf(A) {
  const faces = A.faces || [];
  const poses = (A.poses || []).filter((p) => (p[0].v ?? 1) > 0.4 || (p[11].v > 0.5 && p[12].v > 0.5));
  // dáng không có mặt tương ứng
  const extra = poses.filter((p) => !faces.some((f) => {
    const n = p[0];
    return n.x > f.box.x - f.box.w * 0.3 && n.x < f.box.x + f.box.w * 1.3 && n.y > f.box.y - f.box.h * 0.3 && n.y < f.box.y + f.box.h * 1.3;
  }));
  return { faces, poses, count: faces.length + extra.length };
}

export function classify(A) {
  const P = peopleOf(A);
  const pitch = A.sensors && A.sensors.available ? A.sensors.pitch : null;
  const dark = A.exp && A.exp.low;
  if (P.count >= 1) {
    const f = P.faces[0];
    const big = f && f.box.w > 0.26;
    if (A.facing === 'user' && P.count <= 3) return { scene: 'selfie', people: P.count, night: dark };
    if (P.count >= 2) return { scene: 'group', people: P.count, night: dark };
    if (big && A.facing === 'user') return { scene: 'selfie', people: 1, night: dark };
    return { scene: 'portrait', people: 1, night: dark };
  }
  if (dark) return { scene: 'night', people: 0, night: true };
  const objs = (A.objects || []).filter((o) => o.label !== 'person');
  const foodHits = objs.filter((o) => FOOD.has(o.label)).length;
  const topDown = pitch != null && pitch < -35;
  if (foodHits || (topDown && A.color && A.color.warm > 0.18)) return { scene: 'food', people: 0 };
  const ln = A.lines || {};
  const vert = (ln.verticals || []).length;
  if (vert >= 3 && (ln.edgeDensity || 0) > 0.06 && !(ln.horizon && ln.horizon.strength > 0.8)) return { scene: 'architecture', people: 0 };
  if ((ln.horizon && ln.horizon.strength > 0.45) || (A.sky || 0) > 0.35) return { scene: 'landscape', people: 0 };
  const bigObj = objs.find((o) => o.box.w * o.box.h > 0.06);
  if (bigObj || topDown || (A.sal && A.sal.focus > 0.55)) return { scene: 'object', people: 0 };
  return { scene: 'other', people: 0 };
}

/** Giữ cảnh ổn định: chỉ đổi khi cảnh mới xuất hiện liên tục ~0.8 s. */
export class SceneTracker {
  constructor() { this.cur = null; this.cand = null; this.since = 0; }
  update(res, now = performance.now()) {
    if (!this.cur) { this.cur = res; return res; }
    if (res.scene === this.cur.scene) { this.cur = res; this.cand = null; return res; }
    if (!this.cand || this.cand.scene !== res.scene) { this.cand = res; this.since = now; }
    if (now - this.since > 800) { this.cur = res; this.cand = null; }
    return this.cur;
  }
}

/** Tỉ lệ khung gợi ý theo cảnh (docs §3). */
export const ASPECT_FOR = {
  portrait: ['4:5', '3:4'], group: ['3:2', '16:9'], selfie: ['3:4', '4:5'], landscape: ['3:2', '16:9'],
  object: ['4:5', '1:1'], food: ['1:1', '4:5'], architecture: ['4:5', '3:4'], night: ['3:2', '4:5'], other: ['4:5', '3:2'],
};
export const ASPECT_VAL = { '4:5': 4 / 5, '3:4': 3 / 4, '9:16': 9 / 16, '1:1': 1, '16:9': 16 / 9, '3:2': 3 / 2, '2:3': 2 / 3, '5:4': 5 / 4, '4:3': 4 / 3 };

/** Cùng tỉ lệ nhưng theo chiều ảnh (dọc/ngang). */
export function orientAspect(a, landscape) {
  const v = ASPECT_VAL[a] || 1;
  return landscape ? Math.max(v, 1 / v) : Math.min(v, 1 / v);
}

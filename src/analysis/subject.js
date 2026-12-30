// Khoá chủ thể: chọn MỘT người làm chủ thể (to + gần giữa, hoặc người được chạm), bám theo qua từng khung,
// và chỉ cho tự chụp khi chính người đó đã vào vị trí: đủ lớn, không bị cắt, nhìn vào máy, mắt mở, đứng yên ~1 s
// trong lúc máy cũng đứng yên. Không có người ⇒ không tự chụp (giơ máy lên lia phong cảnh/đồ vật không bị chụp).
// Toạ độ: chuẩn hoá theo vùng cắt khung ngắm (cùng hệ với A.faces / A.poses), chưa lật gương.

const STILL_MS = 1000; // chủ thể + máy đứng yên chừng này mới chụp
const MOVE_MAX = 0.035; // tâm chủ thể xê dịch tối đa (theo cạnh khung) trong lúc "đứng yên"
const SIZE_MAX = 0.12; // to/nhỏ đi tối đa (tiến/lùi)
const LOST_MS = 1500; // mất dấu quá lâu ⇒ bỏ khoá chạm tay
const AIM_MS = 10000; // cảnh: máy phải được giơ/lia trong chừng này trước khi giữ yên

function poseBox(p) {
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0, n = 0;
  for (const q of p) {
    if (!q || (q.v != null && q.v < 0.5)) continue;
    x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); n++;
  }
  if (n < 6) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const center = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const inside = (pt, b, pad = 0) => pt.x >= b.x - pad && pt.x <= b.x + b.w + pad && pt.y >= b.y - pad && pt.y <= b.y + b.h + pad;

/** Mỗi người: khung mặt (nếu có) + khung thân từ dáng; box = khung đánh dấu trên màn hình. */
function candidates(A) {
  const faces = A.faces || [], poses = A.poses || [];
  const bodies = poses.map((p, i) => ({ i, box: poseBox(p), p })).filter((b) => b.box);
  const used = new Set();
  const out = [];
  for (const f of faces) {
    const c = center(f.box);
    const body = bodies.find((b) => !used.has(b.i) && inside(c, b.box, 0.03));
    if (body) used.add(body.i);
    out.push({ face: f, pose: body ? body.p : null, box: f.box, body: body ? body.box : null, c });
  }
  for (const b of bodies) {
    if (used.has(b.i)) continue;
    out.push({ face: null, pose: b.p, box: b.box, body: b.box, c: center(b.box) });
  }
  return out;
}

export class SubjectLock {
  constructor() { this.reset(); }

  reset() {
    this.cur = null; // {kind:'person'|'scene'|'view'|'point', c, size, box, face, pose}
    this.manual = false; // người dùng chạm chọn
    this.lostAt = 0;
    this.stillSince = 0;
    this.anchor = null; // vị trí/kích thước lúc bắt đầu đứng yên
    this.phoneMovedAt = 0; // lần gần nhất máy bị lia/giơ mạnh
    this.shakyAt = 0; // lần gần nhất máy còn rung nhẹ (cảnh cần cầm thật yên)
  }

  /** Chạm vào khung ngắm (toạ độ đã bỏ gương): trúng người ⇒ khoá người đó; không ⇒ khoá điểm cảnh đó. */
  pick(A, x, y) {
    const cs = candidates(A);
    let best = null, bd = Infinity;
    for (const k of cs) {
      const b = k.body || k.box;
      if (!inside({ x, y }, b, 0.04) && !inside({ x, y }, k.box, 0.04)) continue;
      const d = Math.hypot(k.c.x - x, k.c.y - y);
      if (d < bd) { bd = d; best = k; }
    }
    const now = performance.now();
    if (best) this._set({ kind: 'person', ...best }, now);
    else this._set({ kind: 'point', c: { x, y }, box: { x: x - 0.09, y: y - 0.09, w: 0.18, h: 0.18 } }, now);
    this.manual = true;
    this.lostAt = 0;
    return best ? 'person' : 'point';
  }

  _size(k) {
    if (k.kind === 'person' || k.face || k.pose) return k.face ? k.face.box.h : ((k.body || k.box).h * 0.18); // quy về "cỡ mặt"
    return k.box ? Math.sqrt(k.box.w * k.box.h) : 1;
  }

  _set(k, now) {
    const prev = this.cur;
    this.cur = { kind: k.kind || 'person', c: k.c, size: this._size(k), box: k.box, body: k.body || null, face: k.face || null, pose: k.pose || null, src: k.src || null };
    if (!prev || prev.kind !== this.cur.kind || Math.hypot(prev.c.x - k.c.x, prev.c.y - k.c.y) > 0.2) { this.stillSince = now; this.anchor = null; }
  }

  /**
   * shake: rung máy 0..1. needFace: không theo dáng mẫu ⇒ người phải thấy mặt.
   * scene: F.subject (chủ thể không phải người: {x,y,box,src:'object'|'saliency'}); sceneKind: loại cảnh đang nhận.
   * Trả { subject, ok, still (0..1), why } — ok = chủ thể đủ điều kiện để tự chụp.
   */
  update(A, now, { shake = 0, needFace = true, scene = null, sceneKind = 'other', front = false } = {}) {
    if (shake > 0.4) this.phoneMovedAt = now;
    if (shake > 0.2) this.shakyAt = now;
    if (this.manual && this.cur && this.cur.kind === 'point') return this._scene(this.cur, now, true);
    const cs = candidates(A);
    let next = null;
    if (this.cur && this.cur.kind === 'person') { // bám theo người cũ (gần nhất)
      let bd = Infinity;
      for (const k of cs) {
        const d = Math.hypot(k.c.x - this.cur.c.x, k.c.y - this.cur.c.y);
        if (d < bd) { bd = d; next = k; }
      }
      if (next && bd > Math.max(0.18, this.cur.size * 2.5)) next = null;
    }
    if (!next && this.manual && this.cur && this.cur.kind === 'person') { // người được chạm khuất tạm thời
      if (!this.lostAt) this.lostAt = now;
      if (now - this.lostAt < LOST_MS) { this.stillSince = now; this.anchor = null; return { subject: this.cur, ok: false, still: 0, why: 'lost' }; }
    }
    if (next) this.lostAt = 0;
    if (!next) {
      this.manual = false;
      const score = (k) => Math.sqrt(this._size(k)) * (1.2 - Math.hypot(k.c.x - 0.5, k.c.y - 0.5)) * (k.face ? 1 : 0.6);
      let bs = 0;
      for (const k of cs) { const sc = score(k); if (sc > bs) { bs = sc; next = k; } }
    } else if (!this.manual) {
      // người khác to hơn hẳn (≥ 1.6 lần) và gần giữa hơn ⇒ chuyển chủ thể
      const mine = this._size(next);
      const other = cs.find((k) => k !== next && this._size(k) > mine * 1.6 && Math.hypot(k.c.x - 0.5, k.c.y - 0.5) < Math.hypot(next.c.x - 0.5, next.c.y - 0.5));
      if (other) next = other;
    }
    if (next) { this._set({ kind: 'person', ...next }, now); return this._person(this.cur, now, needFace, front); }
    // không có người: chủ thể là cảnh (đồ vật / vùng nổi bật), phong cảnh thì cả khung
    if (needFace === false) { this.cur = null; return { subject: null, ok: false, still: 0, why: 'none' }; } // theo dáng mẫu mà chưa có người
    if (scene && scene.box) this._set({ kind: 'scene', c: { x: scene.x, y: scene.y }, box: scene.box, src: scene.src }, now);
    else if (sceneKind === 'landscape') this._set({ kind: 'view', c: { x: 0.5, y: 0.5 }, box: null }, now);
    else { this.cur = null; this.stillSince = now; this.anchor = null; return { subject: null, ok: false, still: 0, why: 'none' }; }
    const r = this._scene(this.cur, now, false);
    // tự chọn cảnh chỉ khi chắc: đồ vật nhận ra được hoặc phong cảnh; vùng nổi bật chung chung / cảnh không rõ (tường, sàn,
    // trần…) chỉ chụp khi người dùng chạm chọn
    if (r.ok && (sceneKind === 'other' || (this.cur.kind === 'scene' && this.cur.src !== 'object'))) { r.ok = false; r.why = 'weak'; }
    // phải có động tác ngắm: vừa giơ/lia máy (≤ 10 s) rồi mới giữ yên — máy đặt nằm yên trên bàn không tự chụp
    else if (r.ok && now - this.phoneMovedAt > AIM_MS) { r.ok = false; r.why = 'aim'; }
    return r;
  }

  /** Đứng yên: tâm/cỡ chủ thể không đổi quá ngưỡng kể từ mốc. */
  _still(s, now, move, reset) {
    if (reset || !this.anchor || Math.hypot(s.c.x - this.anchor.c.x, s.c.y - this.anchor.c.y) > move ||
        Math.abs(s.size / this.anchor.size - 1) > SIZE_MAX) {
      this.anchor = { c: s.c, size: s.size };
      this.stillSince = now;
    }
    return now - this.stillSince;
  }

  _person(s, now, needFace, front) {
    let why = '';
    const f = s.face;
    if (needFace && !f) why = 'noface';
    else if (f && f.box.h < 0.06) why = 'small';
    else if (!f && s.body && s.body.h < 0.3) why = 'small';
    else if (f && (f.box.y < 0.005 || f.box.x < 0.005 || f.box.x + f.box.w > 0.995)) why = 'cut';
    else if (f && Math.abs(f.yaw || f.turn || 0) > 32) why = 'look';
    else if (f && f.blink && Math.max(f.blink[0] || 0, f.blink[1] || 0) > 0.5) why = 'blink';
    else if (now - this.phoneMovedAt < 900) why = 'phone';
    const ms = this._still(s, now, MOVE_MAX, why === 'phone');
    // selfie: nhìn màn hình bình thường trông y như đang tạo dáng ⇒ cần thêm tín hiệu "chụp đi" là cười
    if (!why && front && needFace && f && (f.smile || 0) < 0.4) why = 'smile';
    const still = Math.min(1, ms / STILL_MS);
    if (!why && still < 1) why = 'settle';
    return { subject: s, ok: !why, still, why };
  }

  /** Cảnh: không có người để "đứng yên" ⇒ dựa vào máy được ngắm thật yên + chủ thể không trôi trong khung. */
  _scene(s, now, manual) {
    const need = manual ? 1200 : s.kind === 'scene' && s.src === 'object' ? 1500 : 2000;
    const move = s.src === 'saliency' || s.kind === 'view' ? 0.08 : 0.05; // vùng nổi bật hơi nhảy giữa các khung
    const shaky = now - this.shakyAt < 200;
    const ms = Math.min(this._still(s, now, move, shaky), now - this.shakyAt);
    const still = Math.min(1, ms / need);
    const why = shaky ? 'phone' : still < 1 ? 'settle' : '';
    return { subject: s, ok: !why, still, why };
  }
}

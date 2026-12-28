// Client của vision-worker: gửi ImageBitmap thu nhỏ, nhận mặt/dáng/vật/mask.
// Không có model (offline lần đầu, máy cũ) → available=false, app dùng phân tích thuần JS.
import { srcSize } from '../util.js';

export class Vision {
  constructor() {
    this.ok = {};
    this.available = false;
    this.failed = {};
    this._id = 0;
    this._pending = new Map();
    this.busy = false;
    this.restarts = 0;
    // máy từng bị wasm sập ở bước tách nền (GPU thiếu texture float) ⇒ không gọi tách nền nữa
    try { this.noSeg = localStorage.getItem('kv.noSeg') === '1'; } catch (_) { this.noSeg = false; }
    this._spawn();
  }

  _spawn() {
    try {
      this.w = new Worker(new URL('./vision-worker.js', import.meta.url)); // worker cổ điển
      this.w.onmessage = (e) => this._onMsg(e.data);
      this.w.onerror = (e) => { this.available = false; this._rejectAll(e.message || 'worker error'); const r = this._readyRes; this._readyRes = null; r && r(false); }; // không bắt chờ 45 s
    } catch (e) {
      this.w = null;
    }
    this.ready = this.w ? new Promise((res) => { this._readyRes = res; }) : Promise.resolve(false);
    if (this.w) {
      this.w.postMessage({ type: 'init', preload: ['face', 'pose'] });
      setTimeout(() => this._readyRes && this._readyRes(false), 45000);
    }
  }

  /** wasm trong worker bị abort ⇒ mọi lượt sau đều lỗi: bỏ worker, dựng lại (tối đa 3 lần/phiên). */
  _restart() {
    if (this.restarts >= 3) { this.available = false; return; }
    this.restarts++;
    try { this.w && this.w.terminate(); } catch (_) { /* */ }
    this._rejectAll('vision restarted');
    this.available = false;
    this.busy = false;
    this._spawn();
    this._restarting = this.ready.then(() => { this._restarting = null; });
  }

  _onMsg(m) {
    if (m.type === 'ready') {
      this.ok = m.ok || {};
      this.failed = m.failed || {};
      this.available = !!(this.ok.face || this.ok.pose);
      this.delegate = m.delegate;
      const r = this._readyRes; this._readyRes = null; r && r(this.available);
      return;
    }
    if (m.type === 'warmed') { this.ok[m.task] = m.ok; return; }
    const p = this._pending.get(m.id);
    if (!p) { if (m.fatal) { if (m.fatalIn === 'seg') { this.noSeg = true; try { localStorage.setItem('kv.noSeg', '1'); } catch (_) { /* */ } } setTimeout(() => this._restart(), 0); } return; }
    this._pending.delete(m.id);
    if (m.failed) this.failed = m.failed;
    if (m.type === 'error') p.rej(new Error(m.error)); else p.res(decode(m));
    if (m.fatal) {
      if (m.fatalIn === 'seg') { this.noSeg = true; try { localStorage.setItem('kv.noSeg', '1'); } catch (_) { /* */ } }
      setTimeout(() => this._restart(), 0);
    }
  }

  _rejectAll(err) { for (const p of this._pending.values()) p.rej(new Error(err)); this._pending.clear(); }

  warm(task) { if (this.w && !this.ok[task] && !this.failed[task]) this.w.postMessage({ type: 'warm', task }); }

  /**
   * @param src  video/canvas/bitmap
   * @param rect vùng chuẩn hoá cần phân tích (vùng đang hiện trên màn)
   * @param want {face,pose,object,seg}
   * @param opts {maxSide, still}
   */
  async detect(src, rect, want, opts = {}) {
    try { return await this._detect(src, rect, want, opts); } catch (e) {
      // worker bị dựng lại giữa chừng: ảnh tĩnh thì chờ xong rồi thử lại một lần (bỏ tách nền nếu chính nó làm sập)
      if (!opts.still || !/restarted/.test(String(e && e.message))) throw e;
      if (this._restarting) await this._restarting;
      return this._detect(src, rect, want, opts);
    }
  }

  async _detect(src, rect, want, opts = {}) {
    if (this._restarting && opts.still) await this._restarting; // ảnh tĩnh (màn sửa): chờ dựng lại xong, đừng trả rỗng
    if (!this.w || (!this.available && !opts.force)) return null;
    if (want && want.seg && this.noSeg && !(opts.still && NATIVE_SEG)) want = { ...want, seg: false };
    const { w, h } = srcSize(src);
    if (!w || !h) return null;
    const r = rect || { x: 0, y: 0, w: 1, h: 1 };
    const maxSide = opts.maxSide || 384;
    const sw = w * r.w, sh = h * r.h;
    const s = Math.min(1, maxSide / Math.max(sw, sh));
    let bmp;
    try {
      bmp = await createImageBitmap(src, r.x * w, r.y * h, sw, sh, { resizeWidth: Math.round(sw * s), resizeHeight: Math.round(sh * s), resizeQuality: 'medium' });
    } catch (_) {
      return null;
    }
    // app Android: ảnh tĩnh tách nền bằng ML Kit gốc (ổn định, không phụ thuộc GPU của WebView)
    let nseg = null;
    if (want && want.seg && opts.still && NATIVE_SEG) {
      nseg = nativeSegment(bmp);
      if (nseg) want = { ...want, seg: false };
    }
    const id = ++this._id;
    this.busy = true;
    try {
      const r = await new Promise((res, rej) => {
        this._pending.set(id, { res, rej });
        this.w.postMessage({ type: 'frame', id, bitmap: bmp, want, still: !!opts.still }, [bmp]);
      });
      if (r && nseg) r.seg = nseg;
      return r;
    } finally {
      this.busy = false;
    }
  }
}

const NATIVE_SEG = typeof window !== 'undefined' && window.KVNative && typeof window.KVNative.segment === 'function';

/** ImageBitmap → mask người/nền từ ML Kit: { width, height, categories } (0 nền, 5 người) hoặc null. */
function nativeSegment(bmp) {
  try {
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    const b64 = c.toDataURL('image/jpeg', 0.9).split(',')[1];
    const out = window.KVNative.segment(b64);
    if (!out) return null;
    const i1 = out.indexOf(','), i2 = out.indexOf(',', i1 + 1);
    const width = +out.slice(0, i1), height = +out.slice(i1 + 1, i2);
    const bin = atob(out.slice(i2 + 1));
    const categories = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) categories[i] = bin.charCodeAt(i);
    return categories.length === width * height ? { width, height, categories } : null;
  } catch (_) { return null; }
}

function decode(m) {
  const faces = (m.faces || []).map((f) => {
    const n = f.lm.length / 3;
    const landmarks = new Array(n);
    for (let i = 0; i < n; i++) landmarks[i] = { x: f.lm[i * 3], y: f.lm[i * 3 + 1], z: f.lm[i * 3 + 2] };
    // hướng mặt từ landmark: mũi (1) so với hai má (234 phải ảnh-trái, 454)
    const a = landmarks[234], b = landmarks[454], nose = landmarks[1];
    let turn = 0;
    if (a && b && nose) {
      const mid = (a.x + b.x) / 2, half = Math.abs(b.x - a.x) / 2 || 1e-3;
      turn = (nose.x - mid) / half; // >0: mũi lệch sang phải ẢNH → mặt nhìn về phía phải ảnh
    }
    return { box: f.box, landmarks, blink: f.blink, smile: f.smile, yaw: f.yaw, pitch: f.pitch, roll: f.roll, turn };
  });
  const poses = (m.poses || []).map((p) => {
    const pts = new Array(33);
    for (let i = 0; i < 33; i++) pts[i] = { x: p[i * 4], y: p[i * 4 + 1], z: p[i * 4 + 2], v: p[i * 4 + 3] };
    return pts;
  });
  return { faces, poses, objects: m.objects || [], seg: m.seg || null, ms: m.ms, error: m.error };
}

/** Đổi kết quả từ hệ rect con về hệ toàn khung (để vẽ/hiệu ứng trên toàn video). */
export function mapFacesToFull(faces, rect) {
  if (!rect || (rect.x === 0 && rect.y === 0 && rect.w === 1 && rect.h === 1)) return faces;
  const X = (x) => rect.x + x * rect.w, Y = (y) => rect.y + y * rect.h;
  return faces.map((f) => ({
    ...f,
    box: { x: X(f.box.x), y: Y(f.box.y), w: f.box.w * rect.w, h: f.box.h * rect.h },
    landmarks: f.landmarks ? f.landmarks.map((p) => ({ x: X(p.x), y: Y(p.y), z: p.z })) : null,
  }));
}

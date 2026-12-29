// Camera gốc của điện thoại (CameraX trong app Android) — cùng giao diện với Camera (getUserMedia).
// Khung ngắm do Android vẽ ngay dưới trang (trong suốt) ⇒ mượt, nét như camera thường.
// Trang chỉ nhận khung phân tích nhỏ (JPEG ≤ 480 px) để chấm bố cục/nhận diện, và ảnh/video đủ độ phân giải khi chụp/quay.
import { centerCrop, sleep } from '../util.js';

const N = typeof window !== 'undefined' ? window.KVNative : null;
const BASE = 'https://appassets.androidplatform.net/__kv/';

export function nativeCameraAvailable() {
  try { return !!(N && N.camAvailable && N.camAvailable()); } catch (_) { return false; }
}

const waiters = new Map(); // id → resolve
let listener = null;
if (typeof window !== 'undefined') {
  window.__kvCam = (e) => {
    if (!e) return;
    if ((e.type === 'photo' || e.type === 'video') && waiters.has(e.id)) { const r = waiters.get(e.id); waiters.delete(e.id); r(e); }
    if (listener) listener(e);
  };
}

export class NativeCamera {
  constructor(video) {
    this.video = video;
    this.native = true;
    this.stream = null;      // khác null khi đang chạy (màn camera kiểm cờ này)
    this.audioTrack = null;
    this.facing = 'environment';
    this.purpose = 'photo';
    this.caps = {};
    this.source = null;      // ImageBitmap khung phân tích mới nhất
    this._w = 0; this._h = 0;
    this._seq = 0;
    this._tok = 0;
    this.fastOn = false;
    this.layoutRect = null;
    this._ev = 0;
  }

  get mirror() { return this.facing === 'user'; }
  get size() { return { w: this._w, h: this._h }; }
  get ready() { return !!(this.stream && this._w && this.source); }
  get hasTorch() { return !!this.caps.torch; }
  get hasExposureComp() { return this.caps.evMax > this.caps.evMin; }
  get canFastExposure() { return false; } // camera gốc tự giữ ≥ 24 fps
  get zoomCaps() {
    const c = this.caps;
    if (!(c.zoomMax > c.zoomMin)) return null;
    return { min: c.zoomMin, max: c.zoomMax, step: 0.1, current: this._zoom || c.zoom || 1 };
  }

  static supported() { return nativeCameraAvailable(); }

  async start({ facing = this.facing, purpose = this.purpose } = {}) {
    this.stop();
    const tok = this._tok;
    this.facing = facing;
    this.purpose = purpose;
    const ready = new Promise((res, rej) => {
      listener = (e) => {
        if (tok !== this._tok) return;
        if (e.type === 'bound') this.caps = e;
        else if (e.type === 'ready') { this._w = e.w; this._h = e.h; res(); }
        else if (e.type === 'error') rej(Object.assign(new Error(e.error || 'camera'), { name: e.error === 'denied' ? 'NotAllowedError' : 'Error' }));
      };
      setTimeout(() => rej(new Error('camera timeout')), 12000);
    });
    N.camStart(facing, purpose);
    if (this.layoutRect) this._sendLayout();
    await ready;
    if (tok !== this._tok) return this;
    this.stream = { native: true };
    this._pull(tok);
    // chờ khung phân tích đầu tiên để kích thước/crop đúng
    for (let i = 0; i < 40 && !this.source && tok === this._tok; i++) await sleep(50);
    return this;
  }

  /** Kéo khung phân tích mới nhất ~10 lần/giây (chỉ khi trang đang mở màn camera). */
  async _pull(tok) {
    while (tok === this._tok) {
      const t0 = performance.now();
      try {
        const r = await fetch(BASE + 'frame?t=' + t0, { cache: 'no-store' });
        if (r.status === 200) {
          const seq = +(r.headers.get('X-Seq') || 0);
          if (seq !== this._seq) {
            this._seq = seq;
            const bmp = await createImageBitmap(await r.blob());
            if (tok !== this._tok) { bmp.close(); break; }
            const old = this.source;
            this.source = bmp;
            this._w = bmp.width; this._h = bmp.height;
            if (old && old.close) setTimeout(() => old.close(), 500); // phân tích đang dở vẫn dùng được
          }
        }
      } catch (_) { /* */ }
      await sleep(Math.max(15, 95 - (performance.now() - t0)));
    }
  }

  stop() {
    this._tok++;
    if (this.stream) { try { N.camStop(); } catch (_) { /* */ } }
    this.stream = null;
    this._w = this._h = 0;
    if (this.source && this.source.close) this.source.close();
    this.source = null;
  }

  async flip(opts = {}) {
    return this.start({ ...opts, facing: this.facing === 'user' ? 'environment' : 'user', purpose: opts.purpose || this.purpose });
  }

  /** Ô khung ngắm trên trang (CSS px) — khung gốc của Android đặt khít vào đó. */
  layout(rect) {
    this.layoutRect = { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
    this._sendLayout();
  }
  _sendLayout() {
    const r = this.layoutRect;
    if (!r) return;
    try { N.camLayout(r.x, r.y, r.w, r.h, window.devicePixelRatio || 1); } catch (_) { /* */ }
  }

  _crop() {
    const r = this.layoutRect;
    return r && this._w ? centerCrop(this._w, this._h, r.w / r.h) : { x: 0, y: 0, w: 1, h: 1 };
  }

  /** x, y chuẩn hoá trong khung phân tích (không gương) — đổi sang toạ độ ô khung ngắm đang hiện. */
  async focusAt(x, y) {
    const c = this._crop();
    let vx = (x - c.x) / c.w, vy = (y - c.y) / c.h;
    if (this.mirror) vx = 1 - vx;
    try { N.camFocus(Math.min(1, Math.max(0, vx)), Math.min(1, Math.max(0, vy))); return true; } catch (_) { return false; }
  }
  async setTorch(on) { try { N.camTorch(!!on); return true; } catch (_) { return false; } }
  async setZoom(v) {
    const z = this.zoomCaps; if (!z) return false;
    this._zoom = Math.max(z.min, Math.min(z.max, v));
    try { N.camZoom(this._zoom); return true; } catch (_) { return false; }
  }
  async setExposureComp(ev) {
    const c = this.caps; if (!this.hasExposureComp) return false;
    const idx = Math.round(ev / (c.evStep || 1));
    try { N.camExposure(Math.max(c.evMin, Math.min(c.evMax, idx))); return true; } catch (_) { return false; }
  }
  async setNight() { return false; } // máy tự giảm nhiễu khi chụp chế độ chất lượng cao
  async setFastExposure() { return false; }
  async setAutoExposure() { return true; }

  /** Ảnh đủ độ phân giải từ cảm biến (JPEG, EXIF xoay chuẩn). */
  /**
   * gallery: tên tệp ⇒ app Android tự lưu luôn vào Thư viện + làm ảnh nhỏ. Khi đó trả về ẢNH NHỎ (kvFast) ngay,
   * tệp gốc tải ở nền qua kvFull (Promise<Blob>) — nút chụp mở lại không phải chờ kéo 3 MB qua WebView.
   */
  async takePhoto({ gallery = '' } = {}) {
    const id = 'p' + Date.now();
    const done = new Promise((res) => { waiters.set(id, res); setTimeout(() => { if (waiters.has(id)) { waiters.delete(id); res({ ok: false }); } }, 15000); });
    if (gallery && N.camCaptureTo) N.camCaptureTo(id, gallery); else N.camCapture(id);
    const e = await done;
    if (!e.ok) return null;
    const file = BASE + 'file/' + id + '.jpg';
    const full = () => fetch(file, { cache: 'no-store' }).then((r) => r.blob()).then((b) => new Blob([b], { type: 'image/jpeg' }))
      .finally(() => { try { N.camRelease(id + '.jpg'); } catch (_) { /* */ } });
    if (e.gallery && e.thumb) {
      let th = null;
      try {
        const rt = await fetch(BASE + 'file/' + id + '_t.jpg', { cache: 'no-store' });
        if (rt.ok) th = new Blob([await rt.blob()], { type: 'image/jpeg' });
      } catch (_) { /* */ } finally { try { N.camRelease(id + '_t.jpg'); } catch (_) { /* */ } }
      if (th) { th.kvFast = true; th.kvW = e.w; th.kvH = e.h; th.kvFull = full(); return th; }
    }
    const b = await full();
    if (e.gallery) b.kvGallery = true;
    return b;
  }

  /** Không có luồng video trong trang: chụp 1 ảnh thật thay cho chụp chùm khung video. */
  async burstBest() {
    const b = await this.takePhoto();
    if (!b) return this.source ? createImageBitmap(this.source) : null; // bản sao: khung gốc sẽ bị đóng
    return createImageBitmap(b, { imageOrientation: 'from-image' });
  }
  frameCanvas() { return this.source; }

  async startRecording({ audio = true } = {}) {
    this._recId = 'v' + Date.now();
    this._recDone = new Promise((res) => waiters.set(this._recId, res));
    N.camRecStart(this._recId, !!audio);
    this._recT0 = performance.now();
  }
  get recElapsed() { return this._recT0 ? (performance.now() - this._recT0) / 1000 : 0; }
  async stopRecording() {
    const id = this._recId;
    if (!id) return null;
    this._recId = null; this._recT0 = 0;
    N.camRecStop();
    const e = await Promise.race([this._recDone, sleep(10000).then(() => ({ ok: false }))]);
    if (!e.ok) return null;
    try {
      const r = await fetch(BASE + 'file/' + id + '.mp4', { cache: 'no-store' });
      const b = await r.blob();
      return new Blob([b], { type: 'video/mp4' });
    } finally { try { N.camRelease(id + '.mp4'); } catch (_) { /* */ } }
  }
}

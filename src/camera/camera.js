// Camera: getUserMedia, đổi trước/sau, ImageCapture.takePhoto, lấy nét/đo sáng chạm, đèn, phơi sáng đêm.
import { srcSize, makeCanvas, ctx2d, isIOS, sleep } from '../util.js';

export class Camera {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.audioTrack = null;
    this.facing = 'environment';
    this.purpose = 'photo';
    this.imageCapture = null;
    this.caps = {};
  }

  get track() { return this.stream ? this.stream.getVideoTracks()[0] : null; }
  get mirror() { return this.facing === 'user'; }
  get size() { return srcSize(this.video); }
  get ready() { return !!(this.stream && this.video.videoWidth); }

  static supported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }

  async start({ facing = this.facing, purpose = this.purpose, audio = false } = {}) {
    this.stop();
    const tok = this._tok; // bấm đổi camera/chế độ liên tiếp hoặc ẩn app khi đang xin luồng → luồng cũ phải tắt
    this.facing = facing;
    this.purpose = purpose;
    const hasIC = 'ImageCapture' in window;
    const big = purpose === 'photo' && !hasIC; // iOS: không có takePhoto → xin luồng lớn hơn để ảnh nét
    const v = {
      facingMode: { ideal: facing },
      width: { ideal: purpose === 'video' ? 1920 : big ? 3264 : 1920 },
      height: { ideal: purpose === 'video' ? 1080 : big ? 2448 : 1440 },
      frameRate: { ideal: 30 },
    };
    if (purpose === 'video') v.aspectRatio = { ideal: 16 / 9 };
    else v.aspectRatio = { ideal: 4 / 3 };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: v, audio: audio ? { echoCancellation: true, noiseSuppression: true } : false });
    } catch (e) {
      try {
        if (audio) { // không có micro vẫn quay được hình
          stream = await navigator.mediaDevices.getUserMedia({ video: v, audio: false });
        } else if (e && e.name === 'OverconstrainedError') {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
        } else throw e;
      } catch (e2) {
        if (tok !== this._tok) return this; // lượt cũ (vd camera đang bị lượt sau giữ): đừng báo lỗi
        throw e2;
      }
    }
    if (tok !== this._tok) { for (const t of stream.getTracks()) t.stop(); return this; }
    this.stream = stream;
    this.audioTrack = stream.getAudioTracks()[0] || null;
    const track = this.track;
    try { this.caps = track.getCapabilities ? track.getCapabilities() : {}; } catch (_) { this.caps = {}; }
    this.fastOn = false; this.fastIso = 0; this.fastEt = 0;
    this.imageCapture = null;
    if (hasIC && purpose === 'photo') { try { this.imageCapture = new window.ImageCapture(track); } catch (_) { /* */ } }
    this.video.srcObject = stream;
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.setAttribute('playsinline', '');
    await this.video.play().catch(() => {});
    if (!this.video.videoWidth) await new Promise((r) => { this.video.onloadedmetadata = () => r(); setTimeout(r, 3000); });
    // lấy nét liên tục nếu có
    this._apply({ focusMode: this.caps.focusMode && this.caps.focusMode.includes('continuous') ? 'continuous' : undefined });
    return this;
  }

  stop() {
    this._tok = (this._tok || 0) + 1;
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.audioTrack = null;
    this.imageCapture = null;
  }

  async flip(opts = {}) {
    return this.start({ ...opts, facing: this.facing === 'user' ? 'environment' : 'user', purpose: opts.purpose || this.purpose });
  }

  async _apply(c) {
    const t = this.track;
    if (!t || !t.applyConstraints) return false;
    const clean = {};
    for (const k in c) if (c[k] !== undefined) clean[k] = c[k];
    if (!Object.keys(clean).length) return false;
    try { await t.applyConstraints({ advanced: [clean] }); return true; } catch (_) { return false; }
  }

  /** Chạm lấy nét + đo sáng (toạ độ chuẩn hoá trong khung video). Không hỗ trợ thì thôi. */
  async focusAt(x, y) {
    const c = this.caps;
    const ok = await this._apply({
      pointsOfInterest: [{ x, y }],
      focusMode: c.focusMode && c.focusMode.includes('single-shot') ? 'single-shot' : undefined,
      exposureMode: c.exposureMode && c.exposureMode.includes('continuous') ? 'continuous' : undefined,
    });
    if (ok && c.exposureMode && c.exposureMode.includes('continuous')) this.fastOn = false; // chạm đo sáng trả về tự động
    if (ok && c.focusMode && c.focusMode.includes('continuous')) setTimeout(() => this._apply({ focusMode: 'continuous' }), 4000);
    return ok;
  }

  get hasTorch() { return !!this.caps.torch; }
  async setTorch(on) { return this.hasTorch ? this._apply({ torch: !!on }) : false; }

  /**
   * Thiếu sáng, phơi sáng tự động của Chrome kéo dài tới ~60 ms/khung ⇒ chỉ ~10 fps, khung ngắm giật + nhoè
   * (đo trên Galaxy A14 28/12: tự động 10.5 fps; tay 1/30 s + ISO 800–1600 ⇒ 28.5 fps).
   * Bật phơi sáng tay thời gian ngắn, ISO do camera-screen tự chỉnh theo độ sáng đo được.
   * exposureTime theo đơn vị 100 µs (330 = 33 ms).
   */
  get canFastExposure() {
    const c = this.caps;
    return !!(c.exposureMode && c.exposureMode.includes('manual') && c.exposureTime && c.iso);
  }
  async setFastExposure(iso, et = 330) {
    const c = this.caps;
    this.fastIso = Math.max(c.iso.min, Math.min(c.iso.max, iso));
    this.fastEt = Math.max(c.exposureTime.min, Math.min(c.exposureTime.max, et));
    const ok = await this._apply({ exposureMode: 'manual', exposureTime: this.fastEt, iso: Math.round(this.fastIso) });
    this.fastOn = ok;
    return ok;
  }
  async setAutoExposure() {
    this.fastOn = false;
    return this._apply({ exposureMode: 'continuous' });
  }

  get hasExposureComp() { return !!this.caps.exposureCompensation; }
  async setExposureComp(v) {
    const r = this.caps.exposureCompensation;
    if (!r) return false;
    return this._apply({ exposureCompensation: Math.max(r.min, Math.min(r.max, v)) });
  }

  /** Zoom quang/số của track (Chrome Android; iOS Safari 17+ một số máy). null nếu không có. */
  get zoomCaps() {
    const z = this.caps && this.caps.zoom;
    if (!z || !(z.max > z.min)) return null;
    let cur = z.min;
    try { const s = this.track.getSettings(); if (s.zoom) cur = s.zoom; } catch (_) { /* */ }
    return { min: z.min, max: z.max, step: z.step || 0.1, current: cur };
  }
  async setZoom(v) {
    const z = this.zoomCaps;
    if (!z) return false;
    return this._apply({ zoom: Math.max(z.min, Math.min(z.max, v)) });
  }

  /** Đêm: hạ bù sáng để giữ đèn, gộp nhiều khung bù lại; trả true nếu chỉnh được. */
  async setNight(on) {
    if (!this.track) return false;
    if (!on) { await this.setExposureComp(0); return this._apply({ exposureMode: 'continuous' }); }
    return this.setExposureComp(-0.7);
  }

  /** Ảnh độ phân giải cao (Chrome Android). null nếu không có. */
  async takePhoto(opts = {}) {
    if (!this.imageCapture) return null;
    try {
      let settings = {};
      try {
        const pc = await this.imageCapture.getPhotoCapabilities();
        if (pc && pc.imageWidth) settings = { imageWidth: pc.imageWidth.max, imageHeight: pc.imageHeight.max };
        if (opts.flash && pc.fillLightMode && pc.fillLightMode.includes('flash')) settings.fillLightMode = 'flash';
      } catch (_) { /* */ }
      return await this.imageCapture.takePhoto(settings);
    } catch (_) {
      return null;
    }
  }

  /** Chụp chùm khung video, giữ khung nét nhất. scoreFn(bitmap) → số (cao = tốt). */
  async burstBest(n = 5, gapMs = 60, scoreFn) {
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < n; i++) {
      let bmp;
      try { bmp = await createImageBitmap(this.video); } catch (_) { bmp = this.frameCanvas(); }
      const s = scoreFn ? await scoreFn(bmp) : 0;
      if (s > bestScore) {
        if (best && best.close) best.close();
        best = bmp; bestScore = s;
      } else if (bmp.close) bmp.close();
      if (i < n - 1) await sleep(gapMs);
    }
    return best;
  }

  /** Khung video hiện tại ra canvas (đủ độ phân giải luồng). */
  frameCanvas() {
    const { w, h } = this.size;
    const c = makeCanvas(w, h);
    ctx2d(c).drawImage(this.video, 0, 0, w, h);
    return c;
  }
}

export function cameraErrorKey(e) {
  if (!window.isSecureContext) return 'ui.https_needed';
  return 'ui.camera_denied';
}

export const IOS = isIOS;

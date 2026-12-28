// "Nhờ chụp hộ": chủ máy ngắm khung rồi bấm chụp một lần = lưu khung mẫu; đưa máy cho người khác.
// Khung ngắm hiện bóng mờ của mẫu + mũi tên to + chữ to hai thứ tiếng; khớp là tự chụp chùm (giữ ảnh nét nhất).
import { $, el, drawToCanvas, freeCanvas, vibrate } from '../util.js';
import { tl } from '../i18n.js';
import { makeReference, matchReference, ghostCanvas, refTip } from '../assist/refmatch.js';

// hướng mũi tên của overlay (Overlay._dirCue) cho từng gợi ý
const DIR = { 'ar.pan_left': 'left', 'ar.pan_right': 'right', 'ar.tilt_up': 'up', 'ar.tilt_down': 'down', 'ar.closer': 'in', 'ar.back': 'out', 'ar.rotate_cw': 'rotR', 'ar.rotate_ccw': 'rotL' };

export class HelperMode {
  constructor(cs) {
    this.s = cs;           // CameraScreen
    this.ref = null;
    this.m = null;
    this.alignedSince = 0;
    this.n = 0;
  }

  get active() { return this.s.extra === 'helper'; }

  enter() {
    this.ref = null; this.m = null; this.alignedSince = 0;
    this._hud('ar.set');
  }

  exit() {
    this.ref = null; this.m = null; this._dirTip = null; this._key = null;
    $('#helper-hud').hidden = true;
    const g = $('#ghost'); g.hidden = true;
  }

  /** Bấm chụp lần đầu ở chế độ này = lưu khung mẫu (không chụp). */
  saveReference() {
    const s = this.s;
    const c = drawToCanvas(s.video, s.crop, 320);
    try { this.ref = makeReference(c); } finally { freeCanvas(c); }
    const gh = ghostCanvas(this.ref), g = $('#ghost');
    g.width = gh.width; g.height = gh.height;
    g.getContext('2d').drawImage(gh, 0, 0);
    g.hidden = false;
    vibrate([20, 40, 20]);
    this._hud('ar.lost');
  }

  /** Gọi mỗi lượt phân tích (luma cùng vùng cắt với mẫu). Trả true nếu nên tự chụp. */
  update(frame, now) {
    if (!this.ref || !frame) return false;
    if ((this._tick = (this._tick || 0) + 1) % 2) { this.s.keeper.tip = this._dirTip; return this._shouldShoot(now); } // so khớp 5 lần/giây là đủ
    let m = null;
    try { m = matchReference(this.ref, { luma: frame.luma, w: frame.w, h: frame.h }); } catch (e) { console.warn(e); }
    this.m = m;
    const key = m ? refTip(m).key : 'ar.lost';
    this._hud(key);
    this._dirTip = DIR[key] ? { key: '', dir: DIR[key], prio: 1 } : null;
    this.s.keeper.tip = this._dirTip;
    if (m && m.aligned) { if (!this.alignedSince) { this.alignedSince = now; vibrate(25); } }
    else this.alignedSince = 0;
    return this._shouldShoot(now);
  }

  _shouldShoot(now) {
    return !!(this.alignedSince && now - this.alignedSince > 350 && now - this.s.lastShot > 2500);
  }

  _hud(key) {
    const h = $('#helper-hud');
    if (this._key === key && !h.hidden) return;
    this._key = key;
    h.innerHTML = '';
    h.append(el('b', { text: tl(key, 'vi') }), el('span', { text: tl(key, 'en') }));
    h.classList.toggle('ok', key === 'ar.hold');
    h.hidden = false;
  }
}

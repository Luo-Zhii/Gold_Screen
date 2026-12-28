// Điểm vào: nối các màn, cài đặt, hướng dẫn đầu, service worker.
import { $, el, blobToBitmap } from './util.js';
import { t, getLang, setLang, applyI18n } from './i18n.js';
import { settings, listItems } from './store.js';
import { Vision } from './analysis/vision.js';
import * as sensors from './camera/sensors.js';
import { voiceSupported } from './camera/voice.js';
import { onScreen, go, screen, openSheet, closeSheet, section, switchRow, chipRow, toast } from './ui/shell.js';
import { CameraScreen } from './ui/camera-screen.js';
import { Editor } from './ui/editor.js';
import { VideoScreen } from './ui/video-screen.js';
import { CollageScreen } from './ui/collage-screen.js';
import { Gallery } from './ui/gallery.js';

const VERSION = '1.1.0';

class App {
  constructor() {
    this.vision = new Vision();
    this.installEvt = null;
    this._pick = null;
    this._bindFiles();
    this.camera = new CameraScreen(this);
    this.editor = new Editor(this);
    this.video = new VideoScreen(this);
    this.collage = new CollageScreen(this);
    this.gallery = new Gallery(this);

    onScreen('camera', () => this.camera.start());
    onScreen('leave:camera', () => this.camera.stop());
    onScreen('leave:editor', () => this.editor.leave());

    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); this.installEvt = e; });
    this.vision.ready.then(() => { if (!this.vision.available) toast(t('ui.no_models'), 3500); });
  }

  async boot() {
    applyI18n();
    document.documentElement.lang = getLang();
    this._lastThumb();
    if (!settings.onboarded) await this._onboard();
    await this._applyLaunchMode();
    if (screen() === 'camera') this.camera.start();
  }

  /** Lối tắt manifest: ?mode=selfie|night|video|portrait|edit (mở thẳng chế độ). */
  async _applyLaunchMode() {
    let m = null;
    try { m = new URLSearchParams(location.search).get('mode'); } catch (_) { /* */ }
    if (!m) return;
    try { history.replaceState(history.state, '', location.pathname); } catch (_) { /* */ }
    const cam = this.camera;
    if (m === 'selfie') settings.facing = 'user';
    else if (m === 'night') { cam.night = 'on'; cam.extra = 'night'; cam._syncButtons(); }
    else if (m === 'video' || m === 'portrait') { cam.mode = m; if (m === 'video' && cam.aspect === 'full') cam.aspect = '9:16'; cam._syncButtons(); }
    else if (m === 'edit') go('gallery');
  }

  // ---------- điều hướng ----------
  openEditor(opts) { go('editor'); return this.editor.open(opts); }
  openVideo(opts) { go('video'); return this.video.open(opts); }
  openCollage(inputs) { go('collage'); return this.collage.open(inputs); }

  // ---------- chọn tệp ----------
  _bindFiles() {
    for (const sel of ['#file-photo', '#file-video', '#file-bg']) {
      const inp = $(sel);
      inp.addEventListener('change', () => {
        const files = [...(inp.files || [])];
        inp.value = '';
        const p = this._pick;
        this._pick = null;
        if (p && p.sel === sel) p.resolve(files);
        else if (sel === '#file-photo') this._openPhotos(files); // nút "Sửa ảnh cũ" ở màn lỗi camera
      });
      inp.addEventListener('cancel', () => { const p = this._pick; this._pick = null; if (p) p.resolve([]); });
    }
  }
  pickFiles(sel) {
    if (this._pick) this._pick.resolve([]);
    return new Promise((resolve) => {
      this._pick = { sel, resolve };
      $(sel).click();
    });
  }
  async pickFile(sel) { const f = await this.pickFiles(sel); return f[0] || null; }
  async _openPhotos(files) {
    if (!files.length) return;
    if (files.length > 1) return this.openCollage(files.slice(0, 9));
    try { this.openEditor({ source: await blobToBitmap(files[0]), from: 'file' }); } catch (e) { toast(String(e.message || e)); }
  }

  // ---------- ảnh nhỏ ở nút thư viện ----------
  refreshThumb(blob) {
    const img = $('#last-thumb');
    if (this._thumbUrl) URL.revokeObjectURL(this._thumbUrl);
    this._thumbUrl = blob ? URL.createObjectURL(blob) : null;
    img.hidden = !blob;
    if (blob) img.src = this._thumbUrl; else img.removeAttribute('src');
  }
  async _lastThumb() {
    try { const all = await listItems(); if (all[0] && all[0].thumb) this.refreshThumb(all[0].thumb); } catch (_) { /* */ }
  }

  // ---------- cài đặt ----------
  openSettings() {
    openSheet(t('ui.settings'), (body) => {
      body.append(
        section(t('ui.lang'), chipRow([{ id: 'vi', label: 'Tiếng Việt' }, { id: 'en', label: 'English' }], getLang(), (l) => {
          setLang(l); document.documentElement.lang = l; applyI18n(); closeSheet(); this.openSettings();
        })),
        section(t('ui.aspect'), chipRow(['full', '3:4', '4:5', '1:1', '9:16', '16:9'].map((a) => ({ id: a, label: a === 'full' ? t('ui.aspect_full') : a })), settings.aspect || 'full', (a) => {
          settings.aspect = a; const c = this.camera; if (!c.extra && c.mode !== 'video') { c.aspect = a; c._layout(); }
        })),
        section(t('ui.timer'), chipRow([0, 3, 10].map((n) => ({ id: n, label: n ? n + 's' : t('ui.timer_off') })), settings.timer || 0, (n) => { settings.timer = n; this.camera._syncButtons(); })),
        section(null,
          switchRow(t('ui.auto_shot'), settings.autoShot, (v) => { settings.autoShot = v; }),
          switchRow(t('ui.grid_show'), settings.showGuide, (v) => { settings.showGuide = v; }),
          switchRow(t('ui.voice'), settings.voice, (v) => { settings.voice = v; }),
          switchRow(t('ui.haptics'), settings.haptics, (v) => { settings.haptics = v; }),
          switchRow(t('ui.one_hand'), settings.oneHand, (v) => { settings.oneHand = v; this.camera.applyOneHand(); }),
          switchRow(t('ui.smile_shot'), settings.smileShot, (v) => { settings.smileShot = v; }),
          ...(voiceSupported() ? [switchRow(t('ui.voice_cmd'), settings.voiceCmd, (v) => { settings.voiceCmd = v; this.camera.applyVoice(); })] : []),
          ...('geolocation' in navigator ? [switchRow(t('ui.geo_sun'), !!settings.geoOk, (v) => { settings.geoOk = v; if (v) this.camera.golden.refresh(true); else { settings.geo = null; this.camera.golden.pos = null; } })] : []),
        ),
        section(t('ui.share_sec'),
          switchRow(t('ui.keep_date'), settings.keepDate, (v) => { settings.keepDate = v; }),
          switchRow(t('ui.watermark'), settings.watermark, (v) => { settings.watermark = v; wm.hidden = !v; }),
        ),
      );
      const wmIn = el('input', { class: 'text-input', type: 'text', maxlength: '40', value: settings.watermarkText || '', placeholder: t('ui.watermark_ph'), 'aria-label': t('ui.watermark') });
      wmIn.addEventListener('input', () => { settings.watermarkText = wmIn.value.slice(0, 40); });
      const wm = el('div', { class: 'input-row' }, wmIn);
      wm.hidden = !settings.watermark;
      body.lastChild.append(wm);
      const extra = el('div', { class: 'chips-row' });
      if (sensors.needsPermission()) {
        const b = el('button', { class: 'chip' }, t('ui.motion_perm'));
        b.onclick = async () => { if (await sensors.requestPermission()) b.remove(); };
        extra.append(b);
      }
      if (this.installEvt) {
        const b = el('button', { class: 'chip' }, t('ui.install'));
        b.onclick = async () => { const e = this.installEvt; this.installEvt = null; b.remove(); try { await e.prompt(); } catch (_) { /* */ } };
        extra.append(b);
      }
      if (extra.childElementCount) body.append(section(null, extra));
      body.append(section(t('ui.about'), el('p', { class: 'about', text: t('ui.about_text', { v: VERSION }) })));
    });
  }

  // ---------- hướng dẫn đầu (3 thẻ) ----------
  _onboard() {
    return new Promise((resolve) => {
      const box = $('#onboard'), art = $('#ob-art'), dots = $('#ob-dots'), next = $('#ob-next');
      let i = 0;
      const show = () => {
        $('#ob-title').textContent = t(`ob.${i + 1}t`);
        $('#ob-body').textContent = t(`ob.${i + 1}b`);
        next.textContent = t(i === 2 ? 'ob.start' : 'ob.next');
        dots.innerHTML = '';
        for (let k = 0; k < 3; k++) dots.append(el('i', { class: k === i ? 'on' : '' }));
        drawOnboardArt(art, i);
      };
      next.onclick = async () => {
        if (i < 2) { i++; show(); return; }
        box.hidden = true;
        settings.onboarded = true;
        if (sensors.needsPermission()) { try { await sensors.requestPermission(); } catch (_) { /* */ } }
        resolve();
      };
      box.hidden = false;
      show();
    });
  }
}

/** Hình minh hoạ vẽ bằng code cho thẻ hướng dẫn. */
function drawOnboardArt(c, i) {
  const g = c.getContext('2d'), W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  const gold = '#e8b64c', green = '#46d68c';
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#26303d'); grd.addColorStop(1, '#141820');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.lineWidth = 2;
  if (i === 0) {
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    for (const f of [1 / 3, 2 / 3]) {
      g.beginPath(); g.moveTo(W * f, 0); g.lineTo(W * f, H); g.moveTo(0, H * f); g.lineTo(W, H * f); g.stroke();
    }
    g.fillStyle = '#c9a27a'; g.beginPath(); g.arc(W * 2 / 3, H / 3 + 8, 22, 0, 7); g.fill();
    g.fillStyle = '#6a7d93'; g.beginPath(); g.ellipse(W * 2 / 3, H, 46, 60, 0, Math.PI, 0); g.fill();
    g.strokeStyle = green; g.lineWidth = 5; g.beginPath(); g.arc(W / 2, H / 2, 70, -Math.PI / 2, Math.PI * 1.5); g.stroke();
  } else if (i === 1) {
    g.fillStyle = '#5b5148'; g.fillRect(W * 0.08, H * 0.18, W * 0.38, H * 0.64);
    g.fillStyle = '#c99c70'; g.fillRect(W * 0.54, H * 0.12, W * 0.38, H * 0.76);
    g.fillStyle = '#ffd7a8'; g.beginPath(); g.arc(W * 0.73, H * 0.4, 20, 0, 7); g.fill();
    g.strokeStyle = gold; g.lineWidth = 3; g.beginPath(); g.moveTo(W * 0.47, H / 2); g.lineTo(W * 0.53, H / 2); g.lineTo(W * 0.51, H / 2 - 6); g.moveTo(W * 0.53, H / 2); g.lineTo(W * 0.51, H / 2 + 6); g.stroke();
  } else {
    const s = Math.min(W, H) * 0.32;
    const icons = [[0.2, 0.3], [0.5, 0.3], [0.8, 0.3], [0.2, 0.72], [0.5, 0.72], [0.8, 0.72]];
    icons.forEach(([x, y], k) => {
      g.fillStyle = k % 2 ? 'rgba(232,182,76,0.25)' : 'rgba(255,255,255,0.1)';
      g.beginPath(); g.roundRect ? g.roundRect(W * x - s / 2, H * y - s / 2.6, s, s / 1.3, 12) : g.rect(W * x - s / 2, H * y - s / 2.6, s, s / 1.3); g.fill();
    });
    g.fillStyle = gold;
    g.beginPath(); g.arc(W * 0.2, H * 0.27, 9, 0, 7); g.fill(); g.fillRect(W * 0.2 - 3, H * 0.3, 6, 18);
    g.beginPath(); g.moveTo(W * 0.47, H * 0.22); g.lineTo(W * 0.56, H * 0.3); g.lineTo(W * 0.47, H * 0.38); g.fill();
    g.beginPath(); g.arc(W * 0.8, H * 0.3, 12, 0.6, 5.7); g.fill();
    g.fillRect(W * 0.14, H * 0.66, 14, 22); g.fillRect(W * 0.21, H * 0.66, 14, 22);
    g.beginPath(); g.arc(W * 0.5, H * 0.72, 14, 0, 7); g.fill();
    g.beginPath(); g.arc(W * 0.8, H * 0.72, 13, 0, 7); g.fill(); g.fillStyle = '#26303d'; g.beginPath(); g.arc(W * 0.8 + 6, H * 0.72 - 5, 11, 0, 7); g.fill();
  }
}

// ---------- service worker ----------
if (!window.KVNative && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW', e)); });
}

const app = new App();
window.__kv = app;
app.boot();

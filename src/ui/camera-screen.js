// Màn camera: preview + phân tích realtime + một gợi ý + tự chụp + quay video có hướng dẫn.
import { $, $$, el, clamp, centerCrop, srcSize, makeCanvas, ctx2d, vibrate, speak, power, isIOS, FpsMeter, sleep, drawToCanvas, toBlob, freeCanvas, download, stamp, blobToBitmap } from '../util.js';
import { addItem as dbAdd, isQuotaError } from '../store.js';
import { t, tr, getLang } from '../i18n.js';
import { settings } from '../store.js';
import { Camera, cameraErrorKey } from '../camera/camera.js';
import { sensors, needsPermission, requestPermission } from '../camera/sensors.js';
import { captureNight, nightFrameCount } from '../camera/night.js';
import { orientPhoto } from '../camera/orient.js';
import { NativeCamera, nativeCameraAvailable } from '../camera/native-camera.js';
import { VoiceCommands, voiceSupported } from '../camera/voice.js';
import { grab, grabAsync, exposure, sharpness, globalShift, saliency, lines, skyness, edgeClutter, colorStats } from '../analysis/frame.js';
import { mapFacesToFull } from '../analysis/vision.js';
import { classify, SceneTracker, ASPECT_FOR, ASPECT_VAL } from '../analysis/scene.js';
import { features, evaluate, GuideKeeper } from '../analysis/composition.js';
import { matchPose, templatePerson, personSex } from '../pose/match.js';
import { SubjectLock } from '../analysis/subject.js';
import { liveSupported, liveSupportsLook, createLiveRenderer, PORTRAIT_PRESETS } from '../edit/index.js';
import { posesFor } from '../data/poses.js';
import { openPoseSheet } from './pickers.js';
import { Overlay } from './overlay.js';
import { openSheet, closeSheet, toast, go, screen } from './shell.js';
import { newDeco, hasDeco, renderDecorated } from './decor.js';
import { PortraitMode } from './portrait-mode.js';
import { HelperMode } from './helper-mode.js';
import { icon } from './editor-tools.js';
import { GoldenHour } from './golden-hour.js';

// Lưới "Thêm": chạm là vào thẳng chế độ đó.
const MORE = [
  { id: 'night', icon: 'i-moon' }, { id: 'pose', icon: 'i-pose' }, { id: 'script', icon: 'i-clap' }, { id: 'helper', icon: 'i-hand' },
  { id: 'idphoto', icon: 'i-idcard' }, { id: 'product', icon: 'i-box' }, { id: 'collage', icon: 'i-grid' }, { id: 'edit', icon: 'i-image' },
];

export class CameraScreen {
  constructor(app) {
    this.app = app;
    this.vision = app.vision;
    this.video = $('#video');
    // app Android: camera gốc của máy (CameraX) — khung ngắm mượt, nét như camera thường
    this.cam = nativeCameraAvailable() ? new NativeCamera(this.video) : new Camera(this.video);
    if (this.cam.native) document.documentElement.classList.add('native-cam');
    this.stage = $('#stage');
    this.fx = $('#fx');
    this.overlay = new Overlay($('#overlay'));
    this.mode = 'photo';
    this.aspect = settings.aspect || 'full';
    this.crop = { x: 0, y: 0, w: 1, h: 1 };
    this.sceneT = new SceneTracker();
    this.subj = new SubjectLock(); // chủ thể để tự chụp (người to/gần giữa hoặc người được chạm)
    this.keeper = new GuideKeeper();
    this.A = {};            // phân tích gần nhất
    this.res = null;        // kết quả chấm điểm
    this.prevLuma = null;
    this.readySince = 0;
    this.lastShot = 0;
    this.startedAt = 0;
    this.busy = false;
    this.frameN = 0;
    this.fps = new FpsMeter();
    this.pose = null;
    this.poseRes = null;
    this.deco = newDeco();
    this.bg = { mode: 'none', amount: settings.bgAmount, image: null };
    this.night = 'auto';       // tự bật khi tối; chip trạng thái chạm để tắt/bật (chỉ trong phiên)
    this.extra = null;         // chế độ phụ từ lưới Thêm: night|pose|script|helper|idphoto|product
    this.recording = null;
    this.script = null;
    this.lastSpoken = { key: '', t: 0 };
    this.handUpSince = 0;
    this.faceFull = [];
    this.facesCrop = [];
    this.motionHist = [];
    this.portrait = new PortraitMode(this);
    this.voice = new VoiceCommands((c) => this._voiceCmd(c));
    this.smileSince = 0;
    this.smileMuted = false;
    this.helper = new HelperMode(this);
    this.golden = new GoldenHour(() => this._renderChips(true));
    this._bind();
    this.applyOneHand();
  }

  // ------------------------------------------------------------ khởi động
  async start() {
    if (this.cam.ready) return;
    $('#cam-error').hidden = true;
    if (!this.cam.native && !Camera.supported()) return this._camError(new Error('no getUserMedia'));
    try {
      await this.cam.start({ facing: settings.facing || 'environment', purpose: this.mode === 'video' ? 'video' : 'photo', audio: this.mode === 'video' });
    } catch (e) {
      return this._camError(e);
    }
    if (!this.cam.stream) return; // lượt xin camera này đã bị lượt sau / stop() thay
    this.stage.classList.toggle('mirror', this.cam.mirror);
    this.torch = false;
    this.startedAt = performance.now();
    this._layout();
    this._loop();
    this.applyVoice();
    this.golden.refresh();
  }

  stop() {
    this.voice.stop();
    this._stopLoop();
    if (this.recording) this._stopRecording(true);
    this.cam.stop();
  }

  _camError(e) {
    $('#cam-error').hidden = false;
    $('#cam-error-text').textContent = t(cameraErrorKey(e));
  }

  _bind() {
    $('#btn-shutter').addEventListener('click', () => this._shutter());
    $('#btn-flip').addEventListener('click', async () => {
      settings.facing = this.cam.facing === 'user' ? 'environment' : 'user';
      this.subj.reset();
      this.cam.stop();
      await this.start();
      this.live && this.live.reset && this.live.reset();
    });
    $('#btn-gallery').addEventListener('click', () => go('gallery'));
    $('#btn-cam-retry').addEventListener('click', () => this.start());
    $('#btn-cam-open').addEventListener('click', () => $('#file-photo').click());
    $('#btn-settings').addEventListener('click', () => this.app.openSettings());
    $$('.mode-row .mode[data-mode]').forEach((b) => b.addEventListener('click', () => { this.setExtra(null); this.setMode(b.dataset.mode); }));
    $('#btn-more').addEventListener('click', () => this._moreSheet());
    $('#cam-chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-chip]');
      if (b) this._chipTap(b.dataset.chip);
    });
    $('#btn-zoom').addEventListener('click', (e) => { e.stopPropagation(); this.portrait.applyZoom(); });
    // chạm lấy nét
    this.stage.addEventListener('click', (e) => {
      const r = this.stage.getBoundingClientRect();
      if (settings.oneHand && e.clientY > r.top + r.height * 0.6) { this._shutter(); return; } // một tay: chạm nửa dưới = chụp
      const nx = (e.clientX - r.left) / r.width, ny = (e.clientY - r.top) / r.height;
      // chạm vào người ⇒ khoá người đó làm chủ thể (toạ độ phân tích chưa lật gương)
      if (settings.autoShot && this.mode !== 'video' && this.subj.pick(this.A, this.cam.mirror ? 1 - nx : nx, ny)) this._autoArmed = true;
      this.overlay.tapFocus(e.clientX - r.left, e.clientY - r.top);
      const vx = this.crop.x + (this.cam.mirror ? 1 - nx : nx) * this.crop.w, vy = this.crop.y + ny * this.crop.h;
      this.cam.focusAt(vx, vy);
      if (needsPermission()) requestPermission();
    });
    $('#scr-camera').addEventListener('pointerdown', (e) => {
      if (!settings.oneHand || e.pointerType === 'mouse') return;
      const side = e.clientX > window.innerWidth * 0.5 ? 'right' : 'left';
      if (side !== settings.handSide) { this._sideVotes = (this._sideVotes || 0) + 1; if (this._sideVotes >= 2) { settings.handSide = side; this._sideVotes = 0; this.applyOneHand(); } }
      else this._sideVotes = 0;
    }, { passive: true });
    window.addEventListener('resize', () => this._layout());
    const so = window.screen && window.screen.orientation; // `screen` ở file này là hàm của shell.js
    so && so.addEventListener && so.addEventListener('change', () => setTimeout(() => this._layout(), 200));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (this.recording) this._stopRecording(); this.cam.stop(); this._stopLoop(); }
      else if (screen() === 'camera' && !this.cam.ready) this.start();
    });
    this._syncButtons();
  }

  _syncButtons() {
    const sh = $('#btn-shutter');
    sh.classList.toggle('video', this.mode === 'video');
    sh.setAttribute('aria-label', this.mode === 'video' ? (this.recording ? t('ui.stop') : t('ui.record')) : t('ui.shutter'));
    const more = $('#btn-more');
    more.textContent = this.extra ? t('m.' + this.extra) : t('mode.more');
    more.classList.toggle('is-on', !!this.extra);
    $$('.mode-row .mode[data-mode]').forEach((b) => b.classList.toggle('is-on', !this.extra && b.dataset.mode === this.mode));
    if (this.mode !== 'portrait') $('#btn-zoom').hidden = true;
    this._renderChips(true);
  }

  // ------------------------------------------------------------ chip trạng thái (chỉ hiện khi đang chạy)
  _chips() {
    const A = this.A, out = [];
    const faces = A.faces ? A.faces.length : 0;
    if (this.extra) out.push({ id: 'exit', label: t('m.' + this.extra), x: true, on: true });
    if (this.pose) out.push({ id: 'pose', label: (this.poseRes ? this.poseRes.score : 0) + '% · ' + t('ui.pose'), on: true });
    if (this.mode === 'portrait') out.push({ id: 'look', label: t('pp.' + this.portrait.preset), on: this.portrait.preset !== 'natural' });
    const dark = !!(A.exp && A.exp.low);
    if (this.mode !== 'video' && (this._nightOn() || (dark && this.night === 'off'))) out.push({ id: 'night', icon: 'i-moon', label: t('mode.night'), on: !!this._nightOn() });
    if (this.cam.hasTorch && (this.torch || (dark && (this.mode === 'video' || this._nightOn())))) out.push({ id: 'torch', icon: 'i-bolt', label: t('ui.torch'), on: !!this.torch });
    if (faces && this.extra !== 'idphoto' && this.extra !== 'product') out.push({ id: 'beauty', icon: 'i-sparkle', label: t('ui.beauty'), on: settings.liveBeauty !== 'off' });
    if (this._smileOn() || (this.smileMuted && faces && this.mode !== 'video')) out.push({ id: 'smile', label: t('c.smile'), on: this._smileOn() });
    if (settings.timer > 0 && this.mode !== 'video') out.push({ id: 'timer', label: settings.timer + 's', on: true });
    if (this.readySince && settings.autoShot && this.mode !== 'video' && !this.extra) out.push({ id: 'auto', label: t('c.auto'), on: true });
    const gl = this.golden.chip();
    if (gl && !this.recording) out.push({ id: 'sun', icon: 'i-sun', label: gl, on: true });
    return out;
  }

  _renderChips(force = false) {
    const list = this._chips().slice(0, 4); // tối đa 4 chip để không đè gợi ý
    const sig = list.map((c) => c.id + ':' + c.label + ':' + (c.on ? 1 : 0)).join('|');
    if (!force && sig === this._chipSig) return;
    this._chipSig = sig;
    const box = $('#cam-chips');
    box.innerHTML = '';
    for (const c of list) {
      const b = el('button', { class: 'stat-chip' + (c.on ? '' : ' is-off'), type: 'button', 'data-chip': c.id, 'aria-pressed': c.on ? 'true' : 'false' });
      if (c.icon) b.append(icon(c.icon));
      b.append(el('span', { text: c.label }));
      if (c.x) b.append(icon('i-x'));
      box.append(b);
    }
  }

  async _chipTap(id) {
    if (id === 'exit') await this.setExtra(null);
    else if (id === 'pose') this._poseSheet();
    else if (id === 'look') { settings.portraitPreset = PORTRAIT_PRESETS[(PORTRAIT_PRESETS.indexOf(this.portrait.preset) + 1) % PORTRAIT_PRESETS.length]; this._applyLive(); }
    else if (id === 'night') { this.night = this._nightOn() ? 'off' : 'auto'; if (this.extra === 'night') this.extra = null; this._applyLive(); }
    else if (id === 'torch') { this.torch = !this.torch; await this.cam.setTorch(this.torch); }
    else if (id === 'beauty') { settings.liveBeauty = settings.liveBeauty === 'off' ? 'natural' : 'off'; this._applyLive(); }
    else if (id === 'smile') this.smileMuted = !this.smileMuted;
    else if (id === 'timer') settings.timer = settings.timer === 3 ? 10 : 0;
    else if (id === 'auto') { settings.autoShot = false; this.readySince = 0; }
    else if (id === 'sun') this.golden.explain();
    this._syncButtons();
  }

  /** Giữ khung ngắm mượt khi thiếu sáng: thấy camera < 20 fps thì chuyển phơi sáng nhanh + tự chỉnh ISO. */
  _fpsGuard(now, exp) {
    const cam = this.cam;
    if (!cam.canFastExposure || this.busy || this._fastBusy || !exp) return;
    const done = () => { this._fastBusy = false; this._fastAt = performance.now(); };
    if (!cam.fastOn) {
      if (now - (this._fastOffAt || 0) < 10000) return; // vừa trả về tự động thì đợi, tránh bật/tắt liên tục
      if (this.fps.fps && this.fps.fps < 20) {
        this._slowCam = this._slowCam || now;
        if (now - this._slowCam > 1500) {
          this._slowCam = 0;
          this._fastTarget = clamp(exp.mean, 0.32, 0.5); // giữ độ sáng như lúc tự động
          this._fastBusy = true;
          cam.setFastExposure(800).then(done, done);
        }
      } else this._slowCam = 0;
      return;
    }
    if (now - (this._fastAt || 0) < 350) return; // chờ khung mới theo thông số vừa đặt
    const ratio = (this._fastTarget || 0.42) / Math.max(0.02, exp.mean);
    const isoMin = cam.caps.iso.min, isoMax = cam.caps.iso.max;
    // đủ sáng (ISO đã thấp nhất mà vẫn sáng hơn mục tiêu) ⇒ trả lại cho camera tự lo
    if (cam.fastIso <= isoMin * 1.05 && ratio < 0.8) {
      this._fastBusy = true; this._fastOffAt = now;
      cam.setAutoExposure().then(done, done);
      return;
    }
    if (Math.abs(Math.log(ratio)) < 0.12) return;
    let iso = cam.fastIso * Math.pow(ratio, 0.7), et = cam.fastEt || 330;
    if (iso > isoMax && et < 500) { et = 500; iso = iso * (330 / 500); } // rất tối: chấp nhận 20 fps
    else if (iso < isoMax * 0.5 && et > 330) { et = 330; iso = iso * (500 / 330); }
    this._fastBusy = true;
    cam.setFastExposure(iso, et).then(done, done);
  }

  /** Giải thích ngắn kiểu lưới vừa chọn — học dần bố cục ngay khi chụp. */
  _teachGuide(g) {
    if (!g || !settings.showGuide || this.recording) return;
    const k = g.type;
    if (k === this._taughtType) return;
    this._taughtType = k;
    const seen = settings.taught || {};
    if ((seen[k] || 0) >= 3) return;
    const vi = {
      thirds: 'Lưới 1/3: đặt mắt hoặc chủ thể vào 1 trong 4 giao điểm — ảnh có chiều sâu hơn đặt chính giữa',
      phi: 'Lưới tỉ lệ vàng: giống 1/3 nhưng gần tâm hơn — hợp khi chủ thể lớn hoặc chụp gần',
      center: 'Đặt chính giữa: dùng khi cảnh đối xứng hoặc người nhìn thẳng vào máy',
      spiral: 'Xoắn ốc vàng: để mắt người xem trôi theo đường cong về điểm chính',
      horizon: 'Đường chân trời ở 1/3: trời đẹp thì để đất 1/3, đất đẹp thì để trời 1/3 — đừng cắt đôi ảnh',
      triangle: 'Tam giác: xếp chủ thể theo đường chéo cho ảnh động hơn',
    };
    const en = {
      thirds: 'Rule of thirds: put the eyes or subject on one of the 4 crossings — more depth than dead centre',
      phi: 'Golden grid: like thirds but closer to centre — good for big or close subjects',
      center: 'Centre: use it for symmetry or someone looking straight at you',
      spiral: 'Golden spiral: lets the eye flow along the curve to the main point',
      horizon: 'Horizon on a third: nice sky → 1/3 land, nice land → 1/3 sky — never cut the photo in half',
      triangle: 'Triangle: arrange subjects along a diagonal for a livelier shot',
    };
    const msg = (getLang() === 'en' ? en : vi)[k];
    if (!msg) return;
    seen[k] = (seen[k] || 0) + 1; settings.taught = seen;
    toast(msg, 4200);
  }

  _smileOn() {
    if (this.smileMuted || this.mode === 'video' || !this.A.faces || !this.A.faces.length) return false;
    return !!settings.smileShot;
  }

  // ------------------------------------------------------------ chế độ phụ (lưới Thêm)
  _moreSheet() {
    if (this.recording) return;
    openSheet(t('mode.more'), (body) => {
      const grid = el('div', { class: 'more-grid' });
      for (const m of MORE) {
        const b = el('button', { class: 'more-tile' + (this.extra === m.id ? ' is-on' : ''), type: 'button' }, icon(m.icon), el('span', { text: t('m.' + m.id) }));
        b.onclick = () => { closeSheet(); this._pickMore(m.id); };
        grid.append(b);
      }
      body.append(grid);
    });
  }

  async _pickMore(id) {
    if (id === 'collage') {
      try { const g = await import('./gallery-extras.js'); if (g.openCollagePick) return g.openCollagePick(this.app); } catch (_) { /* */ }
      return go('gallery');
    }
    if (id === 'edit') {
      const files = await this.app.pickFiles('#file-photo');
      return this.app._openPhotos(files);
    }
    return this.setExtra(id);
  }

  async setExtra(x) {
    if (x === this.extra) return;
    const prev = this.extra;
    // thoát chế độ cũ
    this.extra = null;
    if (prev === 'pose') this.setPose(null);
    if (prev === 'script') { this.script = null; $('#script-hud').hidden = true; if (this.recording) await this._stopRecording(true); }
    if (prev === 'helper') { this.helper.exit(); this.keeper.tip = null; }
    if (prev === 'night') this.night = 'auto';
    if (prev && prev !== 'night' && prev !== 'helper') { this.aspect = this.mode === 'video' ? '9:16' : settings.aspect || 'full'; this._layout(); }
    this.extra = x;
    if (x && x !== 'script' && this.mode !== 'photo') await this.setMode('photo');
    if (x === 'night') this.night = 'on';
    else if (x === 'pose') { this.poseList = posesFor({ scene: this.scene, people: this.people || 1 }); this.poseIdx = 0; this._poseSheet(); }
    else if (x === 'script') { if (this.mode !== 'video') await this.setMode('video'); this._autoScript(); }
    else if (x === 'helper') this.helper.enter();
    else if (x === 'idphoto') { this.aspect = '3:4'; this._layout(); }
    else if (x === 'product') { this.aspect = '1:1'; this._layout(); }
    this._applyLive();
    this._syncButtons();
  }

  /** Bảng chọn dáng (đủ nhóm nữ/nam/cặp/nhóm/selfie); chọn xong hiện dáng mờ trên khung ngắm. */
  _poseSheet() {
    openPoseSheet({ scene: this.scene, people: this.people || 1, current: this.pose && this.pose.id }, (p) => {
      if (!p) { if (this.extra === 'pose') this.setExtra(null); else this.setPose(null); return; }
      this.poseList = posesFor({ group: p.group }); this.poseIdx = Math.max(0, this.poseList.indexOf(p));
      this.setPose(p);
    });
  }

  _nextPose() {
    const L = this.poseList && this.poseList.length ? this.poseList : posesFor({ scene: this.scene, people: this.people || 1 });
    this.poseList = L;
    this.poseIdx = ((this.poseIdx || 0) + 1) % Math.max(1, L.length);
    this.setPose(L[this.poseIdx] || null);
  }

  /** Kịch bản quay chọn sẵn theo cảnh (có người → vlog; không → kịch bản cảnh/đồ vật), chạy luôn. */
  async _autoScript() {
    const { SCRIPTS } = await import('../video/scripts.js');
    const people = (this.A.faces && this.A.faces.length) || 0;
    const sc = (people && SCRIPTS.find((x) => /vlog|intro|selfie/i.test(x.id))) || SCRIPTS.find((x) => /travel|food|product|scene|cafe/i.test(x.id)) || SCRIPTS[0];
    if (sc && this.extra === 'script') this._runScript(sc);
  }

  async setMode(m) {
    if (m === this.mode || this.recording) return;
    this.mode = m;
    this.subj.reset();
    if (m === 'video' && this.aspect === 'full') this.aspect = '9:16';
    else if (m !== 'video' && this.aspect === '9:16' && (settings.aspect || 'full') !== '9:16' && !this.extra) this.aspect = settings.aspect || 'full';
    this._syncButtons();
    this.cam.stop();
    await this.start();
  }

  /** Mẫu khổ ngang khi cầm máy dọc (hoặc ngược lại): đặt nguyên khung mẫu vào giữa khung 3:4 / 4:3,
   *  không co khung ngắm thành dải ngang bé tí (đứng xa mấy cũng không lọt người ⇒ cứ bảo "lùi xa"). */
  _fitPose(p) {
    const a = ASPECT_VAL[p.aspect] || 0.8;
    const portrait = window.innerHeight >= window.innerWidth;
    if (portrait ? a <= 1 : a >= 1) return p;
    const tgt = portrait ? '3:4' : '4:3', t = ASPECT_VAL[tgt] || (portrait ? 0.75 : 4 / 3);
    const sx = portrait ? 1 : a / t, sy = portrait ? t / a : 1;
    return { ...p, aspect: tgt, people: p.people.map((q) => ({ ...q, kp: q.kp.map((k) => (k ? [0.5 + (k[0] - 0.5) * sx, 0.5 + (k[1] - 0.5) * sy, ...k.slice(2)] : k)) })) };
  }

  setPose(p) {
    this._autoArmed = true; // dáng mới ⇒ được tự chụp lại
    if (p) p = this._fitPose(p);
    this.pose = p;
    this.poseRes = null;
    if (p) { this.aspect = p.aspect; this._layout(); toast(tr(p.tips)[0] || tr(p.name)); }
    this._syncButtons();
  }

  // ------------------------------------------------------------ bố cục khung
  /** Camera gốc chụp ảnh: khổ "đầy" = đúng khổ cảm biến (3:4) như camera thường ⇒ ảnh lưu không bị cắt. */
  _sensorFull() { return this.cam.native && this.mode !== 'video' && this.aspect === 'full' && this.cam.size.w > 0; }

  _aspectVal() {
    const { w, h } = this.cam.size;
    if (this._sensorFull()) return w / h;
    if (this.aspect === 'full') {
      const r = $('#stage-wrap').getBoundingClientRect();
      return r.width / r.height;
    }
    return ASPECT_VAL[this.aspect] || (w / h);
  }

  _layout() {
    const wrap = $('#stage-wrap').getBoundingClientRect();
    if (!wrap.width) return;
    let W = wrap.width, H = wrap.height;
    if (this.aspect !== 'full' || this._sensorFull()) {
      const a = this._sensorFull() ? this.cam.size.w / this.cam.size.h : ASPECT_VAL[this.aspect] || 1;
      if (W / H > a) W = H * a; else H = W / a;
    }
    this.stage.style.width = Math.round(W) + 'px';
    this.stage.style.height = Math.round(H) + 'px';
    const { w, h } = this.cam.size;
    this.crop = w ? centerCrop(w, h, W / H) : { x: 0, y: 0, w: 1, h: 1 };
    this.overlay.resize();
    // canvas hiệu ứng: theo vùng cắt, cạnh dài ≤ 1280 (iOS 960) để vừa quay video
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    // camera gốc: #fx chỉ vẽ khung/sticker đè lên khung ngắm ⇒ theo cỡ màn hình
    const cw = this.cam.native ? W * dpr : w * this.crop.w, ch = this.cam.native ? H * dpr : h * this.crop.h;
    if (this.cam.native && this.cam.stream) this.cam.layout(this.stage.getBoundingClientRect());
    const screenSide = Math.max(W, H) * Math.min(window.devicePixelRatio || 1, 3);
    const maxSide = Math.min(isIOS ? 1280 : 1920, Math.max(960, Math.round(screenSide)));
    const s = Math.min(1, maxSide / Math.max(cw || 1, ch || 1));
    this.fx.width = Math.max(2, Math.round(cw * s / 2) * 2);
    this.fx.height = Math.max(2, Math.round(ch * s / 2) * 2);
    this._syncButtons();
  }

  // ------------------------------------------------------------ vòng lặp
  _loop() {
    this._stopLoop();
    this.running = true;
    const v = this.video;
    const rvfc = !this.cam.native && v.requestVideoFrameCallback;
    const tick = (now) => {
      if (!this.running) return;
      try { this._frame(now || performance.now()); } catch (e) { console.warn(e); }
      if (rvfc) this.rvfc = v.requestVideoFrameCallback((n) => tick(n));
      else this.raf = requestAnimationFrame(tick);
    };
    if (rvfc) this.rvfc = v.requestVideoFrameCallback((n) => tick(n));
    else this.raf = requestAnimationFrame(tick);
    // vẽ overlay mượt kể cả khi khung video chậm
    const ov = () => { if (!this.running) return; this._drawOverlay(); this.ovRaf = requestAnimationFrame(ov); };
    this.ovRaf = requestAnimationFrame(ov);
  }
  _stopLoop() {
    this.running = false;
    if (this.rvfc && this.video.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.rvfc);
    cancelAnimationFrame(this.raf); cancelAnimationFrame(this.ovRaf);
  }

  _needFx() {
    if (this.cam.native) return false; // khung ngắm do máy vẽ; làm đẹp/đêm áp lúc sửa ảnh
    if (this._fxSlow && !this.recording) return false;
    return settings.liveBeauty !== 'off' || (this.mode === 'portrait' && liveSupportsLook()) || settings.slim || this._nightOn();
  }
  /** Một tay: nút chụp to, cụm nút dời về phía tay cầm (đoán từ các lần chạm gần nhất). */
  applyOneHand() {
    const sc = $('#scr-camera');
    sc.classList.toggle('one-hand', !!settings.oneHand);
    sc.classList.toggle('hand-left', !!settings.oneHand && settings.handSide === 'left');
  }

  applyVoice() {
    if (settings.voiceCmd && voiceSupported() && this.cam.ready) this.voice.start(); else this.voice.stop();
  }

  _voiceCmd(c) {
    if (screen() !== 'camera') return;
    if (c === 'shoot') { if (this.mode === 'video') { if (!this.recording) this._startRecording(); } else this._capture(false); }
    else if (c === 'record') { if (this.mode !== 'video') this.setMode('video').then(() => setTimeout(() => this._startRecording(), 600)); else if (!this.recording) this._startRecording(); }
    else if (c === 'stop') { if (this.recording) this._stopRecording(); }
  }

  _sensors() { return sensors.available ? { pitch: sensors.pitch, roll: sensors.roll, available: true } : { pitch: null, roll: null, available: false }; }
  _nightOn() { return this.night === 'on' || (this.night === 'auto' && this.A.exp && this.A.exp.low); }

  _frame(now) {
    this.fps.tick(now);
    this.frameN++;
    if (!this.cam.ready) return;
    const { w, h } = this.cam.size;
    if (!this._lastDims || this._lastDims !== w + 'x' + h) { this._lastDims = w + 'x' + h; this._layout(); }
    this._render(now);
    // phân tích ~6 fps (4 fps khi pin yếu / máy chậm) — khung ngắm (video gốc) không phụ thuộc nhịp này
    const interval = power.low || this.fps.fps < 18 ? 250 : 160;
    if (now - (this._lastAna || 0) >= interval) { this._lastAna = now; this._analyze(now); }
  }

  /** Vẽ preview có hiệu ứng/trang trí vào #fx (và đó cũng là nguồn quay video). */
  _render(now) {
    const fxOn = this._needFx() && liveSupported();
    const decoOn = hasDeco(this.deco);
    // đo nhịp khi đang vẽ qua canvas: < 20 fps liên tục 2 s ⇒ tắt hiệu ứng trực tiếp cho phiên này
    if (fxOn && !this.recording) {
      if (this.fps.fps && this.fps.fps < 20) { this._slowSince = this._slowSince || now; if (now - this._slowSince > 2000) { this._fxSlow = true; this._slowSince = 0; } }
      else this._slowSince = 0;
    }
    if (this.cam.native) {
      // khung ngắm gốc nằm dưới trang: chỉ vẽ khung/sticker, ô nội dung để trong suốt
      this.video.style.visibility = 'hidden';
      this.fx.hidden = !decoOn;
      if (!decoOn) return;
      const W = this.fx.width, H = this.fx.height;
      const g = this._fxCtx || (this._fxCtx = this.fx.getContext('2d'));
      g.clearRect(0, 0, W, H);
      renderDecorated(g, W, H, (gg, r) => gg.clearRect(r.x, r.y, r.w, r.h), this.deco, { faces: this._facesForDeco(), t: now / 1000 });
      return;
    }
    const useCanvas = fxOn || decoOn || (this.recording && this.recording.canvas);
    this.fx.hidden = !useCanvas;
    this.video.style.visibility = useCanvas ? 'hidden' : 'visible';
    if (!useCanvas) return;
    const W = this.fx.width, H = this.fx.height;
    const g = this._fxCtx || (this._fxCtx = this.fx.getContext('2d'));
    let src = this.video;
    if (fxOn) {
      if (!this.glCanvas) this.glCanvas = makeCanvas(W, H);
      if (!this.live) {
        this.live = createLiveRenderer(this.glCanvas);
        this._applyLive();
      }
    }
    const t = now / 1000;
    renderDecorated(g, W, H, (gg, r) => {
      const { w: vw, h: vh } = this.cam.size;
      // vùng video khớp tỉ lệ ô nội dung r (khung có viền thì ô nhỏ hơn)
      const cr = centerCrop(vw * this.crop.w, vh * this.crop.h, r.w / r.h);
      const cc = { x: this.crop.x + cr.x * this.crop.w, y: this.crop.y + cr.y * this.crop.h, w: cr.w * this.crop.w, h: cr.h * this.crop.h };
      if (fxOn && this.live) {
        const ok = this.live.draw(this.video, { crop: cc, mirror: this.cam.mirror, outW: Math.round(r.w), outH: Math.round(r.h) });
        if (ok !== false) { gg.drawImage(this.glCanvas, 0, 0, this.glCanvas.width, this.glCanvas.height, r.x, r.y, r.w, r.h); return; }
      }
      gg.save();
      if (this.cam.mirror) { gg.translate(r.x * 2 + r.w, 0); gg.scale(-1, 1); }
      gg.drawImage(src, cc.x * vw, cc.y * vh, cc.w * vw, cc.h * vh, r.x, r.y, r.w, r.h);
      gg.restore();
    }, this.deco, { faces: this._facesForDeco(), t });
  }

  _facesForDeco() {
    if (!this.deco.ar || !this.facesCrop.length) return null;
    if (!this.cam.mirror) return this.facesCrop;
    return this.facesCrop.map((f) => ({
      box: { x: 1 - f.box.x - f.box.w, y: f.box.y, w: f.box.w, h: f.box.h },
      landmarks: f.landmarks ? f.landmarks.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z })) : null,
    }));
  }

  _applyLive() {
    if (!this.live) return;
    // khung ngắm chân dung hiện gần đúng preset (LUT 3D trong shader); các chế độ khác giữ tông tự nhiên
    this.live.setOptions({ tone: 'natural', beauty: settings.liveBeauty, slim: !!settings.slim, strength: 0.7, portrait: this.mode === 'portrait' ? { preset: this.portrait.preset } : null });
    this.live.setBackground({ mode: 'none', amount: this.bg.amount });
    this.live.setTemporalDenoise && this.live.setTemporalDenoise(!!this._nightOn());
    this.live.setQuality && this.live.setQuality(power.low ? 'low' : 'auto');
  }

  async _analyze(now) {
    if (this._anaBusy) return; // lượt trước chưa xong thì bỏ lượt này, không dồn hàng
    this._anaBusy = true;
    try { await this._analyzeInner(now); } finally { this._anaBusy = false; }
  }

  async _analyzeInner(now) {
    const v = this.cam.native ? this.cam.source : this.video;
    if (!v) return;
    const fr = await grabAsync(v, this.crop, this.mode === 'portrait' ? 256 : 128);
    if (!fr || !this.running) return;
    this._lastFrame = fr;
    const A = this.A;
    A.facing = this.cam.facing;
    A.sensors = sensors;
    const faceBox = A.faces && A.faces[0] ? A.faces[0].box : null;
    A.exp = exposure(fr, faceBox);
    this._fpsGuard(now, A.exp);
    A.sharp = sharpness(fr.luma, fr.w, fr.h);
    // rung từ ảnh khi không có cảm biến
    if (this.prevLuma && this.prevLuma.length === fr.luma.length) {
      const m = globalShift(this.prevLuma, fr.luma, fr.w, fr.h, 4);
      const mag = Math.hypot(m.dx, m.dy) / fr.w;
      this.motionHist.push(mag); if (this.motionHist.length > 10) this.motionHist.shift();
      A.imgShake = clamp(this.motionHist.reduce((a, b) => a + b, 0) / this.motionHist.length / 0.02, 0, 1);
    }
    this.prevLuma = fr.luma;
    const n = this.frameN;
    if (!A.sal || n % 3 === 0) A.sal = saliency(fr);
    if (!A.lines || n % 2 === 0) A.lines = lines(fr);
    if (n % 4 === 0 || A.sky == null) { A.sky = skyness(fr); A.clutter = edgeClutter(fr); A.color = colorStats(fr); }
    // auto WB/EV nhẹ cho renderer
    if (this.live && n % 10 === 0 && this.live.setAuto) {
      const ev = clamp((0.42 - A.exp.mean) * 2.2, -0.6, 0.9);
      this.live.setAuto({ ev: A.exp.backlit ? Math.max(ev, 0.4) : ev });
    }
    // model (một lượt bay một lúc)
    if (this.vision.available && !this.vision.busy) {
      const people = (A.faces && A.faces.length) || (A.poses && A.poses.length);
      const want = {
        face: true,
        pose: this.mode !== 'video' ? (n % 2 === 0 || !!this.pose) : n % 4 === 0,
        object: !people && n % 6 === 0,
        seg: this.bg.mode !== 'none' && this._needFx() && n % 2 === 0,
      };
      this.vision.detect(v, this.crop, want, { maxSide: 384 }).then((r) => {
        if (!r) return;
        if (r.faces) A.faces = r.faces;
        if (want.pose && r.poses) A.poses = r.poses;
        if (want.object && r.objects) A.objects = r.objects;
        if (!r.faces || !r.faces.length) A.faces = [];
        this.facesCrop = A.faces;
        if (this.live) {
          this.live.setFaces(mapFacesToFull(A.faces, this.crop), performance.now());
          if (r.seg) this.live.setSeg(segToFull(r.seg, this.crop));
        }
      }).catch(() => {});
    }
    this._evaluate(now);
  }

  _evaluate(now) {
    const A = this.A;
    const cls = this.sceneT.update(classify(A), now);
    this.scene = cls.scene; this.people = cls.people;
    const F = features(A);
    if (sensors.available === false && A.imgShake != null) F.imgShake = A.imgShake;
    const res = evaluate(F, this.scene, { live: true, night: this._nightOn() });
    // ảnh quá tối thì hạt nhiễu làm đo rung từ ảnh sai ⇒ bỏ qua
    const shake = sensors.available ? sensors.shake : (A.exp && A.exp.mean < 0.08 ? 0 : (A.imgShake || 0));
    if (shake > 0.45) res.tips.unshift({ key: 'g.shake', prio: 90 });
    if (this.mode === 'video' && this.recording) {
      if (sensors.panSpeed > 45) res.tips.unshift({ key: 'g.pan_slow', prio: 95 });
      res.stability = Math.round(100 * (1 - clamp(shake, 0, 1)));
    }
    if (this._nightOn() && this.mode !== 'video') {
      if (this.scene === 'selfie' || (this.cam.facing === 'user')) res.tips.push({ key: 'g.screenlight', prio: 5 });
      else if (A.faces && A.faces.length && this.cam.hasTorch && A.faces[0].box.w > 0.2) res.tips.push({ key: 'g.torch', prio: 6 });
      else if (!sensors.tripod) res.tips.push({ key: 'g.brace', prio: 4 });
      res.tips = res.tips.filter((x) => x.key !== 'g.dark');
    }
    res.guide = this.keeper.guide(res.guide, now);
    this._teachGuide(res.guide);
    // dáng mẫu
    if (this.pose) {
      this.poseRes = matchPose(A.poses, this.pose, this.cam.mirror, this.poseRes ? this.poseRes.flip : null);
      if (this.poseRes && this.poseRes.tip) res.tips.unshift({ key: this.poseRes.tip.key, prio: 70, pose: true });
    }
    const pg = this.mode === 'portrait' ? this.portrait.update(A, res, now) : null;
    res.tips.sort((a, b) => b.prio - a.prio);
    const tip = this.keeper.pickTip(res.tips, now);
    this.res = res;
    // nhờ chụp hộ: gợi ý theo khung mẫu thay cho gợi ý bố cục; khớp là tự chụp chùm
    if (this.extra === 'helper' && this.helper.ref) {
      if (this.helper.update(this._lastFrame, now) && !this.busy && !this.countdown) this._capture(true);
      this._ui(res, null, !!(this.helper.m && this.helper.m.aligned));
      return;
    }
    // chủ thể: đúng người, đứng yên, máy yên
    const sj = this.subj.update(A, now, { shake, needFace: !this.pose, scene: F.subject, sceneKind: this.scene, front: this.cam.facing === 'user' });
    this.subjRes = sj;
    // sẵn sàng?
    const thr = this.scene === 'landscape' || this.scene === 'other' ? 72 : 76;
    const blocking = tip && (tip.prio >= 40 || ['g.shake', 'g.eyes', 'g.cut_head', 'g.pan_slow'].includes(tip.key));
    const poseOk = !this.pose || (this.poseRes && this.poseRes.score >= 78);
    // đúng dáng mẫu ⇒ đủ (không bắt thêm điểm bố cục); không theo dáng ⇒ bố cục đạt chuẩn
    const ready = (this.pose ? poseOk : res.score >= thr) && !blocking && shake < 0.35 && (!pg || pg.gate);
    if (ready) { if (!this.readySince) { this.readySince = now; if (settings.haptics) vibrate(25); } this._notReadySince = 0; }
    else {
      this.readySince = 0;
      // tự chụp xong thì khoá; chỉ mở lại khi đã rời trạng thái "đạt" ≥ 2 s (đổi dáng / di chuyển) — không chụp liên tục
      this._notReadySince = this._notReadySince || now;
      if (!this._autoArmed && now - this._notReadySince > 2000) this._autoArmed = true;
    }
    this.ready = ready;
    this._ui(res, tip, ready);
    // tự chụp
    if (this.mode !== 'video' && settings.autoShot && ready && this._autoArmed !== false && !this.busy && !this.countdown && this.extra !== 'helper' &&
        now - this.readySince > 700 && now - this.lastShot > 6000 && now - this.startedAt > 1800 && sj.ok) {
      this._autoArmed = false;
      this._shutter(true).then(() => toast(t('ui.auto_done')));
    }
    // cười để chụp: bật trong Cài đặt, hoặc tự bật khi đang hẹn giờ / selfie nhóm
    if (this._smileOn() && !this.busy && !this.countdown && A.faces && A.faces.length) {
      const all = A.faces.every((f) => (f.smile || 0) > 0.5 && Math.max(...(f.blink || [0, 0])) < 0.5);
      if (all) { if (!this.smileSince) this.smileSince = now; else if (now - this.smileSince > 450 && now - this.lastShot > 3000) { this.smileSince = 0; this._capture(false); } }
      else this.smileSince = 0;
    }
    // giơ tay để hẹn giờ (cổ tay cao hơn đầu ~0.8 s)
    if (settings.autoShot && !this.pose && this.mode !== 'video' && !this.busy && !this.countdown && A.poses && A.poses.length) { // đang theo dáng mẫu (có dáng giơ tay) thì không hẹn giờ
      // chỉ chủ thể giơ tay mới tính (người đi ngang giơ tay không kích hẹn giờ), máy phải đang yên
      const p = sj.subject && sj.subject.pose;
      const up = !!p && sj.why !== 'phone' && ((p[15].v > 0.6 && p[15].y < p[0].y - 0.08) || (p[16].v > 0.6 && p[16].y < p[0].y - 0.08));
      if (up) { if (!this.handUpSince) this.handUpSince = now; else if (now - this.handUpSince > 1000 && now - this.lastShot > 4000) { this.handUpSince = 0; this._timerShot(3); } }
      else this.handUpSince = 0;
    }
  }

  _ui(res, tip, ready) {
    const tipEl = $('#tip');
    let text = '';
    if (this.countdown || this.extra === 'helper') text = '';
    else if (ready) text = this.pose ? t('p.match') : settings.autoShot && this.subjRes && this.subjRes.why === 'smile' ? t('c.smile') : t('g.great');
    else if (tip) text = t(tip.key, tip.vars);
    tipEl.hidden = !text;
    tipEl.textContent = text;
    tipEl.classList.toggle('ok', !!ready);
    tipEl.classList.toggle('big', !!(this.pose || this.script || this.cam.facing === 'user'));
    $('#btn-shutter').classList.toggle('ready', !!ready);
    const sp = $('#score-pill');
    const score = this.recording && res.stability != null ? res.stability : res.score;
    sp.hidden = false;
    sp.textContent = (this.recording ? t('v.stab') + ' ' : '') + score;
    sp.classList.toggle('good', score >= 76);
    this._renderChips();
    // đọc to (dáng / selfie / hẹn giờ / kịch bản)
    if (settings.voice && text && (this.pose || this.cam.facing === 'user' || this.script || this.mode === 'portrait')) {
      const now = performance.now();
      const key = ready ? 'ready' : tip && tip.key;
      if (key !== this.lastSpoken.key && now - this.lastSpoken.t > 2500) { this.lastSpoken = { key, t: now }; speak(text, getLang()); }
    }
  }

  _drawOverlay() {
    const res = this.res;
    const s = {
      mirror: this.cam.mirror, showGuide: settings.showGuide && !this.recording, guide: res && res.guide,
      tip: this.keeper.tip, ready: this.ready, roll: sensors.available ? sensors.roll : null,
      levelOn: sensors.available && Math.abs(sensors.pitch) < 60 && !this.countdown,
      progress: this.progress != null ? this.progress : null, progressText: this.progressText,
    };
    const sj = this.subjRes;
    if (sj && sj.subject && settings.autoShot && this.mode !== 'video' && !this.countdown && this.extra !== 'helper') {
      const k = sj.subject.kind;
      // vùng nổi bật / cả khung nhảy theo từng khung ⇒ không vẽ khung (chỉ người, đồ vật, điểm được chạm)
      if (sj.subject.box && (k === 'person' || k === 'point' || sj.subject.src === 'object')) s.subject = { box: sj.subject.box, ok: sj.ok && !!this.ready, still: sj.still, manual: this.subj.manual };
    }
    if (this.pose) {
      const flip = this.poseRes ? this.poseRes.flip : false;
      // mẫu vẽ trong hệ hiển thị (đã là hệ ảnh cuối); overlay sẽ lật gương lần nữa nếu mirror → bù trước
      s.ghost = {
        ok: this.poseRes && this.poseRes.score >= 78,
        sex: this.pose.people.map((_, i) => personSex(this.pose, i)),
        people: this.pose.people.map((p) => {
          const m = templatePerson(p, flip);
          if (!this.cam.mirror) return m;
          const o = {}; for (const k in m) o[k] = { x: 1 - m[k].x, y: m[k].y }; return o;
        }),
      };
    }
    this.overlay.draw(s);
  }

  // ------------------------------------------------------------ chụp
  async _shutter(auto = false) {
    if (this.busy) return;
    if (needsPermission()) requestPermission();
    if (this.mode === 'video') return this.recording ? this._stopRecording() : this._startRecording();
    if (this.extra === 'helper' && !this.helper.ref) { this.helper.saveReference(); return; }
    if (!auto && settings.timer) return this._timerShot(settings.timer);
    return this._capture(auto);
  }

  async _timerShot(sec) {
    if (this.countdown) return;
    this.countdown = true;
    for (let i = sec; i > 0; i--) {
      this.progress = (sec - i) / sec; this.progressText = String(i);
      if (settings.voice) speak(String(i), getLang());
      vibrate(15);
      await sleep(1000);
    }
    this.progress = null; this.progressText = null; this.countdown = false;
    await this._capture(false);
  }

  async _capture(auto) {
    if (this.busy || !this.cam.ready) return;
    this.busy = true;
    this.lastShot = performance.now();
    const sh = $('#btn-shutter');
    sh.classList.add('busy');
    const snapshot = { scene: this.scene, people: this.people, A: { ...this.A }, roll: sensors.available ? sensors.roll : null, pitch: sensors.pitch, crop: { ...this.crop }, aspect: this.aspect, aspectVal: this._aspectVal(), mirror: this.cam.mirror, pose: this.pose, deco: JSON.parse(JSON.stringify(this.deco)), bg: { mode: this.bg.mode, amount: this.bg.amount, backdrop: this.bg.backdrop }, liveTone: 'natural', liveBeauty: settings.liveBeauty };
    if (this.cam.native) snapshot.mirror = false; // camera gốc đã lật ảnh selfie giống khung ngắm
    if (this.mode === 'portrait') snapshot.portrait = { shot: this.portrait.shot || 'half', preset: this.portrait.preset, light: this.portrait.res && this.portrait.res.light ? this.portrait.res.light.pattern : null };
    this._lastBlob = null;
    try {
      let source = null, night = null;
      if (this._nightOn() && !this.cam.native) { // camera gốc tự giảm nhiễu/phơi sáng dài khi chụp
        const n = nightFrameCount(sensors.shake, sensors.tripod);
        let light = null;
        if (this.cam.facing === 'user') { light = el('div', { class: 'screen-light' }); document.body.append(light); await sleep(250); }
        await this.cam.setNight(true);
        const r = await captureNight(this.cam, {
          frames: n,
          onProgress: (i, N) => { this.progress = i / N; this.progressText = t('g.hold', { n: Math.max(1, Math.ceil((N - i) / 30 * 2)) }); },
        });
        this.cam.setNight(false);
        if (light) light.remove();
        this.progress = null; this.progressText = null;
        if (r) { source = r.canvas; night = { frames: r.frames }; }
      }
      if (!source && this.mode === 'portrait' && this.A.faces && this.A.faces.length >= 2 && this.vision.available && !this.cam.native) {
        // nhóm: chùm khung, chọn khung mọi người mở mắt / ghép mặt
        this._flash();
        const g = await this.portrait.captureGroup(this.vision, this.crop);
        if (g && g.canvas) { source = g.canvas; if (g.group) snapshot.portrait.group = g.group; }
      }
      if (!source && this.extra !== 'helper') { // nhờ chụp hộ: bỏ takePhoto, chụp chùm giữ khung nét nhất
        this._flash();
        // khung video lúc bấm = chuẩn chiều ảnh (takePhoto Chrome Android có thể trả ảnh theo hướng cảm biến)
        const { w: vw0, h: vh0 } = this.cam.size;
        const k0 = 192 / Math.max(vw0, vh0, 1);
        const ref = makeCanvas(Math.max(2, Math.round(vw0 * k0)), Math.max(2, Math.round(vh0 * k0)));
        try { ctx2d(ref).drawImage(this.cam.native ? this.cam.source : this.video, 0, 0, ref.width, ref.height); } catch (_) { /* */ }
        const Tc = performance.now();
        // ảnh không cần cắt/lật ⇒ camera gốc lưu thẳng vào Thư viện ngay khi chụp xong
        const quick = this.cam.native && this.extra !== 'idphoto' && this.extra !== 'product' && Math.abs(snapshot.aspectVal - vw0 / Math.max(1, vh0)) <= 0.01;
        const blob = await this.cam.takePhoto(quick ? { gallery: 'KhungVang_' + stamp() + '.jpg' } : undefined);
        console.info('[cap] takePhoto', Math.round(performance.now() - Tc), blob && blob.size);
        this._lastBlob = blob;
        if (blob && blob.kvFast) {
          // đã nằm trong Thư viện + có ảnh nhỏ: mở khoá nút chụp ngay, tệp gốc tải + ghi kho trong app ở nền
          this._lastBlob = null;
          vibrate(20);
          this.app.refreshThumb(blob);
          this._store(blob.kvFull, blob, blob.kvW, blob.kvH, snapshot);
          console.info('[cap] fast', Math.round(performance.now() - Tc));
          return;
        }
        if (blob) {
          // camera gốc ghi chiều ảnh đúng trong EXIF: đọc thẳng (đoán chiều bằng so khung làm ảnh selfie lật ngược 180°)
          if (this.cam.native) { try { source = await blobToBitmap(blob); } catch (_) { source = null; } }
          else try { const o = await orientPhoto(blob, ref); source = o.source; if (o.turned) this._lastBlob = null; if (o.turned) console.info('takePhoto xoay', o.turned, o.how, 'exif', o.exif); }
          catch (_) { source = null; }
        }
      }
      if (!source) {
        // chùm 5 khung, giữ khung nét nhất (ưu tiên vùng mặt)
        const fb = this.A.faces && this.A.faces[0] ? this.A.faces[0].box : null;
        source = await this.cam.burstBest(5, 50, async (bmp) => {
          const fr = grab(bmp, null, 256);
          return sharpness(fr.luma, fr.w, fr.h, fb ? { x: this.crop.x + fb.x * this.crop.w, y: this.crop.y + fb.y * this.crop.h, w: fb.w * this.crop.w, h: fb.h * this.crop.h } : null);
        });
      }
      vibrate(20);
      const tool = this.extra === 'idphoto' || this.extra === 'product' ? this.extra : undefined;
      // bấm là chụp: lưu ngay vào Thư viện, ở lại màn chụp (sửa/làm đẹp khi mở ảnh từ ô ảnh góc dưới)
      if (!tool && !night) await this._quickSave(source, snapshot, this._lastBlob);
      else this.app.openEditor({ source, from: 'camera', snapshot, night, auto, tool });
    } catch (e) {
      console.warn(e);
      toast(String(e && e.message || e));
    } finally {
      this.busy = false;
      sh.classList.remove('busy');
    }
  }

  /** Ghi ảnh vào kho trong app, lần lượt từng ảnh (chụp liên tiếp không tranh nhau IndexedDB). blob: Blob hoặc Promise<Blob>. */
  _store(blob, thumb, width, height, snap) {
    const score = this.res ? this.res.score : null;
    const taken = Date.now();
    const job = () => Promise.resolve(blob).then((b) => dbAdd({ type: 'photo', blob: b, thumb, width, height, ext: 'jpg', orig: b, recipe: null, taken,
      meta: { scene: snap.scene, score, comment: '', portrait: null, special: null, comps: null, guide: null } }))
      .catch((e) => { if (isQuotaError(e)) toast(t('ui.storage_full')); else console.warn(e); });
    this._storeQ = (this._storeQ || Promise.resolve()).then(job);
    return this._storeQ;
  }

  /** Lưu ảnh vừa chụp: khung đã chọn (cắt nếu khác khổ ảnh), lật selfie nếu cần; JPEG gốc giữ nguyên khi khỏi cắt. */
  async _quickSave(source, snap, origBlob) {
    const T = performance.now();
    const { w: sw, h: sh } = srcSize(source);
    const av = snap.aspectVal || 0;
    const rect = av && Math.abs(av - sw / sh) > 0.01 ? centerCrop(sw, sh, av) : null;
    let blob = origBlob && !rect && !snap.mirror ? origBlob : null, c = null;
    if (!blob) {
      c = drawToCanvas(source, rect);
      if (snap.mirror) { const m = makeCanvas(c.width, c.height), g = ctx2d(m); g.translate(m.width, 0); g.scale(-1, 1); g.drawImage(c, 0, 0); freeCanvas(c); c = m; }
      blob = await toBlob(c, 'image/jpeg', 0.93);
    }
    const tc = drawToCanvas(c || source, c ? null : rect, 360);
    const thumb = await toBlob(tc, 'image/jpeg', 0.8);
    const width = c ? c.width : sw, height = c ? c.height : sh;
    freeCanvas(tc); if (c) freeCanvas(c);
    if (source && source.close) { try { source.close(); } catch (_) { /* */ } }
    this.app.refreshThumb(thumb);
    await this._store(blob, thumb, width, height, snap);
    if (blob === origBlob && origBlob.kvGallery) { console.info('[cap] saved', Math.round(performance.now() - T), 'native'); return; }
    Promise.resolve(download(blob, 'KhungVang_' + stamp() + '.jpg')) // vào Thư viện ảnh của máy
      .then((ok) => { if (ok === false) toast(t('ui.gallery_fail')); }, (e) => { console.warn(e); toast(t('ui.gallery_fail')); });
    console.info('[cap] saved', Math.round(performance.now() - T), width + 'x' + height);
  }

  _flash() {
    const f = $('#flash');
    f.classList.add('on');
    setTimeout(() => f.classList.remove('on'), 60);
  }

  // ------------------------------------------------------------ video
  async _startRecording() {
    if (this.cam.native) {
      // quay bằng camera gốc (Full HD, ổn định của máy); khung/sticker thêm ở màn sửa video
      try { await this.cam.startRecording({ audio: true }); } catch (e) { toast(String(e && e.message || e)); return; }
      const cam = this.cam;
      const rec = { stop: () => cam.stopRecording(), get elapsed() { return cam.recElapsed; } };
      this._recUi({ rec, canvas: false, native: true, mime: { mimeType: 'video/mp4', ext: 'mp4' }, t0: performance.now() });
      return;
    }
    const { pickMime, Recorder, canvasStreamWithAudio } = await import('../video/recorder.js');
    const mime = pickMime();
    if (!mime) { toast(t('v.unsupported')); return; }
    const viaCanvas = this._needFx() || hasDeco(this.deco) || this.aspect !== 'full' || !!this.script;
    let stream;
    if (viaCanvas) { this.recordingCanvas = true; stream = canvasStreamWithAudio(this.fx, this.cam.audioTrack, 30); }
    else stream = this.cam.stream;
    const rec = new Recorder(stream, { mimeType: mime.mimeType, videoBitsPerSecond: viaCanvas ? 6e6 : 8e6 });
    rec.start();
    this._recUi({ rec, canvas: viaCanvas, mime, t0: performance.now() });
  }

  _recUi(r) {
    this.recording = r;
    $('#btn-shutter').classList.add('recording');
    $('#rec-pill').hidden = false;
    this._recTimer = setInterval(() => {
      if (!this.recording) return;
      const s = Math.floor(this.recording.rec.elapsed || (performance.now() - this.recording.t0) / 1000);
      $('#rec-pill').textContent = '● ' + String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }, 250);
    this._syncButtons();
  }

  async _stopRecording(discard = false) {
    const r = this.recording;
    if (!r) return null;
    this.recording = null;
    clearInterval(this._recTimer);
    $('#btn-shutter').classList.remove('recording');
    $('#rec-pill').hidden = true;
    this._syncButtons();
    const blob = await r.rec.stop();
    if (discard) return null;
    if (!blob) { toast(t('v.unsupported')); return null; }
    if (this.script) return blob; // kịch bản tự xử lý
    this.app.openVideo({ blob, mime: r.mime, from: 'camera', deco: newDeco() });
    return blob;
  }

  // ------------------------------------------------------------ kịch bản quay
  async _runScript(sc) {
    this.script = sc;
    this.aspect = sc.aspect; this._layout(); this._syncButtons();
    const hud = $('#script-hud');
    hud.hidden = false;
    const clips = [];
    const lang = getLang();
    for (let i = 0; i < sc.shots.length; i++) {
      if (this.script !== sc) break;
      const shot = sc.shots[i];
      hud.innerHTML = '';
      const bar = el('i');
      hud.append(el('span', { text: t('ui.shot_n', { i: i + 1, n: sc.shots.length }) + ' · ' + tr(shot.title) }), el('small', { text: tr(shot.tip) }), el('div', { class: 'bar-p' }, bar));
      // chờ người dùng bấm (trừ cảnh đầu đã bấm chọn)
      if (i > 0) { const ok = await this._waitShutter(); if (!ok) break; }
      speak(tr(shot.say), lang);
      for (let k = 3; k > 0; k--) { this.progress = (3 - k) / 3; this.progressText = String(k); await sleep(700); if (this.script !== sc) break; }
      this.progress = null; this.progressText = null;
      this.keeper.tip = null;
      this._shotMove = shot.move;
      await this._startRecording();
      const t0 = performance.now(), dur = shot.dur * 1000;
      while (performance.now() - t0 < dur && this.recording && this.script === sc) {
        bar.style.width = ((performance.now() - t0) / dur * 100) + '%';
        this._moveCue(shot.move);
        await sleep(100);
      }
      this._shotMove = null;
      const blob = await this._stopRecording();
      if (blob) clips.push(blob);
      vibrate([20, 60, 20]);
    }
    hud.hidden = true;
    const done = this.script === sc;
    this.script = null;
    if (this.extra === 'script') this.extra = null;
    this._syncButtons();
    if (!clips.length || !done) return;
    toast(t('v.merging'));
    try {
      const { mergeClips } = await import('../video/export.js');
      const out = clips.length > 1 ? await mergeClips(clips, { aspect: ASPECT_VAL[sc.aspect] }) : clips[0];
      this.app.openVideo({ blob: out, from: 'camera', deco: newDeco() });
    } catch (e) {
      console.warn(e);
      this.app.openVideo({ blob: clips[0], from: 'camera', deco: newDeco() });
    }
  }

  _moveCue(move) {
    const map = { 'push-in': 'in', 'pull-out': 'out', 'pan-left': 'left', 'pan-right': 'right', 'tilt-up': 'up', 'tilt-down': 'down', 'orbit-left': 'rotL', 'orbit-right': 'rotR', 'low-angle': 'down', 'reveal': 'right', 'follow': 'right' };
    const d = map[move];
    if (d) this.keeper.tip = { key: '', dir: d, prio: 1 };
  }

  _waitShutter() {
    const tipEl = $('#tip');
    tipEl.hidden = false; tipEl.textContent = t('ui.next_shot');
    return new Promise((res) => {
      const sh = $('#btn-shutter');
      const done = (v) => { sh.removeEventListener('click', on, true); clearInterval(chk); res(v); };
      const on = (e) => { e.stopImmediatePropagation(); done(true); };
      sh.addEventListener('click', on, true);
      const chk = setInterval(() => { if (!this.script) done(false); }, 300);
    });
  }
}

/** Mask phân vùng tính trên vùng cắt → đặt vào khung đầy đủ (ngoài vùng = nền). */
function segToFull(seg, crop) {
  if (!crop || (crop.x === 0 && crop.y === 0 && crop.w === 1 && crop.h === 1)) return seg;
  const W = Math.round(seg.width / crop.w), H = Math.round(seg.height / crop.h);
  if (W * H > 600 * 600) return seg;
  const out = new Uint8Array(W * H);
  const ox = Math.round(crop.x * W), oy = Math.round(crop.y * H);
  for (let y = 0; y < seg.height; y++) {
    const yy = y + oy; if (yy < 0 || yy >= H) continue;
    out.set(seg.categories.subarray(y * seg.width, (y + 1) * seg.width), yy * W + ox);
  }
  return { width: W, height: H, categories: out };
}

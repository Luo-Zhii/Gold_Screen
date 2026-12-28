// Màn camera: preview + phân tích realtime + một gợi ý + tự chụp + quay video có hướng dẫn.
import { $, $$, el, clamp, centerCrop, srcSize, makeCanvas, ctx2d, vibrate, speak, power, isIOS, FpsMeter, sleep } from '../util.js';
import { t, tr, getLang } from '../i18n.js';
import { settings } from '../store.js';
import { Camera, cameraErrorKey } from '../camera/camera.js';
import { sensors, needsPermission, requestPermission } from '../camera/sensors.js';
import { captureNight, nightFrameCount } from '../camera/night.js';
import { orientPhoto } from '../camera/orient.js';
import { VoiceCommands, voiceSupported } from '../camera/voice.js';
import { grab, exposure, sharpness, globalShift, saliency, lines, skyness, edgeClutter, colorStats } from '../analysis/frame.js';
import { mapFacesToFull } from '../analysis/vision.js';
import { classify, SceneTracker, ASPECT_FOR, ASPECT_VAL } from '../analysis/scene.js';
import { features, evaluate, GuideKeeper } from '../analysis/composition.js';
import { matchPose, templatePerson } from '../pose/match.js';
import { liveSupported, createLiveRenderer } from '../edit/index.js';
import { drawBackdrop } from '../deco/backgrounds.js';
import { suggestBackdrop } from '../deco/suggest.js';
import { Overlay } from './overlay.js';
import { openSheet, closeSheet, cardRow, tileGrid, section, chipRow, slider, toast, go, screen } from './shell.js';
import { toneItems, beautyItems, bgItems, backdropItems, openPoseSheet, poseById } from './pickers.js';
import { newDeco, hasDeco, renderDecorated, openDecorSheet } from './decor.js';
import { PortraitMode } from './portrait-mode.js';

const ASPECTS = ['full', '3:4', '4:5', '1:1', '9:16', '16:9'];

export class CameraScreen {
  constructor(app) {
    this.app = app;
    this.vision = app.vision;
    this.video = $('#video');
    this.cam = new Camera(this.video);
    this.stage = $('#stage');
    this.fx = $('#fx');
    this.overlay = new Overlay($('#overlay'));
    this.mode = 'photo';
    this.aspect = settings.aspect || 'full';
    this.crop = { x: 0, y: 0, w: 1, h: 1 };
    this.sceneT = new SceneTracker();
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
    this.night = settings.night || 'auto';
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
    this._bind();
    this.applyOneHand();
  }

  // ------------------------------------------------------------ khởi động
  async start() {
    if (this.cam.ready) return;
    $('#cam-error').hidden = true;
    if (!Camera.supported()) return this._camError(new Error('no getUserMedia'));
    try {
      await this.cam.start({ facing: settings.facing || 'environment', purpose: this.mode === 'video' ? 'video' : 'photo', audio: this.mode === 'video' });
    } catch (e) {
      return this._camError(e);
    }
    this.stage.classList.toggle('mirror', this.cam.mirror);
    $('#btn-torch').hidden = !this.cam.hasTorch;
    this.startedAt = performance.now();
    this._layout();
    this._loop();
    this.applyVoice();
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
      this.cam.stop();
      await this.start();
      this.live && this.live.reset && this.live.reset();
    });
    $('#btn-gallery').addEventListener('click', () => go('gallery'));
    $('#btn-cam-retry').addEventListener('click', () => this.start());
    $('#btn-cam-open').addEventListener('click', () => $('#file-photo').click());
    $('#btn-aspect').addEventListener('click', () => this._aspectSheet());
    $('#btn-night').addEventListener('click', () => {
      this.night = this.night === 'auto' ? 'on' : this.night === 'on' ? 'off' : 'auto';
      settings.night = this.night;
      toast(t('night.' + this.night));
      this._syncButtons();
    });
    $('#btn-torch').addEventListener('click', async () => {
      this.torch = !this.torch;
      await this.cam.setTorch(this.torch);
      $('#btn-torch').classList.toggle('is-on', this.torch);
    });
    $('#btn-settings').addEventListener('click', () => this.app.openSettings());
    $$('.mode-row .mode').forEach((b) => b.addEventListener('click', () => this.setMode(b.dataset.mode)));
    $('#q-pose').addEventListener('click', () => openPoseSheet({ scene: this.scene, people: this.people || 1, current: this.pose && this.pose.id }, (p) => this.setPose(p)));
    $('#pose-off').addEventListener('click', () => this.setPose(null));
    $('#q-beauty').addEventListener('click', () => this._beautySheet());
    $('#q-tone').addEventListener('click', () => this._toneSheet());
    $('#q-bg').addEventListener('click', () => this._bgSheet());
    $('#q-deco').addEventListener('click', () => this._decoSheet());
    $('#q-script').addEventListener('click', () => this._scriptSheet());
    $('#q-shot').addEventListener('click', () => this.portrait.shotSheet());
    $('#q-look').addEventListener('click', () => this.portrait.presetSheet());
    $('#btn-zoom').addEventListener('click', (e) => { e.stopPropagation(); this.portrait.applyZoom(); });
    // chạm lấy nét
    this.stage.addEventListener('click', (e) => {
      const r = this.stage.getBoundingClientRect();
      if (settings.oneHand && e.clientY > r.top + r.height * 0.6) { this._shutter(); return; } // một tay: chạm nửa dưới = chụp
      const nx = (e.clientX - r.left) / r.width, ny = (e.clientY - r.top) / r.height;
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
    screen.orientation && screen.orientation.addEventListener && screen.orientation.addEventListener('change', () => setTimeout(() => this._layout(), 200));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (this.recording) this._stopRecording(); this.cam.stop(); this._stopLoop(); }
      else if (screen() === 'camera' && !this.cam.ready) this.start();
    });
    this._syncButtons();
  }

  _syncButtons() {
    $('#btn-night').classList.toggle('is-on', this.night === 'on');
    $('#btn-night').style.opacity = this.night === 'off' ? '0.5' : '1';
    $('#aspect-label').textContent = this.aspect === 'full' ? t('ui.aspect_full') : this.aspect;
    $('#q-pose').classList.toggle('is-set', !!this.pose);
    $('#q-beauty').classList.toggle('is-set', settings.liveBeauty !== 'off');
    $('#q-tone').classList.toggle('is-set', settings.liveTone !== 'natural');
    $('#q-bg').classList.toggle('is-set', this.bg.mode !== 'none');
    $('#q-deco').classList.toggle('is-set', hasDeco(this.deco));
    $('#q-script').classList.toggle('is-set', !!this.script);
    $('#q-script').hidden = this.mode !== 'video';
    $('#q-pose').hidden = this.mode === 'video';
    const pm = this.mode === 'portrait';
    $('#q-shot').hidden = !pm; $('#q-look').hidden = !pm; $('#q-tone').hidden = pm; $('#q-beauty').hidden = pm;
    if (!pm) $('#btn-zoom').hidden = true;
    $('#q-look').classList.toggle('is-set', pm && this.portrait.preset !== 'natural');
    const sh = $('#btn-shutter');
    sh.classList.toggle('video', this.mode === 'video');
    sh.setAttribute('aria-label', this.mode === 'video' ? (this.recording ? t('ui.stop') : t('ui.record')) : t('ui.shutter'));
  }

  async setMode(m) {
    if (m === this.mode || this.recording) return;
    this.mode = m;
    $$('.mode-row .mode').forEach((b) => b.classList.toggle('is-on', b.dataset.mode === m));
    if (m === 'video' && this.aspect === 'full') this.aspect = '9:16';
    this._syncButtons();
    this.cam.stop();
    await this.start();
  }

  setPose(p) {
    this.pose = p;
    this.poseRes = null;
    $('#pose-hud').hidden = !p;
    if (p) { this.aspect = p.aspect; this._layout(); toast(tr(p.tips)[0] || tr(p.name)); }
    this._syncButtons();
  }

  // ------------------------------------------------------------ bố cục khung
  _aspectVal() {
    const { w, h } = this.cam.size;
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
    if (this.aspect !== 'full') {
      const a = ASPECT_VAL[this.aspect] || 1;
      if (W / H > a) W = H * a; else H = W / a;
    }
    this.stage.style.width = Math.round(W) + 'px';
    this.stage.style.height = Math.round(H) + 'px';
    const { w, h } = this.cam.size;
    this.crop = w ? centerCrop(w, h, W / H) : { x: 0, y: 0, w: 1, h: 1 };
    this.overlay.resize();
    // canvas hiệu ứng: theo vùng cắt, cạnh dài ≤ 1280 (iOS 960) để vừa quay video
    const maxSide = isIOS ? 960 : 1280;
    const cw = w * this.crop.w, ch = h * this.crop.h;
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
    const tick = (now) => {
      if (!this.running) return;
      try { this._frame(now || performance.now()); } catch (e) { console.warn(e); }
      if (v.requestVideoFrameCallback) this.rvfc = v.requestVideoFrameCallback((n) => tick(n));
      else this.raf = requestAnimationFrame(tick);
    };
    if (v.requestVideoFrameCallback) this.rvfc = v.requestVideoFrameCallback((n) => tick(n));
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
    return settings.liveBeauty !== 'off' || settings.liveTone !== 'natural' || this.bg.mode !== 'none' || settings.slim || this._nightOn();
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
    // phân tích ~10 fps (6 fps khi pin yếu / máy chậm)
    const interval = power.low || this.fps.fps < 18 ? 160 : 100;
    if (now - (this._lastAna || 0) >= interval) { this._lastAna = now; this._analyze(now); }
  }

  /** Vẽ preview có hiệu ứng/trang trí vào #fx (và đó cũng là nguồn quay video). */
  _render(now) {
    const fxOn = this._needFx() && liveSupported();
    const decoOn = hasDeco(this.deco);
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
    this.live.setOptions({ tone: this.mode === 'portrait' ? 'natural' : settings.liveTone, beauty: settings.liveBeauty, slim: !!settings.slim, strength: 0.7, portrait: this.mode === 'portrait' ? { preset: this.portrait.preset } : null });
    const bg = { ...this.bg };
    if (bg.mode === 'replace' && !bg.image) {
      const c = makeCanvas(this.fx.width, this.fx.height);
      drawBackdrop(ctx2d(c), bg.backdrop || suggestBackdrop({ scene: this.scene, date: new Date() }), c.width, c.height);
      bg.image = c; this.bg.image = c;
    }
    this.live.setBackground(bg);
    this.live.setTemporalDenoise && this.live.setTemporalDenoise(!!this._nightOn());
    this.live.setQuality && this.live.setQuality(power.low ? 'low' : 'auto');
  }

  async _analyze(now) {
    const v = this.video;
    const fr = grab(v, this.crop, this.mode === 'portrait' ? 256 : 128);
    this._lastFrame = fr;
    const A = this.A;
    A.facing = this.cam.facing;
    A.sensors = sensors;
    const faceBox = A.faces && A.faces[0] ? A.faces[0].box : null;
    A.exp = exposure(fr, faceBox);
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
    const shake = sensors.available ? sensors.shake : (A.imgShake || 0);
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
    // dáng mẫu
    if (this.pose) {
      this.poseRes = matchPose(A.poses, this.pose, this.cam.mirror, this.poseRes ? this.poseRes.flip : null);
      const pct = this.poseRes ? this.poseRes.score : 0;
      $('#pose-pct').textContent = pct + '%';
      if (this.poseRes && this.poseRes.tip) res.tips.unshift({ key: this.poseRes.tip.key, prio: 70, pose: true });
    }
    const pg = this.mode === 'portrait' ? this.portrait.update(A, res, now) : null;
    res.tips.sort((a, b) => b.prio - a.prio);
    const tip = this.keeper.pickTip(res.tips, now);
    this.res = res;
    // sẵn sàng?
    const thr = this.scene === 'landscape' || this.scene === 'other' ? 72 : 76;
    const blocking = tip && (tip.prio >= 40 || ['g.shake', 'g.eyes', 'g.cut_head', 'g.pan_slow'].includes(tip.key));
    const poseOk = !this.pose || (this.poseRes && this.poseRes.score >= 78);
    const ready = res.score >= thr && !blocking && poseOk && shake < 0.35 && (!pg || pg.gate);
    if (ready) { if (!this.readySince) { this.readySince = now; if (settings.haptics) vibrate(25); } }
    else this.readySince = 0;
    this.ready = ready;
    this._ui(res, tip, ready);
    // tự chụp
    if (this.mode !== 'video' && settings.autoShot && ready && !this.busy && !this.countdown &&
        now - this.readySince > 700 && now - this.lastShot > 3500 && now - this.startedAt > 1800 && (this.pose || this.scene !== 'other')) {
      this._shutter(true);
    }
    // cười để chụp: bật trong Cài đặt, hoặc tự bật khi đang hẹn giờ / selfie nhóm
    const smileOn = settings.smileShot || settings.timer > 0 || (this.cam.facing === 'user' && A.faces && A.faces.length >= 2);
    if (this.mode !== 'video' && smileOn && !this.busy && !this.countdown && A.faces && A.faces.length) {
      const all = A.faces.every((f) => (f.smile || 0) > 0.5 && Math.max(...(f.blink || [0, 0])) < 0.5);
      if (all) { if (!this.smileSince) this.smileSince = now; else if (now - this.smileSince > 450 && now - this.lastShot > 3000) { this.smileSince = 0; this._capture(false); } }
      else this.smileSince = 0;
    }
    // giơ tay để hẹn giờ (cổ tay cao hơn đầu ~0.8 s)
    if (this.mode !== 'video' && !this.busy && !this.countdown && A.poses && A.poses.length) {
      const up = A.poses.some((p) => (p[15].v > 0.6 && p[15].y < p[0].y - 0.05) || (p[16].v > 0.6 && p[16].y < p[0].y - 0.05));
      if (up) { if (!this.handUpSince) this.handUpSince = now; else if (now - this.handUpSince > 800 && now - this.lastShot > 4000) { this.handUpSince = 0; this._timerShot(3); } }
      else this.handUpSince = 0;
    }
  }

  _ui(res, tip, ready) {
    const tipEl = $('#tip');
    let text = '';
    if (this.countdown) text = '';
    else if (ready) text = this.pose ? t('p.match') : t('g.great');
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
    const scp = $('#scene-pill');
    scp.hidden = false;
    scp.textContent = (this.mode === 'portrait' && this.portrait.label() ? this.portrait.label() : t('scene.' + this.scene)) + (this._nightOn() ? ' · ' + t('mode.night') : '');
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
    if (this.pose) {
      const flip = this.poseRes ? this.poseRes.flip : false;
      // mẫu vẽ trong hệ hiển thị (đã là hệ ảnh cuối); overlay sẽ lật gương lần nữa nếu mirror → bù trước
      s.ghost = {
        ok: this.poseRes && this.poseRes.score >= 78,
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
    const snapshot = { scene: this.scene, people: this.people, A: { ...this.A }, roll: sensors.available ? sensors.roll : null, pitch: sensors.pitch, crop: { ...this.crop }, aspect: this.aspect, aspectVal: this._aspectVal(), mirror: this.cam.mirror, pose: this.pose, deco: JSON.parse(JSON.stringify(this.deco)), bg: { mode: this.bg.mode, amount: this.bg.amount, backdrop: this.bg.backdrop }, liveTone: settings.liveTone, liveBeauty: settings.liveBeauty };
    if (this.mode === 'portrait') snapshot.portrait = { shot: this.portrait.shot || 'half', preset: this.portrait.preset, light: this.portrait.res && this.portrait.res.light ? this.portrait.res.light.pattern : null };
    try {
      let source = null, night = null;
      if (this._nightOn()) {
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
      if (!source && this.mode === 'portrait' && this.A.faces && this.A.faces.length >= 2 && this.vision.available) {
        // nhóm: chùm khung, chọn khung mọi người mở mắt / ghép mặt
        this._flash();
        const g = await this.portrait.captureGroup(this.vision, this.crop);
        if (g && g.canvas) { source = g.canvas; if (g.group) snapshot.portrait.group = g.group; }
      }
      if (!source) {
        this._flash();
        // khung video lúc bấm = chuẩn chiều ảnh (takePhoto Chrome Android có thể trả ảnh theo hướng cảm biến)
        const { w: vw0, h: vh0 } = this.cam.size;
        const k0 = 192 / Math.max(vw0, vh0, 1);
        const ref = makeCanvas(Math.max(2, Math.round(vw0 * k0)), Math.max(2, Math.round(vh0 * k0)));
        try { ctx2d(ref).drawImage(this.video, 0, 0, ref.width, ref.height); } catch (_) { /* */ }
        const blob = await this.cam.takePhoto();
        if (blob) {
          try { const o = await orientPhoto(blob, ref); source = o.source; if (o.turned) console.info('takePhoto xoay', o.turned, o.how, 'exif', o.exif); }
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
      this.app.openEditor({ source, from: 'camera', snapshot, night, auto });
    } catch (e) {
      console.warn(e);
      toast(String(e && e.message || e));
    } finally {
      this.busy = false;
      sh.classList.remove('busy');
    }
  }

  _flash() {
    const f = $('#flash');
    f.classList.add('on');
    setTimeout(() => f.classList.remove('on'), 60);
  }

  // ------------------------------------------------------------ video
  async _startRecording() {
    const { pickMime, Recorder, canvasStreamWithAudio } = await import('../video/recorder.js');
    const mime = pickMime();
    if (!mime) { toast(t('v.unsupported')); return; }
    const viaCanvas = this._needFx() || hasDeco(this.deco) || this.aspect !== 'full' || !!this.script;
    let stream;
    if (viaCanvas) { this.recordingCanvas = true; stream = canvasStreamWithAudio(this.fx, this.cam.audioTrack, 30); }
    else stream = this.cam.stream;
    const rec = new Recorder(stream, { mimeType: mime.mimeType, videoBitsPerSecond: viaCanvas ? 6e6 : 8e6 });
    this.recording = { rec, canvas: viaCanvas, mime, t0: performance.now() };
    rec.start();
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
    if (this.script) return blob; // kịch bản tự xử lý
    this.app.openVideo({ blob, mime: r.mime, from: 'camera', deco: newDeco() });
    return blob;
  }

  // ------------------------------------------------------------ kịch bản quay
  async _scriptSheet() {
    const { SCRIPTS } = await import('../video/scripts.js');
    openSheet(t('ui.script'), (body) => {
      const items = [{ id: '__free', label: t('ui.free') }, ...SCRIPTS.map((s) => ({ id: s.id, label: tr(s.name) + ' · ' + s.shots.length }))];
      const list = el('div', { class: 'panel-stack' });
      for (const it of items) {
        const b = el('button', { class: 'setting' }, el('span', { text: it.label }), (this.script ? this.script.id : '__free') === it.id ? '✓' : '');
        b.onclick = () => {
          closeSheet();
          if (it.id === '__free') { this.script = null; $('#script-hud').hidden = true; this._syncButtons(); return; }
          this._runScript(SCRIPTS.find((s) => s.id === it.id));
        };
        list.append(b);
      }
      body.append(list);
    });
  }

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
    this.script = null; this._syncButtons();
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

  // ------------------------------------------------------------ sheets
  _aspectSheet() {
    const sug = ASPECT_FOR[this.scene] || [];
    openSheet(t('ui.aspect'), (body) => {
      body.append(chipRow(ASPECTS.map((a) => ({ id: a, label: (a === 'full' ? t('ui.aspect_full') : a) + (sug[0] === a ? ' ★' : '') })), this.aspect, (a) => {
        this.aspect = a; settings.aspect = a; this._layout(); closeSheet();
      }));
      body.append(section(null,
        this._switch(t('ui.auto_shot'), settings.autoShot, (v) => { settings.autoShot = v; }),
        this._switch(t('ui.grid_show'), settings.showGuide, (v) => { settings.showGuide = v; }),
      ));
      body.append(section(t('ui.timer'), chipRow([0, 3, 10].map((n) => ({ id: n, label: n ? n + 's' : t('ui.timer_off') })), settings.timer || 0, (n) => { settings.timer = n; })));
    });
  }
  _switch(label, on, fn) {
    const sw = el('span', { class: 'switch', role: 'switch', 'aria-checked': on ? 'true' : 'false' });
    const b = el('button', { class: 'setting' }, el('span', { text: label }), sw);
    b.onclick = () => { const v = sw.getAttribute('aria-checked') !== 'true'; sw.setAttribute('aria-checked', String(v)); fn(v); };
    return b;
  }

  _beautySheet() {
    openSheet(t('ui.beauty'), (body) => {
      body.append(cardRow(beautyItems(), settings.liveBeauty, (id) => { settings.liveBeauty = id; this._applyLive(); this._syncButtons(); }));
      body.append(this._switch(t('ui.slim'), !!settings.slim, (v) => { settings.slim = v; this._applyLive(); }));
    });
  }
  _toneSheet() {
    openSheet(t('ui.tone'), (body) => {
      body.append(cardRow(toneItems(), settings.liveTone, (id) => { settings.liveTone = id; this._applyLive(); this._syncButtons(); }));
    });
  }
  _bgSheet() {
    this.vision.warm('seg');
    openSheet(t('ui.bg'), (body) => {
      const ids = bgItems().filter((x) => x.id !== 'transparent');
      const extra = el('div');
      const renderExtra = () => {
        extra.innerHTML = '';
        if (this.bg.mode === 'bokeh' || this.bg.mode === 'strong') {
          extra.append(slider(t('ui.blur_amount'), this.bg.amount, (v) => { this.bg.amount = v; settings.bgAmount = v; this._applyLive(); }));
        }
        if (this.bg.mode === 'replace') {
          extra.append(section(null, tileGrid(backdropItems(), this.bg.backdrop || null, (id) => { this.bg.backdrop = id; this.bg.image = null; this._applyLive(); })));
        }
      };
      body.append(cardRow(ids, this.bg.mode, (id) => {
        this.bg.mode = id; this.bg.image = null;
        if (id === 'replace' && !this.bg.backdrop) this.bg.backdrop = suggestBackdrop({ scene: this.scene, date: new Date() });
        this._applyLive(); this._syncButtons(); renderExtra();
      }), extra);
      renderExtra();
    });
  }
  _decoSheet() {
    openDecorSheet({
      deco: this.deco, live: true, scene: this.scene, people: this.people, hasFaces: !!(this.A.faces && this.A.faces.length),
      aspect: this.fx.width / this.fx.height, W: this.fx.width, H: this.fx.height,
      faces: (this.A.faces || []).map((f) => f.box), saliency: this.A.sal,
      onChange: () => this._syncButtons(),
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

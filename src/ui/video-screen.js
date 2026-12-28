// Màn xem/sửa video: xem trước = đúng như bản xuất (tông, làm đẹp, phông, trang trí, chống rung).
import { $, el, makeCanvas, ctx2d, freeCanvas, clamp, fmtTime, shareOrDownload, stamp, isIOS, isAbort } from '../util.js';
import { t } from '../i18n.js';
import { back, onScreen, cardRow, chipRow, slider, toast } from './shell.js';
import { toneItems, beautyItems, bgItems, backdropItems } from './pickers.js';
import { renderDecorated, StickerLayer, openDecorSheet, hasDeco, newDeco, cloneDeco } from './decor.js';
import { addItem, updateItem, isQuotaError } from '../store.js';
import { createLiveRenderer, liveSupported } from '../edit/index.js';
import { drawBackdrop } from '../deco/backgrounds.js';
import { suggestBackdrop } from '../deco/suggest.js';
import { analyzeVideo, correctionAt, STAB_ZOOM } from '../video/stabilize.js';
import { exportVideo, videoThumb, unlockAudio } from '../video/export.js';
import { pickMime } from '../video/recorder.js';
import { openVideo, seekTo, frameLoop } from '../video/media.js';

const FULL = { x: 0, y: 0, w: 1, h: 1 };
const PREVIEW_SIDE = isIOS ? 720 : 960;
const SHAKY = 0.35;

/** Vùng nguồn (chuẩn hoá) phủ tỉ lệ a, phóng zoom, dời theo bù rung — giống export.js. */
function cropFor(sw, sh, a, zoom, corr) {
  const sa = sw / sh;
  let w = 1, h = 1;
  if (a > sa) h = sa / a; else w = a / sa;
  w /= zoom; h /= zoom;
  return { x: clamp(0.5 - w / 2 - corr.dx, 0, 1 - w), y: clamp(0.5 - h / 2 - corr.dy, 0, 1 - h), w, h };
}

/** Mặt (chuẩn hoá theo nguồn) → chuẩn hoá theo vùng cắt nội dung. */
function faceToCrop(f, c) {
  const X = (x) => (x - c.x) / c.w, Y = (y) => (y - c.y) / c.h;
  return {
    ...f,
    box: { x: X(f.box.x), y: Y(f.box.y), w: f.box.w / c.w, h: f.box.h / c.h },
    landmarks: f.landmarks ? f.landmarks.map((p) => ({ x: X(p.x), y: Y(p.y), z: p.z })) : null,
  };
}

function resLabel(w, h) {
  const m = Math.min(w, h);
  if (m >= 2000) return '4K';
  for (const p of [1440, 1080, 720, 480]) if (m >= p * 0.94) return p + 'p';
  return m + 'p';
}

const extOf = (blob) => (/mp4|quicktime/.test((blob && blob.type) || '') ? 'mp4' : /webm/.test((blob && blob.type) || '') ? 'webm' : ((pickMime() || {}).ext || 'mp4'));

export class VideoScreen {
  constructor(app) {
    this.app = app;
    this.canvas = $('#vr-canvas');
    this.g = this.canvas.getContext('2d');
    this.box = $('#vr-box');
    this.view = this.box.parentElement;
    this.tab = 'tone';
    this.deco = newDeco();
    this.opts = { tone: 'natural', strength: 0.7, beauty: 'off', slim: false, bg: { mode: 'none', amount: 0.6, backdrop: null } };
    this.bgImages = new Map();
    this.clip = null; this.live = null; this.glc = null;
    this.playing = false; this.stopLoop = null;
    this.facesSrc = []; this.facesSeen = false; this.vBusy = false; this.n = 0;
    this.analysis = null; this.stab = false; this.trim = false;
    this.exporting = null; this.anCtl = null; this.seq = 0;
    this.layer = new StickerLayer($('#vr-layer'), () => this.deco, () => this._redraw());

    $('#vr-back').addEventListener('click', () => back());
    $('#vr-play').addEventListener('click', () => this._togglePlay());
    $('#vr-stab').addEventListener('click', () => { this.stab = !this.stab; this._chips(); this._redraw(); });
    $('#vr-trim').addEventListener('click', () => { this.trim = !this.trim; this._chips(); if (this.trim && this.clip) this._seekStart(); });
    $('#vr-export').addEventListener('click', () => this._export());
    $('#vr-share').addEventListener('click', () => this._share());
    $('#vr-busy').addEventListener('click', () => { if (this.exporting) this.exporting.abort(); });
    $('#vr-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('.ed-tab');
      if (!b) return;
      this.tab = b.dataset.tab;
      $('#vr-tabs').querySelectorAll('.ed-tab').forEach((x) => x.classList.toggle('is-on', x === b));
      this._panel();
      if (this.tab === 'deco') this._decoSheet();
    });
    onScreen('leave:video', () => this._teardown());
    const relayout = () => { if (this.clip) this._layout(); };
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(relayout).observe(this.view);
    else window.addEventListener('resize', relayout);
  }

  /** go('video') đã gọi trước. */
  async open({ blob, mime, from = 'file', deco = null, item = null } = {}) {
    this._teardown();
    const seq = ++this.seq;
    this.blob = blob; this.from = from; this.mime = mime || blob.type || '';
    this.item = item; this.outItem = null; this.outBlob = null; this.rawSaving = null;
    this.deco = deco ? cloneDeco(deco) : newDeco();
    this.opts = { tone: 'natural', strength: 0.7, beauty: 'off', slim: false, bg: { mode: 'none', amount: 0.6, backdrop: null } };
    this.analysis = null; this.stab = false; this.trim = false;
    this.facesSrc = []; this.facesSeen = false;
    this.tab = 'tone';
    $('#vr-tabs').querySelectorAll('.ed-tab').forEach((x) => x.classList.toggle('is-on', x.dataset.tab === 'tone'));
    $('#vr-info').textContent = '';
    this._chips(); this._setPlay(false);
    this._busy(t('ui.processing'));
    let clip;
    try { clip = await openVideo(blob); } catch (e) {
      if (seq !== this.seq) return;
      this._busy(null); toast(String((e && e.message) || e)); return;
    }
    if (seq !== this.seq) { clip.close(); return; }
    this.clip = clip;
    const v = clip.video;
    this.dur = clip.duration;
    $('#vr-info').textContent = `${fmtTime(this.dur)} · ${resLabel(v.videoWidth, v.videoHeight)}`;
    const s = Math.min(1, PREVIEW_SIDE / Math.max(v.videoWidth, v.videoHeight));
    this.W = Math.max(2, Math.round(v.videoWidth * s)); this.H = Math.max(2, Math.round(v.videoHeight * s));
    this.canvas.width = this.W; this.canvas.height = this.H;
    this._initLive();
    this._layout();
    this._panel();
    await this._detectNow(true);
    if (seq !== this.seq) return;
    this._redraw();
    this._busy(null);

    // quay từ camera: lưu bản thô ngay để không mất gì
    if (from === 'camera' && !item) this.rawSaving = this._saveRaw();
    this._analyze(seq);
  }

  // ---------- vòng đời ----------
  _teardown() {
    this.seq++;
    if (this.exporting) { this.exporting.abort(); this.exporting = null; }
    if (this.anCtl) { this.anCtl.abort(); this.anCtl = null; }
    this._stopPlay();
    if (this.clip) { this.clip.close(); this.clip = null; }
    if (this.live) { try { this.live.dispose(); } catch (_) { /* */ } this.live = null; }
    if (this.glc) { freeCanvas(this.glc); this.glc = null; }
    for (const c of this.bgImages.values()) freeCanvas(c);
    this.bgImages.clear();
    this.outBlob = null;
    this._busy(null);
  }

  _initLive() {
    if (this.live || !liveSupported()) return;
    this.glc = makeCanvas(2, 2);
    this.live = createLiveRenderer(this.glc);
    if (!this.live) { freeCanvas(this.glc); this.glc = null; return; }
    this.live.setQuality('auto');
    this._applyLive();
  }

  _layout() {
    const cs = getComputedStyle(this.view);
    const aw = this.view.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const ah = this.view.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    if (!(aw > 0 && ah > 0) || !this.W) return;
    const k = Math.min(aw / this.W, ah / this.H);
    this.box.style.width = Math.floor(this.W * k) + 'px';
    this.box.style.height = Math.floor(this.H * k) + 'px';
    this.layer.resize();
  }

  _busy(text) {
    const b = $('#vr-busy');
    b.hidden = text == null;
    if (text != null) $('#vr-busy-text').textContent = text;
  }

  _chips() {
    for (const [id, on] of [['#vr-stab', this.stab], ['#vr-trim', this.trim]]) {
      const b = $(id); b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  // ---------- phân tích nền ----------
  async _analyze(seq) {
    const ctl = new AbortController();
    this.anCtl = ctl;
    try {
      const a = await analyzeVideo(this.blob, { signal: ctl.signal });
      if (seq !== this.seq) return;
      this.analysis = a;
      if (a.shakeScore >= SHAKY) this.stab = true;
      if (a.trim && (a.trim.start > 0.15 || a.trim.end < a.duration - 0.15)) this.trim = true;
      this._chips();
      this._redraw();
    } catch (e) {
      if (!isAbort(e)) console.warn('[video] analyze', e);
    } finally { if (this.anCtl === ctl) this.anCtl = null; }
  }

  _range() {
    const d = this.dur || 0;
    if (this.trim && this.analysis && this.analysis.trim) return { start: this.analysis.trim.start, end: Math.min(d, this.analysis.trim.end) };
    return { start: 0, end: d };
  }

  // ---------- lưu ----------
  async _thumb(blob) { try { return await videoThumb(blob); } catch (_) { return null; } }

  async _saveRaw() {
    const v = this.clip && this.clip.video;
    if (!v) return;
    const blob = this.blob;
    const rec = { type: 'video', blob, thumb: null, width: v.videoWidth, height: v.videoHeight, duration: this.dur, mime: blob.type || this.mime, ext: extOf(blob), meta: { from: this.from } };
    this.item = rec; // chặn lưu trùng
    try {
      rec.thumb = await this._thumb(blob);
      const saved = await addItem(rec);
      if (this.item === rec) this.item = saved;
      if (rec.thumb && this.app.refreshThumb) this.app.refreshThumb(rec.thumb);
    } catch (e) {
      if (this.item === rec) this.item = null;
      toast(isQuotaError(e) ? t('ui.storage_full') : String((e && e.message) || e));
    }
  }

  async _saveExport(out) {
    if (this.rawSaving) { await this.rawSaving; this.rawSaving = null; }
    let w = 0, h = 0, d = 0;
    try { const c = await openVideo(out); w = c.video.videoWidth; h = c.video.videoHeight; d = c.duration; c.close(); } catch (_) { /* */ }
    const thumb = await this._thumb(out);
    const fields = { type: 'video', blob: out, thumb, width: w, height: h, duration: d || this.dur, mime: out.type, ext: extOf(out) };
    const meta = { from: this.from, edited: true, opts: { ...this.opts, bg: { ...this.opts.bg } }, stab: this.stab, trim: this.trim };
    let rec;
    if (this.outItem) rec = await updateItem({ ...this.outItem, ...fields, meta });
    else if (this.from === 'camera' && this.item && this.item.id) rec = await updateItem({ ...this.item, ...fields, meta: { ...(this.item.meta || {}), ...meta } });
    else rec = await addItem({ ...fields, meta });
    this.outItem = rec;
    if (this.from === 'camera') this.item = rec;
    if (thumb && this.app.refreshThumb) this.app.refreshThumb(thumb);
  }

  // ---------- tuỳ chọn ----------
  _bgImage(id) {
    if (this.bgImages.has(id)) return this.bgImages.get(id);
    const side = isIOS ? 720 : 1280, a = this.W / this.H;
    const c = a >= 1 ? makeCanvas(side, Math.round(side / a)) : makeCanvas(Math.round(side * a), side);
    try { drawBackdrop(ctx2d(c), id, c.width, c.height); } catch (_) { /* */ }
    this.bgImages.set(id, c);
    return c;
  }

  _bgOpt() {
    const b = this.opts.bg;
    if (b.mode === 'none') return { mode: 'none' };
    const o = { mode: b.mode, amount: b.amount };
    if (b.mode === 'replace') o.image = this._bgImage(b.backdrop || (b.backdrop = suggestBackdrop({ date: new Date() })));
    return o;
  }

  _applyLive() {
    if (!this.live) return;
    const o = this.opts;
    this.live.setOptions({ tone: o.tone, strength: o.strength, beauty: o.beauty, slim: o.slim });
    this.live.setBackground(this._bgOpt());
  }

  _changed() {
    this._applyLive();
    if (this._wantSeg() && this.app.vision) this.app.vision.warm('seg');
    if (!this.playing) this._detectNow(true).then(() => this._redraw());
  }

  _wantFace() { const o = this.opts; return (o.beauty && o.beauty !== 'off') || o.slim || !!this.deco.ar; }
  _wantSeg() { return !!this.live && this.opts.bg.mode !== 'none'; }

  _panel() {
    const p = $('#vr-panel');
    p.innerHTML = '';
    const o = this.opts;
    if (this.tab === 'tone') {
      p.append(
        cardRow(toneItems(), o.tone, (id) => { o.tone = id; this._changed(); }),
        slider(t('ui.strength'), o.strength, (v) => { o.strength = v; this._applyLive(); if (!this.playing) this._redraw(); }),
      );
    } else if (this.tab === 'beauty') {
      const slim = chipRow([{ id: 'slim', label: t('ui.slim') }], o.slim ? 'slim' : null, () => {
        o.slim = !o.slim;
        const c = slim.querySelector('.chip'); c.classList.toggle('is-on', o.slim); c.setAttribute('aria-checked', o.slim ? 'true' : 'false');
        this._changed();
      });
      p.append(cardRow(beautyItems(), o.beauty, (id) => { o.beauty = id; this._changed(); }), slim);
    } else if (this.tab === 'bg') {
      const extra = el('div');
      const renderExtra = () => {
        extra.innerHTML = '';
        if (o.bg.mode === 'bokeh' || o.bg.mode === 'strong') {
          extra.append(slider(t('ui.blur_amount'), o.bg.amount, (v) => { o.bg.amount = v; this._applyLive(); if (!this.playing) this._redraw(); }));
        } else if (o.bg.mode === 'replace') {
          extra.append(cardRow(backdropItems(), o.bg.backdrop, (id) => { o.bg.backdrop = id; this._changed(); }, { size: 112 }));
        }
      };
      const items = bgItems().filter((x) => x.id !== 'transparent');
      p.append(cardRow(items, o.bg.mode, (id) => {
        o.bg.mode = id;
        if (id === 'replace' && !o.bg.backdrop) o.bg.backdrop = suggestBackdrop({ date: new Date() });
        renderExtra(); this._changed();
      }), extra);
      renderExtra();
    } else if (this.tab === 'deco') {
      const b = el('button', { class: 'btn sm' }, t('ui.deco'));
      b.addEventListener('click', () => this._decoSheet());
      p.append(el('div', { class: 'chips-row' }, b));
    }
  }

  _decoSheet() {
    const faces = this.facesSrc || [];
    openDecorSheet({
      deco: this.deco, live: false, scene: 'other', people: faces.length, hasFaces: this.facesSeen,
      aspect: this.W / this.H, W: this.W, H: this.H, faces: faces.map((f) => f.box), saliency: null,
      onChange: () => { this.layer.draw(); this._changed(); },
    });
  }

  // ---------- nhận diện cho xem trước ----------
  async _detectNow(still) {
    const vis = this.app.vision, v = this.clip && this.clip.video;
    if (!vis || !vis.available || !v) return;
    const want = { face: true, seg: this._wantSeg() };
    try {
      const r = await vis.detect(v, FULL, want, { maxSide: 384, still });
      this._takeVision(r);
    } catch (_) { /* */ }
  }

  _takeVision(r) {
    if (!r) return;
    this.facesSrc = r.faces || [];
    if (this.facesSrc.length) this.facesSeen = true;
    if (this.live) {
      this.live.setFaces(this.facesSrc, performance.now());
      if (r.seg) this.live.setSeg(r.seg);
    }
  }

  _detectAsync() {
    const vis = this.app.vision, v = this.clip && this.clip.video;
    if (!vis || !vis.available || vis.busy || this.vBusy || !v) return;
    const wf = this._wantFace(), ws = this._wantSeg();
    if (!wf && !ws) return;
    this.vBusy = true;
    const seq = this.seq;
    vis.detect(v, FULL, { face: true, seg: ws }, { maxSide: 384 })
      .then((r) => { if (seq === this.seq) this._takeVision(r); })
      .catch(() => {})
      .finally(() => { this.vBusy = false; });
  }

  // ---------- vẽ ----------
  _draw(tSec) {
    const v = this.clip && this.clip.video;
    if (!v || v.readyState < 2) return;
    const { W, H, g } = this;
    const sw = v.videoWidth, sh = v.videoHeight;
    const an = this.stab ? this.analysis : null;
    const zoom = an ? STAB_ZOOM : 1;
    const corr = an ? correctionAt(an, tSec) : { dx: 0, dy: 0 };
    const faces = [];
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    renderDecorated(g, W, H, (gg, r) => {
      const rw = Math.max(2, Math.round(r.w)), rh = Math.max(2, Math.round(r.h));
      const crop = cropFor(sw, sh, rw / rh, zoom, corr);
      if (this.deco.ar) for (const f of this.facesSrc) faces.push(faceToCrop(f, crop));
      if (this.live && this.live.draw(v, { crop, outW: rw, outH: rh }) !== false) {
        gg.drawImage(this.glc, 0, 0, rw, rh, r.x, r.y, r.w, r.h);
        return;
      }
      gg.drawImage(v, crop.x * sw, crop.y * sh, crop.w * sw, crop.h * sh, r.x, r.y, r.w, r.h);
    }, this.deco, { faces, t: tSec });
  }

  /** Vẽ khung đang dừng (vài lần để bộ làm mượt của renderer kịp hội tụ). */
  _redraw() {
    if (!this.clip || this.playing) return;
    const v = this.clip.video;
    if (this.live && this.facesSrc.length) this.live.setFaces(this.facesSrc, performance.now());
    for (let i = 0; i < (this.live ? 3 : 1); i++) this._draw(v.currentTime);
  }

  // ---------- phát ----------
  _setPlay(on) {
    const b = $('#vr-play');
    b.textContent = on ? '❚❚' : '▶';
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.classList.toggle('is-on', on);
  }

  async _seekStart() {
    const v = this.clip && this.clip.video;
    if (!v) return;
    try { await seekTo(v, this._range().start); } catch (_) { /* */ }
    this._redraw();
  }

  async _togglePlay() {
    if (!this.clip || this.exporting) return;
    if (this.playing) { this._stopPlay(); this._redraw(); return; }
    const v = this.clip.video;
    const { start, end } = this._range();
    if (v.currentTime < start || v.currentTime >= end - 0.05) { try { await seekTo(v, start); } catch (_) { /* */ } }
    v.muted = true; v.loop = false;
    this.playing = true; this._setPlay(true);
    this.n = 0;
    this.stopLoop = frameLoop(v, (tm) => {
      if (!this.playing) return;
      const r = this._range();
      if (tm >= r.end - 0.03 || tm < r.start - 0.2) { v.currentTime = r.start; return; }
      if (this.n++ % 3 === 0) this._detectAsync();
      this._draw(tm);
    });
    v.onended = () => { if (this.playing) { v.currentTime = this._range().start; v.play().catch(() => {}); } };
    try { await v.play(); } catch (_) { this._stopPlay(); }
  }

  _stopPlay() {
    if (this.stopLoop) { this.stopLoop(); this.stopLoop = null; }
    const v = this.clip && this.clip.video;
    if (v) { v.onended = null; try { v.pause(); } catch (_) { /* */ } }
    this.playing = false; this._setPlay(false);
  }

  // ---------- xuất / chia sẻ ----------
  _export() {
    unlockAudio(); // phải chạy đồng bộ trong cú chạm (iOS)
    if (this.exporting || !this.clip) return;
    if (!pickMime()) { toast(t('v.unsupported')); return; }
    this._runExport();
  }

  async _runExport() {
    const seq = this.seq;
    const ctl = new AbortController();
    this.exporting = ctl;
    this._stopPlay();
    if (this.anCtl) { this.anCtl.abort(); this.anCtl = null; } // export tự phân tích nếu cần
    // nhường GPU/bộ nhớ cho bản xuất
    if (this.live) { try { this.live.dispose(); } catch (_) { /* */ } this.live = null; freeCanvas(this.glc); this.glc = null; }
    if (this.dur > 20) toast(t('ui.video_long'), 3500);
    const label = (p) => `${t('ui.exporting', { p })} · ${t('ui.cancel')}`;
    this._busy(label(0));
    const deco = cloneDeco(this.deco);
    const decorate = hasDeco(deco)
      ? (ctx, W, H, drawContent, info) => {
        const faces = [];
        renderDecorated(ctx, W, H, (g, r) => {
          drawContent(g, r);
          if (deco.ar && info.faces) {
            for (const f of info.faces) {
              const P = (p) => { const q = info.map(p.x, p.y); return { x: (q[0] - r.x) / r.w, y: (q[1] - r.y) / r.h, z: p.z }; };
              const a = P({ x: f.box.x, y: f.box.y }), b = P({ x: f.box.x + f.box.w, y: f.box.y + f.box.h });
              faces.push({ ...f, box: { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }, landmarks: f.landmarks ? f.landmarks.map(P) : null });
            }
          }
        }, deco, { faces, t: info.t });
      }
      : null;
    const o = this.opts;
    const vis = this.app.vision && this.app.vision.available ? this.app.vision : null;
    try {
      const out = await exportVideo(this.blob, {
        analysis: this.analysis, stabilize: this.stab, trim: this.trim,
        tone: o.tone, strength: o.strength, beauty: o.beauty, slim: o.slim, bg: this._bgOpt(),
        vision: vis, faces: !!deco.ar, aspect: null, decorate,
        signal: ctl.signal,
        onProgress: (p) => { if (this.exporting === ctl) $('#vr-busy-text').textContent = label(Math.round(p * 100)); },
      });
      if (seq !== this.seq) return;
      this.outBlob = out;
      $('#vr-busy-text').textContent = t('ui.processing');
      try { await this._saveExport(out); toast(t('v.saved')); } catch (e) {
        toast(isQuotaError(e) ? t('ui.storage_full') : String((e && e.message) || e));
      }
    } catch (e) {
      if (seq === this.seq && !isAbort(e)) toast(String((e && e.message) || e));
    } finally {
      if (this.exporting === ctl) this.exporting = null;
      if (seq === this.seq) {
        this._busy(null);
        this._initLive();
        if (this.clip) {
          await this._detectNow(true);
          if (seq === this.seq) this._redraw();
          if (seq === this.seq && !this.analysis && !this.anCtl) this._analyze(seq);
        }
      }
    }
  }

  async _share() {
    const blob = this.outBlob || this.blob;
    if (!blob || this.exporting) return;
    try { await shareOrDownload(blob, `khungvang_${stamp()}.${extOf(blob)}`, 'Khung Vàng'); } catch (_) { /* */ }
  }
}

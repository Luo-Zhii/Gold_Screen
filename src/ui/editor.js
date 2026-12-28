// Màn sửa ảnh: tự sửa nghiêng → tự cắt khung → tự chỉnh (tông, da, ánh sáng) → trang trí → lưu/chia sẻ.
import { $, $$, el, makeCanvas, ctx2d, drawToCanvas, rotatedInnerScale, srcSize, toBlob, freeCanvas, fitSide, shareOrDownload, stamp, isAbort, blobToBitmap, centerCrop } from '../util.js';
import { t } from '../i18n.js';
import { settings, addItem as dbAdd, updateItem, addUserSticker, isQuotaError } from '../store.js';
import { grab, exposure, saliency, lines, skyness, edgeClutter, colorStats } from '../analysis/frame.js';
import { classify, ASPECT_VAL } from '../analysis/scene.js';
import { features, evaluate, explain, autoCrop } from '../analysis/composition.js';
import { shotCrop } from '../portrait/shots.js';
import { prepareEdit } from '../edit/index.js';
import { drawBackdrop } from '../deco/backgrounds.js';
import { paletteFromImage } from '../deco/palette.js';
import { suggestBackdrop } from '../deco/suggest.js';
import { go, back, cardRow, chipRow, tileGrid, section, slider, toast, busy } from './shell.js';
import { toneItems, beautyItems, bgItems, backdropItems, portraitPresetItems } from './pickers.js';
import { newDeco, hasDeco, renderDecorated, contentRect, StickerLayer, openDecorSheet, registerUserSticker } from './decor.js';
import { watermarkOn, drawWatermark } from './watermark.js';

const PREVIEW_SIDE = () => Math.min(1800, Math.round(Math.max(window.innerWidth, window.innerHeight) * Math.min(2, window.devicePixelRatio || 1)));

export class Editor {
  constructor(app) {
    this.app = app;
    this.vision = app.vision;
    this.view = $('#ed-canvas');
    this.layerC = $('#ed-layer');
    this.tab = 'tone';
    this.faces = [];
    this.deco = newDeco();
    this.layer = new StickerLayer(this.layerC, () => this.deco, () => this._compose());
    this._bind();
  }

  _bind() {
    $('#ed-back').addEventListener('click', () => back());
    $('#ed-save').addEventListener('click', () => this.save(true));
    $('#ed-share').addEventListener('click', () => this.share());
    $('#ed-crop-auto').addEventListener('click', () => this._setCrop(true));
    $('#ed-crop-orig').addEventListener('click', () => this._setCrop(false));
    $$('#ed-tabs .ed-tab').forEach((b) => b.addEventListener('click', () => { this.tab = b.dataset.tab; this._panel(); }));
    // giữ để xem gốc (khi không chạm sticker / không đang tô viền)
    const box = $('#ed-box');
    const down = () => {
      if (this.brush || this.layer.sel >= 0 || !this.C) return;
      this._holdT = setTimeout(() => { this.showOrig = true; this._compose(); }, 140);
    };
    const up = () => { clearTimeout(this._holdT); if (this.showOrig) { this.showOrig = false; this._compose(); } };
    box.addEventListener('pointerdown', down);
    box.addEventListener('pointerup', up);
    box.addEventListener('pointercancel', up);
    box.addEventListener('pointerleave', up);
    box.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('resize', () => { if (this.preview) { this._fit(); this._compose(); } });
    // tô sửa viền (bắt trước StickerLayer)
    this.layerC.addEventListener('pointerdown', (e) => this._brushDown(e), true);
    this.layerC.addEventListener('pointermove', (e) => this._brushMove(e), true);
    this.layerC.addEventListener('pointerup', (e) => this._brushUp(e), true);
  }

  /**
   * opts: {source (canvas|bitmap|img), from:'camera'|'file'|'gallery', snapshot?, night?, item?, recipe?}
   * Chỉnh sửa KHÔNG phá huỷ: mục thư viện lưu `orig` (ảnh gốc sau lật gương, trước mọi chỉnh) + `recipe`
   * (góc nghiêng, khung cắt, tông/preset/làm đẹp/nền, trang trí). Mở lại = dựng lại từ gốc theo công thức.
   */
  async open(opts) {
    this._dispose();
    this.opts = opts;
    this.item = opts.item || null;
    this.recipe = opts.recipe || null;
    const snap = { ...(opts.snapshot || {}), ...(this.recipe ? this.recipe.snap || {} : {}) };
    if (this.recipe) { snap.mirror = false; snap.aspect = null; snap.aspectVal = 0; snap.roll = null; } // gốc đã lật + đã cắt khung
    opts.snapshot = snap;
    if (this.recipe && this.recipe.night && !opts.night) opts.night = this.recipe.night;
    this.deco = snap.deco ? snap.deco : newDeco();
    this.layer.sel = -1;
    this.o = {
      tone: snap.liveTone && snap.liveTone !== 'natural' ? snap.liveTone : settings.tone,
      strength: settings.strength,
      beauty: snap.liveBeauty || settings.beauty,
      bg: { mode: (snap.bg && snap.bg.mode) || 'none', amount: (snap.bg && snap.bg.amount) || settings.bgAmount, backdrop: snap.bg && snap.bg.backdrop },
      portrait: snap.portrait ? (snap.portrait.preset || 'natural') : null,
    };
    this.portraitSnap = snap.portrait || null;
    if (this.recipe && this.recipe.o) this.o = { ...this.o, ...this.recipe.o, bg: { ...this.o.bg, ...(this.recipe.o.bg || {}) } };
    if (this.recipe && this.recipe.deco) this.deco = this.recipe.deco;
    this.tab = this.o.portrait ? 'portrait' : 'tone';
    $('#ed-comment').textContent = '';
    $('#ed-score').hidden = true;
    $('#ed-panel').innerHTML = '';
    busy('#ed-busy', true);
    try {
      await this._prepare(opts);
      await this._buildSession();
      await this._render();
      this._panel();
      if (opts.from === 'camera') this._savePromise = this.save(false); // ảnh vừa chụp: tự lưu bản đã chỉnh
    } catch (e) {
      if (!isAbort(e)) { console.warn(e); toast(String(e && e.message || e)); }
    } finally {
      busy('#ed-busy', false);
    }
  }

  // ---------- 1) hình học: lật gương, sửa nghiêng, phân tích, tự cắt ----------
  async _prepare(opts) {
    const snap = opts.snapshot || {};
    const src = opts.source;
    const { w: sw, h: sh } = srcSize(src);
    // khung đã chọn ở camera → bắt đầu từ đúng vùng đã ngắm
    const av = snap.aspectVal || (snap.aspect && ASPECT_VAL[snap.aspect]) || 0;
    const rect = av && Math.abs(av - sw / sh) > 0.01 ? centerCrop(sw, sh, av) : null;
    let base = drawToCanvas(src, rect);
    if (src.close) { try { src.close(); } catch (_) { /* */ } }
    if (snap.mirror) {
      const m = makeCanvas(base.width, base.height), g = ctx2d(m);
      g.translate(m.width, 0); g.scale(-1, 1); g.drawImage(base, 0, 0);
      freeCanvas(base); base = m;
    }
    this.base = base;
    const A = await this._analyze(base, true);
    // góc sửa nghiêng: ưu tiên cảm biến lúc chụp, sau đó đường chân trời / đường đứng trong ảnh
    let deg = 0;
    // Dấu: sensors.roll > 0 = máy xoay theo chiều kim đồng hồ ⇒ cảnh trong ảnh lệch NGƯỢC chiều kim ⇒ xoay ảnh
    // +roll (canvas rotate dương = theo chiều kim đồng hồ). Ảnh selfie đã lật gương ⇒ chiều lệch đảo ⇒ −roll.
    // horizon.tilt > 0 = chân trời dốc xuống bên phải (cảnh bị xoay theo chiều kim) ⇒ xoay −tilt.
    if (snap.roll != null && Math.abs(snap.pitch || 0) < 55) {
      if (Math.abs(snap.roll) > 0.7 && Math.abs(snap.roll) <= 8) deg = snap.mirror ? -snap.roll : snap.roll;
    } else if (A.lines && A.lines.horizon && A.lines.horizon.strength > 0.8) {
      const a = A.lines.horizon.tilt;
      if (Math.abs(a) > 0.7 && Math.abs(a) <= 8) deg = -a;
    } else if (A.lines && A.lines.tiltVert != null && A.lines.verticals.length >= 3) {
      // tiltVert cùng dấu với horizon.tilt (frame.js: > 0 = nội dung bị xoay theo chiều kim đồng hồ),
      // nên cũng xoay ngược lại: deg = −a (composition.js dùng tilt = −tiltVert, khớp).
      const a = A.lines.tiltVert;
      if (Math.abs(a) > 0.7 && Math.abs(a) <= 6) deg = -a;
    }
    this.deg = this.recipe && Number.isFinite(this.recipe.deg) ? this.recipe.deg : Math.round(deg * 10) / 10;
    if (this.deg) {
      const k = rotatedInnerScale(base.width, base.height, this.deg);
      this.S = drawToCanvas(base, { x: (1 - k) / 2, y: (1 - k) / 2, w: k, h: k }, 0, undefined, this.deg);
      this.A = await this._analyze(this.S, true);
    } else {
      this.S = base;
      this.A = A;
    }
    const cls = classify(this.A);
    this.scene = snap.scene && snap.scene !== 'other' ? snap.scene : cls.scene;
    if (opts.night && !['portrait', 'group', 'selfie'].includes(this.scene)) this.scene = 'night';
    this.people = cls.people;
    this.F = features(this.A);
    const aspects = snap.aspect && snap.aspect !== 'full' ? [snap.aspect] : null;
    this.crop = autoCrop(this.F, this.scene, this.S.width / this.S.height, aspects ? { aspects } : {});
    // chân dung: cắt theo luật của kiểu khung (mắt 1/3, khoảng trên đầu, không cắt ở khớp)
    if (snap.portrait && this.A.faces[0]) {
      try {
        const pc = shotCrop(this.A.faces[0], this.A.poses[0] || null, snap.portrait.shot || 'half', this.S.width / this.S.height);
        if (pc && pc.w > 0 && pc.h > 0) {
          const rect = { x: pc.x, y: pc.y, w: pc.w, h: pc.h };
          this.crop = { ...this.crop, rect, changed: rect.w * rect.h < 0.97, aspect: null };
        }
      } catch (e) { console.warn(e); }
    }
    this.useCrop = this.crop.changed;
    if (this.recipe && this.recipe.crop) {
      this.crop = { ...this.crop, rect: this.recipe.crop.rect || this.crop.rect, changed: true };
      this.useCrop = !!this.recipe.crop.use;
    }
    $('#ed-crop-row').hidden = !this.crop.changed;
    this._syncCropChips();
  }

  async _analyze(canvas, withObjects) {
    const fr = grab(canvas, null, 128);
    const A = { facing: 'environment', sensors: { available: false } };
    A.exp = exposure(fr);
    A.sal = saliency(fr);
    A.lines = lines(fr);
    A.sky = skyness(fr); A.clutter = edgeClutter(fr); A.color = colorStats(fr);
    A.faces = []; A.poses = []; A.objects = [];
    await this.vision.ready;
    if (this.vision.available) {
      try {
        const r = await this.vision.detect(canvas, null, { face: true, pose: true, object: withObjects }, { still: true, maxSide: 640 });
        if (r) { A.faces = r.faces || []; A.poses = r.poses || []; A.objects = r.objects || []; }
      } catch (_) { /* */ }
    }
    if (A.faces[0]) A.exp = exposure(fr, A.faces[0].box);
    return A;
  }

  _syncCropChips() {
    $('#ed-crop-auto').classList.toggle('is-on', !!this.useCrop);
    $('#ed-crop-orig').classList.toggle('is-on', !this.useCrop);
  }

  async _setCrop(on) {
    if (on === this.useCrop || !this.S) return;
    this.useCrop = on;
    this._syncCropChips();
    busy('#ed-busy', true);
    try { await this._buildSession(); await this._render(); this._panel(); } catch (e) { if (!isAbort(e)) console.warn(e); }
    busy('#ed-busy', false);
  }

  // ---------- 2) phiên chỉnh ảnh trên vùng đã cắt ----------
  async _buildSession() {
    if (this.session) { this.session.dispose(); this.session = null; }
    if (this.C && this.C !== this.S) freeCanvas(this.C);
    const r = this.useCrop ? this.crop.rect : null;
    this.C = r ? drawToCanvas(this.S, r) : this.S;
    let faces = [], seg = null;
    if (this.vision.available) {
      try {
        const res = await this.vision.detect(this.C, null, { face: true, seg: true }, { still: true, maxSide: 768 });
        if (res) { faces = res.faces || []; seg = res.seg || null; }
      } catch (_) { /* */ }
    }
    this.faces = faces;
    this.session = await prepareEdit(this.C, {
      scene: this.scene,
      portrait: !!this.o.portrait,
      faces: faces.map((f) => ({ box: f.box, landmarks: f.landmarks, blink: f.blink })),
      seg,
      night: this.opts.night || undefined,
    });
    this.palette = null;
    $('#ed-tab-portrait').hidden = !(faces.length || this.session.hasPerson);
    if (this.tab === 'portrait' && $('#ed-tab-portrait').hidden) { this.tab = 'tone'; this.o.portrait = null; }
    const ev = evaluate(this.F, this.scene, { rect: r || { x: 0, y: 0, w: 1, h: 1 } });
    this.eval = ev;
    const sc = $('#ed-score');
    sc.hidden = false;
    sc.textContent = String(ev.score);
    sc.classList.toggle('good', ev.score >= 76);
  }

  _bgOpts() {
    const b = { mode: this.o.bg.mode, amount: this.o.bg.amount };
    if (b.mode === 'replace') {
      if (!this.bgImage) {
        const s = fitSide(this.C.width, this.C.height, 2048);
        const c = makeCanvas(s.w, s.h);
        drawBackdrop(ctx2d(c), this.o.bg.backdrop || suggestBackdrop({ scene: this.scene, date: new Date() }), s.w, s.h);
        this.bgImage = c;
      }
      b.image = this.bgImage;
    }
    return b;
  }
  _renderOpts() { return { tone: this.o.tone, strength: this.o.strength, beauty: this.o.beauty, bg: this._bgOpts(), portrait: this.o.portrait ? { preset: this.o.portrait } : undefined }; }

  async _render() {
    const out = await this.session.render(this._renderOpts(), { maxSide: PREVIEW_SIDE() });
    this.preview = out;
    if (!this.palette) { try { this.palette = paletteFromImage(out); } catch (_) { /* */ } }
    if (!this.deco.palette && this.palette) this.deco.palette = this.palette;
    this._fit();
    this._compose();
    this._comment();
  }

  async _rerender() {
    try { await this._render(); } catch (e) { if (!isAbort(e)) console.warn(e); }
  }

  _comment() {
    const notes = this.session.notesFor(this._renderOpts());
    const parts = notes.map((k) => (k === 'blemish' ? t('n.blemish', { n: this.session.blemishCount }) : t('n.' + k)));
    if (this.useCrop && this.crop.changed) parts.unshift(t('n.crop'));
    if (this.deg) parts.unshift(t('n.level', { d: Math.abs(this.deg) }));
    if (this.opts.night && this.opts.night.frames > 1) parts.unshift(t('n.merged', { n: this.opts.night.frames }));
    let s = explain(this.eval, t);
    const ps = this.portraitSnap;
    if (ps && ps.light) s += ' ' + t('pl.' + ps.light) + '.';
    if (ps && ps.group && ps.group.replaced) s += ' ' + t('ui.group_fixed', { n: ps.group.replaced, p: Math.round((ps.group.confidence || 0) * 100) });
    if (parts.length) s += ' ' + t('n.prefix') + parts.slice(0, 5).join(', ') + '.';
    $('#ed-comment').textContent = s;
  }

  /** Khung xem vừa vùng trống, giữ tỉ lệ ảnh. */
  _fit() {
    const wrap = $('#ed-box').parentElement.getBoundingClientRect();
    const W = this.preview.width, H = this.preview.height;
    const s = Math.min((wrap.width - 16) / W, (wrap.height - 16) / H);
    const box = $('#ed-box');
    box.style.width = Math.max(10, Math.floor(W * s)) + 'px';
    box.style.height = Math.max(10, Math.floor(H * s)) + 'px';
    if (this.view.width !== W || this.view.height !== H) { this.view.width = W; this.view.height = H; }
    this.layer.resize();
  }

  _compose() {
    if (!this.preview) return;
    const g = ctx2d(this.view);
    const W = this.view.width, H = this.view.height;
    g.clearRect(0, 0, W, H);
    const src = this.showOrig ? this.C : this.preview;
    renderDecorated(g, W, H, (gg, r) => drawCover(gg, src, r), this.showOrig ? null : this.deco, { faces: this._decoFaces(), t: 0 });
    if (this.brush) this._drawMaskOverlay();
  }
  _decoFaces() { return this.deco && this.deco.ar ? this.faces.map((f) => ({ box: f.box, landmarks: f.landmarks })) : null; }

  // ---------- bảng điều khiển ----------
  _panel() {
    const p = $('#ed-panel');
    p.innerHTML = '';
    $$('#ed-tabs .ed-tab').forEach((b) => b.classList.toggle('is-on', b.dataset.tab === this.tab));
    this.brush = null;
    this.layer.enabled = true;
    if (!this.session) return;
    if (this.tab === 'tone') {
      const items = toneItems();
      p.append(cardRow(items, this.o.portrait ? null : this.o.tone, (id) => { this.o.tone = id; settings.tone = id; this.o.portrait = null; this._rerender(); }));
      p.append(slider(t('ui.strength'), this.o.strength, (v, final) => { this.o.strength = v; settings.strength = v; if (final) this._rerender(); }));
      const reset = el('button', { class: 'chip' }, t('ui.original'));
      reset.onclick = () => this.resetToOriginal();
      p.append(el('div', { class: 'chips-row' }, reset));
      this._tonePreviews(p, items);
    } else if (this.tab === 'portrait') {
      const items = [{ id: 'off', label: t('ui.none'), draw: (cv) => { const g = ctx2d(cv); g.fillStyle = '#2a2a35'; g.fillRect(0, 0, cv.width, cv.height); g.strokeStyle = '#777'; g.lineWidth = 6; g.beginPath(); g.arc(cv.width / 2, cv.height / 2, cv.width * 0.22, 0, 7); g.moveTo(cv.width * 0.34, cv.height * 0.66); g.lineTo(cv.width * 0.66, cv.height * 0.34); g.stroke(); } }, ...portraitPresetItems()];
      p.append(cardRow(items, this.o.portrait || 'off', (id) => { this.o.portrait = id === 'off' ? null : id; this._rerender(); }));
      p.append(section(t('ui.beauty'), chipRow(beautyItems().map((b) => ({ id: b.id, label: b.label })), this.o.beauty, (id) => { this.o.beauty = id; settings.beauty = id; this._rerender(); })));
      this._tonePreviews(p, items.slice(1), 'portrait');
    } else if (this.tab === 'beauty') {
      p.append(cardRow(beautyItems(), this.o.beauty, (id) => { this.o.beauty = id; settings.beauty = id; this._rerender(); }));
      if (!this.session.hasSkin) p.append(el('p', { class: 'ed-comment', text: t('g.find_subject') }));
    } else if (this.tab === 'bg') {
      const extra = el('div');
      const renderExtra = () => {
        extra.innerHTML = '';
        const m = this.o.bg.mode;
        if (m === 'bokeh' || m === 'strong') extra.append(slider(t('ui.blur_amount'), this.o.bg.amount, (v, final) => { this.o.bg.amount = v; settings.bgAmount = v; if (final) this._rerender(); }));
        if (m === 'replace') {
          const pick = el('button', { class: 'chip' }, t('bg.pick'));
          pick.onclick = async () => {
            const f = await this.app.pickFile('#file-bg');
            if (!f) return;
            const bmp = await blobToBitmap(f);
            this.bgImage = drawToCanvas(bmp, null, 2048);
            this._rerender();
          };
          extra.append(el('div', { class: 'chips-row' }, pick), section(null, tileGrid(backdropItems(), this.o.bg.backdrop || null, (id) => { this.o.bg.backdrop = id; this.bgImage = null; this._rerender(); })));
        }
        if (m !== 'none') {
          const row = el('div', { class: 'chips-row' });
          if (this.session.maskConfidence === 'low') row.append(el('span', { class: 'pill', text: t('bg.low_conf') }));
          const fix = el('button', { class: 'chip' }, t('ui.fix_edge'));
          fix.onclick = () => this._startBrush(extra);
          row.append(fix);
          if (m === 'transparent') {
            const st = el('button', { class: 'chip' }, t('ui.make_sticker'));
            st.onclick = () => this._makeSticker();
            row.append(st);
          }
          extra.append(row);
        }
      };
      const canMask = this.session.hasSubjectMask || this.session.hasPerson;
      const items = bgItems().filter((x) => x.id === 'none' || canMask);
      p.append(cardRow(items, this.o.bg.mode, (id) => {
        this.o.bg.mode = id;
        if (id === 'replace' && !this.o.bg.backdrop) this.o.bg.backdrop = suggestBackdrop({ scene: this.scene, date: new Date() });
        this._rerender(); renderExtra();
      }), extra);
      renderExtra();
    } else if (this.tab === 'deco') {
      const open = el('button', { class: 'btn primary sm' }, t('ui.deco'));
      open.onclick = () => this._decoSheet();
      p.append(el('div', { class: 'chips-row' }, open));
      this._decoSheet();
    }
  }

  /** Ảnh xem trước nhỏ cho từng thẻ Tông, vẽ lần lượt để không tranh với bản chính. */
  async _tonePreviews(p, items, kind = 'tone') {
    const sess = this.session;
    await new Promise((r) => setTimeout(r, 60));
    const cvs = [...p.querySelector('.cards').querySelectorAll('.card canvas')].slice(kind === 'portrait' ? 1 : 0);
    for (let i = 0; i < items.length; i++) {
      if (sess !== this.session || !cvs[i]) return;
      try {
        const c = await sess.render(kind === 'portrait' ? { ...this._renderOpts(), portrait: { preset: items[i].id } } : { ...this._renderOpts(), tone: items[i].id, portrait: undefined }, { maxSide: 160 });
        const g = ctx2d(cvs[i]);
        const s = Math.max(cvs[i].width / c.width, cvs[i].height / c.height);
        g.drawImage(c, (cvs[i].width - c.width * s) / 2, (cvs[i].height - c.height * s) / 2, c.width * s, c.height * s);
      } catch (_) { return; }
    }
    // trả lại bộ đệm cho bản xem lớn
    if (sess === this.session) this._rerender();
  }

  _decoSheet() {
    const W = this.view.width, H = this.view.height;
    openDecorSheet({
      deco: this.deco, live: false, scene: this.scene, people: this.people, hasFaces: this.faces.length > 0,
      aspect: W / H, W, H, faces: this.faces.map((f) => f.box), saliency: this.A && this.A.sal,
      onChange: () => { this._compose(); this.layer.draw(); },
    });
  }

  // ---------- sửa viền bằng cọ ----------
  _startBrush(container) {
    this.brush = { add: true, cur: null };
    this.layer.enabled = false;
    const add = el('button', { class: 'chip is-on' }, t('ui.brush_add'));
    const rem = el('button', { class: 'chip' }, t('ui.brush_remove'));
    const done = el('button', { class: 'btn primary sm' }, t('ui.done'));
    add.onclick = () => { this.brush.add = true; add.classList.add('is-on'); rem.classList.remove('is-on'); };
    rem.onclick = () => { this.brush.add = false; rem.classList.add('is-on'); add.classList.remove('is-on'); };
    done.onclick = () => { this.brush = null; this.layer.enabled = true; ctx2d(this.layerC).clearRect(0, 0, this.layerC.width, this.layerC.height); this._panel(); this._compose(); };
    container.innerHTML = '';
    container.append(el('div', { class: 'chips-row' }, add, rem, done));
    this._compose();
  }
  _pt(e) { const r = this.layerC.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; }
  _brushDown(e) {
    if (!this.brush) return;
    e.stopPropagation(); e.preventDefault();
    this.layerC.setPointerCapture(e.pointerId);
    this.brush.cur = { points: [this._pt(e)], radius: 0.035, add: this.brush.add };
  }
  _brushMove(e) {
    if (!this.brush || !this.brush.cur) return;
    e.stopPropagation();
    const p = this.brush.cur.points;
    p.push(this._pt(e));
    const g = ctx2d(this.layerC), W = this.layerC.width, H = this.layerC.height;
    const a = p[p.length - 2], b = p[p.length - 1];
    g.strokeStyle = this.brush.add ? 'rgba(120,255,170,0.6)' : 'rgba(255,90,90,0.6)';
    g.lineWidth = 0.07 * W; g.lineCap = 'round';
    g.beginPath(); g.moveTo(a.x * W, a.y * H); g.lineTo(b.x * W, b.y * H); g.stroke();
  }
  async _brushUp(e) {
    if (!this.brush || !this.brush.cur) return;
    e.stopPropagation();
    const s = this.brush.cur; this.brush.cur = null;
    const c = this._contentNorm();
    const pts = s.points.map((p) => ({ x: (p.x - c.x) / c.w, y: (p.y - c.y) / c.h }));
    try { this.session.editMask([{ points: pts, radius: s.radius / c.w, add: s.add }]); await this._render(); } catch (err) { console.warn(err); }
  }
  _contentNorm() {
    const W = this.view.width, H = this.view.height;
    const r = contentRect(this.deco, W, H);
    return { x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H };
  }
  _drawMaskOverlay() {
    const m = this.session && this.session.getMask && this.session.getMask();
    const g = ctx2d(this.layerC);
    g.clearRect(0, 0, this.layerC.width, this.layerC.height);
    if (!m) return;
    const c = makeCanvas(m.width, m.height), cg = ctx2d(c);
    const id = cg.createImageData(m.width, m.height);
    for (let i = 0; i < m.data.length; i++) { id.data[i * 4] = 255; id.data[i * 4 + 1] = 80; id.data[i * 4 + 2] = 80; id.data[i * 4 + 3] = (255 - m.data[i]) * 0.45; }
    cg.putImageData(id, 0, 0);
    const r = this._contentNorm();
    g.drawImage(c, r.x * this.layerC.width, r.y * this.layerC.height, r.w * this.layerC.width, r.h * this.layerC.height);
    freeCanvas(c);
  }

  async _makeSticker() {
    busy('#ed-busy', true);
    try {
      const full = await this.session.render({ ...this._renderOpts(), bg: { mode: 'transparent' } }, { maxSide: 1024 });
      const tight = trimAlpha(full, 512);
      const blob = await toBlob(tight, 'image/png');
      const rec = await addUserSticker(blob, tight.width, tight.height);
      registerUserSticker(rec.id, await createImageBitmap(blob));
      freeCanvas(tight);
      toast(t('ui.saved'));
    } catch (e) { console.warn(e); toast(String(e.message || e)); }
    busy('#ed-busy', false);
  }

  // ---------- xuất ----------
  async _exportBlob() {
    const full = await this.session.render(this._renderOpts());
    const transparent = this.o.bg.mode === 'transparent' && !this.deco.frame;
    let out = full;
    if (hasDeco(this.deco) || watermarkOn()) {
      out = makeCanvas(full.width, full.height);
      const og = ctx2d(out);
      renderDecorated(og, out.width, out.height, (gg, r) => drawCover(gg, full, r), this.deco, { faces: this._decoFaces(), t: 0 });
      drawWatermark(og, out.width, out.height);
    }
    const blob = await toBlob(out, transparent ? 'image/png' : 'image/jpeg', 0.93);
    const thumbC = drawToCanvas(out, null, 360);
    const thumb = await toBlob(thumbC, 'image/jpeg', 0.8);
    const dims = { width: out.width, height: out.height };
    if (out !== full) freeCanvas(out);
    freeCanvas(full); freeCanvas(thumbC);
    return { blob, thumb, ...dims, ext: transparent ? 'png' : 'jpg' };
  }

  async save(explicit) {
    if (!this.session) return null;
    if (explicit) busy('#ed-busy', true, t('ui.processing'));
    try {
      const r = await this._exportBlob();
      const meta = { scene: this.scene, score: this.eval ? this.eval.score : null, comment: $('#ed-comment').textContent, portrait: this.o.portrait || null };
      // không phá huỷ: giữ ảnh gốc (một lần) + công thức chỉnh
      let orig = this.item && this.item.orig;
      if (!orig && this.base) { try { orig = await toBlob(this.base, 'image/jpeg', 0.92); } catch (_) { orig = null; } }
      const recipe = this._recipe();
      const rec = { blob: r.blob, thumb: r.thumb, width: r.width, height: r.height, ext: r.ext, meta, orig, recipe };
      if (this.item) this.item = await updateItem({ ...this.item, ...rec });
      else this.item = await dbAdd({ type: 'photo', ...rec, taken: Date.now() });
      this.app.refreshThumb(r.thumb);
      if (explicit) toast(t('ui.saved'));
      return r;
    } catch (e) {
      if (isQuotaError(e)) toast(t('ui.storage_full'));
      else if (!isAbort(e)) { console.warn(e); if (explicit) toast(String(e.message || e)); }
      return null;
    } finally {
      if (explicit) busy('#ed-busy', false);
    }
  }

  /** Công thức chỉnh để dựng lại từ ảnh gốc. */
  _recipe() {
    const o = { ...this.o, bg: { mode: this.o.bg.mode, amount: this.o.bg.amount, backdrop: this.o.bg.backdrop } };
    return {
      v: 1, deg: this.deg || 0,
      crop: this.crop && this.crop.rect ? { rect: this.crop.rect, use: !!this.useCrop } : null,
      o, deco: JSON.parse(JSON.stringify(this.deco || newDeco())),
      snap: { scene: this.scene, portrait: this.portraitSnap || null },
      night: this.opts && this.opts.night ? this.opts.night : null,
    };
  }

  /** Về ảnh gốc: bỏ mọi chỉnh (vẫn giữ gốc trong thư viện). */
  async resetToOriginal() {
    this.o = { ...this.o, tone: 'natural', strength: 0, beauty: 'off', bg: { mode: 'none', amount: this.o.bg.amount }, portrait: null };
    this.deco = newDeco();
    if (this.useCrop) { this.useCrop = false; this._syncCropChips(); }
    if (this.deg && this.base) {
      this.deg = 0;
      if (this.S && this.S !== this.base) freeCanvas(this.S);
      this.S = this.base;
    }
    busy('#ed-busy', true);
    try { await this._buildSession(); await this._render(); this._panel(); } catch (e) { if (!isAbort(e)) console.warn(e); }
    busy('#ed-busy', false);
  }

  async share() {
    if (!this.session) return;
    busy('#ed-busy', true);
    try {
      const r = await this._exportBlob();
      const taken = settings.keepDate ? (this.item && (this.item.taken || this.item.created)) || Date.now() : null;
      await shareOrDownload(r.blob, `KhungVang_${stamp(taken ? new Date(taken) : new Date())}.${r.ext}`, 'Khung Vàng', { takenAt: taken });
    } catch (e) { if (!isAbort(e)) console.warn(e); }
    busy('#ed-busy', false);
  }

  /** Rời màn: chờ lượt tự lưu (nếu đang chạy) rồi mới giải phóng, để không mất ảnh vừa chụp. */
  leave() {
    const p = this._savePromise, sess = this.session;
    this._savePromise = null;
    if (!p) { this._dispose(); return; }
    p.finally(() => { if (this.session === sess) this._dispose(); });
  }

  _dispose() {
    if (this.session) { try { this.session.dispose(); } catch (_) { /* */ } }
    this.session = null;
    const seen = new Set();
    for (const c of [this.C, this.S, this.base, this.bgImage]) if (c && !seen.has(c)) { seen.add(c); freeCanvas(c); }
    this.C = this.S = this.base = this.preview = this.bgImage = null;
  }
}

export function drawCover(g, src, r) {
  const { w, h } = srcSize(src);
  const s = Math.max(r.w / w, r.h / h);
  const dw = w * s, dh = h * s;
  g.save();
  g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip();
  g.drawImage(src, r.x + (r.w - dw) / 2, r.y + (r.h - dh) / 2, dw, dh);
  g.restore();
}

/** Cắt sát vùng có alpha, thu nhỏ ≤ maxSide (làm sticker). */
function trimAlpha(c, maxSide) {
  const g = ctx2d(c, true);
  const { width: W, height: H } = c;
  const d = g.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (d[(y * W + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 <= x0) { x0 = 0; y0 = 0; x1 = W - 1; y1 = H - 1; }
  const pad = 8;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const s = Math.min(1, maxSide / Math.max(x1 - x0, y1 - y0));
  const o = makeCanvas((x1 - x0) * s, (y1 - y0) * s);
  ctx2d(o).drawImage(c, x0, y0, x1 - x0, y1 - y0, 0, 0, o.width, o.height);
  return o;
}

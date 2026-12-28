// Màn Ghép ảnh: tự phân tích, chỉnh màu đồng bộ, chọn bố cục; kéo để dời khung cắt, giữ/kéo sang ô khác để đổi chỗ.
import { $, clamp, sleep, vibrate, makeCanvas, freeCanvas, ctx2d, fitArea, SAFE_EXPORT_AREA, toBlob, shareOrDownload, stamp, blobToBitmap, drawToCanvas, isAbort } from '../util.js';
import { t, getLang } from '../i18n.js';
import { back, toast, busy, onScreen } from './shell.js';
import { toolButton } from './editor-tools.js';
import { suggestDeco } from '../deco/suggest.js';
import { hasDeco, addItem as addDecoItem } from './decor.js';
import { newDeco, renderDecorated, StickerLayer, openDecorSheet } from './decor.js';
import { TONE_IDS } from './pickers.js';
import { addItem, settings, isQuotaError } from '../store.js';
import { grab, saliency, sharpness } from '../analysis/frame.js';
import { prepareEdit } from '../edit/index.js';
import { paletteFromImage } from '../deco/palette.js';
import { OUT_ASPECTS, ASPECT_RATIO, suggestAspect, layoutsFor, layout, renderCollage, hitCell, panBy, swapCells, autoBackground, orientOf } from '../collage/engine.js';

const GAP_IDS = ['none', 'thin', 'thick'];
const LONG_PRESS = 350;
const PREVIEW_MAX = 1600;
const EXPORT_LONG = 3000;

// Chuỗi chưa có trong từ điển → dùng câu mặc định.
const msg = (key, vi, en) => { const s = t(key); return s !== key ? s : getLang() === 'en' ? en : vi; };
const stale = () => { const e = new Error('stale'); e.name = 'AbortError'; return e; };

/** Cạnh dài bản làm việc theo số ảnh (giữ bộ nhớ iOS trong tầm). */
function workSide(n) { return n <= 2 ? 2048 : n <= 4 ? 1800 : n <= 6 ? 1500 : 1280; }

/** Điểm nhanh 0..100: nét, sáng vừa, có mặt (mở mắt), chủ thể rõ. */
function scorePhoto(fr, sal, faces) {
  let mean = 0;
  for (let i = 0; i < fr.luma.length; i++) mean += fr.luma[i];
  mean /= fr.luma.length || 1;
  const big = faces.reduce((m, f) => Math.max(m, f.box ? f.box.w : 0), 0);
  const fb = faces.length ? faces.reduce((a, f) => (f.box && f.box.w >= big ? f.box : a), null) : null;
  const sharp = sharpness(fr.luma, fr.w, fr.h, fb ? { x: fb.x, y: fb.y, w: fb.w, h: fb.h } : null);
  const sN = clamp(Math.log10(1 + sharp) / 2.5, 0, 1);
  const expo = 1 - clamp(Math.abs(mean - 0.47) / 0.35, 0, 1);
  const faceS = faces.length ? clamp(0.5 + big * 3, 0, 1) : 0;
  let s = 20 + 30 * sN + 20 * expo + 20 * faceS + 10 * (sal ? sal.focus : 0);
  const blink = faces.some((f) => Array.isArray(f.blink) && (f.blink[0] + f.blink[1]) / 2 > 0.55);
  if (blink) s -= 15;
  return clamp(s, 0, 100);
}

/** Đưa trung bình kênh màu của từng ảnh nhích về trung bình cả bộ (đường cong mũ, không cháy sáng). */
function harmonize(canvases) {
  const means = canvases.map((cv) => {
    const fr = grab(cv, null, 64), d = fr.rgba;
    let r = 0, g = 0, b = 0;
    const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    return [r / n, g / n, b / n];
  });
  const T = [0, 1, 2].map((c) => means.reduce((s, m) => s + m[c], 0) / means.length);
  canvases.forEach((cv, k) => {
    const gam = [0, 1, 2].map((c) => {
      const a = clamp(means[k][c], 8, 247) / 255, b = clamp(T[c], 8, 247) / 255;
      return clamp(Math.sqrt(Math.log(b) / Math.log(a)), 0.82, 1.22); // nửa đường, có chặn
    });
    if (gam.every((v) => Math.abs(v - 1) < 0.015)) return;
    const lut = gam.map((gm) => { const L = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) L[v] = Math.round(255 * Math.pow(v / 255, gm)); return L; });
    const g = ctx2d(cv, true);
    if (!g) return;
    const W = cv.width, H = cv.height, step = 256;
    for (let y0 = 0; y0 < H; y0 += step) {
      const hh = Math.min(step, H - y0);
      const id = g.getImageData(0, y0, W, hh), d = id.data;
      for (let i = 0; i < d.length; i += 4) { d[i] = lut[0][d[i]]; d[i + 1] = lut[1][d[i + 1]]; d[i + 2] = lut[2][d[i + 2]]; }
      g.putImageData(id, 0, y0);
    }
  });
}

function traceCell(g, c) {
  g.beginPath();
  if (c.poly) c.poly.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  else { const b = c.card || c; g.rect(b.x, b.y, b.w, b.h); }
  g.closePath();
}
function inCellFrame(g, c, fn) {
  g.save();
  if (c.rot) {
    const b = c.card || c, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    g.translate(cx, cy); g.rotate(c.rot); g.translate(-cx, -cy);
  }
  fn();
  g.restore();
}

export class CollageScreen {
  constructor(app) {
    this.app = app;
    this.view = $('#cl-canvas');
    this.layerC = $('#cl-layer');
    this.box = $('#cl-box');
    this.items = [];      // [{ base, out, faces, seg, photo }]
    this.state = null;    // trạng thái engine
    this.deco = newDeco();
    this.tone = 'natural';
    this.rect = null;     // khung nội dung (px canvas xem trước)
    this._gen = 0;
    this._ver = 0;
    this._exp = null;
    this._raf = 0;
    this._busy = false;
    this.drag = null;

    this.sticker = new StickerLayer(this.layerC, () => this.deco, () => this._changed());
    this.layerC.addEventListener('pointerdown', (e) => this._down(e));
    this.layerC.addEventListener('pointermove', (e) => this._move(e));
    this.layerC.addEventListener('pointerup', (e) => this._up(e, false));
    this.layerC.addEventListener('pointercancel', (e) => this._up(e, true));

    $('#cl-back').addEventListener('click', () => back());
    $('#cl-save').addEventListener('click', () => this.save());
    $('#cl-share').addEventListener('click', () => this.share());

    const wrap = this.box.parentElement;
    if (window.ResizeObserver) new ResizeObserver(() => { if (this.state) this._fit(); }).observe(wrap);
    else window.addEventListener('resize', () => { if (this.state) this._fit(); });

    onScreen('leave:collage', () => this._release());
  }

  get sources() { return this.items.map((it) => it.out); }

  // ---------------------------------------------------------------- mở
  async open(inputs) {
    const gen = ++this._gen;
    this._release(false);
    const list = (inputs || []).filter(Boolean).slice(0, 9);
    if (list.length < 2) { toast(msg('ui.collage_need2', 'Cần ít nhất 2 ảnh.', 'Pick at least 2 photos.')); back(); return; }
    this.deco = newDeco();
    this.tone = 'natural';
    this._setBusy(true, `${t('ui.processing')} 0/${list.length}`);
    try {
      const side = workSide(list.length);
      const vision = this.app.vision;
      if (vision && vision.ready) await Promise.race([vision.ready.catch(() => false), sleep(2500)]);
      this._check(gen);
      for (let i = 0; i < list.length; i++) {
        busy('#cl-busy', true, `${t('ui.processing')} ${i + 1}/${list.length}`);
        let bmp = null;
        try { bmp = await blobToBitmap(list[i]); } catch (_) { bmp = null; }
        this._check(gen);
        if (!bmp) continue;
        const base = drawToCanvas(bmp, null, side);
        try { bmp.close && bmp.close(); } catch (_) { /* */ }
        let faces = [], seg = null;
        if (vision && vision.available) {
          try {
            const r = await vision.detect(base, null, { face: true, seg: true }, { still: true, maxSide: 640 });
            if (r) { faces = (r.faces || []).filter((f) => f && f.box); seg = r.seg || null; }
          } catch (_) { /* phân tích thuần JS */ }
          this._check(gen);
        }
        const fr = grab(base, null, 128);
        const sal = saliency(fr);
        const photo = {
          w: base.width, h: base.height,
          score: scorePhoto(fr, sal, faces),
          faces: faces.map((f) => ({ x: f.box.x, y: f.box.y, w: f.box.w, h: f.box.h })),
          saliency: sal,
        };
        this.items.push({ base, out: null, faces, seg, photo });
        await sleep(0);
      }
      this._check(gen);
      if (this.items.length < 2) throw new Error(msg('ui.collage_fail', 'Không đọc được đủ ảnh để ghép.', 'Could not read enough photos.'));
      await this._develop(gen);
      this._initState();
      this._buildChips();
      this._fit();
    } catch (e) {
      if (isAbort(e) || gen !== this._gen) return;
      console.warn(e);
      toast(String(e.message || e));
      this._release();
      back();
      return;
    } finally {
      if (gen === this._gen) this._setBusy(false);
    }
  }

  _check(gen) { if (gen !== this._gen) throw stale(); }

  /** Chỉnh màu từng ảnh với cùng một tông, rồi cân màu cả bộ. */
  async _develop(gen) {
    const N = this.items.length;
    const strength = Number(settings.strength) || 0.7;
    for (let i = 0; i < N; i++) {
      this._check(gen);
      busy('#cl-busy', true, `${t('ui.processing')} ${i + 1}/${N}`);
      const it = this.items[i];
      let out = null, session = null;
      try {
        session = await prepareEdit(it.base, { scene: it.faces.length ? 'portrait' : 'other', faces: it.faces, seg: it.seg });
        this._check(gen);
        out = await session.render({ tone: this.tone, strength, beauty: it.faces.length ? 'natural' : 'off', bg: { mode: 'none' } });
      } catch (e) {
        if (isAbort(e) && gen !== this._gen) { if (session) session.dispose(); throw e; }
        console.warn('[collage] develop failed, dùng ảnh gốc', e);
        out = null;
      } finally {
        if (session) session.dispose();
      }
      if (gen !== this._gen) { freeCanvas(out); throw stale(); }
      if (!out) out = drawToCanvas(it.base);
      if (it.out && it.out !== out) freeCanvas(it.out);
      it.out = out;
      await sleep(0);
    }
    try { harmonize(this.items.map((it) => it.out)); } catch (e) { console.warn('[collage] harmonize', e); }
    this._check(gen);
  }

  _initState() {
    const photos = this.items.map((it) => it.photo);
    const aspect = suggestAspect(photos);
    const ids = layoutsFor(photos.length, aspect, photos.map(orientOf));
    this.state = { layoutId: ids[0], aspect, photos, order: null, gap: 'thin', pans: {}, bg: autoBackground(this.sources) };
    const best = photos.reduce((b, p, i) => (p.score > photos[b].score ? i : b), 0);
    try { this.deco.palette = paletteFromImage(this.items[best].out); } catch (_) { /* */ }
    this._ver++;
  }

  // ---------------------------------------------------------------- điều khiển
  /** Hàng nút một chạm: chạm = phương án kế tiếp (đã tự chọn sẵn phương án tốt nhất khi mở). */
  _buildChips() {
    const st = this.state;
    if (!st) return;
    const nx = (list, cur) => list[(list.indexOf(cur) + 1) % list.length];
    const ids = layoutsFor(st.photos.length, st.aspect, this._orients());
    $('#cl-tools').replaceChildren(
      toolButton({ icon: 'i-crop', label: t('ui.aspect'), value: st.aspect, onTap: () => { this._setAspect(nx(OUT_ASPECTS, st.aspect)); this._buildChips(); } }),
      toolButton({ icon: 'i-shuffle', label: t('ui.layout'), value: (ids.indexOf(st.layoutId) + 1) + '/' + ids.length, onTap: () => { this._nextLayout(); this._buildChips(); } }),
      toolButton({ icon: 'i-grid', label: t('ui.gap'), value: t('ui.gap_' + st.gap), onTap: () => { if (this._busy) return; st.gap = nx(GAP_IDS, st.gap); this._changed(); this._buildChips(); } }),
      toolButton({ icon: 'i-tone', label: t('ui.tone'), value: t('tone.' + this.tone), on: this.tone !== 'natural', onTap: () => this._setTone(nx(TONE_IDS, this.tone)).then(() => this._buildChips()) }),
      toolButton({ icon: 'i-deco', label: t('ui.deco'), on: hasDeco(this.deco), onTap: () => this._tapDeco(), onHold: () => this._openDeco() }),
    );
  }

  /** Trang trí một chạm: chưa có → gợi ý tự động (khung + 2 sticker); có rồi → bỏ. Giữ = mở bảng đầy đủ. */
  _tapDeco() {
    if (!this.state || this._busy) return;
    const d = this.deco;
    if (hasDeco(d)) { const pal = d.palette; this.deco = newDeco(); this.deco.palette = pal; }
    else {
      const s = suggestDeco({ scene: 'other', people: 0, date: new Date() });
      if (s.frame) d.frame = s.frame;
      for (const id of (s.stickers || []).slice(0, 2)) addDecoItem(d, { kind: 'static', id }, { W: this.view.width, H: this.view.height, faces: [] });
    }
    this._changed(); this._buildChips();
  }

  _orients() { return this.state.photos.map(orientOf); }

  _setAspect(a) {
    if (!this.state || this._busy || a === this.state.aspect) return;
    this.state.aspect = a;
    const ids = layoutsFor(this.state.photos.length, a, this._orients());
    this.state.layoutId = ids[0];
    this.state.order = null; this.state.pans = {};
    this._fit();
    this._changed();
  }

  _nextLayout() {
    if (!this.state || this._busy) return;
    const ids = layoutsFor(this.state.photos.length, this.state.aspect, this._orients());
    const i = ids.indexOf(this.state.layoutId);
    this.state.layoutId = ids[(i + 1) % ids.length];
    this.state.order = null; this.state.pans = {};
    vibrate(10);
    this._changed();
  }

  async _setTone(id) {
    if (!this.state || this._busy || id === this.tone) return;
    const gen = this._gen;
    this.tone = id;
    this._setBusy(true, `${t('ui.processing')} 0/${this.items.length}`);
    try {
      await this._develop(gen);
      this.state.bg = autoBackground(this.sources);
      this._changed();
    } catch (e) {
      if (!isAbort(e)) { console.warn(e); toast(String(e.message || e)); }
    } finally {
      if (gen === this._gen) this._setBusy(false);
    }
  }

  _openDeco() {
    if (!this.state || this._busy) return;
    openDecorSheet({
      deco: this.deco, live: false, scene: 'other', people: 0, hasFaces: false,
      aspect: ASPECT_RATIO[this.state.aspect], W: this.view.width, H: this.view.height, faces: [],
      onChange: () => { this._changed(); this._buildChips(); },
    });
  }

  _setBusy(on, text) {
    this._busy = on;
    this.sticker.enabled = !on;
    busy('#cl-busy', on, text);
  }

  // ---------------------------------------------------------------- vẽ
  /** Hộp xem vừa vùng trống theo tỉ lệ ảnh ra; canvas theo dpr (≤ 1600). */
  _fit() {
    if (!this.state) return;
    const wrap = this.box.parentElement.getBoundingClientRect();
    if (wrap.width < 20 || wrap.height < 20) return; // màn đang ẩn
    const ar = ASPECT_RATIO[this.state.aspect];
    const s = Math.min((wrap.width - 16) / ar, wrap.height - 16);
    const cw = Math.max(10, Math.floor(ar * s)), ch = Math.max(10, Math.floor(s));
    this.box.style.width = cw + 'px';
    this.box.style.height = ch + 'px';
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const k = Math.min(dpr, PREVIEW_MAX / Math.max(cw, ch));
    const W = Math.max(1, Math.round(cw * k)), H = Math.max(1, Math.round(ch * k));
    if (this.view.width !== W || this.view.height !== H) { this.view.width = W; this.view.height = H; }
    this.sticker.resize();
    this._render();
  }

  _changed() {
    this._ver++;
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this._render(); });
  }

  _draw(g, W, H) {
    return renderDecorated(g, W, H, (gg, r) => {
      gg.save();
      gg.beginPath(); gg.rect(r.x, r.y, r.w, r.h); gg.clip();
      gg.translate(r.x, r.y);
      renderCollage(gg, r.w, r.h, this.state, this.sources);
      gg.restore();
    }, this.deco, { faces: null, t: 0 });
  }

  _render() {
    if (!this.state) return;
    const g = ctx2d(this.view);
    const W = this.view.width, H = this.view.height;
    g.clearRect(0, 0, W, H);
    this.rect = this._draw(g, W, H);
    this._overlay();
  }

  /** Lớp phủ: khung chọn sticker + phản hồi khi đổi chỗ ô. */
  _overlay() {
    this.sticker.draw();
    const d = this.drag;
    if (!d || d.mode !== 'swap' || !this.rect) return;
    const g = this.layerC.getContext('2d');
    const k = this.layerC.width / this.view.width;
    const L = layout(this.state, this.rect.w, this.rect.h);
    const src = L.cells[d.i], tgt = d.target >= 0 ? L.cells[d.target] : null;
    g.save();
    g.setTransform(k, 0, 0, k, this.rect.x * k, this.rect.y * k);
    const lw = 3 / k;
    if (src) inCellFrame(g, src, () => {
      traceCell(g, src);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fill();
      g.setLineDash([8 / k, 6 / k]); g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = lw; g.stroke();
    });
    if (tgt) inCellFrame(g, tgt, () => {
      traceCell(g, tgt);
      g.setLineDash([]);
      g.fillStyle = 'rgba(255,214,102,0.28)'; g.fill();
      g.strokeStyle = 'rgba(255,214,102,1)'; g.lineWidth = lw * 1.6; g.stroke();
    });
    // ảnh nhỏ bám theo ngón tay
    const img = src ? this.sources[src.photo] : null;
    if (img && d.cur) {
      const m = Math.min(this.rect.w, this.rect.h) * 0.24;
      const a = src.w / src.h, tw = a >= 1 ? m : m * a, th = a >= 1 ? m / a : m;
      const x = d.cur.x - tw / 2, y = d.cur.y - th / 2, c = src.crop;
      g.globalAlpha = 0.9;
      g.shadowColor = 'rgba(0,0,0,0.4)'; g.shadowBlur = 12 / k;
      g.fillStyle = '#fff'; g.fillRect(x - 3 / k, y - 3 / k, tw + 6 / k, th + 6 / k);
      g.shadowBlur = 0;
      try { g.drawImage(img, c.x * img.width, c.y * img.height, c.w * img.width, c.h * img.height, x, y, tw, th); } catch (_) { /* */ }
    }
    g.restore();
  }

  // ---------------------------------------------------------------- chạm
  /** Toạ độ con trỏ trong khung nội dung (px canvas xem trước) + toạ độ chuẩn hoá cho StickerLayer. */
  _pt(e) {
    const r = this.layerC.getBoundingClientRect();
    const sx = this.view.width / (r.width || 1), sy = this.view.height / (r.height || 1);
    const cx = (e.clientX - r.left) * sx, cy = (e.clientY - r.top) * sy;
    const rc = this.rect || { x: 0, y: 0 };
    return { x: cx - rc.x, y: cy - rc.y, n: { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, W: r.width, H: r.height }, css: 1 / sx };
  }

  _down(e) {
    if (!this.state || this._busy || !this.rect) return;
    if (this.drag) { this._cancelDrag(); return; } // ngón thứ hai: bỏ thao tác ô
    const p = this._pt(e);
    if (this.sticker.hit(p.n) >= 0) return; // sticker ưu tiên
    const i = hitCell(this.state, this.rect.w, this.rect.h, p.x, p.y);
    if (i < 0) return;
    try { this.layerC.setPointerCapture(e.pointerId); } catch (_) { /* */ }
    const pan0 = this.state.pans && this.state.pans[i] ? { ...this.state.pans[i] } : null;
    this.drag = { id: e.pointerId, i, start: p, last: p, cur: p, mode: 'pan', moved: false, target: -1, pan0, css: p.css };
    clearTimeout(this._lp);
    this._lp = setTimeout(() => {
      const d = this.drag;
      if (d && d.mode === 'pan' && !d.moved) { this._toSwap(d); this._overlay(); }
    }, LONG_PRESS);
  }

  _toSwap(d) {
    d.mode = 'swap';
    // bỏ phần dời khung đã làm trước khi chuyển sang đổi chỗ
    if (this.state.pans) { if (d.pan0) this.state.pans[d.i] = d.pan0; else delete this.state.pans[d.i]; }
    vibrate(20);
    this._changed();
  }

  _move(e) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const p = this._pt(e);
    d.cur = p;
    const W = this.rect.w, H = this.rect.h;
    if (d.mode === 'pan') {
      if (!d.moved && Math.hypot(p.x - d.start.x, p.y - d.start.y) * d.css > 8) { d.moved = true; clearTimeout(this._lp); }
      if (!d.moved) return;
      const j = hitCell(this.state, W, H, p.x, p.y);
      if (j >= 0 && j !== d.i) { this._toSwap(d); d.target = j; this._overlay(); return; }
      panBy(this.state, d.i, p.x - d.last.x, p.y - d.last.y, W, H);
      d.last = p;
      this._changed();
      return;
    }
    const j = hitCell(this.state, W, H, p.x, p.y);
    d.target = j !== d.i ? j : -1;
    this._overlay();
  }

  _up(e, cancel) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    clearTimeout(this._lp);
    this.drag = null;
    if (!cancel && d.mode === 'swap' && d.target >= 0) {
      swapCells(this.state, d.i, d.target, this.rect.w, this.rect.h);
      vibrate(15);
    } else if (cancel && d.mode === 'pan' && d.moved) {
      if (d.pan0) this.state.pans[d.i] = d.pan0; else if (this.state.pans) delete this.state.pans[d.i];
    }
    this._changed();
  }

  _cancelDrag() {
    const d = this.drag;
    clearTimeout(this._lp);
    this.drag = null;
    if (d && d.mode === 'pan' && d.moved && this.state.pans) { if (d.pan0) this.state.pans[d.i] = d.pan0; else delete this.state.pans[d.i]; }
    this._changed();
  }

  // ---------------------------------------------------------------- xuất
  async _export() {
    if (this._exp && this._exp.ver === this._ver) return this._exp;
    const ver = this._ver;
    const ar = ASPECT_RATIO[this.state.aspect];
    const f = fitArea(ar >= 1 ? EXPORT_LONG : Math.round(EXPORT_LONG * ar), ar >= 1 ? Math.round(EXPORT_LONG / ar) : EXPORT_LONG, SAFE_EXPORT_AREA);
    const cv = makeCanvas(f.w, f.h);
    const g = ctx2d(cv);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    let thumbC = null;
    try {
      this._draw(g, cv.width, cv.height);
      const blob = await toBlob(cv, 'image/jpeg', 0.92);
      thumbC = drawToCanvas(cv, null, 360);
      const thumb = await toBlob(thumbC, 'image/jpeg', 0.8);
      this._exp = { ver, blob, thumb, width: cv.width, height: cv.height };
      return this._exp;
    } finally {
      freeCanvas(cv); freeCanvas(thumbC);
    }
  }

  async save() {
    if (!this.state || this._busy) return null;
    this._setBusy(true, t('ui.processing'));
    try {
      const r = await this._export();
      const meta = { collage: true, n: this.state.photos.length, layout: this.state.layoutId, aspect: this.state.aspect, tone: this.tone };
      const rec = await addItem({ type: 'photo', blob: r.blob, thumb: r.thumb, width: r.width, height: r.height, ext: 'jpg', meta });
      try { this.app.refreshThumb && this.app.refreshThumb(r.thumb); } catch (_) { /* */ }
      toast(t('ui.saved'));
      return rec;
    } catch (e) {
      if (isQuotaError(e)) toast(t('ui.storage_full'));
      else if (!isAbort(e)) { console.warn(e); toast(String(e.message || e)); }
      return null;
    } finally {
      this._setBusy(false);
    }
  }

  async share() {
    if (!this.state || this._busy) return;
    this._setBusy(true, t('ui.processing'));
    let r = null;
    try { r = await this._export(); } catch (e) { if (!isAbort(e)) { console.warn(e); toast(String(e.message || e)); } }
    this._setBusy(false);
    if (r) { try { await shareOrDownload(r.blob, `KhungVang_${stamp()}.jpg`, 'Khung Vàng'); } catch (e) { if (!isAbort(e)) console.warn(e); } }
  }

  // ---------------------------------------------------------------- dọn
  /** Giải phóng canvas (iOS ít bộ nhớ). abort=true huỷ cả lượt xử lý đang chạy. */
  _release(abort = true) {
    if (abort) this._gen++;
    clearTimeout(this._lp);
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
    for (const it of this.items) { freeCanvas(it.base); if (it.out !== it.base) freeCanvas(it.out); }
    this.items = [];
    this.state = null;
    this.drag = null;
    this.rect = null;
    this._exp = null;
    if (this._busy) this._setBusy(false);
    try { const g = ctx2d(this.view); g.clearRect(0, 0, this.view.width, this.view.height); } catch (_) { /* */ }
    this.sticker.clearSel();
  }
}

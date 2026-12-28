// Màn sửa ảnh, kiểu tối giản: một hàng nút một chạm (Tông · Làm đẹp · Nền · Trang trí · Xoá vật · Cắt).
// Chạm = áp phương án tự động tốt nhất; chạm lại = phương án kế tiếp / tắt. Giữ nút (≈0,5 s) = dải "Mức" ẩn.
// Thêm hai luồng riêng mở thẳng từ camera: Ảnh thẻ (mặc định 3×4 nền trắng) và Ảnh sản phẩm (nền trắng).
import { $, el, makeCanvas, ctx2d, drawToCanvas, freeCanvas, vibrate, blobToBitmap, shareOrDownload, stamp, toBlob, isAbort, centerCrop } from '../util.js';
import { t } from '../i18n.js';
import { settings } from '../store.js';
import { autoCrop } from '../analysis/composition.js';
import { ASPECT_VAL } from '../analysis/scene.js';
import { TONES, PORTRAIT_PRESETS, BEAUTY_LEVELS } from '../edit/index.js';
import { suggestDeco, suggestBackdrop } from '../deco/suggest.js';
import { BACKDROPS } from '../deco/backgrounds.js';
import { hasDeco, addItem, newDeco, openDecorSheet } from './decor.js';
import { slider, toast, busy, openSheet, closeSheet, chipRow } from './shell.js';
import { ID_SPECS, ID_SPEC_BY_ID } from '../idphoto/specs.js';
import { idCrop, renderIdPhoto, printSheet } from '../idphoto/idphoto.js';
import { composeProduct, MARKET_PRESETS, batchName } from '../product/product.js';

const NS = 'http://www.w3.org/2000/svg';
export function icon(id) {
  const s = document.createElementNS(NS, 'svg'), u = document.createElementNS(NS, 'use');
  u.setAttribute('href', '#' + id); s.append(u); s.setAttribute('aria-hidden', 'true');
  return s;
}

/** Nút công cụ: biểu tượng + tên + giá trị hiện tại (chữ nhỏ). onHold tuỳ chọn (giữ ≈ 0,5 s). */
export function toolButton({ icon: ic, label, value = '', on = false, onTap, onHold }) {
  const b = el('button', { class: 'tool' + (on ? ' is-set' : ''), type: 'button' }, icon(ic), el('span', { text: label }), el('small', { text: value }));
  let timer = 0, held = false;
  if (onHold) {
    b.addEventListener('pointerdown', () => { held = false; clearTimeout(timer); timer = setTimeout(() => { held = true; vibrate(10); onHold(); }, 480); });
    const cancel = () => clearTimeout(timer);
    b.addEventListener('pointerup', cancel); b.addEventListener('pointerleave', cancel); b.addEventListener('pointercancel', cancel);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  b.addEventListener('click', () => { if (held) { held = false; return; } onTap && onTap(); });
  return b;
}

const CROPS = ['auto', '1:1', '4:5', '9:16', 'orig'];
const ID_ORDER = ['vn_3x4', 'vn_4x6', 'vn_2x3', 'vn_passport', 'us_2x2', 'schengen', 'cn_visa', 'kr_visa', 'jp_visa'];
const PRODUCT_BG = ['white', 'lightgray'];

/** Gắn các phương thức công cụ vào Editor. */
export function installTools(Editor) {
  const P = Editor.prototype;

  // ---------- hàng nút ----------
  P._tools = function () {
    const bar = $('#ed-tools');
    bar.innerHTML = '';
    this._hideMore();
    if (!this.session) return;
    const sp = this.special;
    if (sp && sp.kind === 'id') {
      const S = ID_SPEC_BY_ID[sp.spec];
      bar.append(
        toolButton({ icon: 'i-crop', label: t('ed.size'), value: t(S.label), on: true, onTap: () => this._cycleId(), onHold: () => this._idSheet() }),
        toolButton({ icon: 'i-bg', label: t('ed.bg'), value: t('id.bg_' + sp.bg), on: true, onTap: () => this._cycleIdBg() }),
        toolButton({ icon: 'i-grid', label: t('ed.print'), value: '10×15', onTap: () => this._printSheet() }),
      );
      return;
    }
    if (sp && sp.kind === 'product') {
      const M = MARKET_PRESETS.find((m) => m.id === sp.preset) || MARKET_PRESETS[0];
      bar.append(
        toolButton({ icon: 'i-bg', label: t('ed.bg'), value: t('pd.bg_' + sp.bg), on: true, onTap: () => { sp.bg = next(PRODUCT_BG, sp.bg); this._rerender(); this._tools(); } }),
        toolButton({ icon: 'i-crop', label: t('ed.market'), value: M.id === 'general' ? t('ed.market_all') : M.label, on: true, onTap: () => { sp.preset = next(MARKET_PRESETS.map((m) => m.id), sp.preset); this._rerender(); this._tools(); } }),
      );
      return;
    }
    const o = this.o;
    bar.append(
      toolButton({ icon: 'i-tone', label: t('ui.tone'), value: o.portrait ? t('pp.' + o.portrait) : t('tone.' + o.tone), on: !!o.portrait || o.tone !== 'natural',
        onTap: () => this._tapTone(), onHold: () => this._moreTone() }),
      toolButton({ icon: 'i-sparkle', label: t('ui.beauty'), value: t('beauty.' + o.beauty), on: o.beauty !== 'off',
        onTap: () => this._tapBeauty() }),
      toolButton({ icon: 'i-bg', label: t('ed.bg'), value: t('bg.' + o.bg.mode), on: o.bg.mode !== 'none',
        onTap: () => this._tapBg(), onHold: () => this._moreBg() }),
      toolButton({ icon: 'i-deco', label: t('ui.deco'), value: '', on: hasDeco(this.deco),
        onTap: () => this._tapDeco(), onHold: () => this._decoSheet() }),
      toolButton({ icon: 'i-brush', label: t('ui.erase'), value: this.eraseN ? String(this.eraseN) : '', on: !!this.erase,
        onTap: () => this._tapErase() }),
      toolButton({ icon: 'i-crop', label: t('ed.crop'), value: this._cropLabel(), on: this.cropMode !== 'orig',
        onTap: () => this._tapCrop() }),
    );
  };

  P._showMore = function (...kids) {
    const m = $('#ed-more');
    m.innerHTML = '';
    m.append(...kids);
    m.hidden = false;
  };
  P._hideMore = function () { const m = $('#ed-more'); m.hidden = true; m.innerHTML = ''; };

  // ---------- Tông ----------
  P._tapTone = function () {
    const o = this.o;
    if (this.faces.length || this.session.hasPerson) {
      const list = [...PORTRAIT_PRESETS, null];
      o.portrait = list[(list.indexOf(o.portrait || null) + 1) % list.length];
      if (!o.portrait) o.tone = 'natural';
    } else {
      o.portrait = null;
      o.tone = next(TONES, o.tone); settings.tone = o.tone;
    }
    this._rerender(); this._tools();
  };
  P._moreTone = function () {
    const reset = el('button', { class: 'chip' }, t('ui.original'));
    reset.onclick = () => this.resetToOriginal();
    this._showMore(
      slider(t('ed.level'), this.o.strength, (v, final) => { this.o.strength = v; settings.strength = v; if (final) this._rerender(); }),
      el('div', { class: 'chips-row' }, reset),
    );
  };

  // ---------- Làm đẹp ----------
  P._tapBeauty = function () {
    if (!this.session.hasSkin && !this.faces.length) { toast(t('ed.no_face')); return; }
    this.o.beauty = next(BEAUTY_LEVELS, this.o.beauty); settings.beauty = this.o.beauty;
    this._rerender(); this._tools();
  };

  // ---------- Nền ----------
  P._canMask = function () { return this.session.hasSubjectMask || this.session.hasPerson; };
  P._tapBg = function () {
    if (!this._canMask()) { toast(t('g.find_subject')); return; }
    const b = this.o.bg;
    b.mode = next(['none', 'bokeh', 'replace'], ['none', 'bokeh', 'replace'].includes(b.mode) ? b.mode : 'replace');
    if (b.mode === 'replace' && !b.backdrop) b.backdrop = suggestBackdrop({ scene: this.scene, date: new Date() });
    this.bgImage = null;
    this._rerender(); this._tools();
  };
  P._moreBg = function () {
    if (!this._canMask()) { toast(t('g.find_subject')); return; }
    const b = this.o.bg;
    const kids = [];
    if (b.mode === 'bokeh' || b.mode === 'strong') kids.push(slider(t('ed.level'), b.amount, (v, final) => { b.amount = v; settings.bgAmount = v; if (final) this._rerender(); }));
    const row = el('div', { class: 'chips-row' });
    const chip = (label, fn) => { const c = el('button', { class: 'chip' }, label); c.onclick = fn; row.append(c); };
    if (b.mode === 'replace') {
      chip(t('ed.next_bg'), () => { const ids = BACKDROPS.map((x) => x.id); b.backdrop = next(ids, b.backdrop); this.bgImage = null; this._rerender(); });
      chip(t('bg.pick'), async () => {
        const f = await this.app.pickFile('#file-bg');
        if (!f) return;
        this.bgImage = drawToCanvas(await blobToBitmap(f), null, 2048);
        this._rerender();
      });
    }
    chip(t('bg.transparent'), () => { b.mode = 'transparent'; this._rerender(); this._tools(); this._moreBg(); });
    if (b.mode === 'transparent') chip(t('ui.make_sticker'), () => this._makeSticker());
    if (b.mode !== 'none') chip(t('ui.fix_edge'), () => this._startBrush());
    kids.push(row);
    this._showMore(...kids);
  };

  // ---------- Trang trí ----------
  P._tapDeco = function () {
    const d = this.deco;
    if (hasDeco(d)) {
      const pal = d.palette;
      this.deco = newDeco(); this.deco.palette = pal;
    } else {
      const s = suggestDeco({ scene: this.scene || 'other', people: this.people || 0, date: new Date(), place: d.frameText && d.frameText.title });
      if (s.frame) d.frame = s.frame;
      if (s.ar && this.faces.length) d.ar = s.ar;
      const W = this.view.width, H = this.view.height;
      for (const id of (s.stickers || []).slice(0, 2)) addItem(d, { kind: 'static', id }, { W, H, faces: this.faces.map((f) => f.box), saliency: this.A && this.A.sal });
    }
    this._compose(); this.layer.draw(); this._tools();
  };

  // ---------- Xoá vật thể ----------
  // Chạm: tự tìm người lạ phía sau và xoá luôn; rồi vào chế độ tô (tô lên vật nào, nhấc tay là xoá vật đó).
  // Làm trên ảnh đã sửa nghiêng S (trước khi cắt) để đổi khung sau vẫn giữ kết quả.
  P._tapErase = async function () {
    if (this.erase) { this._endErase(); return; }
    this.erase = { cur: null };
    this.layer.enabled = false;
    this._eraseBar();
    this._tools();
    if (this._autoErased) { toast(t('ed.erase_paint')); return; }
    this._autoErased = true;
    let mask = null;
    try {
      const { suggestPassersby } = await import('../edit/inpaint.js');
      const r = this.vision.available ? await this.vision.detect(this.S, null, { face: true, seg: true }, { still: true, maxSide: 768 }) : null;
      if (r && r.seg) mask = suggestPassersby(r.seg, r.faces || [], null);
    } catch (e) { console.warn(e); }
    if (mask) await this._inpaintS(mask, { width: mask.width, height: mask.height });
    else toast(t('ed.erase_paint'));
  };
  P._eraseBar = function () {
    const undo = el('button', { class: 'chip' }, t('ed.undo'));
    undo.disabled = !(this.eraseStack && this.eraseStack.length);
    undo.onclick = () => this._undoErase();
    const done = el('button', { class: 'btn primary sm' }, t('ui.done'));
    done.onclick = () => this._endErase();
    this._showMore(el('div', { class: 'chips-row' }, undo, done));
  };
  P._endErase = function () {
    this.erase = null;
    this.layer.enabled = true;
    ctx2d(this.layerC).clearRect(0, 0, this.layerC.width, this.layerC.height);
    this._tools(); this._compose();
  };
  /** mask (Uint8Array 255 = xoá, có width/height) theo hệ toạ độ S. */
  P._inpaintS = async function (mask, size) {
    busy('#ed-busy', true, t('ed.erasing'));
    try {
      const { inpaint } = await import('../edit/inpaint.js');
      const m = mask.width ? mask : Object.assign(mask, size);
      const out = await inpaint(this.S, m, { onProgress: (p) => busy('#ed-busy', true, t('ed.erasing') + ' ' + Math.round(p * 100) + '%') });
      (this.eraseStack = this.eraseStack || []).push(this.S);
      if (this.eraseStack.length > 4) { const old = this.eraseStack.shift(); if (old !== this.base) freeCanvas(old); }
      if (this.C === this.S) this.C = null; // S cũ nằm trong ngăn hoàn tác, đừng để _buildSession giải phóng
      this.S = out;
      this.eraseN = (this.eraseN || 0) + 1;
      this.erased = true;
      await this._buildSession(); await this._render();
    } catch (e) { if (!isAbort(e)) { console.warn(e); toast(String(e.message || e)); } }
    busy('#ed-busy', false);
    if (this.erase) this._eraseBar();
    this._tools();
  };
  P._undoErase = async function () {
    const st = this.eraseStack;
    if (!st || !st.length) return;
    const prev = st.pop();
    if (this.C === this.S) this.C = null;
    if (this.S !== this.base) freeCanvas(this.S);
    this.S = prev;
    this.eraseN = Math.max(0, (this.eraseN || 1) - 1);
    this.erased = this.eraseN > 0;
    busy('#ed-busy', true);
    try { await this._buildSession(); await this._render(); } catch (e) { if (!isAbort(e)) console.warn(e); }
    busy('#ed-busy', false);
    if (this.erase) this._eraseBar();
    this._tools();
  };
  /** Nét tô (chuẩn hoá theo khung xem) → mặt nạ theo S → xoá. */
  P._eraseStroke = async function (points, radius) {
    const c = this._contentNorm();
    const r = this.useCrop && this.crop.rect ? this.crop.rect : { x: 0, y: 0, w: 1, h: 1 };
    const W = this.S.width, H = this.S.height;
    const k = Math.min(1, 1024 / Math.max(W, H));
    const mw = Math.max(8, Math.round(W * k)), mh = Math.max(8, Math.round(H * k));
    const mc = makeCanvas(mw, mh), g = ctx2d(mc, true);
    g.fillStyle = '#000'; g.fillRect(0, 0, mw, mh);
    g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
    g.lineWidth = Math.max(4, radius * 2 / c.w * r.w * mw);
    g.beginPath();
    points.forEach((p, i) => {
      const x = (r.x + (p.x - c.x) / c.w * r.w) * mw, y = (r.y + (p.y - c.y) / c.h * r.h) * mh;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    });
    if (points.length === 1) g.lineTo((r.x + (points[0].x - c.x) / c.w * r.w) * mw + 0.1, (r.y + (points[0].y - c.y) / c.h * r.h) * mh);
    g.stroke();
    const d = g.getImageData(0, 0, mw, mh).data;
    const m = new Uint8Array(mw * mh);
    for (let i = 0; i < m.length; i++) m[i] = d[i * 4] > 127 ? 255 : 0;
    freeCanvas(mc);
    ctx2d(this.layerC).clearRect(0, 0, this.layerC.width, this.layerC.height);
    await this._inpaintS(Object.assign(m, { width: mw, height: mh }));
  };

  // ---------- Cắt ----------
  P._cropLabel = function () {
    const m = this.cropMode || 'auto';
    if (m === 'auto') return t('ui.auto');
    if (m === 'orig') return t('ui.original');
    const land = this.S && this.S.width > this.S.height;
    return land && m !== '1:1' ? m.split(':').reverse().join(':') : m;
  };
  P._tapCrop = async function () {
    if (!this.S) return;
    const mode = next(CROPS, this.cropMode || 'auto');
    this.cropMode = mode;
    if (mode === 'orig') this.useCrop = false;
    else if (mode === 'auto') { this.crop = this.crop0 || this.crop; this.useCrop = !!this.crop.changed; }
    else {
      // autoCrop xét cả tỉ lệ gốc và có thể trả "không cắt" → lấy phương án đúng tỉ lệ đã chọn, không có thì cắt giữa
      const ar = this.S.width / this.S.height, v = ASPECT_VAL[mode] || 1;
      const want = ar >= 1 ? Math.max(v, 1 / v) : Math.min(v, 1 / v);
      const c = autoCrop(this.F, this.scene, ar, { aspects: [mode] });
      const hit = [c, ...(c.alternatives || [])].find((x) => x && x.rect && (x === c ? c.changed : true) && Math.abs(x.aspect - want) < 0.01);
      const rect = hit ? hit.rect : centerCrop(this.S.width, this.S.height, want);
      this.crop = { ...c, rect, aspect: want, changed: true }; this.useCrop = true;
    }
    busy('#ed-busy', true);
    try { await this._buildSession(); await this._render(); } catch (e) { if (!isAbort(e)) console.warn(e); }
    busy('#ed-busy', false);
    this._tools();
  };

  // ---------- Ảnh thẻ ----------
  P._cycleId = function () { const sp = this.special; sp.spec = next(ID_ORDER, sp.spec); this._fixIdBg(); this._idWarned = false; this._rerender(); this._tools(); };
  P._fixIdBg = function () { const sp = this.special, S = ID_SPEC_BY_ID[sp.spec]; if (!S.bg.includes(sp.bg)) sp.bg = S.bg[0]; };
  P._cycleIdBg = function () {
    const sp = this.special, S = ID_SPEC_BY_ID[sp.spec];
    if (S.bg.length < 2) { toast(t('id.bg_' + sp.bg)); return; }
    sp.bg = next(S.bg, sp.bg); this._rerender(); this._tools();
  };
  P._idSheet = function () {
    openSheet(t('id.title'), (body) => {
      body.append(chipRow(ID_ORDER.map((id) => ({ id, label: t(ID_SPEC_BY_ID[id].label) })), this.special.spec, (id) => {
        this.special.spec = id; this._fixIdBg(); this._idWarned = false; closeSheet(); this._rerender(); this._tools();
      }));
    });
  };
  P._printSheet = async function () {
    busy('#ed-busy', true);
    try {
      const full = await this.session.render(this._renderOpts());
      const photo = this._specialCanvas(full);
      if (!photo) return;
      const sheet = printSheet(photo, this.special.spec);
      const blob = await toBlob(sheet, 'image/jpeg', 0.95);
      freeCanvas(photo); freeCanvas(sheet);
      await shareOrDownload(blob, `AnhThe_10x15_${stamp(new Date())}.jpg`, 'Khung Vàng');
    } catch (e) { if (!isAbort(e)) { console.warn(e); toast(String(e.message || e)); } }
    finally { busy('#ed-busy', false); }
  };

  /** Ảnh ra của luồng riêng (ảnh thẻ / sản phẩm) từ bản đã chỉnh; null nếu không làm được. */
  P._specialCanvas = function (img) {
    const sp = this.special;
    if (!sp) return null;
    if (sp.kind === 'id') {
      const face = this.faces[0];
      if (!face) { if (!this._idWarned) { this._idWarned = true; toast(t('ed.no_face')); } return null; }
      const crop = idCrop(face, img.width, img.height, sp.spec);
      if (!crop) return null;
      if (!this._idWarned) {
        this._idWarned = true;
        const S = ID_SPEC_BY_ID[sp.spec];
        const warn = !crop.fits ? t('id.not_fit') : crop.tooSmall ? t('id.too_small') : !S.verified ? t('id.unverified') : '';
        if (warn) toast(warn, 3600);
      }
      const mask = this.session.hasPerson || this.session.hasSubjectMask ? this.session.getMask() : null;
      return renderIdPhoto(img, crop, sp.spec, { mask, bg: sp.bg });
    }
    if (sp.kind === 'product') {
      const mask = this.session.hasSubjectMask || this.session.hasPerson ? this.session.getMask() : null;
      const out = mask ? composeProduct(img, mask, { preset: sp.preset, bg: sp.bg }) : null;
      if (!out && !this._pdWarned) { this._pdWarned = true; toast(t('pd.no_subject'), 3600); }
      return out;
    }
    return null;
  };

  /** Tên tệp khi chia sẻ ảnh sản phẩm: đánh số lần lượt. */
  P._productName = function (ext) {
    const n = (settings.productN || 0);
    settings.productN = n + 1;
    return batchName('san-pham-' + stamp(new Date()).slice(0, 8), n, ext);
  };
}

/** Thiết lập luồng riêng khi mở editor: opts.tool = 'idphoto' | 'product'. */
export function specialFor(tool, recipe) {
  if (recipe && recipe.special) return { ...recipe.special };
  if (tool === 'idphoto') {
    const spec = ID_SPEC_BY_ID[settings.idSpec] ? settings.idSpec : 'vn_3x4';
    return { kind: 'id', spec, bg: ID_SPEC_BY_ID[spec].bg[0] };
  }
  if (tool === 'product') return { kind: 'product', preset: 'general', bg: 'white' };
  return null;
}

export { ID_SPECS };

function next(list, cur) { const i = list.indexOf(cur); return list[(i + 1) % list.length]; }

// Trang trí: khung + sticker theo mặt + sticker/chữ dán tự do. Dùng chung cho ảnh, video, camera, ghép ảnh.
import { el, clamp, vibrate, ctx2d } from '../util.js';
import { t, tr, getLang } from '../i18n.js';
import { AR_STICKERS, STATIC_STICKERS, drawArSticker, drawStaticSticker, drawTextSticker, measureSticker } from '../deco/stickers.js';
import { FRAMES, FRAME_GROUPS, frameLayout, drawFrame } from '../deco/frames.js';
import { suggestDeco, placeStickers } from '../deco/suggest.js';
import { listUserStickers } from '../store.js';
import { openSheet, closeSheet, tileGrid, section, chipRow, toast } from './shell.js';

export function newDeco() {
  return { frame: null, frameText: { title: '', date: '' }, palette: null, ar: null, items: [] };
}
export function hasDeco(d) { return !!(d && (d.frame || d.ar || d.items.length)); }
export function cloneDeco(d) { return JSON.parse(JSON.stringify({ ...d, palette: d.palette })); }

// ---------- sticker người dùng (ảnh tách nền) ----------
const userBitmaps = new Map();
export async function loadUserStickers() {
  try {
    const list = await listUserStickers();
    for (const s of list) if (!userBitmaps.has(s.id)) userBitmaps.set(s.id, await createImageBitmap(s.blob));
    return list;
  } catch (_) { return []; }
}
export function registerUserSticker(id, bitmap) { userBitmaps.set(id, bitmap); }

function drawUser(g, id, cx, cy, size, rot) {
  const b = userBitmaps.get(id);
  if (!b) return;
  const w = size, h = size * b.height / b.width;
  g.save(); g.translate(cx, cy); g.rotate(rot);
  g.shadowColor = 'rgba(0,0,0,0.3)'; g.shadowBlur = size * 0.04; g.shadowOffsetY = size * 0.015;
  g.drawImage(b, -w / 2, -h / 2, w, h);
  g.restore();
}

function itemSizePx(it, W) { return it.size * W; }
function drawItem(g, it, W, H) {
  const cx = it.cx * W, cy = it.cy * H, s = itemSizePx(it, W);
  if (it.kind === 'text') drawTextSticker(g, it.text, cx, cy, s, it.rot, it.style || 'bold', it.color || '#FFFFFF');
  else if (it.kind === 'user') drawUser(g, it.id, cx, cy, s, it.rot);
  else drawStaticSticker(g, it.id, cx, cy, s, it.rot);
}

/** Khung nội dung (px) trong ảnh ra W×H. */
export function contentRect(deco, W, H) {
  if (deco && deco.frame) { try { return frameLayout(deco.frame, W, H).content; } catch (_) { /* */ } }
  return { x: 0, y: 0, w: W, h: H };
}

/**
 * Vẽ toàn bộ: nội dung → sticker theo mặt → khung → sticker/chữ.
 * drawContent(g, rect) vẽ ảnh/video vào rect (px). faces chuẩn hoá theo NỘI DUNG.
 */
export function renderDecorated(g, W, H, drawContent, deco, { faces = null, t: time = 0 } = {}) {
  const c = contentRect(deco, W, H);
  if (deco && deco.frame) { g.fillStyle = (deco.palette && deco.palette.light) || '#fff'; g.fillRect(0, 0, W, H); }
  drawContent(g, c);
  if (!deco) return c;
  if (deco.ar && faces && faces.length) {
    g.save();
    g.beginPath(); g.rect(c.x, c.y, c.w, c.h); g.clip();
    g.translate(c.x, c.y);
    for (const f of faces) { try { drawArSticker(g, deco.ar, f, { w: c.w, h: c.h, t: time }); } catch (_) { /* */ } }
    g.restore();
  }
  if (deco.frame) {
    try { drawFrame(g, deco.frame, W, H, { palette: deco.palette || undefined, text: deco.frameText, lang: getLang(), t: time }); } catch (_) { /* */ }
  }
  for (const it of deco.items) { try { drawItem(g, it, W, H); } catch (_) { /* */ } }
  return c;
}

// ---------- lớp tương tác: kéo / chụm xoay / giữ để xoá ----------
export class StickerLayer {
  /**
   * @param layer canvas phủ lên khung xem
   * @param getDeco () => deco
   * @param onChange () => void  (vẽ lại)
   */
  constructor(layer, getDeco, onChange) {
    this.c = layer; this.g = layer.getContext('2d');
    this.getDeco = getDeco; this.onChange = onChange;
    this.sel = -1; this.ptrs = new Map(); this.enabled = true;
    this.start = null; this.lpTimer = 0;
    layer.addEventListener('pointerdown', (e) => this._down(e));
    layer.addEventListener('pointermove', (e) => this._move(e));
    layer.addEventListener('pointerup', (e) => this._up(e));
    layer.addEventListener('pointercancel', (e) => this._up(e));
  }
  _norm(e) { const r = this.c.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, W: r.width, H: r.height }; }
  hit(p) {
    const d = this.getDeco(); if (!d) return -1;
    for (let i = d.items.length - 1; i >= 0; i--) {
      const it = d.items[i];
      const s = it.size * p.W;
      let w = s, h = s;
      try { const m = measureSticker({ type: it.kind === 'text' ? 'text' : 'static', id: it.id, text: it.text, size: s, style: it.style }); if (m && m.w) { w = m.w; h = m.h; } } catch (_) { /* */ }
      // vào hệ của item (bỏ xoay)
      const dx = (p.x - it.cx) * p.W, dy = (p.y - it.cy) * p.H;
      const c = Math.cos(-it.rot), sn = Math.sin(-it.rot);
      const lx = dx * c - dy * sn, ly = dx * sn + dy * c;
      if (Math.abs(lx) < w / 2 + 12 && Math.abs(ly) < h / 2 + 12) return i;
    }
    return -1;
  }
  _down(e) {
    if (!this.enabled) return;
    const p = this._norm(e);
    if (this.ptrs.size === 0) {
      const i = this.hit(p);
      this.sel = i;
      if (i < 0) { this.draw(); return; } // để sự kiện cho lớp dưới (giữ xem gốc)
      e.stopPropagation();
      clearTimeout(this.lpTimer);
      this.lpTimer = setTimeout(() => {
        const d = this.getDeco();
        if (this.sel >= 0 && !this.moved) { d.items.splice(this.sel, 1); this.sel = -1; vibrate(30); this.onChange(); this.draw(); }
      }, 650);
      this.moved = false;
    }
    if (this.sel < 0) return;
    this.c.setPointerCapture(e.pointerId);
    this.ptrs.set(e.pointerId, p);
    const d = this.getDeco(); const it = d.items[this.sel];
    this.start = { it: { ...it }, pts: [...this.ptrs.values()].map((q) => ({ ...q })) };
  }
  _move(e) {
    if (!this.ptrs.has(e.pointerId) || this.sel < 0) return;
    const p = this._norm(e);
    this.ptrs.set(e.pointerId, p);
    const d = this.getDeco(); const it = d.items[this.sel]; const s0 = this.start;
    const pts = [...this.ptrs.values()];
    if (pts.length === 1 && s0.pts.length >= 1) {
      const dx = pts[0].x - s0.pts[0].x, dy = pts[0].y - s0.pts[0].y;
      if (Math.hypot(dx * p.W, dy * p.H) > 6) { this.moved = true; clearTimeout(this.lpTimer); }
      it.cx = clamp(s0.it.cx + dx, 0, 1); it.cy = clamp(s0.it.cy + dy, 0, 1);
    } else if (pts.length >= 2 && s0.pts.length >= 2) {
      this.moved = true; clearTimeout(this.lpTimer);
      const a0 = s0.pts[0], b0 = s0.pts[1], a = pts[0], b = pts[1];
      const d0 = Math.hypot((b0.x - a0.x) * p.W, (b0.y - a0.y) * p.H), d1 = Math.hypot((b.x - a.x) * p.W, (b.y - a.y) * p.H);
      const r0 = Math.atan2((b0.y - a0.y) * p.H, (b0.x - a0.x) * p.W), r1 = Math.atan2((b.y - a.y) * p.H, (b.x - a.x) * p.W);
      it.size = clamp(s0.it.size * (d1 / (d0 || 1)), 0.04, 1.2);
      it.rot = s0.it.rot + (r1 - r0);
      it.cx = clamp(s0.it.cx + ((a.x + b.x) - (a0.x + b0.x)) / 2, 0, 1);
      it.cy = clamp(s0.it.cy + ((a.y + b.y) - (a0.y + b0.y)) / 2, 0, 1);
    }
    this.onChange(); this.draw();
  }
  _up(e) {
    clearTimeout(this.lpTimer);
    this.ptrs.delete(e.pointerId);
    if (this.ptrs.size && this.sel >= 0) {
      const d = this.getDeco();
      this.start = { it: { ...d.items[this.sel] }, pts: [...this.ptrs.values()].map((q) => ({ ...q })) };
    }
  }
  resize() {
    const r = this.c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.c.width = Math.max(1, Math.round(r.width * dpr)); this.c.height = Math.max(1, Math.round(r.height * dpr));
    this.draw();
  }
  /** Chỉ vẽ khung chọn (nội dung đã vẽ ở canvas dưới). */
  draw() {
    const g = this.g, W = this.c.width, H = this.c.height;
    g.clearRect(0, 0, W, H);
    const d = this.getDeco();
    if (!d || this.sel < 0 || !d.items[this.sel]) return;
    const it = d.items[this.sel];
    const s = it.size * W;
    let w = s, h = s;
    try { const m = measureSticker({ type: it.kind === 'text' ? 'text' : 'static', id: it.id, text: it.text, size: s, style: it.style }); if (m && m.w) { w = m.w; h = m.h; } } catch (_) { /* */ }
    g.save(); g.translate(it.cx * W, it.cy * H); g.rotate(it.rot);
    g.setLineDash([6, 5]); g.strokeStyle = 'rgba(255,214,102,0.95)'; g.lineWidth = 2;
    g.strokeRect(-w / 2 - 6, -h / 2 - 6, w + 12, h + 12);
    g.restore();
  }
  clearSel() { this.sel = -1; this.draw(); }
}

// ---------- thêm sticker ở chỗ trống ----------
export function addItem(deco, item, ctx = {}) {
  const avoid = [...(ctx.faces || [])];
  for (const it of deco.items) avoid.push({ x: it.cx - it.size / 2, y: it.cy - it.size / 2, w: it.size, h: it.size });
  let pos = null;
  try { pos = placeStickers(1, { w: ctx.W || 1000, h: ctx.H || 1000, faces: avoid, saliency: ctx.saliency || undefined })[0]; } catch (_) { /* */ }
  const it = { rot: 0, size: 0.22, cx: 0.5, cy: 0.5, ...item };
  if (pos) { it.cx = pos.cx; it.cy = pos.cy; it.rot = item.kind === 'text' ? 0 : pos.rot; if (item.kind !== 'text') it.size = Math.max(0.12, pos.size); }
  deco.items.push(it);
  return it;
}

// ---------- thumbnails ----------
function thumbAR(id) {
  return (cv) => {
    const g = ctx2d(cv);
    const W = cv.width, H = cv.height;
    g.fillStyle = '#2a2a35'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#e8c4a8'; g.beginPath(); g.ellipse(W / 2, H * 0.56, W * 0.24, H * 0.3, 0, 0, Math.PI * 2); g.fill();
    drawArSticker(g, id, { landmarks: null, box: { x: 0.26, y: 0.26, w: 0.48, h: 0.6 } }, { w: W, h: H, t: 0.4 });
  };
}
function thumbStatic(id) {
  return (cv) => { const g = ctx2d(cv); drawStaticSticker(g, id, cv.width / 2, cv.height / 2, cv.width * 0.72, 0); };
}
function thumbUser(id) { return (cv) => { drawUser(ctx2d(cv), id, cv.width / 2, cv.height / 2, cv.width * 0.8, 0); }; }
function thumbFrame(id, aspect = 0.8) {
  return (cv) => {
    const g = ctx2d(cv);
    const W = cv.width, H = cv.height;
    const fw = aspect < 1 ? H * aspect : W, fh = aspect < 1 ? H : W / aspect;
    g.save(); g.translate((W - fw) / 2, (H - fh) / 2);
    const c = frameLayout(id, fw, fh).content;
    g.fillStyle = '#fff'; g.fillRect(0, 0, fw, fh);
    const gr = g.createLinearGradient(0, c.y, 0, c.y + c.h);
    gr.addColorStop(0, '#8fb8e8'); gr.addColorStop(0.6, '#d9c6a3'); gr.addColorStop(1, '#7a8f5a');
    g.fillStyle = gr; g.fillRect(c.x, c.y, c.w, c.h);
    drawFrame(g, id, fw, fh, { lang: getLang(), text: { title: 'Đà Lạt', date: '28.12' }, t: 0 });
    g.restore();
  };
}

/**
 * Sheet Trang trí. opts: {deco, onChange, faces, saliency, W, H, live (camera: chỉ AR+khung+sticker), scene, people, aspect}
 */
export async function openDecorSheet(opts) {
  const deco = opts.deco;
  const userList = await loadUserStickers();
  let tab = 'sticker';
  const build = (body) => {
    body.innerHTML = '';
    const top = el('div', { class: 'chips-row' });
    const mk = (id, label) => {
      const b = el('button', { class: 'chip' + (tab === id ? ' is-on' : '') }, label);
      b.onclick = () => { tab = id; build(body); };
      return b;
    };
    const sug = el('button', { class: 'chip' }, '✨ ' + t('ui.suggest'));
    sug.onclick = () => {
      const s = suggestDeco({ scene: opts.scene || 'other', people: opts.people || 0, date: new Date(), place: deco.frameText.title });
      if (s.frame) deco.frame = s.frame;
      if (s.ar && opts.hasFaces) deco.ar = s.ar;
      if (!opts.live) {
        deco.items = deco.items.filter((x) => x.kind === 'text');
        for (const id of (s.stickers || []).slice(0, 3)) addItem(deco, { kind: 'static', id }, opts);
      }
      opts.onChange();
      build(body);
    };
    const none = el('button', { class: 'chip' }, t('ui.none'));
    none.onclick = () => { deco.frame = null; deco.ar = null; deco.items = []; opts.onChange(); build(body); };
    top.append(mk('sticker', t('ui.stickers')), mk('frame', t('ui.frames')), sug, none);
    body.append(top);
    if (tab === 'sticker') {
      const arItems = [{ id: '__none', label: t('ui.none'), draw: (cv) => { const g = ctx2d(cv); g.strokeStyle = '#666'; g.lineWidth = 6; g.beginPath(); g.arc(cv.width / 2, cv.height / 2, cv.width * 0.25, 0, 7); g.moveTo(cv.width * 0.32, cv.height * 0.68); g.lineTo(cv.width * 0.68, cv.height * 0.32); g.stroke(); } },
        ...AR_STICKERS.map((s) => ({ id: s.id, label: tr(s.name), draw: thumbAR(s.id) }))];
      body.append(section(t('ui.face_stickers'), tileGrid(arItems, deco.ar || '__none', (id) => { deco.ar = id === '__none' ? null : id; opts.onChange(); })));
      if (userList.length) {
        body.append(section('★', tileGrid(userList.map((u) => ({ id: u.id, label: '', draw: thumbUser(u.id), toggle: false })), null, (id) => {
          addItem(deco, { kind: 'user', id, size: 0.3 }, opts); opts.onChange(); toast('+1');
        })));
      }
      body.append(section(t('ui.stickers'), tileGrid(STATIC_STICKERS.map((s) => ({ id: s.id, label: tr(s.name), draw: thumbStatic(s.id), toggle: false })), null, (id) => {
        addItem(deco, { kind: 'static', id }, opts); opts.onChange(); toast('+1');
      })));
      // chữ
      const input = el('input', { class: 'text-input', type: 'text', maxlength: '60', enterkeyhint: 'done', autocomplete: 'off' });
      input.setAttribute('placeholder', t('ui.text_ph'));
      let style = 'bold', color = '#FFFFFF';
      const colors = ['#FFFFFF', '#111111', '#FFD666', '#FF6B8B', '#7FD8FF', '#9BE58A'];
      const sw = el('div', { class: 'chips-row' }, ...colors.map((c) => {
        const b = el('button', { class: 'swatch' + (c === color ? ' is-on' : ''), style: { background: c }, 'aria-label': c });
        b.onclick = () => { color = c; sw.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('is-on', x === b)); };
        return b;
      }));
      const styles = chipRow([{ id: 'bold', label: 'Aa' }, { id: 'script', label: '𝒜𝒶' }, { id: 'round', label: 'Aa●' }, { id: 'mono', label: 'A_a' }], style, (s) => { style = s; });
      const add = el('button', { class: 'btn primary sm' }, t('ui.add_text'));
      add.onclick = () => {
        const v = input.value.trim();
        if (!v) { input.focus(); return; }
        addItem(deco, { kind: 'text', text: v, style, color, size: 0.08 }, opts);
        input.value = '';
        opts.onChange(); closeSheet();
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') add.click(); });
      body.append(section(t('ui.text'), el('div', { class: 'input-row' }, input, add), styles, sw));
    } else {
      const placeIn = el('input', { class: 'text-input', type: 'text', maxlength: '40', value: deco.frameText.title || '', autocomplete: 'off' });
      placeIn.setAttribute('placeholder', t('ui.place'));
      placeIn.addEventListener('input', () => {
        deco.frameText.title = placeIn.value.slice(0, 40);
        const d = new Date();
        deco.frameText.date = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
        opts.onChange();
      });
      body.append(section(t('ui.place'), el('div', { class: 'input-row' }, placeIn)));
      const asp = opts.aspect || 0.8;
      for (const gname of FRAME_GROUPS) {
        const list = FRAMES.filter((f) => f.group === gname);
        if (!list.length) continue;
        body.append(section(t('fg.' + gname), tileGrid(list.map((f) => ({ id: f.id, label: tr(f.name), draw: thumbFrame(f.id, asp) })), deco.frame, (id) => {
          deco.frame = deco.frame === id ? null : id;
          if (deco.frame && FRAMES.find((f) => f.id === id && f.needsText) && !deco.frameText.date) {
            const d = new Date();
            deco.frameText.date = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
          }
          opts.onChange();
        })));
      }
    }
  };
  openSheet(t('ui.deco'), build);
}

// Thư viện: lưới ảnh/video đã lưu (IndexedDB), chọn nhiều để xoá / ghép, mở ảnh/video cũ từ máy.
import { $, $$, el, blobToBitmap, fmtTime, isAbort } from '../util.js';
import { t } from '../i18n.js';
import { listItems, deleteItem } from '../store.js';
import { onScreen, back, toast } from './shell.js';

export class Gallery {
  constructor(app) {
    this.app = app;
    this.type = 'photo';
    this.selecting = false;
    this.sel = new Set();
    this.urls = [];
    $('#gl-back').addEventListener('click', () => back());
    $$('#gl-seg .seg-btn').forEach((b) => b.addEventListener('click', () => {
      this.type = b.dataset.type;
      $$('#gl-seg .seg-btn').forEach((x) => x.classList.toggle('is-on', x === b));
      this._setSelecting(false);
      this.load();
    }));
    $('#gl-select').addEventListener('click', () => this._setSelecting(!this.selecting));
    $('#gl-open-photo').addEventListener('click', () => this._openFromDevice());
    $('#gl-open-video').addEventListener('click', async () => {
      const f = await app.pickFile('#file-video');
      if (f) app.openVideo({ blob: f, mime: f.type, from: 'file' });
    });
    $('#gl-collage').addEventListener('click', async () => {
      const files = await app.pickFiles('#file-photo');
      if (files.length >= 2) app.openCollage(files.slice(0, 9));
      else if (files.length === 1) toast(t('ui.collage_need2'));
    });
    $('#gl-del').addEventListener('click', () => this._deleteSel());
    $('#gl-make').addEventListener('click', () => this._makeCollage());
    onScreen('gallery', () => this.load());
    onScreen('leave:gallery', () => { this._setSelecting(false); this._revoke(); $('#gl-grid').innerHTML = ''; });
  }

  _revoke() { for (const u of this.urls) URL.revokeObjectURL(u); this.urls = []; }

  async load() {
    this._revoke();
    const grid = $('#gl-grid');
    grid.innerHTML = '';
    let items = [];
    try { items = await listItems(this.type); } catch (e) { console.warn(e); }
    this.items = items;
    $('#gl-empty').hidden = items.length > 0;
    $('#gl-select').hidden = items.length === 0;
    const frag = document.createDocumentFragment();
    for (const it of items) {
      const url = it.thumb ? URL.createObjectURL(it.thumb) : null;
      if (url) this.urls.push(url);
      const cell = el('button', { class: 'gl-item', 'data-id': it.id, 'aria-label': new Date(it.created).toLocaleString() });
      if (url) cell.append(el('img', { src: url, alt: '', loading: 'lazy', decoding: 'async' }));
      if (it.type === 'video' && it.duration) cell.append(el('span', { class: 'badge', text: fmtTime(it.duration) }));
      else if (it.meta && it.meta.score != null) cell.append(el('span', { class: 'badge' + (it.meta.score >= 76 ? ' good' : ''), text: String(it.meta.score) }));
      cell.append(el('span', { class: 'sel', 'aria-hidden': 'true' }));
      cell.addEventListener('click', () => this._tap(it, cell));
      frag.append(cell);
    }
    grid.append(frag);
  }

  _setSelecting(on) {
    this.selecting = on;
    this.sel.clear();
    $('#gl-select').textContent = t(on ? 'ui.cancel' : 'ui.select');
    $('#gl-scroll').classList.toggle('selecting', on);
    $$('#gl-grid .gl-item').forEach((c) => c.classList.remove('is-sel'));
    this._syncBar();
  }

  _syncBar() {
    const n = this.sel.size;
    $('#gl-selbar').hidden = !this.selecting;
    $('#gl-selcount').textContent = t('ui.selected', { n });
    const mk = $('#gl-make');
    mk.textContent = t('ui.make_collage', { n });
    mk.hidden = this.type !== 'photo';
    mk.disabled = n < 2 || n > 9;
    $('#gl-del').disabled = n === 0;
  }

  async _tap(it, cell) {
    if (this.selecting) {
      if (this.sel.has(it.id)) this.sel.delete(it.id); else this.sel.add(it.id);
      cell.classList.toggle('is-sel', this.sel.has(it.id));
      this._syncBar();
      return;
    }
    if (it.type === 'video') { this.app.openVideo({ blob: it.blob, mime: it.mime, from: 'gallery', item: it }); return; }
    try {
      // có ảnh gốc + công thức → dựng lại từ gốc (chỉnh tiếp / về gốc bất cứ lúc nào)
      const source = await blobToBitmap(it.orig || it.blob);
      this.app.openEditor({ source, from: 'gallery', item: it, recipe: it.orig ? it.recipe || null : null });
    } catch (e) { if (!isAbort(e)) toast(String(e.message || e)); }
  }

  async _deleteSel() {
    if (!this.sel.size || !confirm(t('ui.delete_confirm'))) return;
    for (const id of this.sel) { try { await deleteItem(id); } catch (e) { console.warn(e); } }
    this._setSelecting(false);
    await this.load();
    const first = this.items && this.items[0];
    this.app.refreshThumb(first ? first.thumb : null);
  }

  _makeCollage() {
    const blobs = this.items.filter((x) => this.sel.has(x.id)).map((x) => x.blob);
    this._setSelecting(false);
    if (blobs.length >= 2) this.app.openCollage(blobs.slice(0, 9));
  }

  async _openFromDevice() {
    const files = await this.app.pickFiles('#file-photo');
    if (!files.length) return;
    if (files.length > 1) { this.app.openCollage(files.slice(0, 9)); return; }
    try {
      const source = await blobToBitmap(files[0]);
      this.app.openEditor({ source, from: 'file' });
    } catch (e) { toast(String(e.message || e)); }
  }
}

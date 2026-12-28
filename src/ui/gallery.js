// Thư viện: lưới ảnh/video đã lưu (IndexedDB), chọn nhiều để xoá / ghép, mở ảnh/video từ máy (+),
// thẻ thử thách hôm nay, thẻ dọn ảnh mờ/trùng (chỉ mục chạy nền khi rảnh).
import { $, $$, el, blobToBitmap, fmtTime, isAbort } from '../util.js';
import { t } from '../i18n.js';
import { listItems, deleteItem } from '../store.js';
import { onScreen, back, go, toast } from './shell.js';
import { unlockAudio } from '../video/export.js';
import { Indexer, cleanupOf, challengeState, lt } from './gallery-extras.js';

export class Gallery {
  constructor(app) {
    this.app = app;
    this.type = 'photo';
    this.selecting = false;
    this.sel = new Set();
    this.urls = [];
    this.items = [];
    this.remove = [];
    this.pending = null;
    this.merging = null;
    this.indexer = new Indexer(() => this._refreshClean());
    $('#gl-back').addEventListener('click', () => back());
    $$('#gl-seg .seg-btn').forEach((b) => b.addEventListener('click', () => {
      this.type = b.dataset.type;
      $$('#gl-seg .seg-btn').forEach((x) => x.classList.toggle('is-on', x === b));
      this._setSelecting(false);
      this.load();
    }));
    $('#gl-select').addEventListener('click', () => this._setSelecting(!this.selecting));
    $('#gl-add').addEventListener('click', () => this._openFromDevice());
    $('#gl-del').addEventListener('click', () => this._deleteSel());
    $('#gl-make').addEventListener('click', () => (this.type === 'video' ? this._mergeVideos() : this._makeCollage()));
    $('#gl-clean').addEventListener('click', () => this._startCleanup());
    $('#gl-challenge').addEventListener('click', () => {
      const { challenge } = challengeState();
      go('camera');
      toast(lt(challenge.tip), 4000);
    });
    $('#gl-busy-x').addEventListener('click', () => this.merging && this.merging.abort());
    window.addEventListener('kv:challenge', () => this._refreshChallenge());
    onScreen('gallery', () => this.load());
    onScreen('leave:gallery', () => {
      this.indexer.stop();
      if (this.merging) this.merging.abort();
      this._setSelecting(false); this._revoke(); $('#gl-grid').innerHTML = '';
    });
  }

  /** Gọi trước khi vào thư viện: tab ảnh, chế độ chọn, chọn sẵn n ảnh mới nhất (nút Ghép ở thanh dưới). */
  pickForCollage(n = 4) {
    this.pending = { collage: n };
    this.type = 'photo';
    $$('#gl-seg .seg-btn').forEach((x) => x.classList.toggle('is-on', x.dataset.type === 'photo'));
  }

  _revoke() { for (const u of this.urls) URL.revokeObjectURL(u); this.urls = []; }

  async load() {
    this._revoke();
    const grid = $('#gl-grid');
    grid.innerHTML = '';
    this.indexer.stop();
    const type = this.type;
    let items = [];
    try { items = await listItems(type); } catch (e) { console.warn(e); }
    if (type !== this.type) return; // đã đổi tab trong lúc đọc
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
    this._refreshChallenge();
    this._refreshClean();
    if (type === 'photo') this.indexer.run(items);
    const p = this.pending;
    this.pending = null;
    if (p && p.collage) this._preselect(items.slice(0, p.collage).map((x) => x.id));
  }

  /** Vào chế độ chọn với các id cho trước đã được đánh dấu. */
  _preselect(ids) {
    this._setSelecting(true);
    for (const id of ids) this.sel.add(id);
    $$('#gl-grid .gl-item').forEach((c) => c.classList.toggle('is-sel', this.sel.has(c.dataset.id)));
    this._syncBar();
  }

  _refreshChallenge() {
    const b = $('#gl-challenge');
    const show = this.type === 'photo' && !this.selecting;
    b.hidden = !show;
    if (show) {
      const { challenge, streak, doneToday } = challengeState();
      $('#gl-challenge-text').textContent = `🎯 ${lt(challenge.title)}${streak ? ` · 🔥${streak}` : ''}`;
      b.classList.toggle('done', doneToday);
      b.setAttribute('aria-label', `${lt('ch.today')}: ${lt(challenge.title)}`);
    }
    this._syncTop();
  }

  _refreshClean() {
    const b = $('#gl-clean');
    this.remove = this.type === 'photo' ? cleanupOf(this.items).remove : [];
    const n = this.remove.length;
    b.hidden = !n || this.selecting;
    if (n) { b.textContent = lt('lib.cleanup_n', { n }); b.setAttribute('aria-label', lt('lib.remove_n', { n })); }
    this._syncTop();
  }

  _syncTop() { $('#gl-top').hidden = $('#gl-challenge').hidden && $('#gl-clean').hidden; }

  _startCleanup() {
    const ids = new Set(this.items.map((x) => x.id));
    const pick = this.remove.filter((id) => ids.has(id));
    if (pick.length) this._preselect(pick);
  }

  _setSelecting(on) {
    this.selecting = on;
    this.sel.clear();
    $('#gl-select').textContent = t(on ? 'ui.cancel' : 'ui.select');
    $('#gl-scroll').classList.toggle('selecting', on);
    $('#gl-add').hidden = on;
    $$('#gl-grid .gl-item').forEach((c) => c.classList.remove('is-sel'));
    this._syncBar();
    this._refreshChallenge();
    $('#gl-clean').hidden = on || !this.remove.length;
    this._syncTop();
  }

  _syncBar() {
    const n = this.sel.size;
    $('#gl-selbar').hidden = !this.selecting;
    $('#gl-selcount').textContent = t('ui.selected', { n });
    const mk = $('#gl-make');
    const video = this.type === 'video';
    mk.textContent = video ? lt('lib.merge_videos', { n }) : t('ui.make_collage', { n });
    mk.disabled = video ? n < 2 || n > 4 : n < 2 || n > 9;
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
    this.indexer.stop();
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

  /** Ghép 2–4 video đã chọn (theo thứ tự chọn) thành một video chia ô, rồi mở màn sửa video. */
  async _mergeVideos() {
    if (this.merging) return;
    const byId = new Map(this.items.map((x) => [x.id, x]));
    const clips = [...this.sel].map((id) => byId.get(id)).filter((x) => x && x.blob).map((x) => x.blob).slice(0, 4);
    if (clips.length < 2) return;
    try { unlockAudio(); } catch (_) { /* không có tiếng thì vẫn ghép hình */ }
    const ac = new AbortController();
    this.merging = ac;
    const txt = $('#gl-busy-text');
    txt.textContent = t('ui.processing');
    $('#gl-busy').hidden = false;
    try {
      const { exportCollage } = await import('../video/collage.js');
      const out = await exportCollage(clips, {
        signal: ac.signal,
        onProgress: (p) => { txt.textContent = `${t('ui.processing')} ${Math.round(p * 100)}%`; },
      });
      const blob = out instanceof Blob ? out : out && out.blob;
      if (!blob) throw new Error('empty');
      this._setSelecting(false);
      this.app.openVideo({ blob, mime: (out && out.mime) || blob.type, from: 'gallery' });
    } catch (e) {
      if (!isAbort(e)) { console.warn('[gallery] merge', e); toast(lt('lib.merge_failed')); }
    } finally {
      if (this.merging === ac) this.merging = null;
      $('#gl-busy').hidden = true;
    }
  }

  /** Nút +: tab ảnh → 1 ảnh mở sửa, nhiều ảnh → ghép; tab video → mở sửa video. */
  async _openFromDevice() {
    if (this.type === 'video') {
      const f = await this.app.pickFile('#file-video');
      if (f) this.app.openVideo({ blob: f, mime: f.type, from: 'file' });
      return;
    }
    const files = await this.app.pickFiles('#file-photo');
    if (!files.length) return;
    if (files.length > 1) { this.app.openCollage(files.slice(0, 9)); return; }
    try {
      const source = await blobToBitmap(files[0]);
      this.app.openEditor({ source, from: 'file' });
    } catch (e) { toast(String(e.message || e)); }
  }
}

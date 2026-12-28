// Chế độ Chân dung chuyên nghiệp: kiểu khung (headshot → môi trường), góc mặt/thân, ánh sáng trên mặt,
// biểu cảm (chỉ chụp khi mắt mở), chụp chùm cho nhóm + ghép mặt đẹp nhất. Tự động là chính.
import { $, sleep, drawToCanvas, freeCanvas } from '../util.js';
import { t } from '../i18n.js';
import { settings } from '../store.js';
import { SHOTS, suggestShot } from '../portrait/shots.js';
import { portraitGuide } from '../portrait/guide.js';
import { pickBestFrame, compositeBestFaces } from '../portrait/group.js';
import { openSheet, closeSheet, section, chipRow, cardRow, toast } from './shell.js';
import { beautyItems, portraitPresetItems } from './pickers.js';

const SHOT_IDS = () => (Array.isArray(SHOTS) ? SHOTS.map((s) => s.id || s) : Object.keys(SHOTS));

export class PortraitMode {
  constructor(screen) {
    this.s = screen;            // CameraScreen
    this.shot = null;           // kiểu khung đang dùng
    this.autoShot = true;       // tự chọn kiểu khung
    this.res = null;
    this._sugg = { id: null, since: 0 };
    this.zoomSuggest = null;
    if (settings.portraitShot && settings.portraitShot !== 'auto') { this.shot = settings.portraitShot; this.autoShot = false; }
    if (!settings.portraitPreset) settings.portraitPreset = 'natural';
  }

  get preset() { return settings.portraitPreset || 'natural'; }

  /** Gộp kết quả chân dung vào res của bố cục. Trả {ready gate, tips}. */
  update(A, res, now) {
    const face = A.faces && A.faces[0] ? A.faces[0] : null;
    const pose = A.poses && A.poses[0] ? A.poses[0] : null;
    if (!face && !pose) { this.res = null; this._setZoomChip(null); return { gate: false }; }
    // kiểu khung tự động có độ trễ 1 s để khỏi nhảy
    if (this.autoShot) {
      let id = null;
      try { id = suggestShot({ face, pose }); } catch (_) { /* */ }
      if (id && typeof id === 'object') id = id.id;
      if (id && id !== this.shot) {
        if (this._sugg.id !== id) this._sugg = { id, since: now };
        else if (now - this._sugg.since > 1000 || !this.shot) { this.shot = id; this._syncChip(); }
      }
    }
    let r = null;
    try {
      r = portraitGuide({
        face, pose, faces: A.faces || [],
        luma: this.s._lastFrame || null,
        sensors: this.s._sensors(),
        shot: this.shot || 'half',
        zoom: this.s.cam.zoomCaps,
        facing: this.s.cam.facing,
      });
    } catch (e) { console.warn(e); }
    this.res = r;
    if (!r) return { gate: true };
    // điểm: nửa bố cục chung, nửa chân dung
    if (typeof r.score === 'number') res.score = Math.round(res.score * 0.45 + r.score * 0.55);
    for (const tp of r.tips || []) if (tp.key !== 'pt.good') res.tips.push({ ...tp, prio: (tp.prio || 0) + 5, portrait: true });
    this._setZoomChip(r.zoomSuggest || null);
    const exprOk = !r.expression || r.expression.ready !== false;
    return { gate: r.ready !== false && exprOk };
  }

  /** Nhãn kiểu khung + ánh sáng cho viên thuốc cảnh. */
  label() {
    const parts = [];
    if (this.shot) parts.push(t('ps.' + this.shot));
    const lp = this.res && this.res.light && this.res.light.pattern;
    if (lp) parts.push(t('pl.' + lp));
    return parts.join(' · ');
  }

  _syncChip() {
    const q = $('#q-shot span');
    if (q) q.textContent = this.shot ? t('ps.' + this.shot) : t('ui.shot');
    $('#q-shot') && $('#q-shot').classList.toggle('is-set', !this.autoShot);
  }

  _setZoomChip(z) {
    const b = $('#btn-zoom');
    if (!b) return;
    this.zoomSuggest = z;
    b.hidden = !z;
    if (z) b.textContent = (Math.round(z * 10) / 10) + '×';
  }

  async applyZoom() {
    if (!this.zoomSuggest) return;
    const ok = await this.s.cam.setZoom(this.zoomSuggest);
    if (!ok) toast(t('ui.zoom_manual', { z: Math.round(this.zoomSuggest * 10) / 10 }));
    this._setZoomChip(null);
  }

  // ---------- sheet ----------
  shotSheet() {
    openSheet(t('ui.shot'), (body) => {
      const items = [{ id: 'auto', label: t('ui.auto') }, ...SHOT_IDS().map((id) => ({ id, label: t('ps.' + id) }))];
      body.append(section(null, chipRow(items, this.autoShot ? 'auto' : this.shot, (id) => {
        if (id === 'auto') { this.autoShot = true; settings.portraitShot = 'auto'; }
        else { this.autoShot = false; this.shot = id; settings.portraitShot = id; }
        this._syncChip();
        closeSheet();
      })));
    });
  }

  presetSheet() {
    openSheet(t('ui.portrait_look'), (body) => {
      body.append(
        section(null, cardRow(portraitPresetItems(), this.preset, (id) => { settings.portraitPreset = id; this.s._applyLive(); })),
        section(t('ui.beauty'), cardRow(beautyItems(), settings.liveBeauty, (id) => { settings.liveBeauty = id; this.s._applyLive(); this.s._syncButtons(); })),
      );
    });
  }

  /** Ảnh chụp nhóm: chùm 5 khung, chọn khung mọi người mở mắt; không có thì ghép mặt đẹp nhất. */
  async captureGroup(vision, crop) {
    const cam = this.s.cam;
    const frames = [];
    for (let i = 0; i < 5; i++) {
      const c = drawToCanvas(cam.video, crop); // cùng hệ toạ độ với khung ngắm
      let faces = [];
      try {
        const r = await vision.detect(c, null, { face: true }, { still: true, maxSide: 640 });
        faces = (r && r.faces) || [];
      } catch (_) { /* */ }
      frames.push({ canvas: c, faces });
      if (i < 4) await sleep(90);
    }
    let out = null, note = null;
    try {
      const best = pickBestFrame(frames);
      const idx = typeof best === 'number' ? best : (best && best.index != null ? best.index : 0);
      const allOpen = best && typeof best === 'object' ? best.allOpen !== false : true;
      if (!allOpen) {
        const comp = compositeBestFaces(frames, idx);
        if (comp && comp.canvas && comp.replaced > 0) {
          out = comp.canvas;
          note = { replaced: comp.replaced, confidence: comp.confidence };
        }
      }
      if (!out) out = frames[idx].canvas;
    } catch (e) { console.warn(e); out = frames[0].canvas; }
    for (const f of frames) if (f.canvas !== out) freeCanvas(f.canvas);
    return { canvas: out, group: note };
  }
}

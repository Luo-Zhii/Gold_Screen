// Public API of the automatic photo-enhancement pipeline.
import { analyze } from './analyze.js';
import { GLRenderer } from './gl.js';
import { renderCPU } from './cpu.js';
import { buildUniforms, notesFor, normOpts, optsKey, coverXf, NOTE_KEYS, BEAUTY_LEVELS, BG_MODES } from './params.js';
import { analyzePortrait, drawCatchlights, portraitK, PRESET, PORTRAIT_PRESETS, portraitPresetSwatch } from './portrait.js';
import { TONES } from './tones.js';
import { fitSize, freeCanvas, abortError, throwIfAborted, readRGBA, lumaOf } from './util.js';
import { paintStrokes, composeMask, subjectCoefs, subjectBox, evalSubject, maskFrac } from './subject.js';
import { applyFly } from './masks.js';

export { TONES, NOTE_KEYS, BEAUTY_LEVELS, BG_MODES, PORTRAIT_PRESETS, portraitPresetSwatch };
export { liveSupported, liveSupportsLook, createLiveRenderer } from './live.js';

const imgMeans = new WeakMap();
function imageMean(img) {
  if (imgMeans.has(img)) return imgMeans.get(img);
  let m = null;
  try {
    const d = readRGBA(img, 0, 0, img.width, img.height, 32, 32);
    let y = 0, cb = 0, cr = 0;
    for (let i = 0; i < 1024; i++) {
      const r = d[i * 4] / 255, g = d[i * 4 + 1] / 255, b = d[i * 4 + 2] / 255, l = lumaOf(r, g, b);
      y += l; cb += (b - l) / 1.8556; cr += (r - l) / 1.5748;
    }
    m = [y / 1024, cb / 1024, cr / 1024];
  } catch (_) { m = null; }
  imgMeans.set(img, m);
  return m;
}


const PREVIEW_CACHE = 4;
const MAX_RENDER_AREA = 12.6e6; // iOS canvas / GL memory

function ensurePortrait(P, source) {
  if (P.portrait || P.portraitFailed) return;
  try { P.portrait = analyzePortrait(P, source); } catch (e) {
    console.warn('[edit] portrait analysis failed', e);
    P.portrait = null; P.portraitFailed = true;
  }
}

/**
 * Analyse once, render many times.
 * @param {HTMLCanvasElement|OffscreenCanvas|ImageBitmap} source
 * @param {{scene?:string, faces?:Array, seg?:object|null, portrait?:boolean, signal?:AbortSignal, onProgress?:(p:number)=>void}} ctx
 * @returns {Promise<EditSession>}
 */
export async function prepareEdit(source, ctx = {}) {
  if (!source || !(source.width > 0) || !(source.height > 0)) throw new TypeError('prepareEdit: invalid source');
  throwIfAborted(ctx.signal);
  const P = await analyze(source, ctx, ctx.onProgress);
  throwIfAborted(ctx.signal);
  if (ctx.portrait) ensurePortrait(P, source);
  try { ctx.onProgress && ctx.onProgress(1); } catch (_) { /* ignore */ }
  return new EditSession(source, P);
}

class EditSession {
  constructor(source, P) {
    this._src = source;
    this._P = P;
    this._gl = undefined;
    this._glFailed = false;
    this._seq = 0;
    this._queue = Promise.resolve();
    this._cache = new Map();
    this._disposed = false;
    this.blemishCount = P.blemishes.length;
    this.hasSkin = P.hasSkin;
    this.hasPerson = P.hasPerson;
    this.hasSubjectMask = P.hasSubjectMask;
    this.maskConfidence = P.maskConfidence; // 'high' person seg, 'low' saliency object mask, null none
    // Global fixes only (beauty off, no blur); use notesFor(opts) for the full list.
    this.notes = notesFor(P, { tone: 'natural', strength: 0.7, beauty: 'off', bg: { mode: 'none' } });
  }

  notesFor(opts) {
    if (this._disposed) return [];
    return notesFor(this._P, opts);
  }

  _getGL() {
    if (this._glFailed) return null;
    if (this._gl === undefined) {
      this._gl = GLRenderer.create();
      if (!this._gl) { this._glFailed = true; return null; }
    }
    return this._gl.usable ? this._gl : null;
  }

  /**
   * @param {{tone?:string, strength?:number, beauty?:'off'|'natural'|'medium'|'strong', bg?:{mode:string, amount?:number, color?:string, image?:CanvasImageSource}, bgBlur?:boolean, portrait?:{preset:'natural'|'studio'|'cinema'|'korean'|'bw_classic'|'linkedin'}}} opts
   *   portrait: the preset's tone replaces opts.tone; bg.mode 'none' becomes an automatic lens blur.
   * @param {{maxSide?:number}} [size]
   * @returns {Promise<HTMLCanvasElement>}
   */
  async render(opts, size = {}) {
    if (this._disposed) throw new Error('EditSession disposed');
    const o = normOpts(opts);
    const P = this._P;
    if (o.portrait) ensurePortrait(P, this._src); // lazily when prepareEdit had no portrait flag
    const maxSide = size && size.maxSide > 0 ? size.maxSide : 0;
    const { w, h } = fitSize(P.W, P.H, maxSide, MAX_RENDER_AREA);
    const key = `${optsKey(o)}|${w}x${h}`;
    const hit = this._cache.get(key);
    if (hit) {
      this._cache.delete(key); this._cache.set(key, hit);
      this._seq++; // newer request supersedes pending ones
      return hit;
    }
    const seq = ++this._seq;
    const prev = this._queue;
    let release;
    this._queue = new Promise((r) => { release = r; });
    try {
      await prev;
      const check = () => { if (seq !== this._seq || this._disposed) throw abortError(); };
      check();
      const img = o.bg.mode === 'replace' ? o.bg.image : null;
      const bgInfo = img ? { imgMean: imageMean(img), imgXf: coverXf(img.width, img.height, P.W / P.H) } : null;
      const U = buildUniforms(P, o, w, h, bgInfo);
      let out = null;
      const gl = this._getGL();
      if (gl) {
        try {
          out = await gl.render(P, U, this._src, w, h, `${o.strength}|${o.portrait ? o.portrait.preset : ''}`, check, img);
        } catch (e) {
          if (e && e.name === 'AbortError') throw e;
          if (!gl.lost) { // shader/driver failure → CPU for the rest of the session
            console.warn('[edit] WebGL path failed, using CPU', e);
            this._glFailed = true;
            gl.dispose();
            this._gl = null;
          }
          out = null;
        }
      }
      if (!out) out = await renderCPU(P, U, this._src, w, h, check, maxSide ? 1.2e6 : 3.2e6, img);
      if (seq !== this._seq || this._disposed) { freeCanvas(out); throw abortError(); }
      const pp = o.portrait ? PRESET[o.portrait.preset] : null;
      if (pp && P.portrait && P.portrait.catch.length) drawCatchlights(out, P.portrait.catch, pp.catch * portraitK(o.strength));
      if (maxSide) {
        this._cache.set(key, out);
        while (this._cache.size > PREVIEW_CACHE) this._cache.delete(this._cache.keys().next().value);
      }
      return out;
    } finally {
      release();
    }
  }

  /**
   * Manual subject-mask touch-up. strokes: [{points:[{x,y}], radius (fraction of width), add}].
   * Pass { reset: true } as second arg to clear previous edits first.
   */
  editMask(strokes, { reset = false } = {}) {
    if (this._disposed) return;
    const P = this._P;
    if (reset) P.subjEdit.fill(0);
    paintStrokes(P.subjEdit, P.mw, P.mh, strokes);
    const M = composeMask(P.subjAuto, P.subjEdit);
    P.coefB = subjectCoefs(M, P.guideM, P.mw, P.mh);
    applyFly(P.coefB, P.flyF);
    P.subjBox = subjectBox(M, P.mw, P.mh) || P.subjBox;
    P.maskVer++;
    P.hasSubjectMask = maskFrac(M) > 0.003;
    if (P.hasSubjectMask && !P.maskConfidence) P.maskConfidence = 'low';
    if (!P.hasSubjectMask && P.maskConfidence === 'low' && !P.subjAuto.some((v) => v > 0.5)) P.maskConfidence = null;
    this.hasSubjectMask = P.hasSubjectMask;
    this.maskConfidence = P.maskConfidence;
    if (P.portrait) P.portrait = null; // rebuilt from the edited mask on the next portrait render
    this._cache.clear(); // results are stale (canvases stay owned by caller)
  }

  /** Refined subject mask at mask resolution (0..255). */
  getMask() {
    if (this._disposed) return null;
    const P = this._P;
    return { width: P.mw, height: P.mh, data: evalSubject(P.coefB, P.guideM, P.mw * P.mh) };
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._seq++;
    if (this._gl) this._gl.dispose();
    this._gl = null;
    for (const c of this._cache.values()) freeCanvas(c);
    this._cache.clear();
    this._src = null;
    this._P = null;
  }
}

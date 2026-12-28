// Public API of the automatic photo-enhancement pipeline.
import { analyze } from './analyze.js';
import { GLRenderer } from './gl.js';
import { renderCPU } from './cpu.js';
import { buildUniforms, notesFor, normOpts, optsKey, NOTE_KEYS } from './params.js';
import { TONES } from './tones.js';
import { fitSize, freeCanvas, abortError, throwIfAborted } from './util.js';

export { TONES, NOTE_KEYS };

const PREVIEW_CACHE = 4;

/**
 * Analyse once, render many times.
 * @param {HTMLCanvasElement|OffscreenCanvas|ImageBitmap} source
 * @param {{scene?:string, faces?:Array, seg?:object|null, signal?:AbortSignal, onProgress?:(p:number)=>void}} ctx
 * @returns {Promise<EditSession>}
 */
export async function prepareEdit(source, ctx = {}) {
  if (!source || !(source.width > 0) || !(source.height > 0)) throw new TypeError('prepareEdit: invalid source');
  throwIfAborted(ctx.signal);
  const P = await analyze(source, ctx, ctx.onProgress);
  throwIfAborted(ctx.signal);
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
    // Global fixes only (beauty off, no blur); use notesFor(opts) for the full list.
    this.notes = notesFor(P, { tone: 'natural', strength: 0.7, beauty: 'off', bgBlur: false });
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
   * @param {{tone?:string, strength?:number, beauty?:'off'|'light'|'medium', bgBlur?:boolean}} opts
   * @param {{maxSide?:number}} [size]
   * @returns {Promise<HTMLCanvasElement>}
   */
  async render(opts, size = {}) {
    if (this._disposed) throw new Error('EditSession disposed');
    const o = normOpts(opts);
    const P = this._P;
    const maxSide = size && size.maxSide > 0 ? size.maxSide : 0;
    const { w, h } = fitSize(P.W, P.H, maxSide);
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
      const U = buildUniforms(P, o, w, h);
      let out = null;
      const gl = this._getGL();
      if (gl) {
        try {
          out = await gl.render(P, U, this._src, w, h, String(o.strength), check);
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
      if (!out) out = await renderCPU(P, U, this._src, w, h, check, maxSide ? 1.2e6 : 3.2e6);
      if (seq !== this._seq || this._disposed) { freeCanvas(out); throw abortError(); }
      if (maxSide) {
        this._cache.set(key, out);
        while (this._cache.size > PREVIEW_CACHE) this._cache.delete(this._cache.keys().next().value);
      }
      return out;
    } finally {
      release();
    }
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

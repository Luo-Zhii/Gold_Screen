// Render pass: real-time playback -> (stabilise crop) -> live renderer / 2D fallback -> decorate -> MediaRecorder.
// Audio needs a running AudioContext: call unlockAudio() synchronously in the tap that starts the export
// (iOS Safari). Unmuted <video> playback also needs that gesture on Safari; when it is refused the audio
// is decoded separately (decodeAudioData) and played into the recording in sync with the muted video.
import { createLiveRenderer, liveSupported } from '../edit/index.js';
import { makeCanvas, ctx2d, freeCanvas, isIOS, clamp, toBlob } from '../util.js';
import { grab, sharpness } from '../analysis/frame.js';
import { pickMime, canvasStreamWithAudio, Recorder } from './recorder.js';
import { openVideo, seekTo, frameLoop, checkSignal, abortErr, audioContext, unlockAudio } from './media.js';
import { analyzeVideo, correctionAt, STAB_ZOOM } from './stabilize.js';

export { unlockAudio };

const FULL = { x: 0, y: 0, w: 1, h: 1 };
const XFADE = 0.25;
const MAX_BUFFER_AUDIO_S = 300;

// 2D fallback tone approximations at strength 1.
const TONE_CSS = {
  natural: { c: 1.05, s: 1.08, b: 1.0, sep: 0, g: 0 },
  clear: { c: 1.1, s: 1.15, b: 1.03, sep: 0, g: 0 },
  warm: { c: 1.04, s: 1.1, b: 1.02, sep: 0.15, g: 0 },
  film: { c: 0.92, s: 0.85, b: 1.04, sep: 0.12, g: 0 },
  bw: { c: 1.15, s: 1, b: 1.0, sep: 0, g: 1 },
};
function cssFilter(tone, strength) {
  const p = TONE_CSS[tone] || TONE_CSS.natural, k = clamp(Number.isFinite(+strength) ? +strength : 0.7, 0, 1);
  const m = (v) => (1 + (v - 1) * k).toFixed(3);
  return `contrast(${m(p.c)}) saturate(${m(p.s)}) brightness(${m(p.b)}) sepia(${(p.sep * k).toFixed(3)}) grayscale(${p.g ? Math.max(k, 0.85).toFixed(3) : 0})`;
}

const even = (x) => Math.max(2, Math.round(x / 2) * 2);
const beautyOn = (b) => !!b && b !== 'off' && b !== 0;
const bgOn = (bg) => !!bg && (bg.mode ? bg.mode !== 'none' : !!bg.bgBlur);

/** Normalised source crop covering aspect `a`, zoomed, offset by correction (crop follows the jitter). */
function cropFor(sw, sh, a, zoom, corr) {
  const sa = sw / sh;
  let w = 1, h = 1;
  if (a > sa) h = sa / a; else w = a / sa;
  w /= zoom; h /= zoom;
  const x = clamp(0.5 - w / 2 - corr.dx, 0, 1 - w), y = clamp(0.5 - h / 2 - corr.dy, 0, 1 - h);
  return { x, y, w, h };
}

class Pipeline {
  constructor(W, H, opts) {
    this.W = W; this.H = H; this.opts = opts;
    this.out = makeCanvas(W, H);
    this.octx = ctx2d(this.out);
    this.gl = null; this.live = null;
    if (liveSupported()) {
      this.gl = makeCanvas(2, 2);
      this.live = createLiveRenderer(this.gl);
      if (this.live) {
        this.live.setQuality('high');
        this.live.setOptions({ tone: opts.tone, strength: opts.strength, beauty: opts.beauty, slim: opts.slim });
        let bg = opts.bg;
        if (bg && bg.bgBlur && !bg.mode) bg = { mode: 'bokeh', amount: bg.amount };
        if (bgOn(bg)) this.live.setBackground(bg);
      } else { freeCanvas(this.gl); this.gl = null; }
    }
    this.filter = this.live ? '' : cssFilter(opts.tone, opts.strength);
    this.wantFace = !!opts.vision && (beautyOn(opts.beauty) || !!opts.slim || opts.faces === true || (opts.faces !== false && !!opts.decorate));
    this.wantSeg = !!opts.vision && !!this.live && bgOn(opts.bg);
    this.faces = []; this.busy = false; this.gen = 0; this.n = 0;
    this.hold = null; this.holdT0 = -1;
    this.lastMap = null;
  }

  beginClip(video, { analysis, stabilize, base }) {
    this.video = video; this.sw = video.videoWidth; this.sh = video.videoHeight;
    this.analysis = stabilize ? analysis : null;
    this.zoom = this.analysis ? STAB_ZOOM : 1;
    this.base = base;   // seconds added to media time so the face clock stays monotonic across clips
    this.gen++; this.faces = []; this.busy = false; this.n = 0;
    if (this.live) this.live.reset();
  }

  /** Run detection now (awaited) so the very first recorded frame has faces/mask. */
  async prime(t) {
    if (!this.wantFace && !this.wantSeg) return;
    try {
      const r = await this.opts.vision.detect(this.video, FULL, { face: this.wantFace, seg: this.wantSeg }, { maxSide: 512 });
      this._apply(r, (this.base + t) * 1000);
    } catch (_) { /* detection is best-effort */ }
  }

  _apply(r, tsMs) {
    if (!r) return;
    if (this.wantFace) { this.faces = r.faces || []; if (this.live) this.live.setFaces(this.faces, tsMs); }
    if (this.wantSeg && r.seg && this.live) this.live.setSeg(r.seg);
  }

  _detect(tsMs) {
    if ((!this.wantFace && !this.wantSeg) || this.busy) return;
    this.busy = true;
    const gen = this.gen;
    Promise.resolve()
      .then(() => this.opts.vision.detect(this.video, FULL, { face: this.wantFace, seg: this.wantSeg }, { maxSide: 512 }))
      .then((r) => { if (gen === this.gen) this._apply(r, tsMs); })
      .catch(() => {})
      .finally(() => { if (gen === this.gen) this.busy = false; });
  }

  drawContent(ctx, rect, t) {
    const v = this.video;
    const rw = Math.max(2, Math.round(rect.w)), rh = Math.max(2, Math.round(rect.h));
    const corr = this.analysis ? correctionAt(this.analysis, t) : { dx: 0, dy: 0 };
    const crop = cropFor(this.sw, this.sh, rw / rh, this.zoom, corr);
    this.lastMap = { crop, rect };
    if (this.live && this.live.draw(v, { crop, outW: rw, outH: rh, timestampMs: (this.base + t) * 1000 })) {
      ctx.drawImage(this.gl, 0, 0, rw, rh, rect.x, rect.y, rect.w, rect.h);
      return;
    }
    ctx.save();
    if (this.filter) ctx.filter = this.filter;
    ctx.drawImage(v, crop.x * this.sw, crop.y * this.sh, crop.w * this.sw, crop.h * this.sh, rect.x, rect.y, rect.w, rect.h);
    ctx.restore();
  }

  /** Draw one output frame for media time t (s). */
  frame(t) {
    const { octx: ctx, W, H } = this;
    if (this.n++ % 3 === 0) this._detect((this.base + t) * 1000);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    const draw = (c, rect) => this.drawContent(c, rect || { x: 0, y: 0, w: W, h: H }, t);
    if (this.opts.decorate) {
      // map(x, y): source-normalised point (faces) -> output px, valid after drawContent ran this frame
      const map = (x, y) => {
        const m = this.lastMap; if (!m) return [x * W, y * H];
        return [m.rect.x + ((x - m.crop.x) / m.crop.w) * m.rect.w, m.rect.y + ((y - m.crop.y) / m.crop.h) * m.rect.h];
      };
      try { this.opts.decorate(ctx, W, H, draw, { faces: this.faces, t, map }); } catch (e) { console.warn('[video] decorate', e); }
    } else draw(ctx);
    if (this.hold && this.holdT0 >= 0) {
      const a = 1 - (t - this.holdT0) / XFADE;
      if (a > 0 && a <= 1) { ctx.save(); ctx.globalAlpha = a; ctx.drawImage(this.hold, 0, 0); ctx.restore(); } else if (a <= 0) this.holdT0 = -1;
    }
  }

  /** Remember the last frame for a crossfade into the next clip. */
  snapshot() {
    if (!this.hold) this.hold = makeCanvas(this.W, this.H);
    ctx2d(this.hold).drawImage(this.out, 0, 0);
    this.holdT0 = -2;   // armed; set to clip start time by the next clip
  }

  dispose() {
    if (this.live) { try { this.live.dispose(); } catch (_) { /* */ } }
    freeCanvas(this.gl); freeCanvas(this.hold); freeCanvas(this.out);
    this.live = null; this.gl = null; this.hold = null;
  }
}

// ---- audio routing per clip ----
class ClipAudio {
  constructor(actx, dest, video, src) { this.actx = actx; this.dest = dest; this.video = video; this.src = src; this.mode = 'none'; this.node = null; this.buf = null; }

  /** Start playback of the video with its audio going into `dest`. Video must be paused & seeked. */
  async play() {
    const v = this.video;
    if (this.actx) {
      try {
        if (!this.elNode) { this.elNode = this.actx.createMediaElementSource(v); this.elNode.connect(this.dest); }
        v.muted = false; v.volume = 1;
        await v.play();
        this.mode = 'element';
        return;
      } catch (e) {
        if (e && e.name !== 'NotAllowedError') console.warn('[video] element audio', e);
      }
      v.muted = true;
      if (!this.buf && this.buf !== false) this.buf = await this._decode();
      await v.play();
      if (this.buf) { this.mode = 'buffer'; this.resync(); }
      return;
    }
    v.muted = true;
    await v.play();
  }

  async _decode() {
    try {
      if (!(this.video.duration <= MAX_BUFFER_AUDIO_S)) return false;
      const blob = typeof this.src === 'string' ? await (await fetch(this.src)).blob() : this.src;
      const ab = await blob.arrayBuffer();
      return await new Promise((res, rej) => { const p = this.actx.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); });
    } catch (_) { return false; }
  }

  /** Buffer mode: (re)start the audio at the video's current time. */
  resync() {
    if (this.mode !== 'buffer') return;
    this.stopBuffer();
    const s = this.actx.createBufferSource();
    s.buffer = this.buf; s.connect(this.dest);
    const off = this.video.currentTime;
    if (off < this.buf.duration) s.start(0, off);
    this.node = s; this.t0 = this.actx.currentTime - off;
  }

  /** Called per frame: restart buffer audio when it drifts > 0.15 s from the video. */
  check(t) {
    if (this.mode !== 'buffer' || !this.node) return;
    if (Math.abs(this.actx.currentTime - this.t0 - t) > 0.15) this.resync();
  }

  stopBuffer() { if (this.node) { try { this.node.stop(); } catch (_) { /* */ } try { this.node.disconnect(); } catch (_) { /* */ } this.node = null; } }

  dispose() {
    this.stopBuffer();
    if (this.elNode) { try { this.elNode.disconnect(); } catch (_) { /* */ } this.elNode = null; }
    this.buf = null;
  }
}

function outSize(sw, sh, aspect, maxSide, zoom) {
  const a = aspect > 0 ? aspect : sw / sh;
  // source pixels available inside the crop (don't upscale past them)
  const sa = sw / sh;
  const cw = (a > sa ? sw : sh * a) / zoom, ch = (a > sa ? sw / a : sh) / zoom;
  const side = Math.min(maxSide, Math.max(cw, ch));
  return a >= 1 ? { W: even(side), H: even(side / a) } : { W: even(side * a), H: even(side) };
}

function bitrate(W, H) {
  const px = W * H;
  return px >= 1920 * 1080 * 0.85 ? 8e6 : px >= 1280 * 720 * 0.85 ? 5e6 : px >= 640 * 480 ? 3e6 : 2e6;
}

/** Play [start, end] of an opened clip into the pipeline/recorder in real time. */
function playRange(pipe, clip, audio, rec, { start, end, signal, onProgress }) {
  const v = clip.video;
  return new Promise((resolve, reject) => {
    let stop = null, iv = 0, finished = false, lastT = start, still = 0, hiddenPause = false;
    const fin = (err) => {
      if (finished) return; finished = true;
      if (stop) stop(); clearInterval(iv);
      v.removeEventListener('ended', onEnd); v.removeEventListener('error', onErr);
      document.removeEventListener('visibilitychange', onVis);
      if (signal) signal.removeEventListener('abort', onAbort);
      try { v.pause(); } catch (_) { /* */ }
      audio.stopBuffer();
      err ? reject(err) : resolve();
    };
    const onEnd = () => fin();
    const onErr = () => fin(v.error || new Error('decode error'));
    const onAbort = () => fin(abortErr());
    // hidden tab: frame callbacks stop, so pause everything and resume on return
    const onVis = () => {
      if (document.hidden && !hiddenPause) { hiddenPause = true; v.pause(); rec.pause(); audio.stopBuffer(); }
      else if (!document.hidden && hiddenPause) {
        hiddenPause = false; rec.resume();
        v.play().then(() => audio.resync(), () => {});
      }
    };
    v.addEventListener('ended', onEnd); v.addEventListener('error', onErr);
    document.addEventListener('visibilitychange', onVis);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    stop = frameLoop(v, (t) => {
      if (finished) return;
      if (t >= end - 0.005) { fin(); return; }
      try { pipe.frame(t); } catch (e) { fin(e); return; }
      audio.check(t);
      lastT = t;
      if (onProgress) onProgress(clamp((t - start) / Math.max(1e-3, end - start), 0, 1));
    });
    iv = setInterval(() => {
      if (hiddenPause) return;
      const t = v.currentTime;
      if (v.ended || t >= end - 0.02) { fin(); return; }
      if (Math.abs(t - lastT) < 1e-3 && !v.seeking) { if (++still > 20) fin(new Error('playback stalled')); } else still = 0;
    }, 500);
    audio.play().catch(fin);
  });
}

async function renderClips(srcs, opts = {}) {
  const { signal, onProgress } = opts;
  checkSignal(signal);
  if (!srcs.length) throw new Error('no clips');
  const mime = pickMime();
  if (!mime) throw new Error('MediaRecorder unsupported');
  const n = srcs.length;
  let analyses = opts.analyses || [];
  const needAn = opts.stabilize || opts.trim;
  const anShare = needAn && analyses.filter(Boolean).length < n ? 0.3 : 0;
  const prog = (p) => { if (onProgress) onProgress(clamp(p, 0, 1)); };

  if (anShare) {
    analyses = analyses.slice();
    for (let i = 0; i < n; i++) {
      if (analyses[i]) continue;
      try {
        analyses[i] = await analyzeVideo(srcs[i], { signal, onProgress: (p) => prog(anShare * (i + p) / n) });
      } catch (e) { if (signal && signal.aborted) throw e; analyses[i] = null; }
    }
  }

  const maxSide = opts.maxSide || (isIOS ? 720 : 1280);
  let pipe = null, rec = null, actx = null, dest = null, recorded = 0, base = 0;
  const durs = srcs.map((_, i) => (analyses[i] ? analyses[i].duration : 0));
  const total = durs.reduce((a, b) => a + b, 0);
  let doneDur = 0;

  try {
    for (let i = 0; i < n; i++) {
      checkSignal(signal);
      let clip;
      try { clip = await openVideo(srcs[i], { signal }); } catch (e) {
        if (signal && signal.aborted) throw e;
        console.warn('[video] skip clip', i, e); continue;
      }
      let audio = null;
      try {
        const v = clip.video;
        const an = analyses[i] || null;
        const dur = clip.duration || (an && an.duration) || 0;
        let start = 0, end = dur;
        if (opts.trim && an && an.trim) { start = an.trim.start; end = Math.min(dur, an.trim.end); }
        if (n === 1 && opts.range) { start = clamp(+opts.range.start || 0, 0, dur); end = clamp(+opts.range.end || dur, start, dur); }
        if (end - start < 0.1) { start = 0; end = dur; }

        if (!pipe) {
          const zoom = opts.stabilize && an ? STAB_ZOOM : 1;
          const { W, H } = outSize(v.videoWidth, v.videoHeight, opts.aspect, maxSide, zoom);
          pipe = new Pipeline(W, H, opts);
          actx = await audioContext();
          let track = null;
          if (actx) { try { dest = actx.createMediaStreamDestination(); track = dest.stream.getAudioTracks()[0] || null; } catch (_) { dest = null; } }
          const stream = canvasStreamWithAudio(pipe.out, track, 30);
          rec = new Recorder(stream, { mimeType: mime.mimeType, videoBitsPerSecond: bitrate(W, H) });
        }
        let recErr = null;
        rec.onerror = (e) => { recErr = e || new Error('recorder error'); };

        pipe.beginClip(v, { analysis: an, stabilize: !!opts.stabilize, base });
        await seekTo(v, start, signal);
        await pipe.prime(start);
        if (pipe.holdT0 === -2) pipe.holdT0 = start;
        pipe.frame(v.currentTime);
        if (rec.state === 'inactive') rec.start(); else rec.resume();

        audio = new ClipAudio(actx, dest, v, srcs[i]);
        const span = end - start;
        const w = total > 0 ? (durs[i] || span) / total : 1 / n;
        const p0 = anShare + (1 - anShare) * (total > 0 ? doneDur / total : i / n);
        await playRange(pipe, clip, audio, rec, {
          start, end, signal,
          onProgress: (p) => prog(p0 + (1 - anShare) * w * p),
        });
        if (recErr) throw recErr;
        recorded++;
        base += span + 1;
        doneDur += durs[i] || span;
        if (i < n - 1) { rec.pause(); pipe.snapshot(); }
      } finally {
        if (audio) audio.dispose();
        clip.close();
      }
    }
    if (!recorded || !rec) throw new Error('no clip could be played');
    const blob = await rec.stop();
    prog(1);
    return blob;
  } catch (e) {
    if (rec) { try { await rec.stop(); } catch (_) { /* */ } }
    throw e;
  } finally {
    if (rec && rec.stream) rec.stream.getTracks().forEach((t) => { try { t.stop(); } catch (_) { /* */ } });
    if (pipe) pipe.dispose();
  }
}

/**
 * Re-encode one clip with stabilise/trim/tone/beauty/background/decorations. Real-time.
 * Must start from a user tap (call unlockAudio() synchronously in that tap) for audio on iOS.
 * Extra opts beyond the spec: range {start,end} (manual trim, s), faces: bool (force/skip face detection for decorate).
 */
export async function exportVideo(src, opts = {}) {
  return renderClips([src], { ...opts, analyses: opts.analysis ? [opts.analysis] : null });
}

/** Script mode: clips played back-to-back into one recording, 0.25 s fade from the previous clip's last frame.
 * opts as exportVideo; opts.analyses (array aligned with blobs) optional. */
export async function mergeClips(blobs, opts = {}) {
  return renderClips(Array.from(blobs || []), opts);
}

/** JPEG of the first reasonably bright & sharp frame (max side 720). */
export async function videoThumb(blob, { maxSide = 720, quality = 0.85 } = {}) {
  const clip = await openVideo(blob);
  try {
    const v = clip.video, d = clip.duration || 0;
    const cands = [0.15, 0.5, 1, 2, d * 0.3, d * 0.5].filter((t, i, a) => t < d - 0.05 && a.indexOf(t) === i).sort((a, b) => a - b);
    if (!cands.length) cands.push(0);
    let best = cands[0], bestScore = -1;
    for (const t of cands) {
      await seekTo(v, t);
      const fr = grab(v, null, 96);
      let m = 0; for (let i = 0; i < fr.luma.length; i++) m += fr.luma[i];
      m /= fr.luma.length;
      const sh = sharpness(fr.luma, fr.w, fr.h);
      const okExp = m > 0.12 && m < 0.9;
      const score = (okExp ? 1 : 0.3) * Math.min(1, sh / 8) + (okExp ? 0.01 : 0);
      if (okExp && sh > 4) { best = t; bestScore = score; break; }
      if (score > bestScore) { bestScore = score; best = t; }
    }
    if (Math.abs(v.currentTime - best) > 0.01) await seekTo(v, best);
    const s = Math.min(1, maxSide / Math.max(v.videoWidth, v.videoHeight));
    const c = makeCanvas(Math.round(v.videoWidth * s), Math.round(v.videoHeight * s));
    ctx2d(c).drawImage(v, 0, 0, c.width, c.height);
    try { return await toBlob(c, 'image/jpeg', quality); } finally { freeCanvas(c); }
  } finally { clip.close(); }
}

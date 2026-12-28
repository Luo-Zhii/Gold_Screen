// Video collage: 2–4 clips playing side by side in one frame, recorded in real time (canvas -> MediaRecorder).
// Length = the shortest clip. Audio from the first clip, or all clips mixed (audio: 'mix').
// Call unlockAudio() synchronously in the tap that starts the export (iOS Safari) for sound.
import { makeCanvas, ctx2d, freeCanvas, isIOS, clamp } from '../util.js';
import { pickMime, canvasStreamWithAudio, Recorder } from './recorder.js';
import { openVideo, seekTo, frameLoop, checkSignal, abortErr, audioContext } from './media.js';
import { ClipAudio, bitrate } from './export.js';

export const VIDEO_LAYOUTS = ['auto', 'h2', 'v2', 'h3', 'v3', 'l1r2', 't1b2', 'grid4'];
const NEED = { h2: 2, v2: 2, h3: 3, v3: 3, l1r2: 3, t1b2: 3, grid4: 4 };
const ASPECTS = { '9:16': 9 / 16, '1:1': 1, '16:9': 16 / 9, '4:5': 0.8, '3:4': 0.75, '4:3': 4 / 3 };

export function aspectValue(a) {
  if (typeof a === 'number' && a > 0) return a;
  return ASPECTS[a] || ASPECTS['9:16'];
}

/** Layouts that fit n clips (first entry 'auto'). */
export function layoutsFor(n) {
  return VIDEO_LAYOUTS.filter((l) => l === 'auto' || NEED[l] === n);
}

/** Resolve 'auto' / mismatched layouts for n clips at output aspect (w/h). */
export function resolveLayout(layout, n, aspect) {
  const a = aspectValue(aspect);
  if (NEED[layout] === n) return layout;
  if (n <= 2) return a < 1 ? 'v2' : 'h2';
  if (n === 3) return a < 1 ? 't1b2' : 'l1r2';
  return 'grid4';
}

/** Normalised cells [{x,y,w,h}] for a layout, in clip order. */
export function layoutCells(layout, n, aspect) {
  const L = resolveLayout(layout, n, aspect);
  const r = (x, y, w, h) => ({ x, y, w, h });
  switch (L) {
    case 'h2': return [r(0, 0, 0.5, 1), r(0.5, 0, 0.5, 1)];
    case 'v2': return [r(0, 0, 1, 0.5), r(0, 0.5, 1, 0.5)];
    case 'h3': return [r(0, 0, 1 / 3, 1), r(1 / 3, 0, 1 / 3, 1), r(2 / 3, 0, 1 / 3, 1)];
    case 'v3': return [r(0, 0, 1, 1 / 3), r(0, 1 / 3, 1, 1 / 3), r(0, 2 / 3, 1, 1 / 3)];
    case 'l1r2': return [r(0, 0, 0.5, 1), r(0.5, 0, 0.5, 0.5), r(0.5, 0.5, 0.5, 0.5)];
    case 't1b2': return [r(0, 0, 1, 0.5), r(0, 0.5, 0.5, 0.5), r(0.5, 0.5, 0.5, 0.5)];
    default: return [r(0, 0, 0.5, 0.5), r(0.5, 0, 0.5, 0.5), r(0, 0.5, 0.5, 0.5), r(0.5, 0.5, 0.5, 0.5)];
  }
}

const even = (x) => Math.max(2, Math.round(x / 2) * 2);

/** Cell rects in output px with `gap` px between cells (no outer border). */
function cellRects(cells, W, H, gap) {
  const g = Math.max(0, +gap || 0) / 2;
  return cells.map((c) => {
    const x0 = Math.round(c.x * W + (c.x > 0.001 ? g : 0)), x1 = Math.round((c.x + c.w) * W - (c.x + c.w < 0.999 ? g : 0));
    const y0 = Math.round(c.y * H + (c.y > 0.001 ? g : 0)), y1 = Math.round((c.y + c.h) * H - (c.y + c.h < 0.999 ? g : 0));
    return { x: x0, y: y0, w: Math.max(2, x1 - x0), h: Math.max(2, y1 - y0) };
  });
}

/** Centre crop of the video covering the rect aspect (source px). */
function coverCrop(v, rect) {
  const sw = v.videoWidth || 2, sh = v.videoHeight || 2, a = rect.w / rect.h;
  let w = sw, h = sh;
  if (sw / sh > a) w = sh * a; else h = sw / a;
  return { x: (sw - w) / 2, y: (sh - h) / 2, w, h };
}

/**
 * exportCollage(clips, opts) -> Promise<{ blob, mime, ext }>
 * clips: 2–4 Blobs/URLs. opts: layout ('auto' | VIDEO_LAYOUTS), aspect ('9:16' | '1:1' | '16:9' | '4:5' | number),
 * gap (px, default 8), bg (CSS colour, default '#000'), maxSide (default 1280, 720 on iOS),
 * audio ('first' default | 'mix'), onProgress(0..1), signal. Length = shortest clip.
 */
export async function exportCollage(clips, opts = {}) {
  const { signal, onProgress } = opts;
  const srcs = Array.from(clips || []).slice(0, 4);
  if (srcs.length < 2) throw new Error('collage needs 2-4 clips');
  checkSignal(signal);
  const mime = pickMime();
  if (!mime) throw new Error('MediaRecorder unsupported');
  const a = aspectValue(opts.aspect || '9:16');
  const maxSide = opts.maxSide || (isIOS ? 720 : 1280);
  const W = a >= 1 ? even(maxSide) : even(maxSide * a), H = a >= 1 ? even(maxSide / a) : even(maxSide);
  const bg = opts.bg || '#000', mix = opts.audio === 'mix';

  const opened = [];
  let out = null, rec = null, stream = null, mixNode = null;
  const audios = [];
  try {
    for (const s of srcs) { checkSignal(signal); opened.push(await openVideo(s, { signal })); }
    const vids = opened.map((c) => c.video);
    const durs = opened.map((c) => c.duration).filter((d) => d > 0 && Number.isFinite(d));
    if (!durs.length) throw new Error('unknown clip duration');
    const len = Math.min(...durs);
    const rects = cellRects(layoutCells(opts.layout || 'auto', vids.length, a), W, H, opts.gap ?? 8);

    out = makeCanvas(W, H);
    const ctx = ctx2d(out);
    const draw = () => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < vids.length; i++) {
        const v = vids[i], r = rects[i];
        if (!r || v.readyState < 2) continue;
        const c = coverCrop(v, r);
        ctx.drawImage(v, c.x, c.y, c.w, c.h, r.x, r.y, r.w, r.h);
      }
    };

    for (const v of vids) await seekTo(v, 0, signal);
    const actx = await audioContext();
    let track = null, dest = null;
    if (actx) {
      try {
        dest = actx.createMediaStreamDestination(); track = dest.stream.getAudioTracks()[0] || null;
        if (mix) { mixNode = actx.createGain(); mixNode.gain.value = 1 / Math.sqrt(vids.length); mixNode.connect(dest); }
      } catch (_) { dest = null; mixNode = null; }
    }
    for (let i = 0; i < vids.length; i++) {
      if (i === 0 || mix) audios.push(new ClipAudio(actx && dest ? actx : null, mix && mixNode ? mixNode : dest, vids[i], srcs[i]));
      else { vids[i].muted = true; audios.push(null); }
    }

    stream = canvasStreamWithAudio(out, track, 30);
    rec = new Recorder(stream, { mimeType: mime.mimeType, videoBitsPerSecond: bitrate(W, H) });
    let recErr = null;
    rec.onerror = (e) => { recErr = e || new Error('recorder error'); };
    draw();
    rec.start();

    await new Promise((resolve, reject) => {
      const master = vids[0];
      let stop = null, iv = 0, finished = false, lastT = 0, still = 0, hidden = false;
      const playAll = () => Promise.all(vids.map((v, i) => (audios[i] ? audios[i].play() : v.play())));
      const fin = (err) => {
        if (finished) return; finished = true;
        if (stop) stop(); clearInterval(iv);
        vids.forEach((v) => { v.removeEventListener('ended', onEnd); v.removeEventListener('error', onErr); try { v.pause(); } catch (_) { /* */ } });
        document.removeEventListener('visibilitychange', onVis);
        if (signal) signal.removeEventListener('abort', onAbort);
        audios.forEach((x) => x && x.stopBuffer());
        err ? reject(err) : resolve();
      };
      const onEnd = () => fin();
      const onErr = (e) => fin((e && e.target && e.target.error) || new Error('decode error'));
      const onAbort = () => fin(abortErr());
      const onVis = () => {
        if (document.hidden && !hidden) {
          hidden = true; vids.forEach((v) => v.pause()); rec.pause(); audios.forEach((x) => x && x.stopBuffer());
        } else if (!document.hidden && hidden) {
          hidden = false;
          const t = master.currentTime;
          vids.forEach((v, i) => { if (i && Math.abs(v.currentTime - t) > 0.05) v.currentTime = t; });
          rec.resume();
          Promise.all(vids.map((v) => v.play())).then(() => audios.forEach((x) => x && x.resync()), () => {});
        }
      };
      vids.forEach((v) => { v.addEventListener('ended', onEnd); v.addEventListener('error', onErr); });
      document.addEventListener('visibilitychange', onVis);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      stop = frameLoop(master, (t) => {
        if (finished) return;
        if (t >= len - 0.005) { fin(); return; }
        // followers drift: hard re-sync past 0.2 s (they keep playing from there)
        for (let i = 1; i < vids.length; i++) {
          const v = vids[i];
          if (!v.seeking && Math.abs(v.currentTime - t) > 0.2) { v.currentTime = t; if (audios[i]) audios[i].resync(); }
        }
        try { draw(); } catch (e) { fin(e); return; }
        audios.forEach((x, i) => x && x.check(i ? vids[i].currentTime : t));
        lastT = t;
        if (recErr) { fin(recErr); return; }
        if (onProgress) onProgress(clamp(t / Math.max(1e-3, len), 0, 1));
      });
      iv = setInterval(() => {
        if (hidden) return;
        const t = master.currentTime;
        if (master.ended || t >= len - 0.02) { fin(); return; }
        if (Math.abs(t - lastT) < 1e-3 && !master.seeking) { if (++still > 20) fin(new Error('playback stalled')); } else still = 0;
      }, 500);
      playAll().catch(fin);
    });
    if (recErr) throw recErr;
    const blob = await rec.stop();
    rec = null;
    if (onProgress) onProgress(1);
    return { blob, mime: blob.type || mime.mimeType, ext: mime.ext };
  } catch (e) {
    if (rec) { try { await rec.stop(); } catch (_) { /* */ } }
    throw e;
  } finally {
    if (stream) stream.getTracks().forEach((t) => { try { t.stop(); } catch (_) { /* */ } });
    audios.forEach((x) => x && x.dispose());
    if (mixNode) { try { mixNode.disconnect(); } catch (_) { /* */ } }
    opened.forEach((c) => c.close());
    freeCanvas(out);
  }
}

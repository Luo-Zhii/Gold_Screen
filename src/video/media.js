// Shared <video> helpers for analysis / export / thumbnails.

export const abortErr = () => new DOMException('Aborted', 'AbortError');
export function checkSignal(signal) { if (signal && signal.aborted) throw abortErr(); }

function waitEvent(el, ok, { bad = ['error'], timeout = 15000, signal } = {}) {
  return new Promise((resolve, reject) => {
    let tid = 0;
    const offs = [];
    const done = (fn, v) => { clearTimeout(tid); offs.forEach((f) => f()); fn(v); };
    const on = (t, h) => { el.addEventListener(t, h); offs.push(() => el.removeEventListener(t, h)); };
    for (const t of [].concat(ok)) on(t, () => done(resolve, t));
    for (const t of bad) on(t, () => done(reject, el.error || new Error('video ' + t)));
    if (signal) {
      const a = () => done(reject, abortErr());
      if (signal.aborted) { a(); return; }
      signal.addEventListener('abort', a, { once: true });
      offs.push(() => signal.removeEventListener('abort', a));
    }
    if (timeout) tid = setTimeout(() => done(reject, new Error('video timeout')), timeout);
  });
}

/**
 * Load a Blob/URL into a hidden, inline, muted <video>. Kept in the DOM (1px, near-transparent):
 * iOS Safari may not decode frames of detached elements.
 */
export async function openVideo(src, { signal } = {}) {
  const v = document.createElement('video');
  const own = typeof src !== 'string';
  const url = own ? URL.createObjectURL(src) : src;
  v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = 'auto';
  v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
  v.disableRemotePlayback = true;
  v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
  document.body.appendChild(v);
  const close = () => {
    try { v.pause(); } catch (_) { /* */ }
    v.removeAttribute('src');
    try { v.load(); } catch (_) { /* */ }
    v.remove();
    if (own) URL.revokeObjectURL(url);
  };
  try {
    const meta = waitEvent(v, 'loadedmetadata', { signal });
    v.src = url;
    try { v.load(); } catch (_) { /* */ }
    await meta;
    // MediaRecorder WebM has no duration until the end is probed
    if (!Number.isFinite(v.duration) || v.duration <= 0) {
      const p = waitEvent(v, ['durationchange', 'seeked'], { timeout: 6000, signal }).catch(() => null);
      v.currentTime = 1e7;
      await p;
      if (!Number.isFinite(v.duration)) await waitEvent(v, 'durationchange', { timeout: 3000, signal }).catch(() => null);
      await seekTo(v, 0, signal);
    }
    if (v.readyState < 2) await waitEvent(v, ['loadeddata', 'canplay'], { signal });
    if (!v.videoWidth || !v.videoHeight) throw new Error('video has no frames');
    return { video: v, duration: Number.isFinite(v.duration) ? v.duration : 0, close };
  } catch (e) { close(); throw e; }
}

export async function seekTo(v, t, signal) {
  const d = Number.isFinite(v.duration) ? v.duration : t;
  const tt = Math.max(0, Math.min(t, Math.max(0, d - 0.01)));
  if (Math.abs(v.currentTime - tt) < 1e-3 && v.readyState >= 2) return;
  const p = waitEvent(v, 'seeked', { timeout: 5000, signal });
  v.currentTime = tt;
  await p;
  if (v.readyState < 2) await waitEvent(v, ['loadeddata', 'canplay', 'canplaythrough'], { timeout: 3000, signal }).catch(() => null);
}

export const hasRVFC = () => typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype;

/** Call cb(mediaTimeSec) once per presented frame. Returns stop(). */
export function frameLoop(v, cb) {
  let stopped = false, id = 0, last = -1;
  if (hasRVFC()) {
    const step = (_now, meta) => {
      if (stopped) return;
      id = v.requestVideoFrameCallback(step);
      cb(meta && Number.isFinite(meta.mediaTime) ? meta.mediaTime : v.currentTime);
    };
    id = v.requestVideoFrameCallback(step);
    return () => { stopped = true; try { v.cancelVideoFrameCallback(id); } catch (_) { /* */ } };
  }
  const step = () => {
    if (stopped) return;
    id = requestAnimationFrame(step);
    const t = v.currentTime;
    if (t !== last && v.readyState >= 2) { last = t; cb(t); }
  };
  id = requestAnimationFrame(step);
  return () => { stopped = true; cancelAnimationFrame(id); };
}

// ---- audio ----
let actx = null;

/**
 * Call synchronously inside the user's tap handler before exportVideo/mergeClips (iOS Safari
 * only starts an AudioContext from a gesture; without it the export is silent).
 */
export function unlockAudio() {
  try {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
    }
    if (actx.state !== 'running') actx.resume().catch(() => {});
    // a 1-sample silent buffer counts as "playing" on old iOS
    const b = actx.createBuffer(1, 1, 22050), s = actx.createBufferSource();
    s.buffer = b; s.connect(actx.destination); s.start(0);
  } catch (_) { /* */ }
  return actx;
}

export async function audioContext() {
  const c = actx || unlockAudio();
  if (!c) return null;
  if (c.state !== 'running') {
    try { await Promise.race([c.resume(), new Promise((r) => setTimeout(r, 400))]); } catch (_) { /* */ }
  }
  return c.state === 'running' ? c : null;
}

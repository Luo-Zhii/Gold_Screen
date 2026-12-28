// Analysis pass: global motion path -> smoothed path -> per-frame crop correction + shake + trim.
import { grab } from '../analysis/frame.js';
import { clamp } from '../util.js';
import { openVideo, seekTo, frameLoop, checkSignal, abortErr } from './media.js';

export const STAB_ZOOM = 1.08;                       // crop zoom used by export when stabilize is on
export const STAB_MARGIN = (1 - 1 / STAB_ZOOM) / 2;  // max |correction| as a fraction of frame size
const GRAB = 112, R = 8, SIGMA = 0.25;               // grab size px, search radius px, smoothing sigma s

// Mean-removed SAD search with sub-pixel parabola refinement. Returns content motion (px) a -> b.
function shift(a, b, w, h) {
  let ma = 0, mb = 0;
  for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; }
  const off = (mb - ma) / a.length;
  const sad = (dx, dy) => {
    let s = 0, n = 0;
    for (let y = R; y < h - R; y += 2) {
      const ya = y * w, yb = (y + dy) * w;
      for (let x = R; x < w - R; x += 2) { s += Math.abs(a[ya + x] - (b[yb + x + dx] - off)); n++; }
    }
    return n ? s / n : 1;
  };
  let best = Infinity, bx = 0, by = 0;
  const tab = new Float32Array((2 * R + 1) * (2 * R + 1));
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const s = sad(dx, dy);
    tab[(dy + R) * (2 * R + 1) + dx + R] = s;
    if (s < best) { best = s; bx = dx; by = dy; }
  }
  const at = (dx, dy) => tab[(dy + R) * (2 * R + 1) + dx + R];
  const para = (l, c, r) => { const d = l - 2 * c + r; return d > 1e-9 ? clamp(0.5 * (l - r) / d, -0.5, 0.5) : 0; };
  const fx = Math.abs(bx) < R ? para(at(bx - 1, by), best, at(bx + 1, by)) : 0;
  const fy = Math.abs(by) < R ? para(at(bx, by - 1), best, at(bx, by + 1)) : 0;
  // b[x + dx] ~ a[x]: content moved by +dx
  return { dx: bx + fx, dy: by + fy, err: best, edge: Math.abs(bx) === R || Math.abs(by) === R };
}

function gaussSmooth(ts, xs, sigma) {
  const n = ts.length, out = new Float64Array(n);
  let j0 = 0;
  for (let i = 0; i < n; i++) {
    while (j0 < n && ts[j0] < ts[i] - 3 * sigma) j0++;
    let s = 0, ws = 0;
    for (let j = j0; j < n && ts[j] <= ts[i] + 3 * sigma; j++) {
      const d = (ts[j] - ts[i]) / sigma, w = Math.exp(-0.5 * d * d);
      s += w * xs[j]; ws += w;
    }
    out[i] = ws ? s / ws : xs[i];
  }
  return out;
}

const quantile = (arr, q) => {
  if (!arr.length) return 0;
  const s = Float64Array.from(arr).sort();
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];
};

/**
 * Decode a muted copy fast (playbackRate up to 4) and measure camera motion.
 * Falls back to seek-stepping when playback is blocked (iOS Low Power Mode).
 * Returns { duration, width, height, frames:[{t,dx,dy,shake}], trim:{start,end}, shakeScore }.
 * dx/dy: crop-centre correction (smooth - raw) in fractions of frame width/height.
 */
export async function analyzeVideo(src, { signal, onProgress } = {}) {
  checkSignal(signal);
  const mv = await openVideo(src, { signal });
  const v = mv.video;
  const duration = mv.duration;
  const width = v.videoWidth, height = v.videoHeight;
  const ts = [], px = [], py = [];
  let prev = null, cx = 0, cy = 0, lastT = -1;
  const report = (t) => { if (onProgress && duration) onProgress(clamp(t / duration, 0, 1)); };
  const sample = (t) => {
    if (!(t > lastT)) return;
    lastT = t;
    const fr = grab(v, null, GRAB);
    if (prev && prev.w === fr.w && prev.h === fr.h) {
      const s = shift(prev.luma, fr.luma, fr.w, fr.h);
      // large error = cut / blur: don't trust the jump
      if (s.err < 0.12) { cx += s.dx / fr.w; cy += s.dy / fr.h; }
    }
    prev = fr;
    ts.push(t); px.push(cx); py.push(cy);
    report(t);
  };

  try {
    let played = false;
    try {
      await seekTo(v, 0, signal);
      try { v.playbackRate = 4; } catch (_) { try { v.playbackRate = 2; } catch (__) { /* */ } }
      await v.play();
      played = true;
    } catch (e) { if (e && e.name === 'AbortError' && signal && signal.aborted) throw e; }

    if (played) {
      await new Promise((resolve, reject) => {
        let stop = null, iv = 0;
        const fin = (err) => {
          if (stop) stop(); clearInterval(iv);
          v.removeEventListener('ended', onEnd); v.removeEventListener('error', onErr);
          if (signal) signal.removeEventListener('abort', onAbort);
          try { v.pause(); } catch (_) { /* */ }
          err ? reject(err) : resolve();
        };
        const onEnd = () => fin();
        const onErr = () => fin(v.error || new Error('decode error'));
        const onAbort = () => fin(abortErr());
        v.addEventListener('ended', onEnd); v.addEventListener('error', onErr);
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
        stop = frameLoop(v, (t) => { try { sample(t); } catch (e) { fin(e); } });
        // safety: some browsers stop firing near the end without 'ended'
        let lastSeen = -1, still = 0;
        iv = setInterval(() => {
          const t = v.currentTime;
          if (v.ended || (duration && t >= duration - 0.02)) { fin(); return; }
          if (t === lastSeen && !v.paused) { if (++still > 8) fin(); } else still = 0;
          if (v.paused && !v.ended) v.play().catch(() => {});
          lastSeen = t;
        }, 500);
      });
    } else {
      const step = 1 / 15;
      for (let t = 0; t < duration; t += step) {
        checkSignal(signal);
        await seekTo(v, t, signal);
        sample(v.currentTime);
      }
    }
  } finally { mv.close(); }

  checkSignal(signal);
  const n = ts.length;
  if (n < 3) {
    return { duration, width, height, frames: ts.map((t) => ({ t, dx: 0, dy: 0, shake: 0 })), trim: { start: 0, end: duration }, shakeScore: 0 };
  }
  const sx = gaussSmooth(ts, px, SIGMA), sy = gaussSmooth(ts, py, SIGMA);
  const m = STAB_MARGIN;
  const frames = new Array(n), shakes = new Array(n);
  for (let i = 0; i < n; i++) {
    const ex = sx[i] - px[i], ey = sy[i] - py[i];
    const shake = Math.hypot(ex, ey);
    shakes[i] = shake;
    // soft clamp so corrections never jump at the margin
    frames[i] = { t: ts[i], dx: m * Math.tanh(ex / m), dy: m * Math.tanh(ey / m), shake };
  }
  const med = quantile(shakes, 0.5);
  const thr = Math.max(med * 2.5, 0.006);
  const edge = Math.min(1.5, duration * 0.25);
  let start = 0, end = duration;
  if (duration > 3) {
    for (let i = 0; i < n && ts[i] <= edge; i++) if (shakes[i] > thr) start = Math.min(edge, ts[i] + 0.1);
    for (let i = n - 1; i >= 0 && ts[i] >= duration - edge; i--) if (shakes[i] > thr) end = Math.max(duration - edge, ts[i] - 0.1);
    if (end - start < 1) { start = 0; end = duration; }
  }
  const shakeScore = clamp(quantile(shakes, 0.75) / m, 0, 1);
  return { duration, width, height, frames, trim: { start, end }, shakeScore };
}

/** Interpolated correction at time t (s). */
export function correctionAt(analysis, t) {
  const f = analysis && analysis.frames;
  if (!f || !f.length) return { dx: 0, dy: 0 };
  if (t <= f[0].t) return { dx: f[0].dx, dy: f[0].dy };
  const L = f.length - 1;
  if (t >= f[L].t) return { dx: f[L].dx, dy: f[L].dy };
  let lo = 0, hi = L;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (f[mid].t <= t) lo = mid; else hi = mid; }
  const a = f[lo], b = f[hi], k = (t - a.t) / Math.max(1e-6, b.t - a.t);
  return { dx: a.dx + (b.dx - a.dx) * k, dy: a.dy + (b.dy - a.dy) * k };
}

// Analysis pass: global motion path -> smoothed path -> per-frame crop correction + shake + trim.
import { grab } from '../analysis/frame.js';
import { clamp } from '../util.js';
import { openVideo, seekTo, frameLoop, checkSignal, abortErr } from './media.js';

export const STAB_ZOOM = 1.08;                       // crop zoom used by export when stabilize is on
export const STAB_MARGIN = (1 - 1 / STAB_ZOOM) / 2;  // max |correction| as a fraction of frame size
const GRAB = 112, R = 8, SIGMA = 0.25;               // grab size px, search radius px, smoothing sigma s

export const MAX_ROLL = 3 / 57.29578;                // ±3° roll compensation

// Mean-removed SAD over region [x0,x1)×[y0,y1) for shifts (cx±rad, cy±rad), sub-pixel parabola refine.
// b[x + dx] ~ a[x]: content moved by +dx. The region must keep x+dx / y+dy inside the frame.
function search(a, b, w, off, x0, y0, x1, y1, cx, cy, rad) {
  const n = 2 * rad + 1, tab = new Float32Array(n * n);
  let best = Infinity, bx = cx, by = cy;
  for (let dy = cy - rad; dy <= cy + rad; dy++) for (let dx = cx - rad; dx <= cx + rad; dx++) {
    let sum = 0, cnt = 0;
    for (let y = y0; y < y1; y += 2) {
      const ya = y * w, yb = (y + dy) * w;
      for (let x = x0; x < x1; x += 2) { sum += Math.abs(a[ya + x] - (b[yb + x + dx] - off)); cnt++; }
    }
    const v = cnt ? sum / cnt : 1;
    tab[(dy - cy + rad) * n + dx - cx + rad] = v;
    if (v < best) { best = v; bx = dx; by = dy; }
  }
  const at = (dx, dy) => tab[(dy - cy + rad) * n + dx - cx + rad];
  const para = (l, c, r) => { const d = l - 2 * c + r; return d > 1e-9 ? clamp(0.5 * (l - r) / d, -0.5, 0.5) : 0; };
  const inX = Math.abs(bx - cx) < rad, inY = Math.abs(by - cy) < rad;
  const fx = inX ? para(at(bx - 1, by), best, at(bx + 1, by)) : 0;
  const fy = inY ? para(at(bx, by - 1), best, at(bx, by + 1)) : 0;
  return { dx: bx + fx, dy: by + fy, err: best, edge: !inX || !inY };
}

// Global translation + small roll (radians, clockwise positive in y-down image coords).
function shift(a, b, w, h) {
  let ma = 0, mb = 0;
  for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; }
  const off = (mb - ma) / a.length;
  const g = search(a, b, w, off, R, R, w - R, h - R, 0, 0, R);
  let roll = 0, rollOK = false;
  if (!g.edge && g.err < 0.12) {
    const M = R + 3, gx = Math.round(g.dx), gy = Math.round(g.dy), mx = w >> 1, my = h >> 1;
    const L = search(a, b, w, off, M, M, mx, h - M, gx, gy, 2), Rr = search(a, b, w, off, mx, M, w - M, h - M, gx, gy, 2);
    const T = search(a, b, w, off, M, M, w - M, my, gx, gy, 2), B = search(a, b, w, off, M, my, w - M, h - M, gx, gy, 2);
    // rotation θ: dy = xθ, dx = -yθ (about the centre)
    const thY = (Rr.dy - L.dy) / Math.max(1, (w - M + mx) / 2 - (M + mx) / 2);
    const thX = (T.dx - B.dx) / Math.max(1, (h - M + my) / 2 - (M + my) / 2);
    if (!L.edge && !Rr.edge && !T.edge && !B.edge) { roll = clamp(0.5 * thY + 0.5 * thX, -0.05, 0.05); rollOK = true; }
  }
  return { dx: g.dx, dy: g.dy, err: g.err, edge: g.edge, roll, rollOK };
}

/** Scale needed so a w/h = aspect frame rotated by θ still covers the frame. */
export function rollScale(theta, aspect) {
  const t = Math.abs(theta || 0);
  if (t < 1e-4) return 1;
  return Math.cos(t) + Math.sin(t) * Math.max(aspect, 1 / aspect);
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
 * Returns { duration, width, height, frames:[{t,dx,dy,roll,shake}], trim:{start,end}, shakeScore, flicker (0..1), rollMax (rad) }.
 * dx/dy: crop-centre correction (smooth - raw) in fractions of frame width/height.
 */
export async function analyzeVideo(src, { signal, onProgress } = {}) {
  checkSignal(signal);
  const mv = await openVideo(src, { signal });
  const v = mv.video;
  const duration = mv.duration;
  const width = v.videoWidth, height = v.videoHeight;
  const ts = [], px = [], py = [], pr = [], lum = [];
  let prev = null, cx = 0, cy = 0, cr = 0, lastT = -1;
  const report = (t) => { if (onProgress && duration) onProgress(clamp(t / duration, 0, 1)); };
  const sample = (t) => {
    if (!(t > lastT)) return;
    lastT = t;
    const fr = grab(v, null, GRAB);
    if (prev && prev.w === fr.w && prev.h === fr.h) {
      const s = shift(prev.luma, fr.luma, fr.w, fr.h);
      // large error = cut / blur: don't trust the jump
      if (s.err < 0.12) { cx += s.dx / fr.w; cy += s.dy / fr.h; }
      if (s.rollOK) cr += s.roll;
    }
    prev = fr;
    let ml = 0;
    for (let i = 0; i < fr.luma.length; i++) ml += fr.luma[i];
    ts.push(t); px.push(cx); py.push(cy); pr.push(cr); lum.push(ml / fr.luma.length);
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
    return { duration, width, height, frames: ts.map((t) => ({ t, dx: 0, dy: 0, roll: 0, shake: 0 })), trim: { start: 0, end: duration }, shakeScore: 0, flicker: 0, rollMax: 0 };
  }
  const sx = gaussSmooth(ts, px, SIGMA), sy = gaussSmooth(ts, py, SIGMA), sr = gaussSmooth(ts, pr, SIGMA);
  const m = STAB_MARGIN;
  const frames = new Array(n), shakes = new Array(n);
  for (let i = 0; i < n; i++) {
    const ex = sx[i] - px[i], ey = sy[i] - py[i];
    const shake = Math.hypot(ex, ey);
    shakes[i] = shake;
    // soft clamp so corrections never jump at the margin
    const er = sr[i] - pr[i];
    frames[i] = { t: ts[i], dx: m * Math.tanh(ex / m), dy: m * Math.tanh(ey / m), roll: MAX_ROLL * Math.tanh(er / MAX_ROLL), shake };
  }
  let rollMax = 0;
  for (const f of frames) rollMax = Math.max(rollMax, Math.abs(f.roll));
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
  return { duration, width, height, frames, trim: { start, end }, shakeScore, flicker: flickerScore(ts, lum), rollMax };
}

/**
 * Lighting flicker 0..1: relative frame-to-frame brightness jitter around a 0.3 s smoothed level,
 * weighted by how periodic it is (mains-light beating shows up as a repeating pattern).
 */
function flickerScore(ts, lum) {
  const n = lum.length;
  if (n < 12) return 0;
  const sm = gaussSmooth(ts, lum, 0.3);
  const rel = new Float64Array(n);
  let s2 = 0;
  for (let i = 0; i < n; i++) { rel[i] = (lum[i] - sm[i]) / Math.max(sm[i], 0.03); s2 += rel[i] * rel[i]; }
  const sd = Math.sqrt(s2 / n);
  if (sd < 1e-4) return 0;
  let per = 0;
  const maxLag = Math.min(12, n >> 2);
  for (let lag = 2; lag <= maxLag; lag++) {
    let c = 0;
    for (let i = lag; i < n; i++) c += rel[i] * rel[i - lag];
    per = Math.max(per, c / s2);
  }
  return clamp(sd * 40, 0, 1) * (0.4 + 0.6 * clamp(per, 0, 1));
}

/** Interpolated correction at time t (s): { dx, dy (frame fractions), roll (radians, rotate content by it) }. */
export function correctionAt(analysis, t) {
  const f = analysis && analysis.frames;
  if (!f || !f.length) return { dx: 0, dy: 0, roll: 0 };
  const pick = (q) => ({ dx: q.dx, dy: q.dy, roll: q.roll || 0 });
  if (t <= f[0].t) return pick(f[0]);
  const L = f.length - 1;
  if (t >= f[L].t) return pick(f[L]);
  let lo = 0, hi = L;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (f[mid].t <= t) lo = mid; else hi = mid; }
  const a = f[lo], b = f[hi], k = (t - a.t) / Math.max(1e-6, b.t - a.t);
  return { dx: a.dx + (b.dx - a.dx) * k, dy: a.dy + (b.dy - a.dy) * k, roll: (a.roll || 0) + ((b.roll || 0) - (a.roll || 0)) * k };
}

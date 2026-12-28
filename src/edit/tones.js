// Auto tone curve + the five Tone looks. Shared by GPU and CPU paths.
import { clamp, smoothstep } from './util.js';

export const TONES = ['natural', 'clear', 'warm', 'film', 'bw'];
export const LUT_N = 1024;

// Gentle S around 0.5 on [0,1]; linear continuation outside.
function sCurve(y, c) {
  if (c === 0) return y;
  if (y <= 0) return y * (1 - 2 * c);
  if (y >= 1) return 1 + (y - 1) * (1 - 2 * c);
  return y + 2 * c * (y - y * y) * (2 * y - 1);
}

/**
 * Auto curve for luminance, input = extended-sRGB luma in [0,2], output [0,1].
 * cv = { bp, wp, contrast, maxIn }
 */
export function buildAutoCurve(cv) {
  const lut = new Float32Array(LUT_N);
  const bp = cv.bp, wp = Math.max(cv.wp, bp + 0.3), c = cv.contrast;
  const toeT = 0.02;
  const lv = (x) => {
    let y = (x - bp) / (wp - bp);
    if (y < toeT) y = toeT * Math.exp((y - toeT) / toeT);
    return sCurve(y, c);
  };
  // Shoulder only when values overflow 1 (cubic Hermite, monotone: slope <= 3).
  const m = Math.max(1, lv(Math.max(1, cv.maxIn || 1)));
  const k = m > 1.001 ? clamp((3 - m) / 2, 0.6, 0.98) : 1;
  const sh = (y) => {
    if (y <= k) return y;
    if (k >= 1) return Math.min(y, 1);
    const z = Math.min(1, (y - k) / (m - k));
    const S = (m - k) / (1 - k);
    const h = (z * z * z - 2 * z * z + z) * S + (-2 * z * z * z + 3 * z * z);
    return k + (1 - k) * Math.min(1, h);
  };
  for (let i = 0; i < LUT_N; i++) {
    const x = (i / (LUT_N - 1)) * 2;
    lut[i] = clamp(sh(lv(x)), 0, 1);
  }
  return lut;
}

const mid = (x) => 4 * x * (1 - x);

/**
 * Look parameters for a tone at strength s (0..1).
 * curves: per-channel LUT (RGB interleaved, LUT_N entries, input gamma [0,1]).
 */
export function lookFor(tone, s) {
  const L = {
    tone, sat: 0, vibExtra: 0, sharpenExtra: 0,
    shadowTint: [0, 0, 0], highTint: [0, 0, 0],
    skinProtect: 0.5, bw: 0, bwMix: [0.2126, 0.7152, 0.0722],
    grain: 0, curves: new Float32Array(LUT_N * 3),
  };
  let f;
  switch (tone) {
    case 'clear':
      L.sat = 0.02 * s; L.vibExtra = 0.06 * s; L.sharpenExtra = 0.12 * s; L.skinProtect = 0.6;
      f = (x) => {
        const y = sCurve(Math.pow(x, 1 - 0.1 * s), 0.05 * s);
        return [y - 0.012 * s * mid(x), y + 0.002 * s * mid(x), y + 0.02 * s * mid(x)];
      };
      break;
    case 'warm':
      L.sat = 0.03 * s; L.vibExtra = 0.03 * s; L.skinProtect = 0.55;
      L.highTint = [0.012 * s, 0.006 * s, -0.01 * s];
      f = (x) => {
        const lift = 0.025 * s;
        const y = lift + (1 - lift) * sCurve(x, 0.03 * s);
        return [y + 0.03 * s * mid(x), y + 0.008 * s * mid(x), y - 0.035 * s * mid(x)];
      };
      break;
    case 'film':
      L.sat = -0.12 * s; L.skinProtect = 0.55;
      L.shadowTint = [-0.022 * s, 0.006 * s, 0.02 * s];
      L.highTint = [0.02 * s, 0.008 * s, -0.018 * s];
      L.grain = 0.035 * s;
      f = (x) => {
        const lift = 0.06 * s, top = 1 - 0.055 * s;
        let y = sCurve(x, 0.07 * s);
        // soft highlight roll-off
        if (y > 0.7) { const t = (y - 0.7) / 0.3; y = 0.7 + 0.3 * (t - 0.25 * s * t * t); }
        y = lift + (top - lift) * y;
        return [y, y, y];
      };
      break;
    case 'bw':
      L.bw = 1; L.skinProtect = 0;
      L.bwMix = [0.40, 0.47, 0.13];
      L.grain = 0.02 * s;
      f = (x) => {
        const lift = 0.015 * s;
        const y = lift + (1 - lift) * sCurve(x, 0.12 * s);
        return [y, y, y];
      };
      break;
    default: // natural
      L.vibExtra = 0.05 * s; L.skinProtect = 0.6;
      f = (x) => { const y = sCurve(x, 0.04 * s); return [y, y, y]; };
  }
  for (let i = 0; i < LUT_N; i++) {
    const v = f(i / (LUT_N - 1));
    L.curves[i * 3] = clamp(v[0], 0, 1);
    L.curves[i * 3 + 1] = clamp(v[1], 0, 1);
    L.curves[i * 3 + 2] = clamp(v[2], 0, 1);
  }
  return L;
}

export function lutLookup(lut, n, stride, ch, x) {
  const f = clamp(x, 0, 1) * (n - 1);
  const i = f | 0, t = f - i, j = i + 1 < n ? i + 1 : i;
  return lut[i * stride + ch] + (lut[j * stride + ch] - lut[i * stride + ch]) * t;
}

export { smoothstep };

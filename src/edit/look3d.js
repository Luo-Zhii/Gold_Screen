// Colour-only grading (tone look + portrait preset tweaks + preset exposure) baked into a 3D LUT
// for the live renderer. Same maths as applyLook in gl.js minus skin protection and grain,
// which the live shader adds on top.
import { clamp, s2l, l2s, lumaOf } from './util.js';
import { LUT_N, lookFor, lutLookup } from './tones.js';
import { satScale, vibrance } from './develop.js';
import { PRESET, portraitK, presetLook } from './portrait.js';

export const LOOK_N = 33;
const cache = new Map();
const CACHE_MAX = 8;

// Highlight-safe exposure gain in linear light.
function gainCol(c, g) {
  for (let i = 0; i < 3; i++) {
    let v = s2l(c[i]) * g;
    if (v > 0.8) v = 0.8 + 0.2 * Math.tanh((v - 0.8) / 0.2);
    c[i] = l2s(v);
  }
}

function grade(c, look, vib, gain) {
  if (gain !== 1) gainCol(c, gain);
  vibrance(c, vib, 0);
  if (look.bw) {
    const y = clamp(c[0] * look.bwMix[0] + c[1] * look.bwMix[1] + c[2] * look.bwMix[2], 0, 1);
    const z = lutLookup(look.curves, LUT_N, 3, 1, y);
    c[0] = c[1] = c[2] = z;
    return;
  }
  for (let i = 0; i < 3; i++) c[i] = lutLookup(look.curves, LUT_N, 3, i, c[i]);
  const L = lumaOf(c[0], c[1], c[2]);
  for (let i = 0; i < 3; i++) c[i] += look.shadowTint[i] * (1 - L) * (1 - L) + look.highTint[i] * L * L;
  const dl = L - lumaOf(c[0], c[1], c[2]);
  for (let i = 0; i < 3; i++) c[i] = clamp(c[i] + dl, 0, 1);
  satScale(c, 1 + look.sat);
  for (let i = 0; i < 3; i++) c[i] = clamp(c[i], 0, 1);
}

/**
 * @returns {{key, N, data: Float32Array (RGBA, width N*N, height N: x = r + b*N, y = g), look, vig}}
 */
export function buildLook3D(tone, strength, preset = null, N = LOOK_N) {
  const s = Math.round(clamp(+strength || 0, 0, 1) * 100) / 100;
  const pp = preset ? PRESET[preset] : null;
  const t = pp ? pp.tone : tone;
  const key = `${t}|${s}|${preset || ''}|${N}`;
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  const look = pp ? presetLook(lookFor(t, s), preset, s) : lookFor(t, s);
  const vib = look.bw ? 0 : 0.08 * s + look.vibExtra;
  const pk = pp ? portraitK(s) : 0;
  const gain = pp ? Math.pow(2, pp.ev * pk) : 1;
  const data = new Float32Array(N * N * N * 4);
  const c = [0, 0, 0];
  for (let g = 0; g < N; g++) for (let b = 0; b < N; b++) for (let r = 0; r < N; r++) {
    c[0] = r / (N - 1); c[1] = g / (N - 1); c[2] = b / (N - 1);
    grade(c, look, vib, gain);
    const o = (g * N * N + b * N + r) * 4;
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 1;
  }
  const res = { key, N, data, look, vig: pp ? pp.vig * pk : 0 };
  cache.set(key, res);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return res;
}

// Per-pixel "develop" maths (WB, dehaze/veil, exposure, local tone map, curve).
// JS mirror of the GLSL in gl.js — keep both in sync.
import { clamp, smoothstep, s2l, l2s, lumaOf } from './util.js';
import { LUT_N } from './tones.js';

export function softplus(x) {
  // smooth max(0,x) with ~0.5 EV knee
  if (x > 8) return x;
  return Math.log1p(Math.exp(2 * x)) * 0.5;
}

export function curveAt(lut, x) {
  // lut over [0,2]
  let f = x * 0.5;
  if (f < 0) f = 0; else if (f > 1) f = 1;
  f *= LUT_N - 1;
  const i = f | 0, t = f - i, j = i + 1 < LUT_N ? i + 1 : i;
  return lut[i] + (lut[j] - lut[i]) * t;
}

export function ltmGainEV(U, d, maxSrc) {
  let g = (-(1 - U.ltmKh) * softplus(d - U.ltmH0) + (1 - U.ltmKs) * softplus(-d - U.ltmS0)) * U.ltmAmt;
  if (g < 0) g *= 1 - 0.7 * smoothstep(0.94, 1.0, maxSrc);
  return clamp(g, -1.5, 1.5);
}

// Skin-likeness from colour alone (gamma RGB) — hue angle in CbCr.
export function skinLike(r, g, b) {
  const Y = lumaOf(r, g, b);
  const cb = (b - Y) / 1.8556, cr = (r - Y) / 1.5748;
  const ch = Math.hypot(cb, cr);
  const ang = Math.atan2(cr, cb) * 57.29578;
  return smoothstep(92, 106, ang) * (1 - smoothstep(152, 166, ang)) * smoothstep(0.02, 0.05, ch) * (1 - smoothstep(0.25, 0.35, ch));
}

// Gamut-safe saturation scale around luma.
export function satScale(c, f) {
  const Y = lumaOf(c[0], c[1], c[2]);
  if (f > 1) {
    let kmax = f;
    for (let i = 0; i < 3; i++) {
      const d = c[i] - Y;
      if (d > 1e-5) kmax = Math.min(kmax, (1 - Y) / d);
      else if (d < -1e-5) kmax = Math.min(kmax, Y / -d);
    }
    f = Math.max(1, kmax);
  }
  c[0] = Y + (c[0] - Y) * f; c[1] = Y + (c[1] - Y) * f; c[2] = Y + (c[2] - Y) * f;
}

/**
 * r,g,b: source gamma 0..1. cA: [ltmA, ltmB, tA, tB] at this pixel.
 * faceW: relight mask, glow: light-halo map (night). Writes gamma RGB into out.
 * opt.noCurve: skip auto curve (analysis use), returns extended linear in out.
 */
export function developPixel(U, r, g, b, cA0, cA1, cA2, cA3, faceW, glow, out, opt) {
  const g0 = lumaOf(r, g, b);
  const maxSrc = r > g ? (r > b ? r : b) : (g > b ? g : b);
  let lr = s2l(r), lg = s2l(g), lb = s2l(b);
  const Y0 = lumaOf(lr, lg, lb);
  lr *= U.wb[0]; lg *= U.wb[1]; lb *= U.wb[2];
  // halo around lamps (night)
  if (U.glowK > 0 && glow > 0) {
    const k = U.glowK * glow;
    lr = Math.max(lr - k * U.glowCol[0], lr * 0.55);
    lg = Math.max(lg - k * U.glowCol[1], lg * 0.55);
    lb = Math.max(lb - k * U.glowCol[2], lb * 0.55);
  }
  // dehaze / veiling glare
  let t = clamp(cA2 * g0 + cA3, 0, 1);
  t = 1 - (1 - t) * U.hazeK;
  if (t < U.hazeTmin) t = U.hazeTmin;
  if (t < 0.999) {
    const it = 1 - t;
    lr = Math.max(0, (lr - U.hazeA[0] * it) / t);
    lg = Math.max(0, (lg - U.hazeA[1] * it) / t);
    lb = Math.max(0, (lb - U.hazeA[2] * it) / t);
  }
  // exposure + face relight
  const fev = U.faceEV * faceW;
  const e = U.expo * Math.pow(2, fev);
  lr *= e; lg *= e; lb *= e;
  // local tone mapping on guided base
  const base = cA0 * Math.log2(Y0 + 1e-4) + cA1 + Math.log2(U.expo) + fev;
  const m = Math.pow(2, ltmGainEV(U, base - U.ltmMid, maxSrc));
  lr *= m; lg *= m; lb *= m;
  if (opt && opt.noCurve) { out[0] = lr; out[1] = lg; out[2] = lb; return; }
  // auto curve on luminance, ratio applied in gamma
  const Y = lumaOf(lr, lg, lb);
  const Yg = l2s(Y);
  const Yo = curveAt(U.curve, Yg);
  const ratio = Yg > 1e-5 ? Math.min(Yo / Yg, 8) : 1;
  let cr = l2s(lr) * ratio, cg = l2s(lg) * ratio, cb = l2s(lb) * ratio;
  const mx = Math.max(cr, cg, cb);
  if (mx > 1) {
    const yy = Math.min(lumaOf(cr, cg, cb), 0.999);
    const k = (1 - yy) / Math.max(mx - yy, 1e-5);
    cr = yy + (cr - yy) * k; cg = yy + (cg - yy) * k; cb = yy + (cb - yy) * k;
  }
  out[0] = clamp(cr, 0, 1); out[1] = clamp(cg, 0, 1); out[2] = clamp(cb, 0, 1);
}

// Vibrance with skin protection (applied in the final pass).
export function vibrance(c, vib, skinW) {
  if (vib <= 0) return;
  const sat = Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
  const prot = Math.max(skinW, 0.7 * skinLike(c[0], c[1], c[2]));
  satScale(c, 1 + vib * (1 - sat) * (1 - 0.85 * prot));
}

// Render-time uniforms (strength / tone / beauty applied to analysis P) and notes.
import { clamp } from './util.js';
import { TONES, LUT_N, buildAutoCurve, lookFor } from './tones.js';

export const NOTE_KEYS = ['wb', 'exposure', 'highlights', 'shadows', 'dehaze', 'vibrance', 'sharpen', 'denoise', 'glare',
  'skin_smooth', 'blemish', 'skin_brighten', 'skin_tone', 'eyes', 'teeth', 'shine', 'bg_blur'];

const BEAUTY_LV = { off: 0, light: 0.55, medium: 1 };

export function normOpts(o) {
  o = o || {};
  const s = Number.isFinite(+o.strength) && o.strength !== null && o.strength !== '' ? clamp(+o.strength, 0, 1) : 0.7;
  return {
    tone: TONES.includes(o.tone) ? o.tone : 'natural',
    strength: Math.round(s * 100) / 100,
    beauty: o.beauty in BEAUTY_LV ? o.beauty : 'off',
    bgBlur: !!o.bgBlur,
  };
}

function k(s) {
  return { safe: 0.45 + 0.55 * s, loc: 0.3 + 0.7 * s, enh: s, dn: 0.5 + 0.5 * s, haze: 0.2 + 0.8 * s, ctr: 0.25 + 0.75 * s };
}

const DEFAULT_SKIN = { Y: 0.65, cb: -0.085, cr: 0.105, mag: 0.135, tgtCb: -0.085, tgtCr: 0.105, toneOff: false, red: 0, brightenNeed: 0.3, shineFrac: 0 };

function beautyLevel(P, o) {
  if (!P.hasSkin) return 0;
  let lv = BEAUTY_LV[o.beauty] * (0.6 + 0.4 * o.strength);
  if (P.faces.length && P.faces.every((f) => f.tiny)) lv *= 0.4;
  return lv;
}

/** rw, rh: full-frame size of this render in px. */
export function buildUniforms(P, o, rw, rh) {
  const s = o.strength, K = k(s);
  const look = lookFor(o.tone, s);
  const r = rw / P.W;
  let wb = P.wbGains.map((v) => Math.pow(v, K.safe));
  const nrm = 0.2126 * wb[0] + 0.7152 * wb[1] + 0.0722 * wb[2];
  wb = wb.map((v) => v / nrm);
  const ev = P.ev * K.safe;
  const curve = buildAutoCurve({
    bp: P.curve.bp * K.safe, wp: 1 + (P.curve.wp - 1) * K.safe,
    contrast: P.curve.contrast * K.ctr, maxIn: P.curve.maxIn,
  });
  const lut = new Float32Array(LUT_N * 4);
  for (let i = 0; i < LUT_N; i++) {
    lut[i * 4] = look.curves[i * 3]; lut[i * 4 + 1] = look.curves[i * 3 + 1]; lut[i * 4 + 2] = look.curves[i * 3 + 2];
    lut[i * 4 + 3] = curve[i];
  }
  const nScale = Math.sqrt(clamp(r, 0.2, 1));
  const lv = beautyLevel(P, o);
  const sk = P.skin || DEFAULT_SKIN;
  const allTiny = P.faces.length > 0 && P.faces.every((f) => f.tiny);
  const chromaOK = !P.mono && !!P.skin;
  const U = {
    wb, expo: Math.pow(2, ev), faceEV: P.faceEV * K.loc,
    ltmAmt: K.loc, ltmMid: P.logKey0 + ev, ltmH0: P.ltm.h0, ltmKh: P.ltm.kh, ltmS0: P.ltm.s0, ltmKs: P.ltm.ks,
    hazeA: P.haze.A, hazeK: P.haze.on ? K.haze : 0, hazeTmin: P.haze.tmin,
    vib: P.mono || look.bw ? 0 : P.vib * K.enh + look.vibExtra,
    curve, lut,
    dnL: P.dn.l * K.dn, dnC: P.mono ? 0 : P.dn.c * K.dn,
    dnSigma: Math.max(0.002, P.noise.l * nScale),
    // beauty
    bOn: lv > 0 ? 1 : 0,
    bSmooth: 0.6 * lv,
    bBlem: lv > 0 && !allTiny && P.blemishes.length ? Math.min(1, 0.55 + 0.45 * lv) : 0,
    bRed: chromaOK ? (sk.red * 0.6 + 0.15) * lv : 0,
    bBright: (0.3 + 0.7 * sk.brightenNeed) * lv,
    bTone: chromaOK ? (sk.toneOff ? 0.4 : 0.15) * lv : 0,
    bUnder: allTiny ? 0 : 0.5 * lv,
    bShine: 0.7 * lv,
    bEyes: allTiny ? 0 : 0.6 * lv,
    bTeeth: allTiny || P.mono ? 0 : 0.7 * lv,
    skinYCC: [sk.Y, sk.cb, sk.cr], tgt: [sk.tgtCb, sk.tgtCr],
    faceRef: P.faceRef, blemR: P.blemR,
    // sharpen
    shAmt: P.sharpen * K.ctr + look.sharpenExtra,
    shR: Math.max(0.6, P.sharpenRadius * r),
    shThr: 2.5 * P.noise.l * nScale + 0.003,
    // background
    bgOn: o.bgBlur && P.hasPerson ? 1 : 0,
    bgRadius: 0.02 * (0.6 + 0.4 * s),
    // look
    sat: look.sat, shadowT: look.shadowTint, highT: look.highTint, skinProt: look.skinProtect,
    bw: look.bw, bwMix: look.bwMix, grain: look.grain, grainSize: Math.max(1, Math.max(rw, rh) / 1800),
    mono: P.mono ? 1 : 0,
  };
  return U;
}

export function notesFor(P, o) {
  o = normOpts(o);
  const s = o.strength, K = k(s);
  const set = new Set();
  if (P.wbMag * K.safe >= 0.035) set.add('wb');
  if (Math.abs(P.ev * K.safe) >= 0.2 || P.faceEV * K.loc >= 0.25 || P.curve.bp > 0.025 || P.curve.wp < 0.95) set.add('exposure');
  if ((1 - P.ltm.kh) * K.loc >= 0.1) set.add('highlights');
  if ((1 - P.ltm.ks) * K.loc >= 0.1 || P.faceEV * K.loc >= 0.25) set.add('shadows');
  if (P.haze.on && P.haze.omega * K.haze >= 0.12) set.add('dehaze');
  if (!P.mono && o.tone !== 'bw' && P.vib * K.enh >= 0.07) set.add('vibrance');
  if (P.sharpen * K.ctr >= 0.25) set.add('sharpen');
  if (P.dn.l * K.dn >= 0.25 || (!P.mono && P.dn.c * K.dn >= 0.3)) set.add('denoise');
  if (P.haze.on && P.haze.glareArea >= 0.03 && P.haze.glareMean * K.haze >= 0.08) set.add('glare');
  const lv = beautyLevel(P, o);
  if (lv > 0) {
    const sk = P.skin;
    const allTiny = P.faces.length > 0 && P.faces.every((f) => f.tiny);
    set.add('skin_smooth');
    if (P.blemishes.length && !allTiny) set.add('blemish');
    if (!sk || sk.Y < 0.72) set.add('skin_brighten');
    if (sk && !P.mono && (sk.toneOff || sk.red > 0.3)) set.add('skin_tone');
    if (!allTiny && P.eyeFaces > 0) set.add('eyes');
    if (!allTiny && !P.mono && P.teethFaces > 0) set.add('teeth');
    if (sk && sk.shineFrac > 0.015) set.add('shine');
  }
  if (o.bgBlur && P.hasPerson) set.add('bg_blur');
  return NOTE_KEYS.filter((key) => set.has(key));
}

export function optsKey(o) {
  return `${o.tone}|${o.strength}|${o.beauty}|${o.bgBlur ? 1 : 0}`;
}

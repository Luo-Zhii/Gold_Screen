// Render-time uniforms (strength / tone / beauty / background applied to analysis P) and notes.
import { clamp } from './util.js';
import { TONES, LUT_N, buildAutoCurve, lookFor } from './tones.js';
import { PRESET, normPortrait, portraitK, skinLineTarget, presetLook } from './portrait.js';

export const NOTE_KEYS = ['wb', 'exposure', 'highlights', 'shadows', 'dehaze', 'vibrance', 'sharpen', 'denoise', 'glare',
  'skin_smooth', 'blemish', 'skin_brighten', 'skin_tone', 'eyes', 'teeth', 'shine', 'bg_blur', 'bg',
  'relight', 'rim', 'catchlight', 'undereye', 'skin_line', 'vignette', 'lens_blur', 'flyaway'];

export const BEAUTY_LEVELS = ['off', 'natural', 'medium', 'strong'];
export const BEAUTY_LV = { off: 0, natural: 0.55, light: 0.55, medium: 1, strong: 1.3 };
export const BG_MODES = ['none', 'bokeh', 'strong', 'bw', 'solid', 'studio', 'replace', 'transparent'];
export const BG_CODE = { none: 0, bokeh: 1, strong: 2, bw: 3, solid: 4, studio: 5, replace: 6, transparent: 7 };

export function normBeauty(b) {
  if (b === 'light') return 'natural';
  return b in BEAUTY_LV ? b : 'off';
}

export function normBg(o) {
  let bg = o.bg;
  if (!bg || typeof bg !== 'object') bg = o.bgBlur ? { mode: 'bokeh' } : { mode: 'none' };
  const mode = BG_MODES.includes(bg.mode) ? bg.mode : 'none';
  const a = Number(bg.amount);
  return {
    mode,
    amount: Number.isFinite(a) ? Math.round(clamp(a, 0, 1) * 100) / 100 : 0.6,
    color: typeof bg.color === 'string' && bg.color ? bg.color : null,
    image: bg.image && bg.image.width > 0 && bg.image.height > 0 ? bg.image : null,
  };
}

export function normOpts(o) {
  o = o || {};
  const sv = o.strength;
  const s = sv !== null && sv !== '' && sv !== undefined && Number.isFinite(+sv) ? clamp(+sv, 0, 1) : 0.7;
  return {
    tone: TONES.includes(o.tone) ? o.tone : 'natural',
    strength: Math.round(s * 100) / 100,
    beauty: normBeauty(o.beauty),
    bg: normBg(o),
    portrait: normPortrait(o.portrait),
  };
}

/**
 * Portrait preset resolved against the analysis: effective opts (tone / lens blur) + preset bundle.
 * The preset's tone wins; a user-chosen background mode wins over the automatic lens blur.
 */
export function portraitResolve(P, o) {
  const pp = o.portrait ? PRESET[o.portrait.preset] : null;
  if (!pp) return { o, pp: null, lens: false };
  const eff = { ...o, tone: pp.tone };
  let lens = false;
  if (o.bg.mode === 'none' && pp.lens > 0 && P.hasSubjectMask) {
    eff.bg = { ...o.bg, mode: 'bokeh', amount: Math.round(pp.lens * (0.6 + 0.4 * o.strength) * 100) / 100, lens: true };
    lens = true;
  }
  return { o: eff, pp, lens };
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

// CSS colour → gamma RGB 0..1 (null if unparsable).
const colorCache = new Map();
export function parseColor(css) {
  if (!css) return null;
  if (colorCache.has(css)) return colorCache.get(css);
  let out = null;
  try {
    const c = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(1, 1);
    c.width = 1; c.height = 1;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#010203'; g.fillStyle = css;
    if (g.fillStyle === '#010203' && css.toLowerCase() !== '#010203') throw new Error('bad colour');
    g.fillRect(0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    out = [d[0] / 255, d[1] / 255, d[2] / 255];
  } catch (_) { out = null; }
  colorCache.set(css, out);
  return out;
}

// 'cover' fit of an image into an output of aspect a: uv transform [ox, oy, sx, sy].
export function coverXf(iw, ih, a) {
  const ia = iw / ih;
  if (ia > a) { const sx = a / ia; return [(1 - sx) / 2, 0, sx, 1]; }
  const sy = ia / a;
  return [0, (1 - sy) / 2, 1, sy];
}

const ycc2rgb = (y, cb, cr) => [
  clamp(y + 1.5748 * cr, 0, 1), clamp(y - 0.1873 * cb - 0.4681 * cr, 0, 1), clamp(y + 1.8556 * cb, 0, 1),
];

// Harmonious colours from the image palette for solid/studio backgrounds.
export function paletteColors(pal) {
  let cb = 0.01, cr = 0.012; // warm neutral fallback
  if (pal) {
    const [, bcb, bcr] = pal.bg, [, scb, scr] = pal.subj;
    const bm = Math.hypot(bcb, bcr), sm = Math.hypot(scb, scr);
    if (bm > 0.015) { cb = bcb / bm; cr = bcr / bm; } else if (sm > 0.015) { cb = -scb / sm; cr = -scr / sm; } else { cb = 0.6; cr = 0.8; }
    const n = Math.hypot(cb, cr) || 1;
    cb /= n; cr /= n;
  } else { cb = 0.6; cr = 0.8; }
  return {
    solid: ycc2rgb(0.86, cb * 0.045, cr * 0.045),
    center: ycc2rgb(0.8, cb * 0.04, cr * 0.04),
    edge: ycc2rgb(0.36, cb * 0.03, cr * 0.03),
  };
}

/** bgInfo: { imgMean?:[Y,cb,cr], imgXf?:[ox,oy,sx,sy] } from the renderer. */
export function bgUniforms(P, o, bgInfo) {
  const bg = o.bg;
  const on = bg.mode !== 'none' && P.hasSubjectMask;
  const code = on ? BG_CODE[bg.mode] : 0;
  const pal = paletteColors(P.palette);
  let col = pal.solid, col2 = pal.edge;
  if (bg.mode === 'solid') col = parseColor(bg.color) || pal.solid;
  if (bg.mode === 'studio') { col = parseColor(bg.color) || pal.center; col2 = pal.edge; }
  const sb = P.subjBox || { cx: 0.5, cy: 0.5, hw: 0.2, bottom: 0.92 };
  let match = [1, 0, 0];
  if (bg.mode === 'replace' && bgInfo && bgInfo.imgMean && P.palette) {
    const [iy, icb, icr] = bgInfo.imgMean, [sy, scb, scr] = P.palette.subj;
    match = [clamp(Math.pow(iy / Math.max(sy, 0.05), 0.25), 0.85, 1.15), (icb - scb) * 0.2, (icr - scr) * 0.2];
  }
  const amt = bg.amount;
  const strong = bg.mode === 'strong';
  return {
    bgOn: code ? 1 : 0, bgMode: code,
    bgRadius: strong ? 0.03 + 0.06 * amt : 0.012 + 0.03 * amt,
    bgDepth: bg.mode === 'bokeh' ? (bg.lens && P.portrait && P.portrait.C ? 2 : 1) : 0,
    bgNeedBlur: code && code !== 3 ? 1 : 0,
    bgCol: col, bgCol2: col2,
    subj: [sb.cx, sb.cy, sb.hw, sb.bottom],
    shadow: bg.mode === 'studio' ? 0.3 : bg.mode === 'replace' ? 0.18 : 0,
    match, imgXf: (bgInfo && bgInfo.imgXf) || [0, 0, 1, 1],
    hasImg: bg.mode === 'replace' && bgInfo && bgInfo.imgXf ? 1 : 0,
    aspect: P.W / P.H,
  };
}

// Beauty strengths (shared with live renderer).
export function beautyParams(lv, sk, opts = {}) {
  const c1 = (v) => clamp(v, 0, 1);
  const chromaOK = opts.chromaOK !== false;
  return {
    bOn: lv > 0 ? 1 : 0,
    bSmooth: Math.min(0.95, 0.8 * lv), // mịn da là việc chính của làm đẹp (trước 0.6·lv: nhìn như chỉ sáng mặt)
    bRed: chromaOK ? c1((sk.red * 0.6 + 0.15) * lv) : 0,
    bBright: c1((0.12 + 0.4 * sk.brightenNeed) * lv),
    bTone: chromaOK ? c1((sk.toneOff ? 0.4 : 0.15) * lv) : 0,
    bUnder: opts.noFeatures ? 0 : c1(0.5 * lv),
    bShine: c1(0.7 * lv),
    bEyes: opts.noFeatures ? 0 : c1(0.6 * lv),
    bTeeth: opts.noFeatures || opts.mono ? 0 : c1(0.7 * lv),
  };
}

/** rw, rh: full-frame size of this render in px. */
export function buildUniforms(P, o0, rw, rh, bgInfo) {
  const { o, pp } = portraitResolve(P, o0);
  const s = o.strength, K = k(s);
  const pk = pp ? portraitK(s) : 0;
  const look = pp ? presetLook(lookFor(o.tone, s), o0.portrait.preset, s) : lookFor(o.tone, s);
  const r = rw / P.W;
  let wb = P.wbGains.map((v) => Math.pow(v, K.safe));
  const nrm = 0.2126 * wb[0] + 0.7152 * wb[1] + 0.0722 * wb[2];
  wb = wb.map((v) => v / nrm);
  const ev = P.ev * K.safe + (pp ? pp.ev * pk : 0);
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
  const bp = beautyParams(lv, sk, { chromaOK: !P.mono && !!P.skin, noFeatures: allTiny, mono: P.mono });
  let tgt = [sk.tgtCb, sk.tgtCr];
  const pu = { pOn: 0, relEV: 0, rim: 0, rimCol: [1, 1, 1], fill: 0, vig: 0, vigC: [0.5, 0.45], vigR: 0.8 };
  if (pp) {
    const PT = P.portrait;
    if (P.hasSkin) {
      const feat = !allTiny;
      const chroma = !P.mono && !!P.skin && pp.tone !== 'bw';
      bp.bOn = 1;
      bp.bUnder = Math.max(bp.bUnder, feat ? pp.under * pk : 0);
      bp.bEyes = Math.max(bp.bEyes, feat ? pp.eyes * pk : 0);
      bp.bTeeth = Math.max(bp.bTeeth, feat && chroma ? pp.teeth * pk : 0);
      bp.bBright = Math.max(bp.bBright, pp.bright * pk);
      bp.bShine = Math.max(bp.bShine, 0.5 * pk);
      if (chroma) {
        const t = skinLineTarget(P.skin);
        tgt = [t.cb, t.cr];
        bp.bTone = Math.max(bp.bTone, pp.skinTone * pk);
      }
    }
    if (PT && PT.C) {
      pu.pOn = 1;
      pu.relEV = PT.hasRelight ? pp.relight * pk : 0;
      pu.rim = PT.hasRim ? pp.rim * pk : 0;
      pu.rimCol = pp.rimCol;
      pu.fill = PT.hasFill && P.hasSkin ? pp.fill * pk : 0;
    }
    const sb = P.subjBox;
    pu.vig = pp.vig * pk;
    if (sb) pu.vigC = [sb.cx, clamp(sb.cy - 0.08, 0.2, 0.8)];
  }
  return {
    ...pu,
    fly: flyAmount(P, o, lv, pp),
    wb, expo: Math.pow(2, ev), faceEV: P.faceEV * K.loc,
    ltmAmt: K.loc, ltmMid: P.logKey0 + ev, ltmH0: P.ltm.h0, ltmKh: P.ltm.kh, ltmS0: P.ltm.s0, ltmKs: P.ltm.ks,
    hazeA: P.haze.A, hazeK: P.haze.on ? K.haze : 0, hazeTmin: P.haze.tmin,
    glowK: P.glow ? P.glow.k * K.loc : 0, glowCol: P.glow ? P.glow.col : [1, 1, 1],
    vib: P.mono || look.bw ? 0 : P.vib * K.enh + look.vibExtra,
    curve, lut,
    dnL: P.dn.l * K.dn, dnC: P.mono ? 0 : P.dn.c * K.dn,
    dnSigma: Math.max(0.002, P.noise.l * nScale),
    ...bp,
    bBlem: lv > 0 && !allTiny && P.blemishes.length ? Math.min(1, 0.55 + 0.45 * lv) : 0,
    skinYCC: [sk.Y, sk.cb, sk.cr], tgt,
    faceRef: P.faceRef, blemR: P.blemR,
    shAmt: P.sharpen * K.ctr + look.sharpenExtra,
    shR: Math.max(0.6, P.sharpenRadius * r),
    shThr: 2.5 * P.noise.l * nScale + 0.003,
    ...bgUniforms(P, o, bgInfo),
    sat: look.sat, shadowT: look.shadowTint, highT: look.highTint, skinProt: look.skinProtect,
    bw: look.bw, bwMix: look.bwMix, grain: look.grain, grainSize: Math.max(1, Math.max(rw, rh) / 1800),
    mono: P.mono ? 1 : 0,
  };
}

// Flyaway-hair cleanup strength: portrait or beauty on, a background composite active, confident hair zone.
function flyAmount(P, o, lv, pp) {
  if (!P.flyF || P.maskConfidence !== 'high' || o.bg.mode === 'none' || o.bg.mode === 'bw') return 0;
  if (!pp && !(lv > 0)) return 0;
  return o.bg.mode === 'bokeh' || o.bg.mode === 'strong' ? 0.85 : 0.7;
}

export function notesFor(P, o) {
  const r = portraitResolve(P, normOpts(o));
  o = r.o;
  const pp = r.pp;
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
  if ((P.haze.on && P.haze.glareArea >= 0.03 && P.haze.glareMean * K.haze >= 0.08) || (P.glow && P.glow.k * K.loc >= 0.05)) set.add('glare');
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
  if (flyAmount(P, o, lv, pp) > 0) set.add('flyaway');
  if (r.lens) set.add('lens_blur');
  else if (o.bg.mode !== 'none' && P.hasSubjectMask) set.add(o.bg.mode === 'bokeh' || o.bg.mode === 'strong' ? 'bg_blur' : 'bg');
  if (pp) {
    const PT = P.portrait;
    const allTiny = P.faces.length > 0 && P.faces.every((f) => f.tiny);
    if (PT && PT.C && PT.hasRelight && pp.relight > 0) set.add('relight');
    if (PT && PT.C && PT.hasRim && pp.rim > 0) set.add('rim');
    if (PT && PT.catch.length && pp.catch > 0) set.add('catchlight');
    if (P.hasSkin && !allTiny && P.eyeFaces > 0 && pp.under > 0) set.add('undereye');
    if (P.hasSkin && !allTiny && P.eyeFaces > 0 && pp.eyes > 0) set.add('eyes');
    if (P.hasSkin && !allTiny && !P.mono && pp.tone !== 'bw' && P.teethFaces > 0 && pp.teeth > 0) set.add('teeth');
    if (P.hasSkin && P.skin && !P.mono && pp.tone !== 'bw' && pp.skinTone > 0 && skinLineTarget(P.skin).off) set.add('skin_line');
    if (pp.vig > 0) set.add('vignette');
  }
  return NOTE_KEYS.filter((key) => set.has(key));
}

const imgIds = new WeakMap();
let imgSeq = 0;
function imgId(img) {
  if (!img) return 0;
  if (!imgIds.has(img)) imgIds.set(img, ++imgSeq);
  return imgIds.get(img);
}

export function optsKey(o) {
  const b = o.bg;
  return `${o.tone}|${o.strength}|${o.beauty}|${b.mode}|${b.amount}|${b.color || ''}|${imgId(b.image)}|${o.portrait ? o.portrait.preset : ''}`;
}

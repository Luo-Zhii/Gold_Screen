// Masks built from segmentation + face landmarks, at arbitrary resolution.
import {
  FACE_OVAL, RIGHT_EYE, LEFT_EYE, RIGHT_EYE_LOWER, LEFT_EYE_LOWER, RIGHT_BROW, LEFT_BROW,
  LIPS_OUTER, LIPS_INNER, RIGHT_IRIS, LEFT_IRIS, NOSTRILS, MOUTH_UPPER_INNER, MOUTH_LOWER_INNER,
} from './facemesh.js';
import {
  clamp, smoothstep, boxBlur, rasterize, convexHull, lumaOf, sampleBilinear,
} from './util.js';
import { skinLike } from './develop.js';

export const SEG_BG = 0, SEG_HAIR = 1, SEG_BODY = 2, SEG_FACE = 3, SEG_CLOTH = 4, SEG_OTHER = 5;

// Soft indicator of seg categories resampled (bilinear) to w×h.
export function segPlane(seg, test, w, h) {
  const out = new Float32Array(w * h);
  if (!seg || !seg.categories) return out;
  const sw = seg.width, sh = seg.height, cat = seg.categories;
  const ind = new Float32Array(sw * sh);
  for (let i = 0; i < ind.length; i++) ind[i] = test(cat[i]) ? 1 : 0;
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) out[y * w + x] = sampleBilinear(ind, sw, sh, 1, 0, (x + 0.5) / w, v);
  }
  return out;
}

export const isPerson = (c) => c !== SEG_BG;
export const isSkin = (c) => c === SEG_BODY || c === SEG_FACE;
export const isFaceSkin = (c) => c === SEG_FACE;

// Normalised face → helpers. W,H = source pixel size.
export function faceInfo(f, W, H) {
  const b = f.box;
  const lm = f.landmarks && f.landmarks.length >= 468 ? f.landmarks : null;
  return {
    box: b, lm,
    wFrac: b.w, // fraction of image width
    tiny: b.w < 0.04,
    sizePx: Math.max(b.w * W, b.h * H),
    blink: f.blink || null,
  };
}

const pts = (lm, idx, w, h) => idx.map((i) => [lm[i].x * w, lm[i].y * h]);

export function faceOvalShape(fi, w, h, grow = 1) {
  if (fi.lm) {
    let p = pts(fi.lm, FACE_OVAL, w, h);
    if (grow !== 1) {
      let cx = 0, cy = 0;
      for (const q of p) { cx += q[0]; cy += q[1]; }
      cx /= p.length; cy /= p.length;
      p = p.map((q) => [cx + (q[0] - cx) * grow, cy + (q[1] - cy) * grow]);
    }
    return { poly: p };
  }
  const b = fi.box;
  return { ellipse: [(b.x + b.w / 2) * w, (b.y + b.h * 0.52) * h, b.w * 0.42 * w * grow, b.h * 0.5 * h * grow, 0] };
}

// Shapes to exclude from skin (eyes, brows, lips, nostrils).
export function featureShapes(fi, w, h, dil) {
  if (!fi.lm) return [];
  const out = [];
  for (const idx of [RIGHT_EYE, LEFT_EYE, RIGHT_BROW, LEFT_BROW, LIPS_OUTER, NOSTRILS]) {
    out.push({ poly: convexHull(pts(fi.lm, idx, w, h)), dilate: dil });
  }
  // brows a bit wider (hairs)
  for (const idx of [RIGHT_BROW, LEFT_BROW]) out.push({ poly: convexHull(pts(fi.lm, idx, w, h)), dilate: dil * 1.8 });
  return out;
}

export function eyeShapes(fi, w, h, dil) {
  if (!fi.lm) return [];
  const out = [];
  for (const idx of [RIGHT_EYE, LEFT_EYE]) out.push({ poly: convexHull(pts(fi.lm, idx, w, h)), dilate: dil });
  if (fi.lm.length >= 478) {
    for (const idx of [RIGHT_IRIS, LEFT_IRIS]) {
      const p = pts(fi.lm, idx, w, h);
      let r = 0;
      for (let i = 1; i < p.length; i++) r += Math.hypot(p[i][0] - p[0][0], p[i][1] - p[0][1]);
      r /= p.length - 1;
      out.push({ ellipse: [p[0][0], p[0][1], r * 1.05, r * 1.05, 0], dilate: 0 });
    }
  }
  return out;
}

export function mouthOpen(fi) {
  if (!fi.lm) return false;
  const a = fi.lm[MOUTH_UPPER_INNER], b = fi.lm[MOUTH_LOWER_INNER];
  return Math.abs(b.y - a.y) > fi.box.h * 0.035;
}

export function teethShape(fi, w, h) {
  return { poly: pts(fi.lm, LIPS_INNER, w, h), dilate: 0 };
}

// Under-eye band: lower lid shifted towards the mouth.
export function underEyeShapes(fi, w, h) {
  if (!fi.lm) return [];
  const lm = fi.lm;
  const eyeMid = [(lm[33].x + lm[263].x) / 2 * w, (lm[33].y + lm[263].y) / 2 * h];
  const mouth = [(lm[13].x) * w, (lm[13].y) * h];
  let dx = mouth[0] - eyeMid[0], dy = mouth[1] - eyeMid[1];
  const dl = Math.hypot(dx, dy) || 1;
  dx /= dl; dy /= dl;
  const out = [];
  for (const idx of [RIGHT_EYE_LOWER, LEFT_EYE_LOWER]) {
    const p = pts(lm, idx, w, h);
    const ew = Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]);
    const off = ew * 0.38;
    const low = p.slice().reverse().map((q, i, arr) => {
      const t = Math.sin(Math.PI * (i / (arr.length - 1)));
      return [q[0] + dx * off * (0.35 + 0.65 * t), q[1] + dy * off * (0.35 + 0.65 * t)];
    });
    out.push({ poly: p.concat(low), dilate: 0 });
  }
  return out;
}

/**
 * Skin plane at w×h. rgba: source pixels at w×h (Uint8ClampedArray) or null.
 * Returns { skin, excl } Float32 planes (skin already has features removed).
 */
export function skinPlane(w, h, faces, seg, rgba, W) {
  const n = w * h;
  let skin;
  const scale = w / W;
  if (seg) {
    skin = segPlane(seg, isSkin, w, h);
    for (let i = 0; i < n; i++) skin[i] = smoothstep(0.25, 0.75, skin[i]);
  } else {
    skin = new Float32Array(n);
    for (const fi of faces) {
      const oval = rasterize(w, h, [faceOvalShape(fi, w, h, 0.97)]);
      // median chroma inside the oval (skin-like pixels)
      const cbs = [], crs = [];
      if (rgba) {
        for (let i = 0; i < n; i += 1) {
          if (oval[i] < 0.9) continue;
          const r = rgba[i * 4] / 255, g = rgba[i * 4 + 1] / 255, b = rgba[i * 4 + 2] / 255;
          if (skinLike(r, g, b) < 0.3) continue;
          const Y = lumaOf(r, g, b);
          cbs.push((b - Y) / 1.8556); crs.push((r - Y) / 1.5748);
        }
      }
      let mcb = -0.08, mcr = 0.1, haveMed = false;
      if (cbs.length > 20) {
        cbs.sort((a, b) => a - b); crs.sort((a, b) => a - b);
        mcb = cbs[cbs.length >> 1]; mcr = crs[crs.length >> 1]; haveMed = true;
      }
      for (let i = 0; i < n; i++) {
        if (oval[i] <= 0) continue;
        let wgt = oval[i];
        if (rgba) {
          const r = rgba[i * 4] / 255, g = rgba[i * 4 + 1] / 255, b = rgba[i * 4 + 2] / 255;
          const Y = lumaOf(r, g, b);
          const d = Math.hypot((b - Y) / 1.8556 - mcb, (r - Y) / 1.5748 - mcr);
          wgt *= haveMed ? 1 - smoothstep(0.035, 0.075, d) : skinLike(r, g, b);
          wgt *= smoothstep(0.04, 0.12, Y);
        }
        if (wgt > skin[i]) skin[i] = wgt;
      }
    }
  }
  const shapes = [];
  for (const fi of faces) shapes.push(...featureShapes(fi, w, h, Math.max(1, fi.box.w * W * scale * 0.012)));
  const excl = rasterize(w, h, shapes);
  let fr = 0;
  for (const fi of faces) fr = Math.max(fr, fi.box.w * W * scale);
  const er = Math.max(1, Math.round(fr * 0.01));
  const exclB = boxBlur(excl, w, h, er);
  for (let i = 0; i < n; i++) skin[i] *= 1 - clamp(exclB[i] * 1.5, 0, 1);
  const sr = Math.max(1, Math.round(fr * 0.008));
  return { skin: boxBlur(skin, w, h, sr), excl };
}

/**
 * Full mask textures at mask resolution (RGBA8).
 * A: r skin, g eyes, b teeth region, a blemish heal
 * B: r under-eye, g face relight, b person (raw seg), a lamp-halo (night)
 */
export function buildMaskTextures(mw, mh, W, H, faces, seg, rgba, blemishes, relight, glow) {
  const n = mw * mh;
  const A = new Uint8Array(n * 4), B = new Uint8Array(n * 4);
  const sc = mw / W;
  const { skin } = skinPlane(mw, mh, faces, seg, rgba, W);
  const big = faces.filter((f) => !f.tiny && f.lm);
  const eyes = rasterize(mw, mh, big.flatMap((f) => eyeShapes(f, mw, mh, Math.max(0.5, f.box.w * W * sc * 0.004))));
  const eyesB = boxBlur(eyes, mw, mh, 1);
  const teethF = big.filter(mouthOpen);
  const teeth = rasterize(mw, mh, teethF.map((f) => teethShape(f, mw, mh)));
  const teethB = boxBlur(teeth, mw, mh, 1);
  const under = rasterize(mw, mh, big.flatMap((f) => underEyeShapes(f, mw, mh)));
  let fr = 0;
  for (const f of big) fr = Math.max(fr, f.box.w * W * sc);
  const underB = boxBlur(boxBlur(under, mw, mh, Math.max(1, Math.round(fr * 0.025))), mw, mh, Math.max(1, Math.round(fr * 0.015)));
  const person = seg ? segPlane(seg, isPerson, mw, mh) : null;
  const personB = person ? boxBlur(person, mw, mh, 1) : null;

  // blemish heal discs
  const blem = new Float32Array(n);
  for (const b of blemishes) {
    const cx = b.x * mw, cy = b.y * mh;
    const R = Math.max(1.3, b.r * W * sc * 2.0);
    const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(mw - 1, Math.ceil(cx + R));
    const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(mh - 1, Math.ceil(cy + R));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        const v = 1 - smoothstep(0.45 * R, R, d);
        if (v > blem[y * mw + x]) blem[y * mw + x] = v;
      }
    }
  }

  // face relight: feathered expanded face ellipse, guarded by brightness + person mask
  const rel = new Float32Array(n);
  if (relight && relight.ev > 0.01) {
    const shapes = faces.filter((f) => !f.tiny).map((f) => {
      const b = f.box;
      return { ellipse: [(b.x + b.w / 2) * mw, (b.y + b.h * 0.6) * mh, b.w * 0.68 * mw, b.h * 0.78 * mh, 0] };
    });
    const e = rasterize(mw, mh, shapes);
    let rr = 1;
    for (const f of faces) rr = Math.max(rr, Math.round(f.box.w * mw * 0.18));
    const eb = boxBlur(boxBlur(e, mw, mh, rr), mw, mh, rr);
    for (let i = 0; i < n; i++) {
      let v = eb[i];
      if (v <= 0) continue;
      if (rgba) {
        const Y = lumaOf(rgba[i * 4] / 255, rgba[i * 4 + 1] / 255, rgba[i * 4 + 2] / 255);
        v *= 1 - smoothstep(relight.faceG * 1.35, relight.faceG * 1.9 + 0.05, Y);
      }
      if (personB) v *= smoothstep(0.1, 0.6, personB[i]);
      rel[i] = v;
    }
  }
  const relB = boxBlur(rel, mw, mh, 2);

  const q = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    A[o] = q(skin[i]);
    A[o + 1] = q(eyesB[i]);
    A[o + 2] = q(teethB[i]);
    A[o + 3] = q(blem[i]);
    B[o] = q(underB[i] * (1 - eyesB[i]));
    B[o + 1] = q(relB[i]);
    B[o + 2] = personB ? q(personB[i]) : 0;
    B[o + 3] = glow ? q(glow[i]) : 0;
  }
  let skinPx = 0;
  for (let i = 0; i < n; i++) if (skin[i] > 0.5) skinPx++;
  return { A, B, skinFrac: skinPx / n, teethFaces: teethF.length, eyeFaces: big.length };
}

/**
 * Flyaway-hair zone at mask res (0..1): just outside the smoothed hair contour, near hair, away from
 * body/clothes. Null when the seg has too little hair. Stored in coefB.a and used to push stray
 * strands to the (blurred / replaced) background.
 */
export function flyawayPlane(seg, mw, mh) {
  if (!seg || !seg.categories) return null;
  const hair = segPlane(seg, (c) => c === SEG_HAIR, mw, mh);
  let hs = 0;
  for (let i = 0; i < hair.length; i++) hs += hair[i];
  if (hs / hair.length < 0.002) return null;
  const r = Math.max(2, Math.round(Math.max(mw, mh) * 0.012));
  const smooth = boxBlur(boxBlur(hair, mw, mh, r), mw, mh, r);
  const near = boxBlur(boxBlur(hair, mw, mh, r * 3), mw, mh, r * 3);
  const body = boxBlur(segPlane(seg, (c) => c >= SEG_BODY && c <= SEG_OTHER, mw, mh), mw, mh, Math.max(1, r >> 1));
  const out = new Float32Array(mw * mh);
  let any = 0;
  for (let i = 0; i < out.length; i++) {
    const v = smoothstep(0.02, 0.12, near[i]) * (1 - smoothstep(0.15, 0.45, smooth[i])) * (1 - smoothstep(0.15, 0.4, body[i]));
    out[i] = v;
    any += v;
  }
  return any > out.length * 0.0005 ? out : null;
}

export function applyFly(coefB, fly) {
  if (!fly) return;
  for (let i = 0; i < fly.length; i++) coefB[i * 4 + 3] = fly[i];
}

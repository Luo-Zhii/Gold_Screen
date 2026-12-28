// Beauty analysis: blemish detection on native-res face crops + skin statistics.
import {
  clamp, smoothstep, readRGBA, boxBlur, maskedBlur, minFilter, lumaOf, percentiles,
  throwIfAborted, yieldNow,
} from './util.js';
import { skinPlane } from './masks.js';

const MAX_PER_FACE = 40, MAX_TOTAL = 90;

function cropFace(fi, W, H) {
  const b = fi.box;
  const px = b.w * 0.1, py = b.h * 0.1;
  const x0 = clamp(b.x - px, 0, 1), y0 = clamp(b.y - py, 0, 1);
  const x1 = clamp(b.x + b.w + px, 0, 1), y1 = clamp(b.y + b.h + py, 0, 1);
  return { x: x0 * W, y: y0 * H, w: Math.max(8, (x1 - x0) * W), h: Math.max(8, (y1 - y0) * H) };
}

function toCrop(fi, rc, W, H) {
  const mapX = (x) => (x * W - rc.x) / rc.w, mapY = (y) => (y * H - rc.y) / rc.h;
  return {
    ...fi,
    box: { x: mapX(fi.box.x), y: mapY(fi.box.y), w: fi.box.w * W / rc.w, h: fi.box.h * H / rc.h },
    lm: fi.lm ? fi.lm.map((p) => ({ x: mapX(p.x), y: mapY(p.y), z: p.z })) : null,
  };
}

/** Returns [{x,y,r}] normalised (x,y in 0..1 of source, r relative to source width). */
export async function detectBlemishes(source, W, H, faces, signal) {
  const spots = [];
  for (const fi of faces) {
    if (fi.tiny || !fi.lm) continue;
    throwIfAborted(signal);
    const rc = cropFace(fi, W, H);
    const faceNat = fi.box.w * W;
    const sc = Math.min(1, 360 / faceNat);
    const cw = Math.max(16, Math.round(rc.w * sc)), ch = Math.max(16, Math.round(rc.h * sc));
    const rgba = readRGBA(source, rc.x, rc.y, rc.w, rc.h, cw, ch);
    const lf = toCrop(fi, rc, W, H);
    const fw = lf.box.w * cw; // face width in crop px
    const { skin } = skinPlane(cw, ch, [lf], null, rgba, cw);
    const n = cw * ch;
    const M = new Float32Array(n);
    for (let i = 0; i < n; i++) M[i] = skin[i] > 0.6 ? 1 : 0;
    const Me = minFilter(M, cw, ch, Math.max(2, Math.round(fw * 0.025)));
    const L = new Float32Array(n), Cr = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = rgba[i * 4] / 255, g = rgba[i * 4 + 1] / 255, b = rgba[i * 4 + 2] / 255;
      const Y = lumaOf(r, g, b);
      L[i] = Y; Cr[i] = (r - Y) / 1.5748;
    }
    const rB = Math.max(3, Math.round(fw * 0.045));
    const Bl = maskedBlur(L, M, cw, ch, rB);
    const BCr = maskedBlur(Cr, M, cw, ch, rB);
    const S = boxBlur(L, cw, ch, 1), SCr = boxBlur(Cr, cw, ch, 1);
    const score = new Float32Array(n), dd = [];
    for (let i = 0; i < n; i++) {
      if (!Me[i]) continue;
      const d = Bl[i] - S[i];
      const red = Math.max(0, SCr[i] - BCr[i]);
      score[i] = d + 0.6 * red;
      dd.push(Math.abs(d));
    }
    if (dd.length < 200) continue;
    dd.sort((a, b) => a - b);
    const sigma = 1.4826 * dd[dd.length >> 1];
    const th = Math.max(0.022, 3.2 * sigma);
    const rw = Math.max(2, Math.round(fw * 0.012));
    const rmax = Math.max(3, fw * 0.035);
    const found = [];
    for (let y = rw; y < ch - rw; y++) {
      for (let x = rw; x < cw - rw; x++) {
        const i = y * cw + x, s = score[i];
        if (s < th || !Me[i] || Bl[i] - S[i] < 0.01) continue;
        let isMax = true;
        for (let yy = -rw; yy <= rw && isMax; yy++) {
          for (let xx = -rw; xx <= rw; xx++) {
            if ((xx || yy) && score[i + yy * cw + xx] > s) { isMax = false; break; }
          }
        }
        if (!isMax) continue;
        // extent along 4 directions
        const half = s * 0.45;
        const ext = [];
        let bad = false;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          let k = 1;
          for (; k <= rmax; k++) {
            const xx = x + dx * k, yy = y + dy * k;
            if (xx < 0 || yy < 0 || xx >= cw || yy >= ch) { bad = true; break; }
            if (score[yy * cw + xx] < half) break;
          }
          if (k > rmax) bad = true;
          ext.push(k);
        }
        if (bad) continue;
        const hz = ext[0] + ext[1], vt = ext[2] + ext[3];
        if (Math.max(hz, vt) / Math.max(1, Math.min(hz, vt)) > 2.5) continue;
        const r = (hz + vt) / 4;
        // must sit well inside skin
        let inside = true;
        const rr = Math.max(2, r * 2);
        for (let a = 0; a < 8 && inside; a++) {
          const xx = Math.round(x + Math.cos(a * 0.785) * rr), yy = Math.round(y + Math.sin(a * 0.785) * rr);
          if (xx < 0 || yy < 0 || xx >= cw || yy >= ch || !M[yy * cw + xx]) inside = false;
        }
        if (!inside) continue;
        found.push({ x, y, r, s });
      }
    }
    found.sort((a, b) => b.s - a.s);
    for (const f of found.slice(0, MAX_PER_FACE)) {
      spots.push({
        x: (rc.x + (f.x + 0.5) / sc) / W,
        y: (rc.y + (f.y + 0.5) / sc) / H,
        r: f.r / sc / W,
      });
    }
    await yieldNow();
  }
  return spots.slice(0, MAX_TOTAL);
}

/**
 * Skin colour statistics on developed gamma RGB (proxy). Returns null when too few pixels.
 */
export function skinStats(rgb, skin, n) {
  const Ys = [], cbs = [], crs = [], wts = [];
  for (let i = 0; i < n; i++) {
    if (skin[i] < 0.5) continue;
    const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
    const Y = lumaOf(r, g, b);
    Ys.push(Y); cbs.push((b - Y) / 1.8556); crs.push((r - Y) / 1.5748); wts.push(1);
  }
  if (Ys.length < 40) return null;
  const [Y] = percentiles(Ys, [0.5], 0, 1, 1024);
  const [cb] = percentiles(cbs, [0.5], -0.5, 0.5, 2048);
  const [cr] = percentiles(crs, [0.5], -0.5, 0.5, 2048);
  const mag = Math.hypot(cb, cr);
  const ang = Math.atan2(cr, cb) * 57.29578;
  // pleasant target: hue ~128°, chroma 0.07..0.15
  const tAng = (ang + clamp(128 - ang, -14, 14) * 0.6) / 57.29578;
  const tMag = clamp(mag, 0.07, 0.15);
  let shine = 0;
  for (let i = 0; i < Ys.length; i++) {
    if (Ys[i] > Y + 0.15 && Math.hypot(cbs[i], crs[i]) < mag * 0.6) shine++;
  }
  return {
    Y, cb, cr, mag, ang,
    tgtCb: Math.cos(tAng) * tMag, tgtCr: Math.sin(tAng) * tMag,
    toneOff: Math.abs(ang - 128) > 9 || mag > 0.16 || mag < 0.06,
    red: smoothstep(4, 16, 128 - ang),
    brightenNeed: 1 - smoothstep(0.58, 0.8, Y),
    shineFrac: shine / Ys.length,
    count: Ys.length,
  };
}

// Subject (person / salient object) mask: auto mask, manual touch-up, guided
// refinement coefficients evaluated at full res against the source.
import { clamp, smoothstep, boxBlur, guidedCoefs } from './util.js';

// GrabCut-like object mask on the proxy (no person). Returns Float32 plane or null.
export function objectMask(gam, w, h, guide) {
  const n = w * h, B = 12, NB = B * B * B;
  const bin = new Uint16Array(n);
  const prior = new Float32Array(n), border = new Uint8Array(n);
  const bw = Math.max(2, Math.round(Math.min(w, h) * 0.06));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const q = (v) => Math.min(B - 1, (v * B) | 0);
      bin[i] = q(gam[i * 3]) * B * B + q(gam[i * 3 + 1]) * B + q(gam[i * 3 + 2]);
      const dx = (x + 0.5) / w - 0.5, dy = (y + 0.5) / h - 0.5;
      prior[i] = Math.exp(-0.5 * ((dx / 0.3) ** 2 + (dy / 0.34) ** 2));
      border[i] = x < bw || y < bw || x >= w - bw || y >= h - bw ? 1 : 0;
    }
  }
  let M = new Float32Array(n);
  for (let i = 0; i < n; i++) M[i] = border[i] ? 0 : prior[i] > 0.6 ? 1 : 0.5;
  const r = Math.max(2, Math.round(Math.max(w, h) / 120));
  let L = null;
  for (let it = 0; it < 3; it++) {
    const hf = new Float64Array(NB), hb = new Float64Array(NB);
    let sf = 0, sb = 0;
    for (let i = 0; i < n; i++) {
      if (M[i] > 0.6 && !border[i]) { hf[bin[i]]++; sf++; }
      if (M[i] < 0.35 || border[i]) { hb[bin[i]]++; sb++; }
    }
    if (sf < 20 || sb < 20) return null;
    L = new Float32Array(n);
    const v = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const pf = (hf[bin[i]] + 0.5) / (sf + 0.5 * NB), pb = (hb[bin[i]] + 0.5) / (sb + 0.5 * NB);
      L[i] = pf / (pf + pb);
      v[i] = border[i] ? L[i] * 0.3 : L[i] * (0.6 + 0.4 * prior[i]);
    }
    const sm = boxBlur(v, w, h, 1);
    const gc = guidedCoefs(guide, sm, w, h, r * 2, 1e-3);
    for (let i = 0; i < n; i++) M[i] = smoothstep(0.35, 0.65, gc.A[i] * guide[i] + gc.B[i]);
  }
  let area = 0, lf = 0, lb = 0, cf = 0, cb = 0;
  for (let i = 0; i < n; i++) {
    area += M[i];
    if (M[i] > 0.5) { lf += L[i]; cf++; } else { lb += L[i]; cb++; }
  }
  area /= n;
  if (area < 0.03 || area > 0.85 || !cf || !cb) return null;
  if (lf / cf - lb / cb < 0.25) return null;
  return M;
}

// Combine auto mask with manual edits (E in -1..1).
export function composeMask(auto, edit) {
  const out = new Float32Array(auto.length);
  for (let i = 0; i < out.length; i++) {
    const e = edit[i], a = auto[i];
    out[i] = e > 0 ? a + (1 - a) * e : a * (1 + e);
  }
  return out;
}

// Paint soft strokes into edit plane. strokes: [{points:[{x,y}], radius, add}]
export function paintStrokes(edit, mw, mh, strokes) {
  for (const s of strokes || []) {
    const pts = (s.points || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
    if (!pts.length) continue;
    const R = Math.max(1, (s.radius || 0.02) * mw);
    const target = s.add === false ? -1 : 1;
    const stamp = (cx, cy) => {
      const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(mw - 1, Math.ceil(cx + R));
      const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(mh - 1, Math.ceil(cy + R));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const w = 1 - smoothstep(0.55 * R, R, Math.hypot(x + 0.5 - cx, y + 0.5 - cy));
        if (w <= 0) continue;
        const i = y * mw + x;
        edit[i] += (target - edit[i]) * w;
      }
    };
    let px = pts[0].x * mw, py = pts[0].y * mh;
    stamp(px, py);
    for (let k = 1; k < pts.length; k++) {
      const nx = pts[k].x * mw, ny = pts[k].y * mh;
      const steps = Math.max(1, Math.ceil(Math.hypot(nx - px, ny - py) / (R / 3)));
      for (let j = 1; j <= steps; j++) stamp(px + (nx - px) * j / steps, py + (ny - py) * j / steps);
      px = nx; py = ny;
    }
  }
}

/**
 * Guided coefficients at mask res (guide = gamma luma). Returns RGBA Float32:
 * A, B, raw mask, 0. Full-res: q = A*g + B, clamped by raw.
 */
export function subjectCoefs(M, guide, mw, mh) {
  const n = mw * mh;
  const gc = guidedCoefs(guide, M, mw, mh, Math.max(2, Math.round(Math.max(mw, mh) / 120)), 2e-3);
  const out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    out[i * 4] = gc.A[i]; out[i * 4 + 1] = gc.B[i]; out[i * 4 + 2] = M[i];
  }
  return out;
}

export function evalSubject(coef, guide, n) {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const raw = coef[i * 4 + 2];
    let q = smoothstep(0.3, 0.7, clamp(coef[i * 4] * guide[i] + coef[i * 4 + 1], 0, 1));
    q = clamp(q, smoothstep(0.85, 1, raw), smoothstep(0, 0.3, raw));
    out[i] = (q * 255 + 0.5) | 0;
  }
  return out;
}

export function subjectBox(M, mw, mh) {
  let x0 = mw, x1 = -1, y0 = mh, y1 = -1, sx = 0, sy = 0, sw = 0;
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    const v = M[y * mw + x];
    if (v < 0.5) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    sx += x * v; sy += y * v; sw += v;
  }
  if (x1 < 0) return null;
  return { cx: (sx / sw + 0.5) / mw, cy: (sy / sw + 0.5) / mh, hw: (x1 - x0 + 1) / mw / 2, bottom: (y1 + 1) / mh };
}

export function maskFrac(M) {
  let s = 0;
  for (let i = 0; i < M.length; i++) s += M[i];
  return s / M.length;
}

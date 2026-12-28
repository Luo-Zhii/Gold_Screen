// Pro-portrait: presets, extra analysis (relight / rim / lens depth / shadow fill / catchlights)
// and helpers shared by params.js (uniforms, notes) and index.js (catchlight overlay).
import { clamp, smoothstep, fitSize, readRGBA, lumaOf, boxBlur, rasterize, resizePlane } from './util.js';
import { FACE_OVAL } from './facemesh.js';
import { segPlane, isPerson } from './masks.js';
import { composeMask } from './subject.js';

export const PORTRAIT_PRESETS = ['natural', 'studio', 'cinema', 'korean', 'bw_classic', 'linkedin'];

/**
 * Per-preset bundle at strength 1 (scaled by 0.4 + 0.6·strength).
 * relight: EV swing of the virtual key; rim: rim/hair light; fill: nose/nasolabial lift; under/eyes/teeth/skinTone/bright: beauty floors;
 * lens: background blur amount (0 = off); vig: vignette; ev: global exposure; catch: catchlight opacity; look: tweaks on the tone look.
 */
export const PRESET = {
  natural: { tone: 'natural', relight: 0.35, rim: 0, rimCol: [1, 1, 1], fill: 0.5, under: 0.45, eyes: 0.35, teeth: 0.4, skinTone: 0.3, bright: 0.25, lens: 0.4, vig: 0.12, ev: 0, catch: 0.7, look: {} },
  studio: { tone: 'clear', relight: 0.6, rim: 0.28, rimCol: [1, 0.98, 0.95], fill: 0.6, under: 0.55, eyes: 0.45, teeth: 0.5, skinTone: 0.4, bright: 0.35, lens: 0.55, vig: 0.18, ev: 0.05, catch: 0.85, look: {} },
  cinema: {
    tone: 'warm', relight: 0.85, rim: 0.38, rimCol: [1, 0.82, 0.6], fill: 0.4, under: 0.45, eyes: 0.4, teeth: 0.4, skinTone: 0.35, bright: 0.15, lens: 0.75, vig: 0.32, ev: -0.08, catch: 0.75,
    look: { sat: -0.04, shadowT: [-0.014, 0.004, 0.016], highT: [0.012, 0.005, -0.01], grain: 0.012 },
  },
  korean: {
    tone: 'clear', relight: 0.2, rim: 0, rimCol: [1, 1, 1], fill: 0.85, under: 0.75, eyes: 0.45, teeth: 0.6, skinTone: 0.45, bright: 0.6, lens: 0.38, vig: 0, ev: 0.18, catch: 0.8,
    look: { sat: -0.05, shadowT: [0.004, 0.004, 0.01], highT: [0.006, -0.002, 0.008] },
  },
  bw_classic: { tone: 'bw', relight: 0.65, rim: 0.25, rimCol: [1, 1, 1], fill: 0.45, under: 0.5, eyes: 0.45, teeth: 0, skinTone: 0, bright: 0.2, lens: 0.5, vig: 0.26, ev: 0, catch: 0.85, look: { grain: 0.018 } },
  linkedin: { tone: 'natural', relight: 0.3, rim: 0, rimCol: [1, 1, 1], fill: 0.6, under: 0.55, eyes: 0.35, teeth: 0.45, skinTone: 0.35, bright: 0.3, lens: 0.25, vig: 0, ev: 0.1, catch: 0.7, look: { sat: -0.03 } },
};

export function normPortrait(p) {
  if (!p) return null;
  if (p === true) return { preset: 'natural' };
  const id = typeof p === 'string' ? p : p.preset;
  return { preset: PORTRAIT_PRESETS.includes(id) ? id : 'natural' };
}

export const portraitK = (s) => 0.4 + 0.6 * s;

/** Tone look with the preset's colour tweaks applied (shared by stills and the live 3D LUT). */
export function presetLook(look, preset, s) {
  const pp = PRESET[preset];
  if (!pp || !pp.look) return look;
  const l = pp.look, pk = portraitK(s);
  if (l.sat) look.sat += l.sat * pk;
  if (l.grain) look.grain += l.grain * pk;
  if (l.shadowT) look.shadowTint = look.shadowTint.map((v, i) => v + l.shadowT[i] * pk);
  if (l.highT) look.highTint = look.highTint.map((v, i) => v + l.highT[i] * pk);
  return look;
}

/** Skin-line target (YCbCr hue ~123°, chroma capped so skin never over-saturates). */
export function skinLineTarget(sk) {
  const ang = sk.ang + clamp(123 - sk.ang, -20, 20) * 0.85;
  const mag = clamp(sk.mag, 0.06, 0.125);
  const a = ang / 57.29578;
  return { cb: Math.cos(a) * mag, cr: Math.sin(a) * mag, off: Math.abs(sk.ang - 123) > 4 || sk.mag > 0.125 || sk.mag < 0.06 };
}

// ---------- analysis ----------
const RIGHT_EYE_KEYS = { up: 159, lo: 145, a: 33, b: 133, iris: 468 };
const LEFT_EYE_KEYS = { up: 386, lo: 374, a: 362, b: 263, iris: 473 };

function discMean(rgba, w, h, cx, cy, r) {
  let s = 0, n = 0;
  const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(h - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > r * r) continue;
    const i = (y * w + x) * 4;
    s += lumaOf(rgba[i] / 255, rgba[i + 1] / 255, rgba[i + 2] / 255); n++;
  }
  return n ? s / n : 0;
}

// Key-light direction (image coords, y down, z towards camera) from cheek / forehead-chin luminance.
function estimateLight(faces, rgba, gw, gh) {
  let lx = 0, ly = 0, wsum = 0, turn = 0;
  for (const f of faces) {
    const lm = f.lm, P = (i) => [lm[i].x * gw, lm[i].y * gh];
    const r = Math.max(1, f.box.w * gw * 0.08);
    const A = discMean(rgba, gw, gh, ...P(50), r), B = discMean(rgba, gw, gh, ...P(280), r);
    const T = discMean(rgba, gw, gh, ...P(151), r), D = discMean(rgba, gw, gh, ...P(199), r);
    const m = Math.max(0.05, (A + B + T + D) / 4);
    // landmark 50 sits at smaller x than 280 in an unmirrored frame; sort by x to be safe
    const sx = lm[50].x < lm[280].x ? 1 : -1;
    const w = f.box.w;
    lx += clamp(((B - A) * sx / m) * 2.5, -1, 1) * w;
    ly += clamp(((D - T) / m) * 2.5, -1, 1) * w;
    const mid = (lm[234].x + lm[454].x) / 2, half = Math.abs(lm[454].x - lm[234].x) / 2 || 1e-3;
    turn += ((lm[1].x - mid) / half) * w;
    wsum += w;
  }
  if (!wsum) return [-0.45, -0.5, 0.75];
  lx /= wsum; ly /= wsum; turn /= wsum;
  if (Math.abs(lx) < 0.15) lx = 0.45 * (turn > 0.05 ? 1 : -1); // flat light: classic 45° from the side the face turns to
  else lx = Math.sign(lx) * clamp(Math.abs(lx), 0.3, 0.8);
  ly = Math.min(ly - 0.35, -0.25);
  const l = Math.hypot(lx, ly, 0.85);
  return [lx / l, ly / l, 0.85 / l];
}

function catchlights(source, W, H, faces, L) {
  const out = [];
  let haveAny = false;
  for (const f of faces) {
    const lm = f.lm;
    if (!lm || lm.length < 478 || f.tiny) continue;
    for (const k of [RIGHT_EYE_KEYS, LEFT_EYE_KEYS]) {
      const ew = Math.hypot((lm[k.a].x - lm[k.b].x) * W, (lm[k.a].y - lm[k.b].y) * H);
      const eh = Math.abs(lm[k.up].y - lm[k.lo].y) * H;
      if (ew < 6 || eh / ew < 0.2) continue; // closed / squinting
      const c = lm[k.iris];
      let r = 0;
      for (let j = 1; j <= 4; j++) r += Math.hypot((lm[k.iris + j].x - c.x) * W, (lm[k.iris + j].y - c.y) * H);
      r /= 4;
      if (r < 2.5) continue;
      const s = Math.min(Math.max(8, r * 2.4), W, H), N = 32;
      const x0 = clamp(c.x * W - s / 2, 0, W - s), y0 = clamp(c.y * H - s / 2, 0, H - s);
      let px;
      try { px = readRGBA(source, x0, y0, s, s, N, N); } catch (_) { continue; }
      const rr = (r / s) * N, ccx = ((c.x * W - x0) / s) * N, ccy = ((c.y * H - y0) / s) * N, ys = [];
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        if ((x + 0.5 - ccx) ** 2 + (y + 0.5 - ccy) ** 2 > rr * rr) continue;
        const i = (y * N + x) * 4;
        ys.push(lumaOf(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255));
      }
      if (ys.length < 8) continue;
      ys.sort((a, b) => a - b);
      const med = ys[ys.length >> 1], top = ys[Math.floor(ys.length * 0.985)];
      if (top > 0.7 && top - med > 0.28) haveAny = true;
      let dx = L[0], dy = Math.min(L[1], -0.3);
      const dl = Math.hypot(dx, dy) || 1;
      dx /= dl; dy /= dl;
      out.push({ x: (c.x * W + dx * r * 0.38) / W, y: (c.y * H + dy * r * 0.38) / H, r: (r * 0.2) / W });
    }
  }
  return haveAny ? [] : out;
}

function fillShapes(f, w, h) {
  const lm = f.lm;
  if (!lm) return [];
  const p = (i) => [lm[i].x * w, lm[i].y * h];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const out = [];
  // nasolabial folds: nose wing → mouth corner, nudged towards the cheek
  for (const [nose, mouth, cheek] of [[64, 61, 205], [294, 291, 425]]) {
    out.push({ poly: [p(nose), mix(p(nose), p(cheek), 0.45), mix(p(mouth), p(cheek), 0.4), p(mouth)] });
  }
  // nose sides (inner eye corner → bridge → nose wing)
  for (const [eye, wing] of [[133, 64], [362, 294]]) out.push({ poly: [p(eye), p(6), p(4), p(wing)] });
  return out;
}

/**
 * Builds P.portrait = { C (RGBA8 at mask res: r relight 0.5=neutral, g rim, b lens depth, a shadow fill),
 * light, sRef, catch:[{x,y,r}], hasRelight, hasRim, hasFill }.
 */
export function analyzePortrait(P, source) {
  const { W, H, mw, mh } = P;
  const faces = (P.faces || []).filter((f) => !f.tiny && f.lm);
  const { w: gw, h: gh } = fitSize(W, H, 320);
  const gn = gw * gh, D = Math.max(gw, gh);
  let M = null;
  if (P.hasSubjectMask) M = resizePlane(composeMask(P.subjAuto, P.subjEdit), mw, mh, gw, gh);
  else if (P.seg) M = segPlane(P.seg, isPerson, gw, gh);
  if (!M && faces.length) {
    M = rasterize(gw, gh, faces.map((f) => {
      const b = f.box;
      return { ellipse: [(b.x + b.w / 2) * gw, (b.y + b.h * 0.55) * gh, b.w * 0.75 * gw, b.h * 0.85 * gh, 0] };
    }));
  }
  const res = { C: null, light: [-0.45, -0.5, 0.75], sRef: 0.5, catch: [], hasRelight: false, hasRim: false, hasFill: false };
  if (!M) return res;
  const rgba = readRGBA(source, 0, 0, W, H, gw, gh);
  const L = faces.length ? estimateLight(faces, rgba, gw, gh) : res.light;
  res.light = L;

  // pseudo-height: rounded body dome from the mask + face relief from landmark depth
  const blur2 = (a, r) => boxBlur(boxBlur(a, gw, gh, r), gw, gh, r);
  const b1 = blur2(M, Math.max(1, Math.round(D * 0.03))), b2 = blur2(M, Math.max(1, Math.round(D * 0.08)));
  const Hh = new Float32Array(gn);
  for (let i = 0; i < gn; i++) Hh[i] = (0.5 * b1[i] + 0.5 * b2[i]) * D * 0.12;
  const faceW = new Float32Array(gn);
  for (const f of faces) {
    const lm = f.lm;
    const fpx = f.box.w * gw;
    let zEdge = 0;
    for (const i of FACE_OVAL) zEdge += lm[i].z || 0;
    zEdge /= FACE_OVAL.length;
    const oval = blur2(rasterize(gw, gh, [{ poly: FACE_OVAL.map((i) => [lm[i].x * gw, lm[i].y * gh]) }]), Math.max(1, Math.round(fpx * 0.05)));
    const acc = new Float32Array(gn), wacc = new Float32Array(gn);
    const hasZ = lm.some((p) => p.z);
    const sig = Math.max(1, fpx * 0.07), R = Math.ceil(sig * 2.5), i2s = 1 / (2 * sig * sig);
    if (hasZ) {
      for (const p of lm) {
        const cx = p.x * gw, cy = p.y * gh, hz = (zEdge - (p.z || 0)) * gw;
        const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(gw - 1, Math.ceil(cx + R));
        const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(gh - 1, Math.ceil(cy + R));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const d2 = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2, wt = Math.exp(-d2 * i2s);
          const i = y * gw + x;
          acc[i] += wt * hz; wacc[i] += wt;
        }
      }
    }
    const b = f.box, ecx = (b.x + b.w / 2) * gw, ecy = (b.y + b.h * 0.52) * gh, ea = b.w * 0.5 * gw, eb = b.h * 0.6 * gh;
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const i = y * gw + x;
      if (oval[i] <= 0.001) continue;
      let hf;
      if (hasZ && wacc[i] > 1e-3) hf = acc[i] / wacc[i];
      else { const dx = (x + 0.5 - ecx) / ea, dy = (y + 0.5 - ecy) / eb; hf = Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy)) * fpx * 0.3; }
      Hh[i] += oval[i] * Math.max(0, hf);
      faceW[i] = Math.max(faceW[i], oval[i]);
    }
  }
  const Hs = boxBlur(Hh, gw, gh, 1);
  const wrap = 0.5, S = new Float32Array(gn);
  const nx = new Float32Array(gn), ny = new Float32Array(gn);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const i = y * gw + x;
    const gx = (Hs[y * gw + Math.min(gw - 1, x + 1)] - Hs[y * gw + Math.max(0, x - 1)]) / 2;
    const gy = (Hs[Math.min(gh - 1, y + 1) * gw + x] - Hs[Math.max(0, y - 1) * gw + x]) / 2;
    const l = Math.hypot(gx, gy, 1);
    const n0 = -gx / l, n1 = -gy / l, n2 = 1 / l;
    nx[i] = n0; ny[i] = n1;
    S[i] = clamp((n0 * L[0] + n1 * L[1] + n2 * L[2] + wrap) / (1 + wrap), 0, 1);
  }
  let ss = 0, sw = 0;
  for (let i = 0; i < gn; i++) {
    const w = faces.length ? faceW[i] * M[i] : M[i] > 0.5 ? 1 : 0;
    ss += S[i] * w; sw += w;
  }
  const sRef = sw > 1 ? ss / sw : 0.5;
  res.sRef = sRef;
  const rel = new Float32Array(gn);
  let relMax = 0;
  for (let i = 0; i < gn; i++) { rel[i] = clamp((S[i] - sRef) * 2.2, -1, 1) * M[i]; relMax = Math.max(relMax, Math.abs(rel[i])); }
  res.hasRelight = relMax > 0.08;

  // rim: thin band inside the silhouette, stronger on the side facing away from the key and towards the top
  const rs = Math.max(1, Math.round(D * 0.01));
  const bs = blur2(M, rs);
  const rim = new Float32Array(gn);
  const lxy = Math.hypot(L[0], L[1]) || 1, kx = -L[0] / lxy, ky = -L[1] / lxy;
  let rimSum = 0;
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const i = y * gw + x;
    const band = clamp((M[i] - bs[i]) * 3, 0, 1);
    if (band <= 0) continue;
    const ox = -(bs[y * gw + Math.min(gw - 1, x + 1)] - bs[y * gw + Math.max(0, x - 1)]);
    const oy = -(bs[Math.min(gh - 1, y + 1) * gw + x] - bs[Math.max(0, y - 1) * gw + x]);
    const ol = Math.hypot(ox, oy) || 1;
    const side = 0.35 + 0.65 * clamp((ox / ol) * kx + (oy / ol) * ky, 0, 1);
    const top = 0.55 + 0.45 * (1 - y / gh);
    const bottomEdge = 1 - smoothstep(0.92, 0.99, (y + 0.5) / gh); // frame-cut edges aren't silhouettes
    rim[i] = band * side * top * bottomEdge;
    rimSum += rim[i];
  }
  res.hasRim = rimSum > gn * 0.001;

  // lens depth: 0 on the subject, rising with distance from the body
  const b3 = blur2(M, Math.max(1, Math.round(D * 0.25)));
  const depth = new Float32Array(gn);
  for (let i = 0; i < gn; i++) depth[i] = clamp((1 - (b1[i] + b2[i] + b3[i]) / 3) * (1 - M[i] * 0.85) * 1.5, 0, 1);

  // shadow fill (nose sides, nasolabial folds) at mask res
  let fill = new Float32Array(mw * mh);
  if (faces.length) {
    const raw = rasterize(mw, mh, faces.flatMap((f) => fillShapes(f, mw, mh)));
    let fr = 1;
    for (const f of faces) fr = Math.max(fr, Math.round(f.box.w * mw * 0.03));
    fill = boxBlur(boxBlur(raw, mw, mh, fr), mw, mh, fr);
    res.hasFill = true;
  }

  const relM = resizePlane(boxBlur(rel, gw, gh, 1), gw, gh, mw, mh);
  const rimM = resizePlane(rim, gw, gh, mw, mh), depM = resizePlane(depth, gw, gh, mw, mh);
  const n = mw * mh, C = new Uint8Array(n * 4);
  const q = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0);
  for (let i = 0; i < n; i++) {
    C[i * 4] = q(0.5 + 0.5 * relM[i]);
    C[i * 4 + 1] = q(rimM[i]);
    C[i * 4 + 2] = q(depM[i]);
    C[i * 4 + 3] = q(fill[i]);
  }
  res.C = C;
  res.catch = catchlights(source, W, H, faces, L);
  return res;
}

/** Soft catchlights drawn on the finished canvas (normalised coords). */
export function drawCatchlights(canvas, list, alpha) {
  if (!list || !list.length || alpha <= 0) return;
  const g = canvas.getContext('2d');
  if (!g) return;
  const W = canvas.width, H = canvas.height;
  g.save();
  g.globalCompositeOperation = 'screen';
  for (const c of list) {
    const x = c.x * W, y = c.y * H, r = Math.max(0.8, c.r * W);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${(0.85 * alpha).toFixed(3)})`);
    gr.addColorStop(0.45, `rgba(255,255,255,${(0.55 * alpha).toFixed(3)})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

/** Small illustration for a preset card (no photo needed). */
export function portraitPresetSwatch(g, w, h, id) {
  const p = PRESET[id] || PRESET.natural;
  const bw = id === 'bw_classic';
  const bgs = {
    natural: ['#b9c7b0', '#6f8466'], studio: ['#8f98ab', '#2f3442'], cinema: ['#c58a52', '#2a1d16'],
    korean: ['#f4ecef', '#d9d6e6'], bw_classic: ['#9a9a9a', '#2b2b2b'], linkedin: ['#dfe4ea', '#aab4c0'],
  }[id] || ['#bbb', '#555'];
  const r = g.createRadialGradient(w * 0.5, h * 0.42, 2, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
  r.addColorStop(0, bgs[0]); r.addColorStop(1, bgs[1]);
  g.fillStyle = r; g.fillRect(0, 0, w, h);
  if (p.lens > 0) {
    g.fillStyle = bw ? 'rgba(255,255,255,0.18)' : 'rgba(255,240,210,0.22)';
    for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(w * ((i * 37 + 11) % 100) / 100, h * ((i * 23 + 7) % 45) / 100 + 4, w * 0.07, 0, 7); g.fill(); }
  }
  const skin = bw ? '#c9c9c9' : id === 'korean' ? '#f6d9c8' : id === 'cinema' ? '#e0a77f' : '#e6b89c';
  const shirt = bw ? '#3a3a3a' : id === 'linkedin' ? '#2f4f7a' : id === 'cinema' ? '#5a3424' : id === 'korean' ? '#f2f2f6' : '#4b5a6e';
  g.fillStyle = shirt; g.beginPath(); g.ellipse(w / 2, h * 1.02, w * 0.34, h * 0.32, 0, Math.PI, 0); g.fill();
  g.fillStyle = skin; g.beginPath(); g.ellipse(w / 2, h * 0.45, w * 0.17, h * 0.21, 0, 0, 7); g.fill();
  // key light side
  if (p.relight > 0.25) {
    const k = g.createLinearGradient(w * 0.33, 0, w * 0.67, 0);
    k.addColorStop(0, `rgba(255,255,255,${(p.relight * 0.25).toFixed(2)})`); k.addColorStop(1, `rgba(0,0,0,${(p.relight * 0.3).toFixed(2)})`);
    g.fillStyle = k; g.beginPath(); g.ellipse(w / 2, h * 0.45, w * 0.17, h * 0.21, 0, 0, 7); g.fill();
  }
  if (p.rim > 0) {
    g.strokeStyle = bw ? 'rgba(255,255,255,0.8)' : `rgba(255,${Math.round(230 * p.rimCol[1])},${Math.round(220 * p.rimCol[2])},0.85)`;
    g.lineWidth = Math.max(1.5, w * 0.018);
    g.beginPath(); g.ellipse(w / 2, h * 0.45, w * 0.17, h * 0.21, 0, -Math.PI * 0.15, Math.PI * 0.45); g.stroke();
  }
  g.fillStyle = '#2a1d18'; g.beginPath(); g.ellipse(w / 2, h * 0.32, w * 0.19, h * 0.11, 0, Math.PI, 0); g.fill();
  if (p.vig > 0) {
    const v = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${(p.vig * 1.6).toFixed(2)})`);
    g.fillStyle = v; g.fillRect(0, 0, w, h);
  }
}

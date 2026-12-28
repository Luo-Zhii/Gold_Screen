// One-time analysis on a ≤512 px proxy (+ a few native crops). Produces the
// parameter set P used by every render so preview and export match.
import {
  clamp, smoothstep, fitSize, readRGBA, S2L, l2s, lumaOf, boxBlur, minFilter, guidedCoefs,
  percentiles, throwIfAborted, yieldNow, resizePlane,
} from './util.js';
import { objectMask, subjectCoefs, subjectBox } from './subject.js';
import { segPlane, isPerson, isSkin, faceInfo, skinPlane, buildMaskTextures, flyawayPlane, applyFly } from './masks.js';
import { developPixel } from './develop.js';
import { buildAutoCurve, LUT_N } from './tones.js';
import { detectBlemishes, skinStats } from './beauty.js';

const SCENE_HAZE = { landscape: 1, architecture: 0.9, other: 0.6, object: 0.3, food: 0.25, portrait: 0.35, group: 0.4, selfie: 0.3, night: 0 };
const SCENE_SHARP = { landscape: 0.55, architecture: 0.6, object: 0.5, food: 0.45, portrait: 0.3, group: 0.35, selfie: 0.25, night: 0.2, other: 0.4 };
const SCENE_KEY = { night: 0.085, food: 0.2, landscape: 0.17, architecture: 0.18 };

function estimateWB(P, n, lin, gam, Y0, maxS, skinP, scene) {
  const neutralIdx = [];
  let gw = [0, 0, 0], gwN = 0, neu = [0, 0, 0], neuW = 0, valid = 0;
  const Yv = [];
  for (let i = 0; i < n; i++) {
    if (maxS[i] > 0.96 || Y0[i] < 0.008) continue;
    const r = gam[i * 3], g = gam[i * 3 + 1], b = gam[i * 3 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = (mx - mn) / (mx + 1e-3);
    if (sat > 0.75 || (skinP && skinP[i] > 0.4)) continue;
    valid++;
    gw[0] += lin[i * 3]; gw[1] += lin[i * 3 + 1]; gw[2] += lin[i * 3 + 2]; gwN++;
    Yv.push(Y0[i]);
    if (sat < 0.18 && Y0[i] > 0.02) {
      const w = Math.sqrt(Y0[i]);
      neu[0] += lin[i * 3] * w; neu[1] += lin[i * 3 + 1] * w; neu[2] += lin[i * 3 + 2] * w; neuW += w;
      neutralIdx.push(i);
    }
  }
  if (gwN < n * 0.05) return { gains: [1, 1, 1], mag: 0 };
  const [p97] = percentiles(Yv, [0.97], 0, 1, 2048);
  let wp = [0, 0, 0], wpN = 0;
  for (let i = 0; i < n; i++) {
    if (maxS[i] > 0.96 || Y0[i] < p97) continue;
    wp[0] += lin[i * 3]; wp[1] += lin[i * 3 + 1]; wp[2] += lin[i * 3 + 2]; wpN++;
  }
  const lc = (e) => [Math.log(Math.max(e[0], 1e-6) / Math.max(e[1], 1e-6)), Math.log(Math.max(e[2], 1e-6) / Math.max(e[1], 1e-6))];
  const ests = [], wts = [];
  ests.push(lc(gw)); wts.push(0.35);
  if (wpN > 10) { ests.push(lc(wp)); wts.push(0.25); }
  const neuFrac = neutralIdx.length / valid;
  if (neuW > 0 && neutralIdx.length > 30) { ests.push(lc(neu)); wts.push(0.4 * Math.min(1, neuFrac / 0.05)); }
  let ws = 0, le = [0, 0];
  for (let k = 0; k < ests.length; k++) { le[0] += ests[k][0] * wts[k]; le[1] += ests[k][1] * wts[k]; ws += wts[k]; }
  le[0] /= ws; le[1] /= ws;
  let spread = 0;
  for (let a = 0; a < ests.length; a++) for (let b = a + 1; b < ests.length; b++) {
    spread = Math.max(spread, Math.hypot(ests[a][0] - ests[b][0], ests[a][1] - ests[b][1]));
  }
  const conf = (1 - smoothstep(0.12, 0.4, spread)) * (0.55 + 0.45 * Math.min(1, neuFrac / 0.05));
  let cr = -le[0], cb = -le[1];
  let a = (cr + cb) / 2, d = (cr - cb) / 2;
  const warmKeep = scene === 'night' ? 0.35 : scene === 'landscape' || scene === 'food' ? 0.45 : 0.62;
  d *= d < 0 ? warmKeep : 0.85;
  a *= 0.8;
  d = clamp(d, -0.25, 0.25) * conf; a = clamp(a, -0.15, 0.15) * conf;
  cr = a + d; cb = a - d;
  // skin sanity anchor
  if (skinP) {
    let s = [0, 0, 0], sn = 0;
    for (let i = 0; i < n; i++) if (skinP[i] > 0.5 && maxS[i] < 0.97) { s[0] += lin[i * 3]; s[1] += lin[i * 3 + 1]; s[2] += lin[i * 3 + 2]; sn++; }
    if (sn > 40) {
      const angAt = (t) => {
        const r = l2s(s[0] / sn * Math.exp(cr * t)), g = l2s(s[1] / sn), b = l2s(s[2] / sn * Math.exp(cb * t));
        const Y = lumaOf(r, g, b);
        return Math.atan2((r - Y) / 1.5748, (b - Y) / 1.8556) * 57.29578;
      };
      let best = 1, bestErr = Infinity, chosen = -1;
      for (const t of [1, 0.75, 0.5, 0.25, 0]) {
        const ang = angAt(t);
        if (ang >= 104 && ang <= 150) { chosen = t; break; }
        const e = Math.abs(ang - 128);
        if (e < bestErr) { bestErr = e; best = t; }
      }
      const t = chosen >= 0 ? chosen : best;
      cr *= t; cb *= t;
    }
  }
  const gr = Math.exp(cr), gb = Math.exp(cb);
  const norm = 0.2126 * gr + 0.7152 + 0.0722 * gb;
  return { gains: [gr / norm, 1 / norm, gb / norm], mag: Math.max(Math.abs(cr), Math.abs(cb)) };
}

function estimateNoise(source, W, H) {
  const cs = Math.max(16, Math.min(160, W, H));
  const sl = [], sc = [];
  for (const [px, py] of [[0.5, 0.5], [0.3, 0.35], [0.7, 0.65]]) {
    const x = clamp(Math.round(px * W - cs / 2), 0, W - cs), y = clamp(Math.round(py * H - cs / 2), 0, H - cs);
    const d = readRGBA(source, x, y, cs, cs, cs, cs);
    const n = cs * cs;
    const Y = new Float32Array(n), Cb = new Float32Array(n), Cr = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = d[i * 4] / 255, g = d[i * 4 + 1] / 255, b = d[i * 4 + 2] / 255;
      const yy = lumaOf(r, g, b);
      Y[i] = yy; Cb[i] = (b - yy) / 1.8556; Cr[i] = (r - yy) / 1.5748;
    }
    const grads = [], hy = [], hc = [];
    for (let yy = 1; yy < cs - 1; yy++) for (let xx = 1; xx < cs - 1; xx++) {
      const i = yy * cs + xx;
      grads.push(Math.abs(Y[i + 1] - Y[i - 1]) + Math.abs(Y[i + cs] - Y[i - cs]));
    }
    const [thr] = percentiles(grads, [0.3], 0, 1, 4096);
    const m3 = (A, i) => (A[i - cs - 1] + A[i - cs] + A[i - cs + 1] + A[i - 1] + A[i] + A[i + 1] + A[i + cs - 1] + A[i + cs] + A[i + cs + 1]) / 9;
    let k = 0;
    for (let yy = 1; yy < cs - 1; yy++) for (let xx = 1; xx < cs - 1; xx++, k++) {
      if (grads[k] > thr) continue;
      const i = yy * cs + xx;
      if (Y[i] < 0.02 || Y[i] > 0.98) continue;
      hy.push(Math.abs(Y[i] - m3(Y, i)));
      hc.push(Math.abs(Cb[i] - m3(Cb, i)) + Math.abs(Cr[i] - m3(Cr, i)));
    }
    if (hy.length < 50) continue;
    sl.push(1.4826 * percentiles(hy, [0.5], 0, 0.2, 4096)[0] / 0.943);
    sc.push(1.4826 * percentiles(hc, [0.5], 0, 0.4, 4096)[0] / 0.943 / 2);
  }
  const med = (a) => (a.length ? a.slice().sort((p, q) => p - q)[a.length >> 1] : 0.003);
  return { l: med(sl), c: med(sc) };
}

export async function analyze(source, ctx, onProgress) {
  const signal = ctx.signal;
  const prog = (p) => { try { onProgress && onProgress(p); } catch (_) { /* ignore */ } };
  const W = source.width, H = source.height;
  const scene = ctx.scene || 'other';
  const night = scene === 'night' || !!ctx.night;
  const nightFrames = Math.max(1, (ctx.night && +ctx.night.frames) || 1);
  const { w: pw, h: ph } = fitSize(W, H, 512);
  const n = pw * ph;
  const rgba = readRGBA(source, 0, 0, W, H, pw, ph);
  prog(0.08);
  throwIfAborted(signal);

  const seg = ctx.seg && ctx.seg.categories && ctx.seg.width > 0 && ctx.seg.height > 0 ? ctx.seg : null;
  const faces = (ctx.faces || []).filter((f) => f && f.box && f.box.w > 0 && f.box.h > 0).map((f) => faceInfo(f, W, H));

  const gam = new Float32Array(n * 3), lin = new Float32Array(n * 3);
  const Y0 = new Float32Array(n), g0 = new Float32Array(n), logY = new Float32Array(n), maxS = new Float32Array(n);
  let chromaSum = 0;
  for (let i = 0; i < n; i++) {
    const r8 = rgba[i * 4], g8 = rgba[i * 4 + 1], b8 = rgba[i * 4 + 2];
    const r = r8 / 255, g = g8 / 255, b = b8 / 255;
    gam[i * 3] = r; gam[i * 3 + 1] = g; gam[i * 3 + 2] = b;
    lin[i * 3] = S2L[r8]; lin[i * 3 + 1] = S2L[g8]; lin[i * 3 + 2] = S2L[b8];
    Y0[i] = lumaOf(lin[i * 3], lin[i * 3 + 1], lin[i * 3 + 2]);
    g0[i] = lumaOf(r, g, b);
    logY[i] = Math.log2(Y0[i] + 1e-4);
    const mx = Math.max(r, g, b);
    maxS[i] = mx;
    chromaSum += mx - Math.min(r, g, b);
  }
  const mono = chromaSum / n < 0.012;
  let lampN = 0;
  for (let i = 0; i < n; i++) if (maxS[i] > 0.97) lampN++;
  const lamps = night && lampN / n > 0.002;
  const person = seg ? segPlane(seg, isPerson, pw, ph) : null;
  const skinP = seg || faces.length ? skinPlane(pw, ph, faces, seg, rgba, W).skin : null;

  // 1. white balance
  const wb = mono ? { gains: [1, 1, 1], mag: 0 } : estimateWB(null, n, lin, gam, Y0, maxS, skinP, night ? 'night' : scene);
  const wl = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    wl[i * 3] = lin[i * 3] * wb.gains[0]; wl[i * 3 + 1] = lin[i * 3 + 1] * wb.gains[1]; wl[i * 3 + 2] = lin[i * 3 + 2] * wb.gains[2];
  }
  prog(0.18);
  await yieldNow(); throwIfAborted(signal);

  // 2. haze + veiling glare → transmission, guided coefficients (guide = gamma luma)
  const maxP = Math.max(pw, ph);
  const rr = Math.max(2, Math.round(maxP / 40));
  const mnc = new Float32Array(n);
  for (let i = 0; i < n; i++) mnc[i] = Math.min(wl[i * 3], wl[i * 3 + 1], wl[i * 3 + 2]);
  const dcRaw = minFilter(mnc, pw, ph, rr);
  const [dthr] = percentiles(dcRaw, [0.999], 0, 2, 4096);
  let A = [0, 0, 0], an = 0;
  for (let i = 0; i < n; i++) if (dcRaw[i] >= dthr) { A[0] += wl[i * 3]; A[1] += wl[i * 3 + 1]; A[2] += wl[i * 3 + 2]; an++; }
  A = an ? A.map((v) => clamp(v / an, 0.05, 1.5)) : [1, 1, 1];
  const Ay = lumaOf(A[0], A[1], A[2]);
  let omegaHaze = 0, glareArea = 0, glareMean = 0;
  const tPlane = new Float32Array(n).fill(1);
  let hazeOn = false;
  if (Ay > 0.25 && scene !== 'night') {
    for (let i = 0; i < n; i++) mnc[i] = Math.min(wl[i * 3] / A[0], wl[i * 3 + 1] / A[1], wl[i * 3 + 2] / A[2]);
    const dcN = minFilter(mnc, pw, ph, rr);
    const nonSky = [];
    for (let i = 0; i < n; i++) if (Y0[i] < 0.7 * Ay) nonSky.push(dcN[i]);
    const [hz] = percentiles(nonSky.length > n * 0.1 ? nonSky : dcN, [0.5], 0, 1.5, 2048);
    omegaHaze = (SCENE_HAZE[scene] ?? 0.6) * smoothstep(0.12, 0.35, hz) * 0.8;
    const rg = Math.max(3, Math.round(maxP / 20));
    const dcB = boxBlur(dcN, pw, ph, rg);
    const [p15] = percentiles(dcB, [0.15], 0, 1.5, 2048);
    const floorV = Math.max(p15, 0.02);
    const Yd = new Float32Array(n), Y2 = new Float32Array(n);
    for (let i = 0; i < n; i++) { const y = lumaOf(wl[i * 3], wl[i * 3 + 1], wl[i * 3 + 2]); Yd[i] = y; Y2[i] = y * y; }
    const mY = boxBlur(Yd, pw, ph, rg), mY2 = boxBlur(Y2, pw, ph, rg);
    const glare = new Float32Array(n);
    let gc = 0, gs = 0;
    for (let i = 0; i < n; i++) {
      const sd = Math.sqrt(Math.max(0, mY2[i] - mY[i] * mY[i]));
      const v = clamp((dcB[i] - floorV - 0.06) * 2.2, 0, 0.55) * (1 - smoothstep(0.15, 0.5, sd / (mY[i] + 0.02)));
      glare[i] = v;
      if (v > 0.08) { gc++; gs += v; }
    }
    glareArea = gc / n; glareMean = gc ? gs / gc : 0;
    if (glareArea < 0.03 || floorV > 0.2) { glare.fill(0); glareArea = 0; glareMean = 0; }
    for (let i = 0; i < n; i++) {
      let om = Math.min(0.85, omegaHaze + glare[i]);
      if (person) om *= 1 - 0.6 * person[i];
      tPlane[i] = clamp(1 - om * dcN[i], 0, 1);
      if (om > 0.01) hazeOn = true;
    }
  }
  const tc = hazeOn ? guidedCoefs(g0, tPlane, pw, ph, rr, 1e-3) : null;
  const hazeTmin = scene === 'landscape' || scene === 'architecture' ? 0.38 : 0.5;
  prog(0.3);
  await yieldNow(); throwIfAborted(signal);

  // apply WB+dehaze on proxy
  const dl = new Float32Array(n * 3), Yd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let t = tc ? clamp(tc.A[i] * g0[i] + tc.B[i], 0, 1) : 1;
    if (t < hazeTmin) t = hazeTmin;
    for (let c = 0; c < 3; c++) dl[i * 3 + c] = t < 0.999 ? Math.max(0, (wl[i * 3 + c] - A[c] * (1 - t)) / t) : wl[i * 3 + c];
    Yd[i] = lumaOf(dl[i * 3], dl[i * 3 + 1], dl[i * 3 + 2]);
  }

  // 3. exposure (scene key + faces)
  const [y01, y99, y98] = percentiles(Yd, [0.01, 0.99, 0.98], 0, 1.5, 4096);
  let ls = 0, lc = 0;
  for (let i = 0; i < n; i++) if (Yd[i] >= y01 && Yd[i] <= y99) { ls += Math.log2(Yd[i] + 1e-4); lc++; }
  const logKey = lc ? ls / lc : -2.5;
  const target = SCENE_KEY[scene] || 0.18;
  let ev = Math.log2(target) - logKey;
  ev = Math.sign(ev) * Math.max(0, Math.abs(ev) - 0.25) * 0.6;
  const room = Math.log2(1 / Math.max(y98, 1e-3)) + 0.5;
  ev = clamp(Math.min(ev, room), -0.8, 1.2);
  let faceEV = 0, faceG = 0.5;
  const bigFaces = faces.filter((f) => !f.tiny);
  if (bigFaces.length) {
    const fy = [], fg = [];
    let area = 0;
    for (const f of bigFaces) {
      const b = f.box;
      area += b.w * b.h;
      const x0 = Math.floor((b.x + b.w * 0.2) * pw), x1 = Math.ceil((b.x + b.w * 0.8) * pw);
      const y0 = Math.floor((b.y + b.h * 0.25) * ph), y1 = Math.ceil((b.y + b.h * 0.85) * ph);
      for (let y = Math.max(0, y0); y < Math.min(ph, y1); y++) for (let x = Math.max(0, x0); x < Math.min(pw, x1); x++) {
        const i = y * pw + x;
        if (skinP && skinP[i] < 0.4) continue;
        fy.push(Yd[i]); fg.push(g0[i]);
      }
    }
    if (fy.length > 12) {
      const [Yf] = percentiles(fy, [0.5], 0, 1.5, 4096);
      [faceG] = percentiles(fg, [0.5], 0, 1, 1024);
      const Yf2 = Yf * Math.pow(2, ev);
      if (Yf2 < 0.15) {
        const deficit = Math.min(2, Math.log2(0.22 / Math.max(Yf2, 1e-3)));
        const share = area > 0.06 ? 0.5 : 0.3;
        const add = clamp(Math.min(deficit * share, room - ev), 0, deficit);
        ev += add;
        faceEV = clamp(deficit - add, 0, 1);
      } else if (Yf2 > 0.5) {
        ev -= Math.min(0.5, Math.log2(Yf2 / 0.42) * 0.6);
      }
    }
  }
  if (night) ev = Math.min(ev, 0.9);
  ev = clamp(ev, -1, 1.5);
  prog(0.4);

  // 4. local tone mapping: guided base of log luminance
  const lr = Math.max(4, Math.round(maxP / 24));
  const lt = guidedCoefs(logY, logY, pw, ph, lr, 0.12);
  const [l1, l99] = percentiles(logY, [0.01, 0.99], -14, 1, 4096);
  let ks0 = 0, kc0 = 0;
  for (let i = 0; i < n; i++) if (logY[i] >= l1 && logY[i] <= l99) { ks0 += logY[i]; kc0++; }
  const logKey0 = kc0 ? ks0 / kc0 : -2.5;
  const dArr = new Float32Array(n);
  for (let i = 0; i < n; i++) dArr[i] = lt.A[i] * logY[i] + lt.B[i] - logKey0;
  const [d3, d98] = percentiles(dArr, [0.03, 0.98], -12, 8, 4096);
  const h0 = 1.2, s0 = 1.6;
  const hiSpan = d98, shSpan = -d3;
  let kh = clamp(1 - 0.55 * smoothstep(h0 + 0.6, h0 + 3.0, hiSpan), 0.45, 1);
  if (lamps) kh = Math.min(kh, 0.6);
  let ks = clamp(1 - 0.5 * smoothstep(s0 + 0.8, s0 + 3.5, shSpan), 0.5, 1);
  if (night) ks = clamp(ks, 0.6, 0.8);
  prog(0.5);
  await yieldNow(); throwIfAborted(signal);

  // 5. curve stats from proxy developed without curve
  const Ufull = {
    wb: wb.gains, expo: Math.pow(2, ev), faceEV: 0,
    ltmAmt: 1, ltmMid: logKey0 + ev, ltmH0: h0, ltmKh: kh, ltmS0: s0, ltmKs: ks,
    hazeA: A, hazeK: 1, hazeTmin, vib: 0, curve: null,
  };
  const tmp = [0, 0, 0];
  const Yg = new Float32Array(n);
  const cA = (i) => [lt.A[i], lt.B[i], tc ? tc.A[i] : 0, tc ? tc.B[i] : 1];
  for (let i = 0; i < n; i++) {
    const c = cA(i);
    developPixel(Ufull, gam[i * 3], gam[i * 3 + 1], gam[i * 3 + 2], c[0], c[1], c[2], c[3], 0, 0, tmp, { noCurve: true });
    Yg[i] = l2s(lumaOf(tmp[0], tmp[1], tmp[2]));
  }
  const [q001, q999, q9995] = percentiles(Yg, [0.001, 0.999, 0.9995], 0, 2, 4096);
  const bp = q001 > 0.015 ? Math.min(q001 * 0.85, 0.12) : 0;
  let wpv = q999 < 0.93 ? Math.max(q999 * 1.02, 0.8) : 1;
  if (night) wpv = Math.max(wpv, 0.92);
  let m1 = 0, m2 = 0;
  for (let i = 0; i < n; i++) { const y = clamp((Yg[i] - bp) / (wpv - bp), 0, 1); m1 += y; m2 += y * y; }
  m1 /= n; m2 /= n;
  const std = Math.sqrt(Math.max(0, m2 - m1 * m1));
  const contrast = clamp((0.22 - std) * 1.0, 0, 0.15);
  const curve = { bp, wp: wpv, contrast, maxIn: Math.max(1, q9995, lamps ? 1.35 : 1) };
  Ufull.curve = buildAutoCurve(curve);
  const dev = new Float32Array(n * 3);
  let satS = 0, satN = 0;
  for (let i = 0; i < n; i++) {
    const c = cA(i);
    developPixel(Ufull, gam[i * 3], gam[i * 3 + 1], gam[i * 3 + 2], c[0], c[1], c[2], c[3], 0, 0, tmp);
    dev[i * 3] = tmp[0]; dev[i * 3 + 1] = tmp[1]; dev[i * 3 + 2] = tmp[2];
    if (!skinP || skinP[i] < 0.3) { satS += Math.max(tmp[0], tmp[1], tmp[2]) - Math.min(tmp[0], tmp[1], tmp[2]); satN++; }
  }
  const meanSat = satN ? satS / satN : 0.3;
  let vib = mono ? 0 : clamp((0.3 - meanSat) * 1.1, 0.03, 0.3);
  if (!mono && scene === 'food') vib += 0.05;
  if (!mono && scene === 'landscape') vib += 0.03;
  if (scene === 'portrait' || scene === 'selfie') vib = Math.min(vib, 0.18);
  prog(0.6);
  await yieldNow(); throwIfAborted(signal);

  // 6/7. noise + sharpening
  const noise = estimateNoise(source, W, H);
  let dnL = smoothstep(0.006, 0.02, noise.l);
  let dnC = smoothstep(0.004, 0.015, noise.c);
  if (night) {
    // merged stacks: more frames → less extra denoise needed
    const fk = clamp(1.25 / Math.sqrt(nightFrames) + 0.25, 0.5, 1.2);
    dnL = clamp(smoothstep(0.004, 0.016, noise.l) * fk, 0, 1);
    dnC = clamp(Math.max(0.35, smoothstep(0.003, 0.01, noise.c)) * fk, 0, 1);
  }
  const sharpen = (SCENE_SHARP[night ? 'night' : scene] ?? 0.4) * (1 - 0.6 * dnL);
  const sharpenRadius = Math.max(0.8, Math.max(W, H) / 3200);

  // skin stats on developed proxy
  const skin = skinP && !mono ? skinStats(dev, skinP, n) : null;
  prog(0.68);
  await yieldNow(); throwIfAborted(signal);

  let personFrac = 0;
  if (person) {
    for (let i = 0; i < n; i++) personFrac += person[i];
    personFrac /= n;
  }
  const hasPerson = !!person && personFrac > 0.02 && personFrac < 0.97;
  const coefA = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    coefA[i * 4] = lt.A[i]; coefA[i * 4 + 1] = lt.B[i];
    coefA[i * 4 + 2] = tc ? tc.A[i] : 0; coefA[i * 4 + 3] = tc ? tc.B[i] : 1;
  }

  // 8-10. blemishes + mask textures
  const blemishes = await detectBlemishes(source, W, H, faces, signal);
  prog(0.85);
  const { w: mw, h: mh } = fitSize(W, H, 1024);
  const mrgba = readRGBA(source, 0, 0, W, H, mw, mh);
  const nm = mw * mh;
  // lamp halo map (night)
  let glowPlane = null, glow = null;
  if (night) {
    const lamp = new Float32Array(nm), col = [0, 0, 0];
    let lc = 0;
    for (let i = 0; i < nm; i++) {
      const mx = Math.max(mrgba[i * 4], mrgba[i * 4 + 1], mrgba[i * 4 + 2]) / 255;
      const l = smoothstep(0.88, 0.99, mx);
      lamp[i] = l;
      if (l > 0.5) { col[0] += S2L[mrgba[i * 4]]; col[1] += S2L[mrgba[i * 4 + 1]]; col[2] += S2L[mrgba[i * 4 + 2]]; lc++; }
    }
    if (lc > nm * 0.0005) {
      const r1 = Math.max(2, Math.round(Math.max(mw, mh) * 0.012)), r2 = r1 * 3;
      const b1 = boxBlur(boxBlur(lamp, mw, mh, r1), mw, mh, r1), b2 = boxBlur(boxBlur(lamp, mw, mh, r2), mw, mh, r2);
      const core = boxBlur(lamp, mw, mh, 1);
      glowPlane = new Float32Array(nm);
      for (let i = 0; i < nm; i++) glowPlane[i] = clamp((0.6 * b1[i] + 0.4 * b2[i]) * 2.5, 0, 1) * (1 - clamp(core[i] * 2, 0, 1));
      const cm = Math.max(col[0], col[1], col[2]) || 1;
      glow = { k: 0.16, col: col.map((v) => v / cm) };
    }
  }
  const mt = buildMaskTextures(mw, mh, W, H, faces, seg, mrgba, blemishes, { ev: faceEV, faceG }, glowPlane);

  // subject mask: person seg, else salient object
  const guideM = new Float32Array(nm);
  for (let i = 0; i < nm; i++) guideM[i] = lumaOf(mrgba[i * 4] / 255, mrgba[i * 4 + 1] / 255, mrgba[i * 4 + 2] / 255);
  let subjAuto = null, maskConfidence = null, subjP = null;
  if (hasPerson) {
    subjAuto = segPlane(seg, isPerson, mw, mh);
    subjP = person;
    maskConfidence = 'high';
  } else {
    const om = objectMask(gam, pw, ph, g0);
    if (om) { subjAuto = resizePlane(om, pw, ph, mw, mh); subjP = om; maskConfidence = 'low'; }
  }
  if (!subjAuto) subjAuto = new Float32Array(nm);
  const coefB = subjectCoefs(subjAuto, guideM, mw, mh);
  // stray-hair zone only with a confident person mask
  const flyF = maskConfidence === 'high' ? flyawayPlane(seg, mw, mh) : null;
  applyFly(coefB, flyF);
  let palette = null;
  if (subjP) {
    const acc = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (let i = 0; i < n; i++) {
      const k2 = subjP[i] > 0.6 ? 1 : subjP[i] < 0.3 ? 0 : -1;
      if (k2 < 0) continue;
      const r = dev[i * 3], g = dev[i * 3 + 1], b = dev[i * 3 + 2], y = lumaOf(r, g, b);
      const a = acc[k2];
      a[0] += y; a[1] += (b - y) / 1.8556; a[2] += (r - y) / 1.5748; a[3]++;
    }
    if (acc[0][3] > 10 && acc[1][3] > 10) {
      const m = (a) => [a[0] / a[3], a[1] / a[3], a[2] / a[3]];
      palette = { bg: m(acc[0]), subj: m(acc[1]) };
    }
  }
  prog(0.97);

  let faceRef = 0;
  for (const f of faces) if (!f.tiny) faceRef = Math.max(faceRef, f.box.w);
  let segSkin = 0;
  if (seg) { for (let i = 0; i < seg.categories.length; i++) if (isSkin(seg.categories[i])) segSkin++; segSkin /= seg.categories.length; }
  const hasSkin = (faces.some((f) => f.box.w >= 0.02) && mt.skinFrac > 0.0005) || segSkin > 0.01;
  if (!faceRef && hasSkin) faceRef = 0.15;
  let blemR = 0;
  if (blemishes.length) blemR = blemishes.map((b) => b.r).sort((a, b) => a - b)[blemishes.length >> 1];

  return {
    W, H, scene, mono, seg,
    wbGains: wb.gains, wbMag: wb.mag,
    ev, faceEV, faceG, logKey0,
    ltm: { h0, kh, s0, ks },
    haze: { A, tmin: hazeTmin, omega: omegaHaze, glareArea, glareMean, on: hazeOn },
    curve, vib, sharpen, sharpenRadius, noise, dn: { l: dnL, c: dnC },
    skin, faces, faceRef, blemishes, blemR,
    pw, ph, coefA,
    mw, mh, maskA: mt.A, maskB: mt.B, coefB,
    teethFaces: mt.teethFaces, eyeFaces: mt.eyeFaces,
    hasSkin, hasPerson,
    night, glow,
    guideM, subjAuto, subjEdit: new Float32Array(nm), maskVer: 0,
    maskConfidence, hasSubjectMask: !!maskConfidence, flyF, subjBox: subjectBox(subjAuto, mw, mh), palette,
    lutN: LUT_N,
  };
}

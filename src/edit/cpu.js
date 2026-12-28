// CPU fallback (no WebGL2 / context lost). Same maths as gl.js, capped at ~3 MP,
// chunked with yields. Denoise is skipped here.
import {
  clamp, smoothstep, fitSize, readRGBA, makeCanvas, ctx2d, freeCanvas, sampleBilinear,
  lumaOf, boxBlur, guidedCoefs, yieldNow,
} from './util.js';
import { developPixel, satScale, vibrance } from './develop.js';
import { LUT_N, lutLookup } from './tones.js';


const fract = (x) => x - Math.floor(x);
function hash12(x, y) {
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash12(ix, iy), b = hash12(ix + 1, iy), c = hash12(ix, iy + 1), d = hash12(ix + 1, iy + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
const toYCC = (r, g, b) => { const y = lumaOf(r, g, b); return [y, (b - y) / 1.8556, (r - y) / 1.5748]; };
const fromYCC = (q) => [q[0] + 1.5748 * q[2], q[0] - 0.1873 * q[1] - 0.4681 * q[2], q[0] + 1.8556 * q[1]];

// Area-average downscale of a 3-channel float image.
function downscale3(src, w, h, dw, dh) {
  const out = new Float32Array(dw * dh * 3);
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor(y * h / dh), y1 = Math.max(y0 + 1, Math.floor((y + 1) * h / dh));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor(x * w / dw), x1 = Math.max(x0 + 1, Math.floor((x + 1) * w / dw));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const i = (yy * w + xx) * 3;
        r += src[i]; g += src[i + 1]; b += src[i + 2]; n++;
      }
      const o = (y * dw + x) * 3;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
    }
  }
  return out;
}

function personAt(P, g, u, v, fly = 0) {
  const A = sampleBilinear(P.coefB, P.mw, P.mh, 4, 0, u, v), B = sampleBilinear(P.coefB, P.mw, P.mh, 4, 1, u, v);
  const q = smoothstep(0.3, 0.7, clamp(A * g + B, 0, 1));
  const raw = sampleBilinear(P.coefB, P.mw, P.mh, 4, 2, u, v);
  const f = fly > 0 ? fly * sampleBilinear(P.coefB, P.mw, P.mh, 4, 3, u, v) : 0;
  return clamp(q, smoothstep(0.85, 1, raw), smoothstep(0, 0.3, raw)) * (1 - f);
}

// Mirror of BG_FN in gl.js. Returns alpha; writes col in place.
// dk: lens-depth weight (portrait lens blur), 1 otherwise.
function composeBg(U, col, u, v, p, bb, bbA, img, dk = 1) {
  const m = U.bgMode;
  if (!m) return 1;
  const bgw = 1 - p;
  if (m === 1 || m === 2) {
    const k = bgw * smoothstep(0.02, 0.2, bbA) * dk;
    for (let c = 0; c < 3; c++) col[c] += (bb[c] - col[c]) * k;
    return 1;
  }
  if (m === 3) {
    const y = lumaOf(col[0], col[1], col[2]);
    for (let c = 0; c < 3; c++) col[c] += (y - col[c]) * bgw;
    return 1;
  }
  let fg = col.slice();
  if (bbA > 0.05 && p > 0.02 && p < 0.98) {
    const k = 0.7 * (1 - smoothstep(0.6, 0.98, p));
    for (let c = 0; c < 3; c++) fg[c] += (clamp((col[c] - (1 - p) * bb[c]) / Math.max(p, 0.35), 0, 1) - fg[c]) * k;
  }
  if (m === 7) { for (let c = 0; c < 3; c++) col[c] = fg[c]; return p; }
  let nb;
  if (m === 4) nb = U.bgCol.slice();
  else if (m === 5) {
    const dx = (u - U.subj[0]) * U.aspect * 0.8, dy = v - (U.subj[1] - 0.08);
    const t = smoothstep(0.08, 0.95, Math.hypot(dx, dy));
    const f = 1 + (0.82 - 1) * smoothstep(U.subj[3], 1, v);
    nb = [0, 1, 2].map((c) => (U.bgCol[c] + (U.bgCol2[c] - U.bgCol[c]) * t) * f);
  } else {
    nb = img ? img : U.bgCol.slice();
    const q = toYCC(fg[0], fg[1], fg[2]);
    q[0] *= U.match[0]; q[1] += U.match[1]; q[2] += U.match[2];
    fg = fromYCC(q).map((z) => clamp(z, 0, 1));
  }
  if (U.shadow > 0) {
    const sx = (u - U.subj[0]) / Math.max(U.subj[2] * 1.1, 0.02), sy = (v - U.subj[3]) / 0.035;
    const k = 1 - U.shadow * Math.exp(-(sx * sx + sy * sy)) * smoothstep(-0.06, 0, v - U.subj[3] + 0.02);
    nb = nb.map((z) => z * k);
  }
  for (let c = 0; c < 3; c++) col[c] = nb[c] + (fg[c] - nb[c]) * p;
  return 1;
}

// Replacement image cover-fitted to w×h.
function readCover(img, xf, w, h) {
  const iw = img.width, ih = img.height;
  return readRGBA(img, xf[0] * iw, xf[1] * ih, xf[2] * iw, xf[3] * ih, w, h);
}

export async function renderCPU(P, U, source, outW, outH, checkAbort, cap = 3.2e6, bgImage = null) {
  const { w, h } = fitSize(outW, outH, 0, cap);
  const n = w * h;
  const src = readRGBA(source, 0, 0, P.W, P.H, w, h);
  const dev = new Float32Array(n * 3);
  const tmp = [0, 0, 0];
  let t0 = performance.now();
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w, i = y * w + x;
      const c0 = sampleBilinear(P.coefA, P.pw, P.ph, 4, 0, u, v), c1 = sampleBilinear(P.coefA, P.pw, P.ph, 4, 1, u, v);
      const c2 = sampleBilinear(P.coefA, P.pw, P.ph, 4, 2, u, v), c3 = sampleBilinear(P.coefA, P.pw, P.ph, 4, 3, u, v);
      const fw = sampleBilinear(P.maskB, P.mw, P.mh, 4, 1, u, v) / 255;
      const gw = sampleBilinear(P.maskB, P.mw, P.mh, 4, 3, u, v) / 255;
      developPixel(U, src[i * 4] / 255, src[i * 4 + 1] / 255, src[i * 4 + 2] / 255, c0, c1, c2, c3, fw, gw, tmp);
      dev[i * 3] = tmp[0]; dev[i * 3 + 1] = tmp[1]; dev[i * 3 + 2] = tmp[2];
    }
    if (performance.now() - t0 > 40) { await yieldNow(); checkAbort(); t0 = performance.now(); }
  }

  // helper layers
  let SM = null, SMa = null, GB = null, smW = 0, smH = 0, gbW = 0, gbH = 0;
  if (U.bOn) {
    const facePx = Math.max(8, U.faceRef * w);
    const f = Math.max(1, facePx / 180);
    smW = Math.max(8, Math.round(w / f)); smH = Math.max(8, Math.round(h / f));
    const s0 = downscale3(dev, w, h, smW, smH);
    const sn = smW * smH;
    const L = new Float32Array(sn);
    for (let i = 0; i < sn; i++) L[i] = lumaOf(s0[i * 3], s0[i * 3 + 1], s0[i * 3 + 2]);
    SMa = L;
    const rad = Math.max(2, Math.round(Math.min(180, facePx / f) * 0.03));
    SM = new Float32Array(sn * 3);
    for (let ch = 0; ch < 3; ch++) {
      const p = new Float32Array(sn);
      for (let i = 0; i < sn; i++) p[i] = s0[i * 3 + ch];
      const gc = guidedCoefs(L, p, smW, smH, rad, 0.0036);
      for (let i = 0; i < sn; i++) SM[i * 3 + ch] = gc.A[i] * L[i] + gc.B[i];
    }
    gbW = Math.max(8, smW >> 1); gbH = Math.max(8, smH >> 1);
    const g0 = downscale3(s0, smW, smH, gbW, gbH);
    const gr = Math.max(1, Math.round(Math.max(U.blemR * 3.2, U.faceRef * 0.03) * gbW));
    GB = new Float32Array(gbW * gbH * 3);
    for (let ch = 0; ch < 3; ch++) {
      const p = new Float32Array(gbW * gbH);
      for (let i = 0; i < p.length; i++) p[i] = g0[i * 3 + ch];
      const b = boxBlur(boxBlur(p, gbW, gbH, gr), gbW, gbH, gr);
      for (let i = 0; i < p.length; i++) GB[i * 3 + ch] = b[i];
    }
    await yieldNow(); checkAbort();
  }
  let BB = null, BA = null, bbW = 0, bbH = 0;
  if (U.bgNeedBlur) {
    ({ w: bbW, h: bbH } = fitSize(w, h, 480));
    const b0 = downscale3(dev, w, h, bbW, bbH);
    const sb = readRGBA(source, 0, 0, P.W, P.H, bbW, bbH);
    const bn = bbW * bbH;
    const wgt = new Float32Array(bn);
    for (let i = 0; i < bn; i++) {
      const u = ((i % bbW) + 0.5) / bbW, v = (Math.floor(i / bbW) + 0.5) / bbH;
      wgt[i] = 1 - personAt(P, lumaOf(sb[i * 4] / 255, sb[i * 4 + 1] / 255, sb[i * 4 + 2] / 255), u, v, U.fly);
    }
    const r = Math.max(1, Math.round(U.bgRadius * Math.max(bbW, bbH) * 0.6));
    const blur3 = (a) => boxBlur(boxBlur(boxBlur(a, bbW, bbH, r), bbW, bbH, r), bbW, bbH, r);
    const bw = blur3(wgt);
    BB = new Float32Array(bn * 3);
    for (let ch = 0; ch < 3; ch++) {
      const p = new Float32Array(bn);
      for (let i = 0; i < bn; i++) p[i] = b0[i * 3 + ch] * wgt[i];
      const b = blur3(p);
      for (let i = 0; i < bn; i++) BB[i * 3 + ch] = bw[i] > 1e-4 ? b[i] / bw[i] : b0[i * 3 + ch];
    }
    BA = bw;
    await yieldNow(); checkAbort();
  }

  // final pass
  const cv = makeCanvas(w, h);
  const g = ctx2d(cv, true);
  const imgPx = U.hasImg && bgImage ? readCover(bgImage, U.imgXf, w, h) : null;
  const img = g.createImageData(w, h);
  const od = img.data;
  const sr = Math.max(1, Math.round(U.shR));
  const at = (x, y) => (clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)) * 3;
  const lut = (ch, x) => lutLookup(U.lut, LUT_N, 4, ch, x);
  const tg = U.tgt, sk = U.skinYCC;
  const tl = Math.max(Math.hypot(tg[0], tg[1]), 1e-3);
  const skl = Math.max(Math.hypot(sk[1], sk[2]), 0.02);
  const PC = U.pOn && P.portrait ? P.portrait.C : null;
  const vigN = U.vigR * Math.max(U.aspect, 1);
  t0 = performance.now();
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w, i = y * w + x, o = i * 3;
      const c = [dev[o], dev[o + 1], dev[o + 2]];
      let bl = 0;
      {
        const k = [[0, 0, 4], [sr, 0, 2], [-sr, 0, 2], [0, sr, 2], [0, -sr, 2], [sr, sr, 1], [-sr, -sr, 1], [sr, -sr, 1], [-sr, sr, 1]];
        for (const [dx, dy, wt] of k) { const j = at(x + dx, y + dy); bl += lumaOf(dev[j], dev[j + 1], dev[j + 2]) * wt; }
        bl /= 16;
      }
      const lum = lumaOf(c[0], c[1], c[2]);
      const skin = sampleBilinear(P.maskA, P.mw, P.mh, 4, 0, u, v) / 255;
      const q = toYCC(c[0], c[1], c[2]);
      if (U.bOn && skin > 0.003) {
        const m = skin;
        const sm = [0, 1, 2].map((ch) => sampleBilinear(SM, smW, smH, 3, ch, u, v));
        const smA = sampleBilinear(SMa, smW, smH, 1, 0, u, v);
        const mid = smA - lumaOf(sm[0], sm[1], sm[2]);
        q[0] -= m * U.bSmooth * mid * (1 - smoothstep(0.05, 0.14, Math.abs(mid)));
        const qs = toYCC(sm[0], sm[1], sm[2]);
        const kc = m * U.bSmooth * 0.5;
        q[1] += (qs[1] - q[1]) * kc; q[2] += (qs[2] - q[2]) * kc;
        const bw = (sampleBilinear(P.maskA, P.mw, P.mh, 4, 3, u, v) / 255) * U.bBlem * smoothstep(0.1, 0.4, m);
        if (bw > 0.001) {
          const gb = toYCC(...[0, 1, 2].map((ch) => sampleBilinear(GB, gbW, gbH, 3, ch, u, v)));
          q[0] += bw * Math.max(0, gb[0] - q[0] - 0.004);
          q[1] += (gb[1] - q[1]) * bw * 0.7; q[2] += (gb[2] - q[2]) * bw * 0.7;
        }
        q[2] -= m * U.bRed * Math.max(0, q[2] - tg[1] - 0.01) * 0.8;
        const mag = Math.hypot(q[1], q[2]);
        const tm = Math.min(mag, Math.max(tl * 1.1, 0.05));
        const kt = m * U.bTone * smoothstep(0.02, 0.05, mag);
        q[1] += (tg[0] / tl * tm - q[1]) * kt; q[2] += (tg[1] / tl * tm - q[2]) * kt;
        q[0] += m * U.bBright * 0.06 * (1 - q[0]) * smoothstep(0.12, 0.4, q[0]);
        const un = (sampleBilinear(P.maskB, P.mw, P.mh, 4, 0, u, v) / 255) * U.bUnder;
        q[0] += un * Math.max(0, sk[0] - 0.03 - q[0]) * 0.6;
        q[1] += (tg[0] - q[1]) * un * 0.3; q[2] += (tg[1] - q[2]) * un * 0.3;
        const sh = m * U.bShine * smoothstep(sk[0] + 0.06, sk[0] + 0.22, q[0]) * (1 - smoothstep(0.5, 1, Math.hypot(q[1], q[2]) / skl));
        q[0] += (sk[0] + 0.06 + (q[0] - sk[0] - 0.06) * 0.45 - q[0]) * sh;
        q[1] += (sk[1] - q[1]) * sh * 0.6; q[2] += (sk[2] - q[2]) * sh * 0.6;
        const e = (sampleBilinear(P.maskA, P.mw, P.mh, 4, 1, u, v) / 255) * U.bEyes;
        q[0] += e * (0.6 * (lum - bl) + 0.025 * smoothstep(0.3, 0.7, q[0]));
        const tw = (sampleBilinear(P.maskA, P.mw, P.mh, 4, 2, u, v) / 255) * U.bTeeth * smoothstep(0.3, 0.45, q[0])
          * (1 - smoothstep(0.12, 0.22, Math.hypot(q[1], q[2]))) * (1 - smoothstep(-0.015, 0, q[1]));
        q[1] *= 1 - 0.7 * tw; q[2] *= 1 - 0.5 * tw; q[0] += 0.04 * tw * (1 - q[0]);
      }
      let mcG = 0, mcB = 0;
      if (PC) {
        const mcR = sampleBilinear(PC, P.mw, P.mh, 4, 0, u, v) / 255;
        mcG = sampleBilinear(PC, P.mw, P.mh, 4, 1, u, v) / 255;
        mcB = sampleBilinear(PC, P.mw, P.mh, 4, 2, u, v) / 255;
        const mcA = sampleBilinear(PC, P.mw, P.mh, 4, 3, u, v) / 255;
        const gk = Math.pow(2, U.relEV * (mcR - 0.5) * 2 / 2.2);
        q[0] *= gk; q[1] *= gk; q[2] *= gk;
        const f = mcA * U.fill * Math.max(skin, 0.5);
        q[0] += f * Math.max(0, sk[0] - 0.02 - q[0]) * 0.5;
      }
      let p = 1;
      if (U.bgOn) p = personAt(P, lumaOf(src[i * 4] / 255, src[i * 4 + 1] / 255, src[i * 4 + 2] / 255), u, v, U.fly);
      const det = lum - bl;
      const amt = U.shAmt * smoothstep(U.shThr, U.shThr * 4, Math.abs(det)) * (1 - 0.85 * skin) * p;
      q[0] += clamp(det * amt * 1.6, -0.06, 0.06);
      let col = fromYCC(q).map((z) => clamp(z, 0, 1));
      let alpha = 1;
      if (U.bgOn) {
        const bb = BB ? [0, 1, 2].map((ch) => sampleBilinear(BB, bbW, bbH, 3, ch, u, v)) : col;
        const bbA = BA ? sampleBilinear(BA, bbW, bbH, 1, 0, u, v) : 0;
        const im = imgPx ? [imgPx[i * 4] / 255, imgPx[i * 4 + 1] / 255, imgPx[i * 4 + 2] / 255] : null;
        alpha = composeBg(U, col, u, v, p, bb, bbA, im, U.bgDepth === 2 && PC ? clamp(0.35 + 0.9 * mcB, 0, 1) : 1);
      }
      col = col.map((z) => clamp(z, 0, 1));
      if (U.rim > 0 && mcG > 0) {
        const rw = U.rim * mcG * p;
        for (let ch = 0; ch < 3; ch++) col[ch] = 1 - (1 - col[ch]) * (1 - rw * U.rimCol[ch]);
      }
      vibrance(col, U.vib, skin * p);
      const pre = col.slice();
      if (U.bw) {
        const yy = clamp(pre[0] * U.bwMix[0] + pre[1] * U.bwMix[1] + pre[2] * U.bwMix[2], 0, 1);
        const z = lut(1, yy);
        col = [z, z, z];
      } else {
        col = [lut(0, col[0]), lut(1, col[1]), lut(2, col[2])];
        const L = lumaOf(col[0], col[1], col[2]);
        for (let ch = 0; ch < 3; ch++) col[ch] += U.shadowT[ch] * (1 - L) * (1 - L) + U.highT[ch] * L * L;
        const dl = L - lumaOf(col[0], col[1], col[2]);
        col = col.map((z) => clamp(z + dl, 0, 1));
        satScale(col, 1 + U.sat);
        const kp = skin * p * U.skinProt;
        for (let ch = 0; ch < 3; ch++) col[ch] += ((pre[ch] + col[ch]) * 0.5 - col[ch]) * kp;
      }
      if (U.grain > 0) {
        const gx = u * outW / U.grainSize, gy = v * outH / U.grainSize;
        const gn = vnoise(gx, gy) + vnoise(gx * 2.13 + 17, gy * 2.13 + 17) - 1;
        const L = lumaOf(col[0], col[1], col[2]);
        const a = gn * U.grain * (0.25 + 3 * L * (1 - L));
        col[0] += a; col[1] += a; col[2] += a;
      }
      if (U.vig > 0) {
        const rv = Math.hypot((u - U.vigC[0]) * U.aspect, v - U.vigC[1]) / vigN;
        const kv = 1 - U.vig * smoothstep(0.35, 1.15, rv);
        col[0] *= kv; col[1] *= kv; col[2] *= kv;
      }
      const dth = (hash12(x + 17, y + 17) - 0.5) / 255;
      od[i * 4] = clamp(col[0] + dth, 0, 1) * 255;
      od[i * 4 + 1] = clamp(col[1] + dth, 0, 1) * 255;
      od[i * 4 + 2] = clamp(col[2] + dth, 0, 1) * 255;
      od[i * 4 + 3] = alpha * 255;
    }
    if (performance.now() - t0 > 40) { await yieldNow(); checkAbort(); t0 = performance.now(); }
  }
  g.putImageData(img, 0, 0);
  if (w === outW && h === outH) return cv;
  const out = makeCanvas(outW, outH);
  const og = U.bgMode === 7 ? out.getContext('2d') : ctx2d(out, false);
  og.imageSmoothingEnabled = true; og.imageSmoothingQuality = 'high';
  og.drawImage(cv, 0, 0, outW, outH);
  freeCanvas(cv);
  return out;
}

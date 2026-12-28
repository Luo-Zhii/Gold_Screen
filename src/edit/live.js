// Realtime renderer for camera preview, recording and video re-export.
// Shader-only per frame (no CPU readback). Faces/seg arrive at a lower rate and
// are smoothed / extrapolated here.
import { VS, COMMON, compile, FS_BILAT, FS_GAUSS, FS_BOKEH, FS_COPY, LOOK_FN, BG_FN } from './gl.js';
import { TONES, LUT_N, lookFor, buildAutoCurve } from './tones.js';
import { BEAUTY_LV, normBeauty, beautyParams, parseColor, BG_CODE, paletteColors, coverXf } from './params.js';
import { FACE_OVAL, RIGHT_EYE, LEFT_EYE, RIGHT_BROW, LEFT_BROW, LIPS_OUTER, NOSTRILS } from './facemesh.js';
import { clamp, convexHull, makeCanvas, fitSize, readRGBA, scaleToCanvas, freeCanvas, lumaOf } from './util.js';
import { buildLook3D } from './look3d.js';
import { normPortrait } from './portrait.js';

const LEVELS = [
  { work: 480, mask: 256, seg: 256, bokeh: 320, gb: true, eyes: true, tnr: true },
  { work: 384, mask: 224, seg: 224, bokeh: 256, gb: true, eyes: true, tnr: true },
  { work: 288, mask: 192, seg: 192, bokeh: 200, gb: false, eyes: true, tnr: false },
  { work: 224, mask: 160, seg: 160, bokeh: 160, gb: false, eyes: false, tnr: false },
];

const JAW = [58, 172, 136, 150, 149, 176, 400, 378, 379, 365, 397, 288];
const JAW_W = [0.5, 0.85, 1, 1, 0.85, 0.55, 0.55, 0.85, 1, 1, 0.85, 0.5];
const USED = [...new Set([...FACE_OVAL, ...RIGHT_EYE, ...LEFT_EYE, ...RIGHT_BROW, ...LEFT_BROW, ...LIPS_OUTER, ...NOSTRILS, ...JAW, 1, 152])];
const SLOT = new Map(USED.map((id, i) => [id, i]));
const MAX_SLIM = 24;

const FS_LDOWN = COMMON + `
uniform sampler2D uTex;
uniform vec2 uStep;
void main() {
  o = 0.25 * (texture(uTex, vL - uStep) + texture(uTex, vL + vec2(uStep.x, -uStep.y))
            + texture(uTex, vL + vec2(-uStep.x, uStep.y)) + texture(uTex, vL + uStep));
}`;

// Temporal EMA of the person/skin mask in output space with motion reprojection.
const FS_SEGEMA = COMMON + `
uniform sampler2D uSeg, uPrev;
uniform vec4 uCrop;
uniform vec2 uSegShift, uPrevShift;
uniform float uK, uHasPrev;
void main() {
  vec2 su = uCrop.xy + (vL - uSegShift) * uCrop.zw;
  vec4 nw = texture(uSeg, su);
  vec4 pv = uHasPrev > 0.5 ? texture(uPrev, vL - uPrevShift) : nw;
  o = mix(pv, nw, uK);
}`;

const FS_LPREP = COMMON + `
uniform sampler2D uTex, uSegM;
void main() {
  o = vec4(texture(uTex, vL).rgb, 1.0 - smoothstep(0.3, 0.7, texture(uSegM, vL).r));
}`;

const FS_LIVE = COMMON + `
uniform sampler2D uSrc, uSM, uGB, uMask, uSegM, uBB, uPrevOut;
uniform vec4 uCrop;
uniform vec2 uOut, uSrcTexel, uSegTexel;
uniform float uHasFace, uHasSegM, uHasGB, uBeauty, uSkinAll;
uniform float uSmooth, uBlem, uBright, uTone, uShine, uEyes;
uniform vec4 uSlim[${MAX_SLIM}];
uniform float uSlimS[${MAX_SLIM}];
uniform float uSlimN;
uniform vec3 uWB;
uniform float uExpo, uBgOn, uFrame, uGrainSize, uTnr;
uniform sampler2D uLook3;
uniform float uLook3On, uLookN, uVig, uVigR;
uniform vec2 uVigC;
${LOOK_FN}
${BG_FN}
// 3D LUT stored as N slices side by side (x = r + b*N, y = g); trilinear = 2 bilinear taps + mix.
vec3 look3(vec3 c) {
  float N = uLookN;
  vec3 x = clamp(c, 0.0, 1.0) * (N - 1.0);
  float b0 = floor(x.b), b1 = min(b0 + 1.0, N - 1.0);
  float v = (x.g + 0.5) / N;
  vec3 a = texture(uLook3, vec2((x.r + 0.5 + b0 * N) / (N * N), v)).rgb;
  vec3 b = texture(uLook3, vec2((x.r + 0.5 + b1 * N) / (N * N), v)).rgb;
  return mix(a, b, x.b - b0);
}
float segAt(vec2 g, vec3 cref) {
  float ws = 0.0, s = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 off = vec2(float(i), float(j)) * uSegTexel;
    float m = texture(uSegM, g + off).r;
    vec3 d = texture(uSrc, uCrop.xy + (g + off) * uCrop.zw).rgb - cref;
    float w = exp(-dot(d, d) * 40.0) * ((i == 0 && j == 0) ? 1.5 : 1.0);
    s += m * w; ws += w;
  }
  return smoothstep(0.3, 0.7, s / ws);
}
void main() {
  vec2 p = vG * uOut;
  vec2 dsp = vec2(0.0);
  for (int i = 0; i < ${MAX_SLIM}; i++) {
    if (float(i) >= uSlimN) break;
    vec4 sl = uSlim[i];
    vec2 d = p - sl.xy;
    float sg = uSlimS[i];
    dsp += sl.zw * exp(-dot(d, d) / (2.0 * sg * sg));
  }
  vec2 g = (p - dsp) / uOut;
  vec2 su = uCrop.xy + g * uCrop.zw;
  vec3 c = texture(uSrc, su).rgb;
  vec4 mk = uHasFace > 0.5 ? texture(uMask, g) : vec4(0.0);
  vec4 sgm = uHasSegM > 0.5 ? texture(uSegM, g) : vec4(0.0);
  vec3 q = toYCC(c);
  float lum0 = q.x, skin = 0.0;
  if (uBeauty > 0.5) {
    float cl = skinLike(c);
    float sk;
    if (uHasSegM > 0.5) sk = max(sgm.g * (0.5 + 0.5 * cl), mk.r * cl * 0.8);
    else if (uHasFace > 0.5) sk = mk.r * mix(0.3, 1.0, cl);
    else sk = cl * uSkinAll;
    skin = clamp(sk * (1.0 - mk.b), 0.0, 1.0);
    if (skin > 0.002) {
      vec4 sm = texture(uSM, g);
      float smL = dot(sm.rgb, LW);
      float mid = sm.a - smL;
      float att = 1.0 - smoothstep(0.05, 0.14, abs(mid));
      q.x -= skin * (uSmooth * mid + uBlem * min(mid, 0.0)) * att;
      q.yz = mix(q.yz, toYCC(sm.rgb).yz, skin * uSmooth * 0.45);
      float mag = length(q.yz);
      q.yz = mix(q.yz, vec2(-0.6157, 0.7880) * mag, skin * uTone * smoothstep(0.02, 0.05, mag));
      q.x += skin * uBright * 0.06 * (1.0 - q.x) * smoothstep(0.12, 0.4, q.x);
      vec3 qg = toYCC(uHasGB > 0.5 ? texture(uGB, g).rgb : sm.rgb);
      float sh = skin * uShine * smoothstep(qg.x + 0.05, qg.x + 0.18, q.x) * (1.0 - smoothstep(0.5, 1.0, length(q.yz) / max(length(qg.yz), 0.02)));
      q.x = mix(q.x, qg.x + 0.05 + (q.x - qg.x - 0.05) * 0.45, sh);
      q.yz = mix(q.yz, qg.yz, sh * 0.6);
    }
    float e = mk.g * uEyes;
    if (e > 0.002) {
      vec2 t = uSrcTexel * 1.5;
      float nb = 0.25 * (dot(texture(uSrc, su + vec2(t.x, 0.0)).rgb, LW) + dot(texture(uSrc, su - vec2(t.x, 0.0)).rgb, LW)
        + dot(texture(uSrc, su + vec2(0.0, t.y)).rgb, LW) + dot(texture(uSrc, su - vec2(0.0, t.y)).rgb, LW));
      q.x += e * (0.5 * (lum0 - nb) + 0.025 * smoothstep(0.3, 0.7, q.x));
    }
  }
  float pm = uBgOn > 0.5 ? segAt(g, c) : 1.0;
  vec3 col = clamp(fromYCC(q), 0.0, 1.0);
  // auto WB/exposure + luminance curve
  vec3 lin = s2l3(col) * uWB * uExpo;
  float Yg = l2s(dot(lin, LW));
  float Yo = texture(uLut, vec2(clamp(Yg * 0.5, 0.0, 1.0) * (float(${LUT_N - 1}) / float(${LUT_N})) + 0.5 / float(${LUT_N}), 0.5)).a;
  vec3 cg = l2s3(lin) * (Yg > 1e-5 ? min(Yo / Yg, 8.0) : 1.0);
  float mx = max(cg.r, max(cg.g, cg.b));
  if (mx > 1.0) { float yy = min(dot(cg, LW), 0.999); cg = yy + (cg - yy) * ((1.0 - yy) / max(mx - yy, 1e-5)); }
  col = clamp(cg, 0.0, 1.0);
  vec4 cb = uBgOn > 0.5 ? composeBg(col, g, pm, texture(uBB, g)) : vec4(col, 1.0);
  vec3 cl = clamp(cb.rgb, 0.0, 1.0);
  vec2 gp = p / uGrainSize + vec2(uFrame * 37.0, uFrame * 17.0);
  if (uLook3On > 0.5) {
    vec3 lc = look3(cl);
    if (uBW < 0.5) lc = mix(lc, mix(cl, lc, 0.5), skin * pm * uSkinProt);
    if (uGrain > 0.0) {
      float gn = vnoise(gp) + vnoise(gp * 2.13 + 17.0) - 1.0;
      float L = dot(lc, LW);
      lc += gn * uGrain * (0.25 + 3.0 * L * (1.0 - L));
    }
    col = lc;
  } else col = applyLook(cl, skin * pm, gp);
  if (uVig > 0.0) {
    vec2 dv = (vG - uVigC) * vec2(uOut.x / uOut.y, 1.0);
    float rv = length(dv) / (uVigR * max(uOut.x / uOut.y, 1.0));
    col *= 1.0 - uVig * smoothstep(0.35, 1.15, rv);
  }
  if (uTnr > 0.0) {
    vec3 pv = texture(uPrevOut, vG).rgb;
    float k = uTnr * (1.0 - smoothstep(0.02, 0.08, length(col - pv)));
    col = mix(col, pv, k);
  }
  col += (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0;
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

let supported = null;
export function liveSupported() {
  if (supported !== null) return supported;
  try {
    const c = makeCanvas(1, 1);
    const gl = c.getContext('webgl2');
    supported = !!gl;
    if (gl) { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
    freeCanvas(c);
  } catch (_) { supported = false; }
  return supported;
}

/** Live preview can show tone / portrait-preset colour (3D LUT) + preset vignette. */
export function liveSupportsLook() { return liveSupported(); }

export function createLiveRenderer(canvas) {
  if (!canvas) return null;
  let gl = null;
  try {
    gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false,
      premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance',
    });
  } catch (_) { gl = null; }
  if (!gl) return null;
  try { return new LiveRenderer(canvas, gl); } catch (e) { console.warn('[live] init failed', e); return null; }
}

// ---- face tracking (smoothing + extrapolation) ----
const boxArr = (b) => [b.x, b.y, b.w, b.h];
function iou(a, b) {
  const x0 = Math.max(a[0], b[0]), y0 = Math.max(a[1], b[1]);
  const x1 = Math.min(a[0] + a[2], b[0] + b[2]), y1 = Math.min(a[1] + a[3], b[1] + b[3]);
  const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return i / (a[2] * a[3] + b[2] * b[3] - i + 1e-9);
}
function lmArr(f) {
  if (!f.landmarks || f.landmarks.length < 468) return null;
  const a = new Float32Array(USED.length * 2);
  for (let i = 0; i < USED.length; i++) { const p = f.landmarks[USED[i]]; a[i * 2] = p.x; a[i * 2 + 1] = p.y; }
  return a;
}

class Track {
  constructor(f, now) {
    this.box = boxArr(f.box); this.bv = [0, 0, 0, 0];
    this.lm = lmArr(f); this.lv = this.lm ? new Float32Array(this.lm.length) : null;
    this.ts = now; this.born = now; this.lastSeen = now;
  }
  update(f, now) {
    const dt = clamp(now - this.ts, 1, 500);
    const pb = this.box.map((v, i) => v + this.bv[i] * dt);
    const mb = boxArr(f.box);
    const motion = Math.hypot(mb[0] + mb[2] / 2 - pb[0] - pb[2] / 2, mb[1] + mb[3] / 2 - pb[1] - pb[3] / 2) / Math.max(pb[2], 1e-3);
    const a = clamp(0.45 + motion * 6, 0.45, 0.95);
    const nb = pb.map((v, i) => v + a * (mb[i] - v));
    const vmax = 0.3 * nb[2] / 100;
    this.bv = this.bv.map((v, i) => clamp(0.5 * v + 0.5 * (nb[i] - this.box[i]) / dt, -vmax, vmax));
    const ml = lmArr(f);
    if (ml) {
      if (!this.lm) { this.lm = ml; this.lv = new Float32Array(ml.length); } else {
        for (let i = 0; i < ml.length; i++) {
          const p = this.lm[i] + this.lv[i] * dt;
          const n = p + a * (ml[i] - p);
          this.lv[i] = clamp(0.5 * this.lv[i] + 0.5 * (n - this.lm[i]) / dt, -vmax, vmax);
          this.lm[i] = n;
        }
      }
    } else if (this.lm) { // box only now: carry stale landmarks with the box
      const dx = nb[0] + nb[2] / 2 - this.box[0] - this.box[2] / 2, dy = nb[1] + nb[3] / 2 - this.box[1] - this.box[3] / 2;
      for (let i = 0; i < this.lm.length; i += 2) { this.lm[i] += dx; this.lm[i + 1] += dy; this.lv[i] = 0; this.lv[i + 1] = 0; }
    }
    this.box = nb; this.ts = now; this.lastSeen = now;
  }
  predict(now) {
    const dt = clamp(now - this.ts, 0, 120) * 0.8;
    const box = this.box.map((v, i) => v + this.bv[i] * dt);
    let lm = null;
    if (this.lm) { lm = new Float32Array(this.lm.length); for (let i = 0; i < lm.length; i++) lm[i] = this.lm[i] + this.lv[i] * dt; }
    const fin = clamp((now - this.born) / 150, 0, 1);
    const gone = now - this.lastSeen;
    const fout = gone > 250 ? clamp(1 - (gone - 250) / 300, 0, 1) : 1;
    return { box, lm, a: Math.min(fin, fout) };
  }
}

class LiveRenderer {
  constructor(canvas, gl) {
    this.canvas = canvas; this.gl = gl;
    this.opts = { tone: 'natural', beauty: 'off', slim: false, strength: 0.7, portrait: null };
    this.supportsLook = true; // tone / portrait preset colour shown live via a 3D LUT
    this.bg = { mode: 'none', amount: 0.6, color: null, image: null };
    this.autoT = { wb: [1, 1, 1], ev: 0 }; this.autoC = { wb: [1, 1, 1], ev: 0 };
    this.tnr = false; this.quality = 'auto'; this.level = 0; this.minLevel = 0;
    this.tracks = []; this.fclock = null;
    this.segSrc = null; this.frame = 0;
    this.stats = { fps: 0, scale: 1, level: 0 };
    this._fpsT = 0; this._lastDraw = 0; this._lastChange = 0; this._lastNow = null;
    this._lutKey = ''; this._geomKey = '';
    this.lost = false;
    this.onLost = (e) => { e.preventDefault(); this.lost = true; };
    this.onRestored = () => { this.lost = false; this.res = null; this.init(); };
    canvas.addEventListener('webglcontextlost', this.onLost, false);
    canvas.addEventListener('webglcontextrestored', this.onRestored, false);
    this.maskCv = makeCanvas(1, 1, false);
    this.maskG = this.maskCv.getContext('2d', { willReadFrequently: false });
    this.init();
  }

  init() {
    const gl = this.gl;
    this.vao = gl.createVertexArray();
    this.progs = {
      down: compile(gl, FS_LDOWN), bilat: compile(gl, FS_BILAT), gauss: compile(gl, FS_GAUSS),
      segema: compile(gl, FS_SEGEMA), prep: compile(gl, FS_LPREP), bokeh: compile(gl, FS_BOKEH),
      copy: compile(gl, FS_COPY), live: compile(gl, FS_LIVE),
    };
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.res = {
      src: this.tex(), maskRaw: this.tex(), seg: this.tex(), img: this.tex(),
      zero: this.tex(1, 1, new Uint8Array(4)),
      lut: this.tex(LUT_N, 1, null, true),
      look3: this.tex(1, 1, new Float32Array([0, 0, 0, 1]), true),
      t: {},
    };
    this._look3Key = ''; this._look3 = null;
    this._lutKey = ''; this._geomKey = ''; this._segVer = -1; this._imgFor = null;
    if (this.segSrc) this.segSrc.ver++;
  }

  tex(w = 1, h = 1, data = null, f16 = false) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (f16) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data || new Uint8Array(w * h * 4));
    return t;
  }

  // Named render target, reallocated on size change.
  rt(name, w, h) {
    const gl = this.gl, T = this.res.t;
    let t = T[name];
    if (t && t.w === w && t.h === h) return t;
    if (t) { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); }
    const tex = this.tex(w, h);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    t = T[name] = { tex, fb, w, h };
    return t;
  }

  run(name, tgt, vp, uni, texs, loc = [0, 0, 1, 1], glob = [0, 0, 1, 1], flip = 0) {
    const gl = this.gl, p = this.progs[name];
    gl.bindFramebuffer(gl.FRAMEBUFFER, tgt ? tgt.fb : null);
    gl.viewport(vp[0], vp[1], vp[2], vp[3]);
    gl.useProgram(p.prog);
    gl.bindVertexArray(this.vao);
    gl.uniform4f(p.loc('uLoc'), loc[0], loc[1], loc[2], loc[3]);
    gl.uniform4f(p.loc('uGlob'), glob[0], glob[1], glob[2], glob[3]);
    gl.uniform1f(p.loc('uFlip'), flip);
    for (const k in uni) {
      const l = p.loc(k);
      if (l == null) continue;
      const v = uni[k];
      if (typeof v === 'number') gl.uniform1f(l, v);
      else if (v.v4) gl.uniform4fv(l, v.v4);
      else if (v.f1) gl.uniform1fv(l, v.f1);
      else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
      else if (v.length === 3) gl.uniform3f(l, v[0], v[1], v[2]);
      else if (v.length === 4) gl.uniform4f(l, v[0], v[1], v[2], v[3]);
    }
    let unit = 0;
    for (const k in texs) {
      const l = p.loc(k);
      if (l == null) continue;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texs[k]);
      gl.uniform1i(l, unit);
      unit++;
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---- public API ----
  setOptions(o = {}) {
    if (o.tone !== undefined) this.opts.tone = TONES.includes(o.tone) ? o.tone : 'natural';
    if (o.beauty !== undefined) this.opts.beauty = normBeauty(o.beauty);
    if (o.slim !== undefined) this.opts.slim = !!o.slim;
    if (o.strength !== undefined && Number.isFinite(+o.strength)) this.opts.strength = clamp(+o.strength, 0, 1);
    if (o.portrait !== undefined) this.opts.portrait = normPortrait(o.portrait);
  }

  setAuto(a = {}) {
    if (Array.isArray(a.wbGains) && a.wbGains.length === 3) {
      const g = a.wbGains.map((v) => clamp(+v || 1, 0.6, 1.6));
      const n = 0.2126 * g[0] + 0.7152 * g[1] + 0.0722 * g[2];
      this.autoT.wb = g.map((v) => v / n);
    }
    if (Number.isFinite(+a.ev)) this.autoT.ev = clamp(+a.ev, -1.5, 1.5);
  }

  setFaces(faces, timestampMs) {
    const now = Number.isFinite(timestampMs) ? timestampMs : performance.now();
    this.fclock = { ts: now, perf: performance.now() };
    const list = (faces || []).filter((f) => f && f.box && f.box.w > 0 && f.box.h > 0).slice(0, 4);
    const free = new Set(this.tracks);
    for (const f of list) {
      let best = null, bi = 0.2;
      const fb = boxArr(f.box);
      for (const t of free) {
        const v = iou(t.predict(now).box, fb);
        if (v > bi) { bi = v; best = t; }
      }
      if (best) { free.delete(best); best.update(f, now); } else this.tracks.push(new Track(f, now));
    }
    this.tracks = this.tracks.filter((t) => now - t.lastSeen < 600);
  }

  setSeg(seg) {
    if (!seg || !seg.categories || !(seg.width > 0) || !(seg.height > 0)) { this.segSrc = null; return; }
    const n = seg.width * seg.height, d = new Uint8Array(n * 4), c = seg.categories;
    for (let i = 0; i < n; i++) {
      d[i * 4] = c[i] !== 0 ? 255 : 0;
      d[i * 4 + 1] = c[i] === 2 || c[i] === 3 ? 255 : 0;
      d[i * 4 + 3] = 255;
    }
    const now = this._faceNow(performance.now());
    const ctr = this._mainCenter(now);
    this.segSrc = { w: seg.width, h: seg.height, data: d, ts: now, ctr, ver: (this.segSrc ? this.segSrc.ver : 0) + 1 };
  }

  setBackground(b = {}) {
    let mode = b.mode in BG_CODE ? b.mode : 'none';
    let color = typeof b.color === 'string' ? b.color : null;
    if (mode === 'transparent') { mode = 'solid'; color = color || '#ffffff'; }
    const a = Number(b.amount);
    this.bg = { mode, amount: Number.isFinite(a) ? clamp(a, 0, 1) : 0.6, color, image: b.image && b.image.width > 0 ? b.image : null };
  }

  setTemporalDenoise(on) { this.tnr = !!on; }
  /** Extra linear exposure gain (video deflicker); 1 = none. */
  setGain(g) { this.gain = Number.isFinite(+g) && +g > 0 ? +g : 1; }

  setQuality(q) {
    this.quality = q === 'low' || q === 'high' ? q : 'auto';
    if (this.quality === 'high') { this.level = 0; this.minLevel = 0; }
    else if (this.quality === 'low') { this.minLevel = 2; this.level = Math.max(this.level, 2); }
    else this.minLevel = 0;
  }

  reset() {
    this.tracks = []; this.fclock = null;
    this.autoC = { wb: this.autoT.wb.slice(), ev: this.autoT.ev };
    this._geomKey = ''; this._lastNow = null;
    this._fpsT = 0; this._lastDraw = 0; this.frame = 0;
    this.stats.fps = 0;
  }

  dispose() {
    const gl = this.gl;
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    if (!gl.isContextLost() && this.res) {
      for (const k of ['src', 'maskRaw', 'seg', 'img', 'zero', 'lut', 'look3']) gl.deleteTexture(this.res[k]);
      for (const t of Object.values(this.res.t)) { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); }
      for (const p of Object.values(this.progs)) gl.deleteProgram(p.prog);
    }
    this.res = null;
    freeCanvas(this.maskCv);
    this.segSrc = null; this.tracks = [];
  }

  // ---- internals ----
  _faceNow(perf) {
    return this.fclock ? this.fclock.ts + (perf - this.fclock.perf) : perf;
  }

  _mainCenter(now) {
    let best = null, bw = 0;
    for (const t of this.tracks) {
      const p = t.predict(now);
      if (p.a > 0.2 && p.box[2] > bw) { bw = p.box[2]; best = p.box; }
    }
    return best ? [best[0] + best[2] / 2, best[1] + best[3] / 2] : null;
  }

  _adapt(perf) {
    if (this._lastDraw) {
      const dt = perf - this._lastDraw;
      if (dt > 0 && dt < 250) this._fpsT = this._fpsT ? this._fpsT * 0.9 + (1000 / dt) * 0.1 : 1000 / dt;
    }
    this._lastDraw = perf;
    this.stats.fps = Math.round(this._fpsT * 10) / 10;
    if (this.quality === 'high' || !this._fpsT) return;
    if (this._fpsT < 20 && this.level < 3 && perf - this._lastChange > 1500) { this.level++; this._lastChange = perf; }
    else if (this._fpsT > 27.5 && this.level > this.minLevel && perf - this._lastChange > 4000) { this.level--; this._lastChange = perf; }
    if (this.level < this.minLevel) this.level = this.minLevel;
  }

  _updateLut(ev) {
    const s = this.opts.strength, tone = this.opts.tone;
    const evb = Math.round(Math.max(0, ev) * 20) / 20;
    const key = `${tone}|${s}|${evb}`;
    if (key === this._lutKey) return;
    this._lutKey = key;
    const look = lookFor(tone, s);
    const curve = buildAutoCurve({ bp: 0, wp: 1, contrast: 0.05, maxIn: 1 + evb * 0.6 });
    const lut = new Float32Array(LUT_N * 4);
    for (let i = 0; i < LUT_N; i++) {
      lut[i * 4] = look.curves[i * 3]; lut[i * 4 + 1] = look.curves[i * 3 + 1]; lut[i * 4 + 2] = look.curves[i * 3 + 2];
      lut[i * 4 + 3] = curve[i];
    }
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.res.lut);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LUT_N, 1, gl.RGBA, gl.FLOAT, lut);
    this.look = look;
  }

  // 3D LUT for the tone / portrait preset colour (rebuilt only when tone / preset / strength change).
  _updateLook3() {
    const pr = this.opts.portrait ? this.opts.portrait.preset : null;
    const L = buildLook3D(this.opts.tone, this.opts.strength, pr);
    if (L.key === this._look3Key) return this._look3;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.res.look3);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, L.N * L.N, L.N, 0, gl.RGBA, gl.FLOAT, L.data);
    this._look3Key = L.key; this._look3 = L;
    return L;
  }

  _rasterMask(preds, toOut, mw, mh, outW) {
    const cv = this.maskCv, g = this.maskG;
    if (cv.width !== mw || cv.height !== mh) { cv.width = mw; cv.height = mh; }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.fillStyle = '#000'; g.fillRect(0, 0, mw, mh);
    g.globalCompositeOperation = 'lighter';
    g.lineJoin = 'round';
    let maxFace = 0;
    const poly = (pts, color, dil) => {
      if (pts.length < 3) return;
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
      g.closePath(); g.fillStyle = color; g.fill();
      if (dil > 0) { g.strokeStyle = color; g.lineWidth = dil * 2; g.stroke(); }
    };
    for (const pr of preds) {
      g.globalAlpha = pr.a;
      const fw = pr.fwOut * mw;
      maxFace = Math.max(maxFace, fw);
      if (pr.lm) {
        const P = (idx) => idx.map((id) => { const k = SLOT.get(id); const o = toOut(pr.lm[k * 2], pr.lm[k * 2 + 1]); return [o[0] * mw, o[1] * mh]; });
        poly(P(FACE_OVAL), '#ff0000', 0);
        poly(convexHull(P(RIGHT_EYE)), '#00ff00', fw * 0.006);
        poly(convexHull(P(LEFT_EYE)), '#00ff00', fw * 0.006);
        for (const idx of [RIGHT_BROW, LEFT_BROW, LIPS_OUTER, NOSTRILS]) poly(convexHull(P(idx)), '#0000ff', fw * 0.012);
      } else {
        const b = pr.box;
        const c = toOut(b[0] + b[2] / 2, b[1] + b[3] * 0.52);
        g.beginPath();
        g.ellipse(c[0] * mw, c[1] * mh, Math.max(1, pr.fwOut * 0.42 * mw), Math.max(1, b[3] / pr.cropH * 0.5 * mh), 0, 0, Math.PI * 2);
        g.fillStyle = '#ff0000'; g.fill();
      }
    }
    g.globalAlpha = 1;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.res.maskRaw);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    const st = clamp((maxFace * 0.025) / 1.8, 0.6, 3);
    const a = this.rt('mskA', mw, mh), b = this.rt('mskB', mw, mh);
    this.run('gauss', a, [0, 0, mw, mh], { uDir: [st / mw, 0] }, { uTex: this.res.maskRaw });
    this.run('gauss', b, [0, 0, mw, mh], { uDir: [0, st / mh] }, { uTex: a.tex });
    return b.tex;
  }

  _uploadImage() {
    const img = this.bg.image;
    if (!img || this._imgFor === img) return;
    const gl = this.gl;
    let src = img, cv = null;
    if (img.width > 1280 || img.height > 1280) {
      const f = fitSize(img.width, img.height, 1280);
      cv = scaleToCanvas(img, 0, 0, img.width, img.height, f.w, f.h); src = cv;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.res.img);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
    if (cv) freeCanvas(cv);
    let m = [0.5, 0, 0];
    try {
      const d = readRGBA(img, 0, 0, img.width, img.height, 24, 24);
      let y = 0, cb = 0, cr = 0;
      for (let i = 0; i < 576; i++) {
        const r = d[i * 4] / 255, g = d[i * 4 + 1] / 255, b = d[i * 4 + 2] / 255, l = lumaOf(r, g, b);
        y += l; cb += (b - l) / 1.8556; cr += (r - l) / 1.5748;
      }
      m = [y / 576, cb / 576, cr / 576];
    } catch (_) { /* tainted or unreadable: neutral */ }
    this._imgMean = m;
    this._imgFor = img;
  }

  /**
   * Draw one frame. o: { crop?, mirror?, outW, outH, timestampMs? (offline: frame time on the setFaces clock) }.
   * Returns false when nothing was drawn.
   */
  draw(source, o = {}) {
    const gl = this.gl;
    if (this.lost || gl.isContextLost() || !this.res) return false;
    const sw = source.videoWidth || source.displayWidth || source.codedWidth || source.width;
    const sh = source.videoHeight || source.displayHeight || source.codedHeight || source.height;
    if (!sw || !sh) return false;
    if (source.readyState !== undefined && source.readyState < 2) return false;
    const outW = Math.max(1, Math.round(o.outW || sw)), outH = Math.max(1, Math.round(o.outH || sh));
    if (this.canvas.width !== outW) this.canvas.width = outW;
    if (this.canvas.height !== outH) this.canvas.height = outH;
    const cr = o.crop || { x: 0, y: 0, w: 1, h: 1 };
    const mirror = !!o.mirror;
    const crop = mirror ? [cr.x + cr.w, cr.y, -cr.w, cr.h] : [cr.x, cr.y, cr.w, cr.h];
    const toOut = (x, y) => [mirror ? 1 - (x - cr.x) / cr.w : (x - cr.x) / cr.w, (y - cr.y) / cr.h];
    const perf = performance.now();
    const offline = Number.isFinite(o.timestampMs);
    const now = offline ? o.timestampMs : this._faceNow(perf);
    if (!offline) this._adapt(perf);
    const L = LEVELS[this.level];
    this.frame++;
    const dtF = this._lastNow == null ? 33 : clamp(now - this._lastNow, 0, 200);
    this._lastNow = now;
    const geomKey = `${outW}x${outH}|${crop.join(',')}`;
    const geomChanged = geomKey !== this._geomKey;
    this._geomKey = geomKey;

    // source upload
    try {
      gl.bindTexture(gl.TEXTURE_2D, this.res.src);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } catch (e) { return false; }

    // auto WB/EV smoothing
    const ka = 1 - Math.exp(-dtF / 400);
    for (let i = 0; i < 3; i++) this.autoC.wb[i] += (this.autoT.wb[i] - this.autoC.wb[i]) * ka;
    this.autoC.ev += (this.autoT.ev - this.autoC.ev) * ka;
    this._updateLut(this.autoC.ev);

    // faces
    const preds = [];
    for (const t of this.tracks) {
      const p = t.predict(now);
      if (p.a < 0.01) continue;
      p.fwOut = p.box[2] / cr.w; p.cropH = cr.h;
      preds.push(p);
    }
    preds.sort((a, b) => b.box[2] - a.box[2]);
    const lv = BEAUTY_LV[this.opts.beauty] || 0;
    const beautyOn = lv > 0;
    const bgCode = this.segSrc ? BG_CODE[this.bg.mode] || 0 : 0;
    const bgBlur = bgCode === 1 || bgCode === 2;
    const maxOut = Math.max(outW, outH);
    const { w: dw, h: dh } = fitSize(outW, outH, Math.min(L.work, maxOut));
    this.stats.scale = Math.round((dw / outW) * 100) / 100;
    this.stats.level = this.level;
    const T = this.res;

    // downsampled frame (output space)
    let D = null;
    if (beautyOn || bgBlur) {
      D = this.rt('D', dw, dh);
      this.run('down', D, [0, 0, dw, dh], { uStep: [0.25 * crop[2] / dw, 0.25 * crop[3] / dh] }, { uTex: T.src }, crop);
    }
    let SM = T.zero, GB = T.zero, hasGB = 0;
    if (beautyOn) {
      const faceD = preds.length ? preds[0].fwOut * dw : dw * 0.25;
      const stride = clamp((faceD / 180) * 1.6, 0.5, 1.6);
      const a = this.rt('S1', dw, dh), b = this.rt('SM', dw, dh);
      this.run('bilat', a, [0, 0, dw, dh], { uDir: [stride / dw, 0], uSigR: 0.06, uSetA: 1 }, { uTex: D.tex });
      this.run('bilat', b, [0, 0, dw, dh], { uDir: [0, stride / dh], uSigR: 0.06, uSetA: 0 }, { uTex: a.tex });
      SM = b.tex;
      if (L.gb) {
        const gw = Math.max(8, dw >> 1), gh = Math.max(8, dh >> 1);
        const g0 = this.rt('G0', gw, gh), g1 = this.rt('G1', gw, gh), g2 = this.rt('GB', gw, gh);
        this.run('down', g0, [0, 0, gw, gh], { uStep: [0.25 / gw, 0.25 / gh] }, { uTex: b.tex });
        const st = clamp((faceD / 2) * 0.03 / 1.8, 0.7, 3);
        this.run('gauss', g1, [0, 0, gw, gh], { uDir: [st / gw, 0] }, { uTex: g0.tex });
        this.run('gauss', g2, [0, 0, gw, gh], { uDir: [0, st / gh] }, { uTex: g1.tex });
        GB = g2.tex; hasGB = 1;
      }
    }

    // face masks + slim
    let maskTex = T.zero, hasFace = 0;
    const slim = new Float32Array(MAX_SLIM * 4), slimS = new Float32Array(MAX_SLIM);
    let slimN = 0;
    if (preds.length && (beautyOn || this.opts.slim)) {
      const { w: mw, h: mh } = fitSize(outW, outH, Math.min(L.mask, maxOut));
      if (beautyOn) { maskTex = this._rasterMask(preds, toOut, mw, mh, outW); hasFace = 1; }
      if (this.opts.slim) {
        for (const pr of preds.slice(0, 2)) {
          if (!pr.lm || pr.fwOut < 0.08) continue;
          const fw = pr.fwOut * outW;
          const at = (id) => { const k = SLOT.get(id); const q = toOut(pr.lm[k * 2], pr.lm[k * 2 + 1]); return [q[0] * outW, q[1] * outH]; };
          const n1 = at(1), ch = at(152);
          const cx = (n1[0] + ch[0]) / 2, cy = (n1[1] + ch[1]) / 2;
          const amt = 0.02 * fw * pr.a;
          for (let j = 0; j < JAW.length && slimN < MAX_SLIM; j++) {
            const p = at(JAW[j]);
            let vx = cx - p[0], vy = cy - p[1];
            const l = Math.hypot(vx, vy) || 1;
            vx = (vx / l) * amt * JAW_W[j]; vy = (vy / l) * amt * JAW_W[j];
            slim.set([p[0], p[1], vx, vy], slimN * 4);
            slimS[slimN] = 0.11 * fw;
            slimN++;
          }
        }
      }
    }

    // background: temporal seg mask + blur
    let segTex = T.zero, BB = T.zero, hasSeg = 0, segTexel = [0, 0];
    const bgOn = bgCode > 0;
    let subj = [0.5, 0.5, 0.2, 0.98];
    if (preds.length) {
      const b = preds[0].box, c = toOut(b[0] + b[2] / 2, b[1] + b[3] / 2);
      subj = [c[0], c[1], preds[0].fwOut, 0.98];
    }
    if (this.segSrc && (bgOn || beautyOn)) {
      const S = this.segSrc;
      if (this._segVer !== S.ver) {
        gl.bindTexture(gl.TEXTURE_2D, T.seg);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, S.w, S.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, S.data);
        this._segVer = S.ver;
      }
      const { w: ew, h: eh } = fitSize(outW, outH, Math.min(L.seg, maxOut));
      const ctr = this._mainCenter(now);
      const toO = (c) => (c ? toOut(c[0], c[1]) : null);
      const cNow = toO(ctr), cSeg = toO(S.ctr), cPrev = this._prevCtr || cNow;
      const segShift = cNow && cSeg ? [cNow[0] - cSeg[0], cNow[1] - cSeg[1]] : [0, 0];
      const prevShift = cNow && cPrev ? [cNow[0] - cPrev[0], cNow[1] - cPrev[1]] : [0, 0];
      this._prevCtr = cNow;
      const ping = this._segPing ? 'E1' : 'E0', pong = this._segPing ? 'E0' : 'E1';
      const prevT = this.res.t[ping];
      const hasPrev = !geomChanged && prevT && prevT.w === ew && prevT.h === eh ? 1 : 0;
      const dst = this.rt(pong, ew, eh);
      this.run('segema', dst, [0, 0, ew, eh], {
        uCrop: crop, uSegShift: segShift, uPrevShift: prevShift,
        uK: hasPrev ? 1 - Math.exp(-dtF / 90) : 1, uHasPrev: hasPrev,
      }, { uSeg: T.seg, uPrev: hasPrev ? prevT.tex : T.zero });
      this._segPing = !this._segPing;
      segTex = dst.tex; hasSeg = 1; segTexel = [1 / ew, 1 / eh];
      if (bgBlur && D) {
        const { w: bw, h: bh } = fitSize(outW, outH, Math.min(L.bokeh, maxOut));
        const d2 = this.rt('BD', bw, bh), pr = this.rt('BP', bw, bh), bk = this.rt('BB', bw, bh);
        this.run('down', d2, [0, 0, bw, bh], { uStep: [0.25 / bw, 0.25 / bh] }, { uTex: D.tex });
        this.run('prep', pr, [0, 0, bw, bh], {}, { uTex: d2.tex, uSegM: segTex });
        const amt = this.bg.amount;
        const rad = (bgCode === 2 ? 0.03 + 0.06 * amt : 0.012 + 0.03 * amt) * Math.max(bw, bh);
        this.run('bokeh', bk, [0, 0, bw, bh], {
          uRad: [rad / bw, rad / bh], uDepth: bgCode === 1 ? 1 : 0, uAspect: outW / outH, uSubj: subj,
        }, { uTex: pr.tex });
        BB = bk.tex;
      }
    }

    // background uniforms
    let bgCol = [1, 1, 1], bgCol2 = [0.4, 0.4, 0.4], match = [1, 0, 0], imgXf = [0, 0, 1, 1], hasImg = 0, shadow = 0;
    if (bgOn) {
      const pal = paletteColors(null);
      if (bgCode === 4) bgCol = parseColor(this.bg.color) || pal.solid;
      if (bgCode === 5) { bgCol = parseColor(this.bg.color) || pal.center; bgCol2 = pal.edge; shadow = 0.25; }
      if (bgCode === 6 && this.bg.image) {
        this._uploadImage();
        hasImg = 1; imgXf = coverXf(this.bg.image.width, this.bg.image.height, outW / outH);
        const m = this._imgMean || [0.5, 0, 0];
        match = [clamp(Math.pow(m[0] / 0.5, 0.15), 0.9, 1.1), m[1] * 0.08, m[2] * 0.08];
        shadow = 0.15;
      }
    }

    // final
    const L3 = this._updateLook3();
    const look = L3 ? L3.look : this.look;
    const s = this.opts.strength;
    const bp = beautyParams(lv, { red: 0.2, brightenNeed: 0.4, toneOff: false });
    const tnrOn = this.tnr && L.tnr && (offline || this._fpsT === 0 || this._fpsT >= 20);
    const fpsTarget = tnrOn ? this.rt(this._outPing ? 'O1' : 'O0', outW, outH) : null;
    const prevOut = tnrOn ? this.res.t[this._outPing ? 'O0' : 'O1'] : null;
    const usePrev = tnrOn && !geomChanged && prevOut && prevOut.w === outW && prevOut.h === outH && this._prevTnr;
    const uni = {
      uCrop: crop, uOut: [outW, outH], uSrcTexel: [1 / sw, 1 / sh], uSegTexel: segTexel,
      uHasFace: hasFace, uHasSegM: hasSeg, uHasGB: hasGB, uBeauty: beautyOn ? 1 : 0, uSkinAll: 0.6,
      uSmooth: bp.bSmooth, uBlem: clamp(0.5 * lv, 0, 0.7), uBright: bp.bBright, uTone: clamp(0.12 * lv, 0, 0.2),
      uShine: bp.bShine, uEyes: L.eyes ? bp.bEyes : 0,
      uSlim: { v4: slim }, uSlimS: { f1: slimS }, uSlimN: slimN,
      uWB: this.autoC.wb, uExpo: Math.pow(2, this.autoC.ev) * (this.gain || 1),
      uBgOn: bgOn && hasSeg ? 1 : 0, uFrame: this.frame % 1000, uGrainSize: Math.max(1, maxOut / 1800),
      uTnr: usePrev ? 0.45 : 0,
      uSat: look.sat, uShadowT: look.shadowTint, uHighT: look.highTint, uBWMix: look.bwMix,
      uSkinProt: look.skinProtect, uBW: look.bw, uGrain: look.grain * 0.6,
      uVib: look.bw ? 0 : 0.08 * s + look.vibExtra,
      uBgMode: bgCode, uShadow: shadow, uHasImg: hasImg, uAspect: outW / outH,
      uBgCol: bgCol, uBgCol2: bgCol2, uMatch: match, uSubj: subj, uImgXf: imgXf,
      uLook3On: L3 ? 1 : 0, uLookN: L3 ? L3.N : 2, uVig: L3 ? L3.vig : 0, uVigC: [0.5, 0.45], uVigR: 0.8,
    };
    const texs = {
      uSrc: T.src, uSM: SM, uGB: GB, uMask: maskTex, uSegM: segTex, uBB: BB,
      uPrevOut: usePrev ? prevOut.tex : T.zero, uLut: T.lut, uBgImg: hasImg ? T.img : T.zero,
      uLook3: T.look3,
    };
    if (tnrOn) {
      this.run('live', fpsTarget, [0, 0, outW, outH], uni, texs, [0, 0, 1, 1], [0, 0, 1, 1], 0);
      this.run('copy', null, [0, 0, outW, outH], {}, { uTex: fpsTarget.tex }, [0, 0, 1, 1], [0, 0, 1, 1], 1);
      this._outPing = !this._outPing;
      this._prevTnr = true;
    } else {
      this._prevTnr = false;
      this.run('live', null, [0, 0, outW, outH], uni, texs, [0, 0, 1, 1], [0, 0, 1, 1], 1);
    }
    return true;
  }
}

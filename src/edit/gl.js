// WebGL2 renderer. Helper layers (developed image, skin smoothing, blemish
// blur, bokeh) are built at ≤1600 px; the final image is rendered at the
// requested size, in tiles when larger than the helper.
import { fitSize, makeCanvas, freeCanvas, ctx2d, scaleToCanvas, yieldNow } from './util.js';
import { LUT_N } from './tones.js';

const HELPER_MAX = 1600;
const PAD = 24;

export const VS = `#version 300 es
uniform vec4 uLoc;
uniform vec4 uGlob;
uniform float uFlip;
out vec2 vL;
out vec2 vG;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vec2 uv = p;
  if (uFlip > 0.5) uv.y = 1.0 - uv.y;
  vL = uLoc.xy + uv * uLoc.zw;
  vG = uGlob.xy + uv * uGlob.zw;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const COMMON = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vL;
in vec2 vG;
out vec4 o;
const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
float s2l(float v) { return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4); }
vec3 s2l3(vec3 c) { return vec3(s2l(c.r), s2l(c.g), s2l(c.b)); }
float l2s(float v) { return v <= 0.0031308 ? max(v, 0.0) * 12.92 : 1.055 * pow(v, 1.0 / 2.4) - 0.055; }
vec3 l2s3(vec3 c) { return vec3(l2s(c.r), l2s(c.g), l2s(c.b)); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float softplus(float x) { return x > 8.0 ? x : 0.5 * log(1.0 + exp(2.0 * x)); }
vec3 toYCC(vec3 c) { float y = dot(c, LW); return vec3(y, (c.b - y) / 1.8556, (c.r - y) / 1.5748); }
vec3 fromYCC(vec3 q) { return vec3(q.x + 1.5748 * q.z, q.x - 0.1873 * q.y - 0.4681 * q.z, q.x + 1.8556 * q.y); }
float skinLike(vec3 c) {
  vec3 q = toYCC(c);
  float ch = length(q.yz);
  float ang = degrees(atan(q.z, q.y));
  return smoothstep(92.0, 106.0, ang) * (1.0 - smoothstep(152.0, 166.0, ang)) * smoothstep(0.02, 0.05, ch) * (1.0 - smoothstep(0.25, 0.35, ch));
}
vec3 satScale(vec3 c, float f) {
  float y = dot(c, LW);
  if (f > 1.0) {
    vec3 d = c - y;
    float km = f;
    for (int i = 0; i < 3; i++) {
      if (d[i] > 1e-5) km = min(km, (1.0 - y) / d[i]);
      else if (d[i] < -1e-5) km = min(km, y / -d[i]);
    }
    f = max(1.0, km);
  }
  return y + (c - y) * f;
}
`;

const FS_DEVELOP = COMMON + `
uniform sampler2D uSrc, uCoefA, uMaskA, uMaskB, uLut;
uniform vec2 uTexel;
uniform vec3 uWB, uHazeA;
uniform float uExpo, uFaceEV, uLtmAmt, uLtmMid, uLtmH0, uLtmKh, uLtmS0, uLtmKs, uHazeK, uHazeTmin;
uniform float uDnL, uDnC, uDnSigma, uDither, uGlowK;
uniform vec3 uGlowCol;
vec3 denoise(vec3 c) {
  vec3 q0 = toYCC(c);
  float sr = max(uDnSigma * 2.5, 0.004);
  float sr2 = 2.0 * sr * sr, sc2 = 2.0 * (sr * 4.0) * (sr * 4.0);
  float ys = q0.x, ws = 1.0, cw = 1.0;
  vec2 cs = q0.yz;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    if (i == 0 && j == 0) continue;
    vec2 off = vec2(float(i), float(j));
    float ds = dot(off, off);
    vec3 q = toYCC(texture(uSrc, vL + off * uTexel).rgb);
    float dy = q.x - q0.x;
    float w = exp(-ds / 4.5 - dy * dy / sr2);
    ys += q.x * w; ws += w;
    vec3 q2 = toYCC(texture(uSrc, vL + off * 2.0 * uTexel).rgb);
    float dy2 = q2.x - q0.x;
    float w2 = exp(-ds / 8.0 - dy2 * dy2 / sc2);
    cs += q2.yz * w2; cw += w2;
  }
  vec3 r = vec3(mix(q0.x, ys / ws, uDnL), mix(q0.yz, cs / cw, uDnC));
  return clamp(fromYCC(r), 0.0, 1.0);
}
void main() {
  vec3 src = texture(uSrc, vL).rgb;
  float g0 = dot(src, LW);
  float maxSrc = max(src.r, max(src.g, src.b));
  float Y0 = dot(s2l3(src), LW);
  vec3 c = (uDnL > 0.01 || uDnC > 0.01) ? denoise(src) : src;
  vec3 lin = s2l3(c) * uWB;
  vec4 mb = texture(uMaskB, vG);
  if (uGlowK > 0.0) lin = max(lin - uGlowK * mb.a * uGlowCol, lin * 0.55);
  vec4 cf = texture(uCoefA, vG);
  float t = clamp(cf.z * g0 + cf.w, 0.0, 1.0);
  t = max(1.0 - (1.0 - t) * uHazeK, uHazeTmin);
  if (t < 0.999) lin = max((lin - uHazeA * (1.0 - t)) / t, 0.0);
  float fev = uFaceEV * mb.g;
  lin *= uExpo * exp2(fev);
  float base = cf.x * log2(Y0 + 1e-4) + cf.y + log2(uExpo) + fev;
  float d = base - uLtmMid;
  float gEV = (-(1.0 - uLtmKh) * softplus(d - uLtmH0) + (1.0 - uLtmKs) * softplus(-d - uLtmS0)) * uLtmAmt;
  if (gEV < 0.0) gEV *= 1.0 - 0.7 * smoothstep(0.94, 1.0, maxSrc);
  lin *= exp2(clamp(gEV, -1.5, 1.5));
  float Y = dot(lin, LW);
  float Yg = l2s(Y);
  float Yo = texture(uLut, vec2(clamp(Yg * 0.5, 0.0, 1.0) * (float(${LUT_N - 1}) / float(${LUT_N})) + 0.5 / float(${LUT_N}), 0.5)).a;
  float ratio = Yg > 1e-5 ? min(Yo / Yg, 8.0) : 1.0;
  vec3 cg = l2s3(lin) * ratio;
  float mx = max(cg.r, max(cg.g, cg.b));
  if (mx > 1.0) {
    float yy = min(dot(cg, LW), 0.999);
    cg = yy + (cg - yy) * ((1.0 - yy) / max(mx - yy, 1e-5));
  }
  cg = clamp(cg, 0.0, 1.0);
  cg += (hash12(gl_FragCoord.xy) - 0.5) * uDither;
  o = vec4(cg, 1.0);
}`;

export const FS_COPY = COMMON + `
uniform sampler2D uTex;
void main() { o = texture(uTex, vL); }`;

export const FS_BILAT = COMMON + `
uniform sampler2D uTex;
uniform vec2 uDir;
uniform float uSigR, uSetA;
void main() {
  vec4 c0 = texture(uTex, vL);
  float y0 = dot(c0.rgb, LW);
  float s2 = 2.0 * uSigR * uSigR;
  vec3 s = c0.rgb;
  float ws = 1.0;
  for (int i = 1; i <= 7; i++) {
    float fi = float(i);
    float wsp = exp(-fi * fi / 18.0);
    vec3 a = texture(uTex, vL + uDir * fi).rgb;
    vec3 b = texture(uTex, vL - uDir * fi).rgb;
    float da = dot(a, LW) - y0, db = dot(b, LW) - y0;
    float wa = wsp * exp(-da * da / s2), wb = wsp * exp(-db * db / s2);
    s += a * wa + b * wb; ws += wa + wb;
  }
  o = vec4(s / ws, uSetA > 0.5 ? y0 : c0.a);
}`;

export const FS_GAUSS = COMMON + `
uniform sampler2D uTex;
uniform vec2 uDir;
void main() {
  vec4 s = texture(uTex, vL) * 0.2270270270;
  s += (texture(uTex, vL + uDir * 1.3846153846) + texture(uTex, vL - uDir * 1.3846153846)) * 0.3162162162;
  s += (texture(uTex, vL + uDir * 3.2307692308) + texture(uTex, vL - uDir * 3.2307692308)) * 0.0702702703;
  o = s;
}`;

const PERSON_FN = `
uniform float uFly;
float personAt(sampler2D srcG, vec2 lu, vec2 gu) {
  vec4 cb = texture(uCoefB, gu);
  float g = dot(texture(srcG, lu).rgb, LW);
  float q = smoothstep(0.3, 0.7, clamp(cb.x * g + cb.y, 0.0, 1.0));
  float raw = cb.z;
  // cb.w: flyaway-hair zone → strands go to the background
  return clamp(q, smoothstep(0.85, 1.0, raw), smoothstep(0.0, 0.3, raw)) * (1.0 - uFly * cb.w);
}`;

const FS_BOKEH_PREP = COMMON + `
uniform sampler2D uTex, uSrcG, uCoefB, uMaskB;
${PERSON_FN}
void main() {
  o = vec4(texture(uTex, vL).rgb, 1.0 - personAt(uSrcG, vL, vG));
}`;

export const FS_BOKEH = COMMON + `
uniform sampler2D uTex, uDepthMap;
uniform vec2 uRad;
uniform float uDepth, uAspect;
uniform vec4 uSubj;
void main() {
  float k = 1.0;
  if (uDepth > 1.5) {
    // portrait lens: radius from the mask-distance depth map (subject 0 → far 1)
    k = clamp(0.22 + 0.95 * texture(uDepthMap, vL).b, 0.22, 1.0);
  } else if (uDepth > 0.5) {
    vec2 d = vec2((vL.x - uSubj.x) * uAspect, vL.y - uSubj.y);
    float r = length(d) / max(0.25, uSubj.z * uAspect * 2.0 + 0.15);
    float e = smoothstep(0.15, 0.5, abs(vL.y - 0.5));
    k = clamp(0.3 + 0.7 * max(smoothstep(0.0, 1.0, r), e), 0.3, 1.0);
  }
  vec3 acc = vec3(0.0);
  float ws = 0.0, cov = 0.0;
  for (int i = 0; i < 64; i++) {
    float fi = float(i) + 0.5;
    float r = sqrt(fi / 64.0);
    float a = fi * 2.39996323;
    vec4 c = texture(uTex, vL + vec2(cos(a), sin(a)) * r * uRad * k);
    float l = dot(c.rgb, LW);
    float w = c.a * (1.0 + 6.0 * pow(l, 6.0));
    acc += c.rgb * w; ws += w; cov += c.a;
  }
  o = vec4(ws > 1e-4 ? acc / ws : texture(uTex, vL).rgb, cov / 64.0);
}`;

export const LOOK_FN = `
uniform sampler2D uLut;
uniform vec3 uShadowT, uHighT, uBWMix;
uniform float uSat, uSkinProt, uBW, uGrain, uVib;
vec3 lut3(vec3 c) {
  vec3 u = clamp(c, 0.0, 1.0) * (float(${LUT_N - 1}) / float(${LUT_N})) + 0.5 / float(${LUT_N});
  return vec3(texture(uLut, vec2(u.r, 0.5)).r, texture(uLut, vec2(u.g, 0.5)).g, texture(uLut, vec2(u.b, 0.5)).b);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i), b = hash12(i + vec2(1.0, 0.0)), c = hash12(i + vec2(0.0, 1.0)), d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
vec3 applyLook(vec3 col, float skin, vec2 gp) {
  if (uVib > 0.0) {
    float sat = max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b));
    float prot = max(skin, 0.7 * skinLike(col));
    col = satScale(col, 1.0 + uVib * (1.0 - sat) * (1.0 - 0.85 * prot));
  }
  vec3 pre = col;
  if (uBW > 0.5) {
    float y = clamp(dot(pre, uBWMix), 0.0, 1.0);
    col = vec3(lut3(vec3(y)).g);
  } else {
    col = lut3(col);
    float L = dot(col, LW);
    col += uShadowT * (1.0 - L) * (1.0 - L) + uHighT * L * L;
    col += L - dot(col, LW);
    col = satScale(clamp(col, 0.0, 1.0), 1.0 + uSat);
    col = mix(col, mix(pre, col, 0.5), skin * uSkinProt);
  }
  if (uGrain > 0.0) {
    float gn = vnoise(gp) + vnoise(gp * 2.13 + 17.0) - 1.0;
    float L = dot(col, LW);
    col += gn * uGrain * (0.25 + 3.0 * L * (1.0 - L));
  }
  return col;
}`;

// Background composite. Modes: 0 none, 1 bokeh, 2 strong, 3 bw, 4 solid, 5 studio, 6 replace, 7 transparent.
export const BG_FN = `
uniform sampler2D uBgImg;
uniform float uBgMode, uShadow, uHasImg, uAspect;
uniform vec3 uBgCol, uBgCol2, uMatch;
uniform vec4 uSubj, uImgXf;
vec4 composeBg(vec3 col, vec2 uv, float p, vec4 bb) {
  int m = int(uBgMode + 0.5);
  if (m == 0) return vec4(col, 1.0);
  float bgw = 1.0 - p;
  if (m == 1 || m == 2) return vec4(mix(col, bb.rgb, bgw * smoothstep(0.02, 0.2, bb.a)), 1.0);
  if (m == 3) return vec4(mix(col, vec3(dot(col, LW)), bgw), 1.0);
  vec3 fg = col;
  if (bb.a > 0.05 && p > 0.02 && p < 0.98) {
    vec3 dc = clamp((col - (1.0 - p) * bb.rgb) / max(p, 0.35), 0.0, 1.0);
    fg = mix(col, dc, 0.7 * (1.0 - smoothstep(0.6, 0.98, p)));
  }
  if (m == 7) return vec4(fg, p);
  vec3 nb;
  if (m == 4) nb = uBgCol;
  else if (m == 5) {
    vec2 d = vec2((uv.x - uSubj.x) * uAspect * 0.8, uv.y - (uSubj.y - 0.08));
    nb = mix(uBgCol, uBgCol2, smoothstep(0.08, 0.95, length(d)));
    nb *= mix(1.0, 0.82, smoothstep(uSubj.w, 1.0, uv.y));
  } else {
    nb = uHasImg > 0.5 ? texture(uBgImg, uImgXf.xy + uv * uImgXf.zw).rgb : uBgCol;
    vec3 q = toYCC(fg);
    q.x *= uMatch.x; q.yz += uMatch.yz;
    fg = clamp(fromYCC(q), 0.0, 1.0);
  }
  if (uShadow > 0.0) {
    vec2 s = vec2((uv.x - uSubj.x) / max(uSubj.z * 1.1, 0.02), (uv.y - uSubj.w) / 0.035);
    nb *= 1.0 - uShadow * exp(-dot(s, s)) * smoothstep(-0.06, 0.0, uv.y - uSubj.w + 0.02);
  }
  return vec4(mix(nb, fg, p), 1.0);
}`;

const FS_FINAL = COMMON + `
uniform sampler2D uT1, uSrcG, uSM, uGB, uBB, uMaskA, uMaskB, uCoefB, uMaskC;
uniform vec2 uTexel, uFullPx, uTgt, uVigC;
uniform vec3 uSkin, uRimCol;
uniform float uPOn, uRelEV, uRim, uFill, uVig, uVigR;
uniform float uBOn, uSmooth, uBlem, uRed, uBright, uTone, uUnder, uShine, uEyes, uTeeth;
uniform float uShAmt, uShR, uShThr, uBgOn, uGrainSize;
${PERSON_FN}
${LOOK_FN}
${BG_FN}
void main() {
  vec3 c = texture(uT1, vL).rgb;
  vec2 dd = uTexel * uShR;
  vec3 e1 = texture(uT1, vL + vec2(dd.x, 0.0)).rgb + texture(uT1, vL - vec2(dd.x, 0.0)).rgb
          + texture(uT1, vL + vec2(0.0, dd.y)).rgb + texture(uT1, vL - vec2(0.0, dd.y)).rgb;
  vec3 e2 = texture(uT1, vL + dd).rgb + texture(uT1, vL - dd).rgb
          + texture(uT1, vL + vec2(dd.x, -dd.y)).rgb + texture(uT1, vL + vec2(-dd.x, dd.y)).rgb;
  vec3 blur = (4.0 * c + 2.0 * e1 + e2) / 16.0;
  float lum = dot(c, LW), bl = dot(blur, LW);
  vec4 mA = texture(uMaskA, vG);
  vec4 mB = texture(uMaskB, vG);
  float skin = mA.r;
  vec3 q = toYCC(c);
  if (uBOn > 0.5) {
    float m = skin;
    vec4 sm = texture(uSM, vG);
    float smL = dot(sm.rgb, LW);
    float mid = sm.a - smL;
    float att = 1.0 - smoothstep(0.08, 0.22, abs(mid)); // giữ mép mắt/mày/môi, làm mịn cả vết thâm rõ
    q.x -= m * uSmooth * mid * att;
    vec3 qs = toYCC(sm.rgb);
    q.yz = mix(q.yz, qs.yz, m * uSmooth * 0.5);
    float bw = mA.a * uBlem * smoothstep(0.1, 0.4, m);
    if (bw > 0.001) {
      vec3 gb = toYCC(texture(uGB, vG).rgb);
      q.x += bw * max(0.0, gb.x - q.x - 0.004);
      q.yz = mix(q.yz, gb.yz, bw * 0.7);
    }
    q.z -= m * uRed * max(0.0, q.z - uTgt.y - 0.01) * 0.8;
    float mag = length(q.yz);
    float tl = max(length(uTgt), 1e-3);
    vec2 tdir = uTgt / tl * min(mag, max(tl * 1.1, 0.05));
    q.yz = mix(q.yz, tdir, m * uTone * smoothstep(0.02, 0.05, mag));
    q.x += m * uBright * 0.06 * (1.0 - q.x) * smoothstep(0.12, 0.4, q.x);
    float u = mB.r * uUnder;
    q.x += u * max(0.0, uSkin.x - 0.03 - q.x) * 0.6;
    q.yz = mix(q.yz, uTgt, u * 0.3);
    float sl = max(length(uSkin.yz), 0.02);
    float sh = m * uShine * smoothstep(uSkin.x + 0.06, uSkin.x + 0.22, q.x) * (1.0 - smoothstep(0.5, 1.0, length(q.yz) / sl));
    q.x = mix(q.x, uSkin.x + 0.06 + (q.x - uSkin.x - 0.06) * 0.45, sh);
    q.yz = mix(q.yz, uSkin.yz, sh * 0.6);
    float e = mA.g * uEyes;
    q.x += e * (0.6 * (lum - bl) + 0.025 * smoothstep(0.3, 0.7, q.x));
    float tw = mA.b * uTeeth * smoothstep(0.3, 0.45, q.x) * (1.0 - smoothstep(0.12, 0.22, length(q.yz))) * (1.0 - smoothstep(-0.015, 0.0, q.y));
    q.y *= 1.0 - 0.7 * tw; q.z *= 1.0 - 0.5 * tw; q.x += 0.04 * tw * (1.0 - q.x);
  }
  vec4 mC = uPOn > 0.5 ? texture(uMaskC, vG) : vec4(0.5, 0.0, 0.0, 0.0);
  if (uPOn > 0.5) {
    // virtual key light (EV in linear ≈ /2.2 in gamma), then lift nose / nasolabial shadows
    float gk = exp2(uRelEV * (mC.r - 0.5) * 2.0 / 2.2);
    q.x *= gk; q.yz *= gk;
    float f = mC.a * uFill * max(skin, 0.5);
    q.x += f * max(0.0, uSkin.x - 0.02 - q.x) * 0.5;
  }
  float p = 1.0;
  if (uBgOn > 0.5) p = personAt(uSrcG, vL, vG);
  float det = lum - bl;
  float edge = smoothstep(uShThr, uShThr * 4.0, abs(det));
  float amt = uShAmt * edge * (1.0 - 0.85 * skin) * p;
  q.x += clamp(det * amt * 1.6, -0.06, 0.06);
  vec3 col = clamp(fromYCC(q), 0.0, 1.0);
  vec4 cb = uBgOn > 0.5 ? composeBg(col, vG, p, texture(uBB, vG)) : vec4(col, 1.0);
  vec3 cr = clamp(cb.rgb, 0.0, 1.0);
  if (uRim > 0.0) cr = 1.0 - (1.0 - cr) * (1.0 - uRim * mC.g * p * uRimCol);
  col = applyLook(cr, skin * p, vG * uFullPx / uGrainSize);
  if (uVig > 0.0) {
    vec2 dv = (vG - uVigC) * vec2(uAspect, 1.0);
    float rv = length(dv) / (uVigR * max(uAspect, 1.0));
    col *= 1.0 - uVig * smoothstep(0.35, 1.15, rv);
  }
  col += (hash12(gl_FragCoord.xy + 17.0) - 0.5) / 255.0;
  o = vec4(clamp(col, 0.0, 1.0), cb.a);
}`;

export function compile(gl, fs) {
  const mk = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      const log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('shader: ' + log);
    }
    return s;
  };
  const vs = mk(gl.VERTEX_SHADER, VS), f = mk(gl.FRAGMENT_SHADER, fs);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs); gl.attachShader(prog, f);
  gl.linkProgram(prog);
  gl.deleteShader(vs); gl.deleteShader(f);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('link: ' + gl.getProgramInfoLog(prog));
  const locs = new Map();
  return {
    prog,
    loc(n) {
      if (!locs.has(n)) locs.set(n, gl.getUniformLocation(prog, n));
      return locs.get(n);
    },
  };
}

export class GLRenderer {
  static create() {
    try {
      const r = new GLRenderer();
      return r.ok ? r : null;
    } catch (_) { return null; }
  }

  constructor() {
    this.ok = false;
    this.canvas = makeCanvas(1, 1);
    const gl = this.canvas.getContext('webgl2', {
      alpha: true, antialias: false, depth: false, stencil: false,
      premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance',
    });
    if (!gl) return;
    this.gl = gl;
    this.lost = false;
    this.onLost = (e) => { e.preventDefault(); this.lost = true; this.ready = false; };
    this.onRestored = () => { this.lost = false; this.ready = false; this.static = null; this.cache = null; };
    this.canvas.addEventListener('webglcontextlost', this.onLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.onRestored, false);
    this.ready = false;
    this.ok = true;
  }

  get usable() { return this.ok && !this.lost && this.gl && !this.gl.isContextLost(); }

  init() {
    const gl = this.gl;
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.vao = gl.createVertexArray();
    this.progs = {
      develop: compile(gl, FS_DEVELOP), copy: compile(gl, FS_COPY), bilat: compile(gl, FS_BILAT),
      gauss: compile(gl, FS_GAUSS), bprep: compile(gl, FS_BOKEH_PREP), bokeh: compile(gl, FS_BOKEH),
      final: compile(gl, FS_FINAL),
    };
    this.floatRT = false;
    if (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')) {
      const t = this.target(4, 4, true);
      this.floatRT = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      this.freeTarget(t);
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    this.ready = true;
  }

  tex(w, h, fmt, data) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (fmt === 'f16') gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, data || null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data || null);
    return t;
  }

  texFromImage(img) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    return t;
  }

  target(w, h, float) {
    const gl = this.gl;
    const useF = !!float;
    const tex = this.tex(w, h, useF ? 'f16' : 'u8');
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h, f: useF };
  }

  freeTarget(t) {
    if (!t) return;
    const gl = this.gl;
    gl.deleteFramebuffer(t.fb);
    gl.deleteTexture(t.tex);
  }

  draw(name, tgt, vp, uni, texs, loc = [0, 0, 1, 1], glob = [0, 0, 1, 1], flip = 0) {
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

  // Static per-session textures from analysis.
  ensureStatic(P) {
    const gl = this.gl;
    if (this.static && this.static.P === P) {
      if (this.static.ver !== P.maskVer) { // subject mask edited
        gl.deleteTexture(this.static.coefB);
        this.static.coefB = this.tex(P.mw, P.mh, 'f16', P.coefB);
        this.static.ver = P.maskVer;
      }
      this.ensurePortrait(P);
      return;
    }
    this.freeStatic();
    this.static = {
      P, ver: P.maskVer,
      coefA: this.tex(P.pw, P.ph, 'f16', P.coefA),
      coefB: this.tex(P.mw, P.mh, 'f16', P.coefB),
      maskA: this.tex(P.mw, P.mh, 'u8', P.maskA),
      maskB: this.tex(P.mw, P.mh, 'u8', P.maskB),
      lut: this.tex(LUT_N, 1, 'f16', null),
      maskC: null, pref: null,
    };
    this.ensurePortrait(P);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  // Portrait maps (relight / rim / lens depth / fill); re-uploaded when P.portrait is rebuilt.
  ensurePortrait(P) {
    const S = this.static, PT = P.portrait && P.portrait.C ? P.portrait : null;
    if (S.pref === PT) return;
    if (S.maskC) this.gl.deleteTexture(S.maskC);
    S.maskC = PT ? this.tex(P.mw, P.mh, 'u8', PT.C) : null;
    S.pref = PT;
    if (this.cache) { this.freeTarget(this.cache.BB); this.cache.BB = null; }
  }

  freeStatic() {
    if (!this.static) return;
    const gl = this.gl;
    for (const k of ['coefA', 'coefB', 'maskA', 'maskB', 'lut', 'maskC']) if (this.static[k]) gl.deleteTexture(this.static[k]);
    this.static = null;
    if (this.bgImg) { gl.deleteTexture(this.bgImg.tex); this.bgImg = null; }
  }

  // Replacement background image texture (one cached).
  imageTex(img) {
    if (!img) return null;
    if (this.bgImg && this.bgImg.img === img) return this.bgImg.tex;
    const gl = this.gl;
    if (this.bgImg) gl.deleteTexture(this.bgImg.tex);
    let src = img;
    const mx = Math.min(this.maxTex, 2048);
    let cv = null;
    if (img.width > mx || img.height > mx) {
      const f = fitSize(img.width, img.height, mx);
      cv = scaleToCanvas(img, 0, 0, img.width, img.height, f.w, f.h);
      src = cv;
    }
    this.bgImg = { img, tex: this.texFromImage(src) };
    if (cv) freeCanvas(cv);
    return this.bgImg.tex;
  }

  freeCache() {
    const c = this.cache;
    if (!c) return;
    const gl = this.gl;
    if (c.src) gl.deleteTexture(c.src);
    for (const k of ['TH', 'SM', 'GB', 'BB']) this.freeTarget(c[k]);
    this.cache = null;
  }

  developUniforms(U, texW, texH, float) {
    return {
      uTexel: [1 / texW, 1 / texH], uWB: U.wb, uHazeA: U.hazeA,
      uExpo: U.expo, uFaceEV: U.faceEV, uLtmAmt: U.ltmAmt, uLtmMid: U.ltmMid, uLtmH0: U.ltmH0, uLtmKh: U.ltmKh,
      uLtmS0: U.ltmS0, uLtmKs: U.ltmKs, uHazeK: U.hazeK, uHazeTmin: U.hazeTmin,
      uDnL: U.dnL, uDnC: U.dnC, uDnSigma: U.dnSigma, uDither: float ? 0 : 1 / 255,
      uGlowK: U.glowK, uGlowCol: U.glowCol,
    };
  }

  // Downsample a target to w×h by successive halving.
  downTo(srcT, w, h, float) {
    let cur = srcT, owned = null;
    while (cur.w / w > 2.1 || cur.h / h > 2.1) {
      const nw = Math.max(w, Math.round(cur.w / 2)), nh = Math.max(h, Math.round(cur.h / 2));
      const t = this.target(nw, nh, float);
      this.draw('copy', t, [0, 0, nw, nh], {}, { uTex: cur.tex });
      if (owned) this.freeTarget(owned);
      owned = t; cur = t;
    }
    const t = this.target(w, h, float);
    this.draw('copy', t, [0, 0, w, h], {}, { uTex: cur.tex });
    if (owned) this.freeTarget(owned);
    return t;
  }

  // Helper layers at ≤1600 px (cached per strength).
  buildHelpers(P, U, source, hw, hh, needBeauty, needBg, hkey) {
    const bbKey = `${U.bgMode}|${U.bgRadius}|${U.bgDepth}|${P.maskVer}|${U.fly}`;
    const gl = this.gl, S = this.static;
    let c = this.cache;
    if (!c || c.size !== `${hw}x${hh}`) {
      this.freeCache();
      const cv = scaleToCanvas(source, 0, 0, P.W, P.H, hw, hh);
      c = this.cache = { size: `${hw}x${hh}`, src: this.texFromImage(cv) };
      freeCanvas(cv);
    }
    if (c.hkey !== hkey) {
      for (const k of ['TH', 'SM', 'GB', 'BB']) { this.freeTarget(c[k]); c[k] = null; }
      c.hkey = hkey;
    }
    const F = this.floatRT;
    if (!c.TH) {
      c.TH = this.target(hw, hh, F);
      this.draw('develop', c.TH, [0, 0, hw, hh], this.developUniforms(U, hw, hh, F),
        { uSrc: c.src, uCoefA: S.coefA, uMaskA: S.maskA, uMaskB: S.maskB, uLut: S.lut });
    }
    if (needBeauty && !c.SM) {
      const facePx = Math.max(8, U.faceRef * hw);
      const f = Math.max(1, facePx / 120); // mặt ~120 px ở lớp làm mịn ⇒ bán kính mịn lớn hơn (lỗ chân lông, mụn nhỏ)
      const sw = Math.max(8, Math.round(hw / f)), sh = Math.max(8, Math.round(hh / f));
      const s0 = this.downTo(c.TH, sw, sh, F);
      const faceS = facePx / f; // face width at smooth res (≤120 px)
      const stride = Math.max(0.6, Math.min(2.2, (faceS / 120) * 2.2));
      const t1 = this.target(sw, sh, F);
      this.draw('bilat', t1, [0, 0, sw, sh], { uDir: [stride / sw, 0], uSigR: 0.08, uSetA: 1 }, { uTex: s0.tex });
      c.SM = this.target(sw, sh, F);
      this.draw('bilat', c.SM, [0, 0, sw, sh], { uDir: [0, stride / sh], uSigR: 0.08, uSetA: 0 }, { uTex: t1.tex });
      this.freeTarget(t1);
      // blemish heal source: plain gaussian a few × spot radius
      const gw = Math.max(8, Math.round(sw / 2)), gh = Math.max(8, Math.round(sh / 2));
      const g0 = this.downTo(s0, gw, gh, F);
      const sigN = Math.max(U.blemR * 3.2, U.faceRef * 0.03, 0.002);
      const gs = Math.max(0.7, Math.min(4, (sigN * gw) / 1.8));
      const g1 = this.target(gw, gh, F);
      this.draw('gauss', g1, [0, 0, gw, gh], { uDir: [gs / gw, 0] }, { uTex: g0.tex });
      c.GB = this.target(gw, gh, F);
      this.draw('gauss', c.GB, [0, 0, gw, gh], { uDir: [0, gs / gh] }, { uTex: g1.tex });
      this.freeTarget(g1);
      this.freeTarget(s0); this.freeTarget(g0);
    }
    if (needBg && c.BB && c.bbKey !== bbKey) { this.freeTarget(c.BB); c.BB = null; }
    if (needBg && !c.BB) {
      c.bbKey = bbKey;
      const { w: bw, h: bh } = fitSize(hw, hh, U.bgMode === 2 ? 420 : 720);
      const d0 = this.downTo(c.TH, bw, bh, F);
      const prep = this.target(bw, bh, F);
      this.draw('bprep', prep, [0, 0, bw, bh], { uFly: U.fly }, { uTex: d0.tex, uSrcG: c.src, uCoefB: S.coefB, uMaskB: S.maskB });
      c.BB = this.target(bw, bh, F);
      const rpx = U.bgRadius * Math.max(bw, bh);
      const bk = this.target(bw, bh, F);
      this.draw('bokeh', bk, [0, 0, bw, bh], {
        uRad: [rpx / bw, rpx / bh], uDepth: U.bgDepth, uAspect: U.aspect, uSubj: U.subj,
      }, { uTex: prep.tex, uDepthMap: S.maskC || S.maskB });
      // light smoothing of tap noise
      this.draw('gauss', prep, [0, 0, bw, bh], { uDir: [0.8 / bw, 0] }, { uTex: bk.tex });
      c.BB = bk;
      this.draw('gauss', c.BB, [0, 0, bw, bh], { uDir: [0, 0.8 / bh] }, { uTex: prep.tex });
      this.freeTarget(prep); this.freeTarget(d0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return c;
  }

  finalUniforms(U, texW, texH, outW, outH) {
    return {
      uTexel: [1 / texW, 1 / texH], uFullPx: [outW, outH], uTgt: U.tgt, uSkin: U.skinYCC,
      uShadowT: U.shadowT, uHighT: U.highT, uBWMix: U.bwMix,
      uBOn: U.bOn, uSmooth: U.bSmooth, uBlem: U.bBlem, uRed: U.bRed, uBright: U.bBright, uTone: U.bTone,
      uUnder: U.bUnder, uShine: U.bShine, uEyes: U.bEyes, uTeeth: U.bTeeth,
      uShAmt: U.shAmt, uShR: U.shR, uShThr: U.shThr, uBgOn: U.bgOn,
      uBgMode: U.bgMode, uShadow: U.shadow, uHasImg: U.hasImg, uAspect: U.aspect,
      uBgCol: U.bgCol, uBgCol2: U.bgCol2, uMatch: U.match, uSubj: U.subj, uImgXf: U.imgXf,
      uSat: U.sat, uSkinProt: U.skinProt, uBW: U.bw, uGrain: U.grain, uGrainSize: U.grainSize, uVib: U.vib,
      uFly: U.fly, uPOn: U.pOn, uRelEV: U.relEV, uRim: U.rim, uRimCol: U.rimCol, uFill: U.fill,
      uVig: U.vig, uVigC: U.vigC, uVigR: U.vigR,
    };
  }

  /**
   * Render to a new 2D canvas of outW×outH. isStale() → true aborts (throws AbortError via caller).
   */
  async render(P, U, source, outW, outH, hkey, checkAbort, bgImage) {
    if (!this.ready) this.init();
    const gl = this.gl;
    this.ensureStatic(P);
    const S = this.static;
    gl.bindTexture(gl.TEXTURE_2D, S.lut);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LUT_N, 1, gl.RGBA, gl.FLOAT, U.lut);
    const { w: hw, h: hh } = fitSize(outW, outH, Math.min(HELPER_MAX, this.maxTex));
    const needBeauty = U.bOn > 0, needBg = U.bgNeedBlur > 0;
    const imgTex = U.hasImg ? this.imageTex(bgImage) : null;
    const c = this.buildHelpers(P, U, source, hw, hh, needBeauty, needBg, hkey);
    const dummy = c.TH.tex;
    const texBase = {
      uSM: c.SM ? c.SM.tex : dummy, uGB: c.GB ? c.GB.tex : dummy, uBB: c.BB ? c.BB.tex : dummy,
      uMaskA: S.maskA, uMaskB: S.maskB, uCoefB: S.coefB, uLut: S.lut, uBgImg: imgTex || dummy,
      uMaskC: S.maskC || S.maskB,
    };
    const out = makeCanvas(outW, outH);
    const og = U.bgMode === 7 ? out.getContext('2d') : ctx2d(out, false);
    if (this.lost) throw new Error('context lost');

    if (hw === outW && hh === outH) {
      this.canvas.width = outW; this.canvas.height = outH;
      this.draw('final', null, [0, 0, outW, outH], this.finalUniforms(U, hw, hh, outW, outH),
        { uT1: c.TH.tex, uSrcG: c.src, ...texBase }, [0, 0, 1, 1], [0, 0, 1, 1], 1);
      og.drawImage(this.canvas, 0, 0);
      if (gl.isContextLost()) throw new Error('context lost');
      return out;
    }

    // tiled path
    const T = Math.max(256, Math.min(2048, this.maxTex - 2 * PAD));
    const sx = P.W / outW, sy = P.H / outH;
    const tileCv = makeCanvas(1, 1);
    const tg = ctx2d(tileCv, false);
    this.canvas.width = Math.min(T, outW); this.canvas.height = Math.min(T, outH);
    const CH = this.canvas.height;
    let srcTex = null, T1 = null;
    try {
      for (let y = 0; y < outH; y += T) {
        for (let x = 0; x < outW; x += T) {
          checkAbort();
          const iw = Math.min(T, outW - x), ih = Math.min(T, outH - y);
          const px0 = Math.max(0, x - PAD), py0 = Math.max(0, y - PAD);
          const px1 = Math.min(outW, x + iw + PAD), py1 = Math.min(outH, y + ih + PAD);
          const tw = px1 - px0, th = py1 - py0;
          if (tileCv.width !== tw || tileCv.height !== th) { tileCv.width = tw; tileCv.height = th; }
          tg.imageSmoothingEnabled = true; tg.imageSmoothingQuality = 'high';
          tg.drawImage(source, px0 * sx, py0 * sy, tw * sx, th * sy, 0, 0, tw, th);
          if (srcTex) gl.deleteTexture(srcTex);
          srcTex = this.texFromImage(tileCv);
          if (!T1 || T1.w !== tw || T1.h !== th) { this.freeTarget(T1); T1 = this.target(tw, th, this.floatRT); }
          const glob = [px0 / outW, py0 / outH, tw / outW, th / outH];
          this.draw('develop', T1, [0, 0, tw, th], this.developUniforms(U, tw, th, T1.f),
            { uSrc: srcTex, uCoefA: S.coefA, uMaskA: S.maskA, uMaskB: S.maskB, uLut: S.lut }, [0, 0, 1, 1], glob, 0);
          const loc = [(x - px0) / tw, (y - py0) / th, iw / tw, ih / th];
          const gInner = [x / outW, y / outH, iw / outW, ih / outH];
          this.draw('final', null, [0, 0, iw, ih], this.finalUniforms(U, tw, th, outW, outH),
            { uT1: T1.tex, uSrcG: srcTex, ...texBase }, loc, gInner, 1);
          og.drawImage(this.canvas, 0, CH - ih, iw, ih, x, y, iw, ih);
          if (gl.isContextLost()) throw new Error('context lost');
          await yieldNow();
        }
      }
    } catch (e) {
      freeCanvas(out);
      throw e;
    } finally {
      if (srcTex && !gl.isContextLost()) gl.deleteTexture(srcTex);
      if (!gl.isContextLost()) this.freeTarget(T1);
      freeCanvas(tileCv);
    }
    return out;
  }

  dispose() {
    if (!this.ok) return;
    try {
      if (!this.gl.isContextLost()) {
        this.freeCache();
        this.freeStatic();
        const lose = this.gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      }
    } catch (_) { /* ignore */ }
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    freeCanvas(this.canvas);
    this.ok = false;
  }
}

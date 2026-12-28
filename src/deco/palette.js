// Frame colours from the photo: k-means on a 48 px thumbnail, then harmonised and contrast-checked.
import { makeCanvas, clamp } from './shapes.js';

const FALLBACK = { main: '#E8A0B4', accent: '#F6C26B', light: '#FBF3F5', dark: '#3A2430' };

function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h;
  if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

function hsl2hex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  const to = (v) => Math.round(v * 255).toString(16).padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}

function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
}

export function contrast(a, b) {
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

function kmeans(px, k, iters = 6) {
  const n = px.length / 3;
  const cent = [];
  // deterministic farthest-point init
  cent.push([px[0], px[1], px[2]]);
  while (cent.length < k) {
    let best = -1, bi = 0;
    for (let i = 0; i < n; i += 3) {
      let d = Infinity;
      for (const c of cent) {
        const dr = px[i * 3] - c[0], dg = px[i * 3 + 1] - c[1], db = px[i * 3 + 2] - c[2];
        d = Math.min(d, dr * dr + dg * dg + db * db);
      }
      if (d > best) { best = d; bi = i; }
    }
    cent.push([px[bi * 3], px[bi * 3 + 1], px[bi * 3 + 2]]);
  }
  const lab = new Uint8Array(n);
  const cnt = new Array(k).fill(0);
  for (let it = 0; it < iters; it++) {
    const sum = cent.map(() => [0, 0, 0]);
    cnt.fill(0);
    for (let i = 0; i < n; i++) {
      let bd = Infinity, bj = 0;
      for (let j = 0; j < k; j++) {
        const c = cent[j];
        const dr = px[i * 3] - c[0], dg = px[i * 3 + 1] - c[1], db = px[i * 3 + 2] - c[2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bd) { bd = d; bj = j; }
      }
      lab[i] = bj;
      cnt[bj]++;
      sum[bj][0] += px[i * 3]; sum[bj][1] += px[i * 3 + 1]; sum[bj][2] += px[i * 3 + 2];
    }
    for (let j = 0; j < k; j++) if (cnt[j]) cent[j] = sum[j].map((v) => v / cnt[j]);
  }
  return cent.map((c, j) => ({ rgb: c, n: cnt[j] / n, hsl: rgb2hsl(c[0], c[1], c[2]) })).filter((c) => c.n > 0);
}

// source: canvas | ImageBitmap | HTMLImageElement | HTMLVideoElement. Returns css hex colours.
export function paletteFromImage(source) {
  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  if (!sw || !sh) return { ...FALLBACK };
  const N = 48;
  const cw = sw >= sh ? N : Math.max(8, Math.round((N * sw) / sh));
  const ch = sh >= sw ? N : Math.max(8, Math.round((N * sh) / sw));
  const cv = makeCanvas(cw, ch);
  if (!cv) return { ...FALLBACK };
  const x = cv.getContext('2d', { willReadFrequently: true });
  let data;
  try {
    x.drawImage(source, 0, 0, cw, ch);
    data = x.getImageData(0, 0, cw, ch).data;
  } catch {
    return { ...FALLBACK };
  }
  const px = [];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 127) px.push(data[i], data[i + 1], data[i + 2]);
  if (px.length < 30) return { ...FALLBACK };
  const cl = kmeans(px, 6);
  const score = (c) => {
    const [, s, l] = c.hsl;
    const lw = l < 0.12 || l > 0.92 ? 0.15 : 1;
    return c.n * (0.25 + s) * lw;
  };
  cl.sort((a, b) => score(b) - score(a));
  const m = cl[0];
  let [h, s] = m.hsl;
  if (s < 0.12) { h = 25; s = 0.3; }
  const main = hsl2hex(h, clamp(s, 0.35, 0.75), clamp(m.hsl[2], 0.45, 0.6));
  const other = cl.slice(1).filter((c) => c.hsl[1] >= 0.2 && hueDist(c.hsl[0], h) >= 35).sort((a, b) => b.n * b.hsl[1] - a.n * a.hsl[1])[0];
  const ah = other ? other.hsl[0] : h + 150;
  const as = other ? other.hsl[1] : 0.6;
  let accent = hsl2hex(ah, clamp(as, 0.45, 0.85), 0.58);
  const light = hsl2hex(h, Math.min(s, 0.45), 0.95);
  let dark = hsl2hex(h, Math.min(s, 0.5), 0.17);
  // contrast guarantees: dark text on light ≥ 7, main/accent visible on light ≥ 1.8
  for (let l = 0.17; contrast(light, dark) < 7 && l > 0.04; l -= 0.03) dark = hsl2hex(h, Math.min(s, 0.5), l);
  let mainOut = main;
  for (let l = clamp(m.hsl[2], 0.45, 0.6); contrast(light, mainOut) < 1.8 && l > 0.25; l -= 0.04) mainOut = hsl2hex(h, clamp(s, 0.35, 0.75), l);
  for (let l = 0.58; contrast(light, accent) < 1.8 && l > 0.3; l -= 0.04) accent = hsl2hex(ah, clamp(as, 0.45, 0.85), l);
  return { main: mainOut, accent, light, dark };
}

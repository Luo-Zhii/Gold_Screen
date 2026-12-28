// Shared vector primitives for stickers, frames and backdrops.
// Everything is drawn with Canvas 2D paths (original art, no image files).

export const TAU = Math.PI * 2;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Deterministic PRNG (mulberry32) so video frames never flicker.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

// Offscreen canvas (DOM canvas preferred: emoji + fonts render most reliably there on iOS).
export function makeCanvas(w, h) {
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  return null;
}

// Small LRU of rendered bitmaps.
export function lru(max) {
  const m = new Map();
  return {
    get(k) {
      const v = m.get(k);
      if (v !== undefined) { m.delete(k); m.set(k, v); }
      return v;
    },
    set(k, v) {
      m.set(k, v);
      if (m.size > max) m.delete(m.keys().next().value);
    },
  };
}

export function rrect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function fillStroke(ctx, fill, stroke, lw) {
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke && lw) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(); }
}

export function lin(ctx, x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((c, i) => g.addColorStop(Array.isArray(c) ? c[0] : i / (stops.length - 1), Array.isArray(c) ? c[1] : c));
  return g;
}

export function rad(ctx, x, y, r0, r1, stops, x1 = x, y1 = y) {
  const g = ctx.createRadialGradient(x, y, r0, x1, y1, r1);
  stops.forEach((c, i) => g.addColorStop(Array.isArray(c) ? c[0] : i / (stops.length - 1), Array.isArray(c) ? c[1] : c));
  return g;
}

// Text at any scale: renders with a 100px font scaled down, so tiny "unit" sizes work in every browser.
// font is a template with {S} where the size goes, e.g. '800 {S} system-ui'.
export function text(ctx, str, x, y, px, font, fill, stroke, strokeRatio = 0.14, align = 'center', base = 'middle') {
  ctx.save();
  ctx.translate(x, y);
  const k = px / 100;
  ctx.scale(k, k);
  ctx.font = font.replace('{S}', '100px');
  ctx.textAlign = align;
  ctx.textBaseline = base;
  if (stroke) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = 100 * strokeRatio;
    ctx.strokeStyle = stroke;
    ctx.strokeText(str, 0, 0);
  }
  if (fill) { ctx.fillStyle = fill; ctx.fillText(str, 0, 0); }
  ctx.restore();
}

// Largest font px (≤ px) so that str fits maxW.
export function fitPx(ctx, str, maxW, px, font) {
  ctx.save();
  ctx.font = font.replace('{S}', '100px');
  const w = ctx.measureText(str).width / 100;
  ctx.restore();
  return w > 0 ? Math.min(px, maxW / w) : px;
}

export const FONT = {
  bold: '800 {S} system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  round: '800 {S} ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", Nunito, system-ui, sans-serif',
  mono: '700 {S} ui-monospace, Menlo, "Roboto Mono", monospace',
  // Vietnamese-safe elegant face (script faces on iOS lack Vietnamese diacritics).
  serif: 'italic 700 {S} Georgia, "Times New Roman", "Noto Serif", serif',
  serifUp: '700 {S} Georgia, "Times New Roman", "Noto Serif", serif',
  script: 'italic 600 {S} "Snell Roundhand", "Segoe Script", "Brush Script MT", "Dancing Script", cursive',
  emoji: '{S} "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif',
};

// ---------------------------------------------------------------- paths
export function heartPath(ctx, cx, cy, w) {
  const s = w / 2;
  ctx.moveTo(cx, cy + s * 0.85);
  ctx.bezierCurveTo(cx - s * 1.25, cy + s * 0.05, cx - s * 0.95, cy - s * 1.05, cx, cy - s * 0.42);
  ctx.bezierCurveTo(cx + s * 0.95, cy - s * 1.05, cx + s * 1.25, cy + s * 0.05, cx, cy + s * 0.85);
  ctx.closePath();
}

export function starPath(ctx, cx, cy, ro, ri, n = 5, rot = -Math.PI / 2) {
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? ri : ro;
    const a = rot + (i * Math.PI) / n;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
}

export function sparklePath(ctx, cx, cy, r, k = 0.16) {
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx + r * k, cy - r * k, cx + r, cy);
  ctx.quadraticCurveTo(cx + r * k, cy + r * k, cx, cy + r);
  ctx.quadraticCurveTo(cx - r * k, cy + r * k, cx - r, cy);
  ctx.quadraticCurveTo(cx - r * k, cy - r * k, cx, cy - r);
  ctx.closePath();
}

export function cloudPath(ctx, cx, cy, w) {
  const s = w / 2;
  ctx.moveTo(cx - s * 0.85, cy + s * 0.3);
  ctx.arc(cx - s * 0.55, cy + s * 0.05, s * 0.32, Math.PI * 0.75, Math.PI * 1.6);
  ctx.arc(cx - s * 0.05, cy - s * 0.12, s * 0.45, Math.PI * 1.1, Math.PI * 1.9);
  ctx.arc(cx + s * 0.52, cy + s * 0.05, s * 0.34, Math.PI * 1.35, Math.PI * 0.35);
  ctx.lineTo(cx - s * 0.85, cy + s * 0.37);
  ctx.quadraticCurveTo(cx - s * 1.0, cy + s * 0.34, cx - s * 0.85, cy + s * 0.3);
  ctx.closePath();
}

export function leafPath(ctx, x, y, len, wid, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (u, v) => [x + u * c - v * s, y + u * s + v * c];
  const tip = P(len, 0), a = P(len * 0.45, wid / 2), b = P(len * 0.45, -wid / 2);
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(a[0], a[1], tip[0], tip[1]);
  ctx.quadraticCurveTo(b[0], b[1], x, y);
  ctx.closePath();
}

// ---------------------------------------------------------------- motifs
export function drawLeaf(ctx, x, y, len, wid, ang, fill = '#4CAF50', vein = 'rgba(255,255,255,0.45)') {
  ctx.beginPath();
  leafPath(ctx, x, y, len, wid, ang);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + Math.cos(ang) * len * 0.85, y + Math.sin(ang) * len * 0.85);
  ctx.strokeStyle = vein;
  ctx.lineWidth = wid * 0.08;
  ctx.lineCap = 'round';
  ctx.stroke();
}

export const BLOSSOM = {
  mai: { petal: '#FFD54F', edge: '#F9A825', center: '#FF8F00', stamen: '#D84315' },
  dao: { petal: '#FFC1D9', edge: '#F06292', center: '#E91E63', stamen: '#AD1457' },
  white: { petal: '#FFFFFF', edge: '#F3D6E4', center: '#FFCA28', stamen: '#F57F17' },
};

// 5-petal blossom (hoa mai: yellow, hoa đào: pink). r = flower radius.
export function drawBlossom(ctx, cx, cy, r, kind = 'mai', rot = 0, petals = 5) {
  const k = typeof kind === 'string' ? BLOSSOM[kind] : kind;
  const g = rad(ctx, cx, cy, r * 0.1, r, [k.edge, k.petal, k.petal]);
  for (let i = 0; i < petals; i++) {
    const a = rot + (i * TAU) / petals;
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * r * 0.52, cy + Math.sin(a) * r * 0.52, r * 0.5, r * 0.37, a, 0, TAU);
    ctx.fillStyle = g;
    ctx.fill();
  }
  ctx.strokeStyle = k.stamen;
  ctx.lineWidth = r * 0.06;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = rot + 0.3 + (i * TAU) / 8;
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * r * 0.42, cy + Math.sin(a) * r * 0.42);
  }
  ctx.stroke();
  ctx.fillStyle = k.stamen;
  for (let i = 0; i < 8; i++) {
    const a = rot + 0.3 + (i * TAU) / 8;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * r * 0.44, cy + Math.sin(a) * r * 0.44, r * 0.06, 0, TAU);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.18, 0, TAU);
  ctx.fillStyle = k.center;
  ctx.fill();
}

export function drawBud(ctx, x, y, r, kind = 'mai') {
  const k = BLOSSOM[kind];
  ctx.beginPath();
  ctx.ellipse(x, y, r * 0.75, r, 0, 0, TAU);
  ctx.fillStyle = rad(ctx, x - r * 0.3, y - r * 0.3, 0, r * 1.2, [k.petal, k.edge]);
  ctx.fill();
}

// Brown twig through points [[x,y],...] tapering from w0 to w1.
export function drawBranch(ctx, pts, w0, w1, color = '#5D4037') {
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 1; i < pts.length; i++) {
    ctx.lineWidth = w0 + ((w1 - w0) * i) / (pts.length - 1);
    ctx.beginPath();
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) / 2 + (y1 - y0) * 0.12, (y0 + y1) / 2 - (x1 - x0) * 0.12, x1, y1);
    ctx.stroke();
  }
}

// A flowering branch growing from (x,y) along angle ang with length len. kind 'mai' | 'dao'.
export function drawBlossomBranch(ctx, x, y, len, ang, kind, seed = 1) {
  const R = rng(seed);
  const pts = [];
  for (let i = 0; i <= 5; i++) {
    const u = i / 5;
    const wob = Math.sin(u * 5 + seed) * len * 0.05;
    pts.push([x + Math.cos(ang) * len * u - Math.sin(ang) * wob, y + Math.sin(ang) * len * u + Math.cos(ang) * wob]);
  }
  const w = len * 0.035;
  drawBranch(ctx, pts, w, w * 0.3);
  const flowers = [];
  for (let i = 1; i <= 4; i++) {
    const [bx, by] = pts[i];
    const side = i % 2 ? 1 : -1;
    const a = ang + side * (0.6 + R() * 0.3);
    const l = len * (0.18 + R() * 0.12);
    const end = [bx + Math.cos(a) * l, by + Math.sin(a) * l];
    drawBranch(ctx, [[bx, by], end], w * 0.5, w * 0.2);
    flowers.push(end, [(bx + end[0]) / 2, (by + end[1]) / 2]);
  }
  flowers.push(pts[5], pts[3], pts[2]);
  const r0 = len * 0.075;
  flowers.forEach(([fx, fy], i) => {
    if (i % 3 === 2) {
      drawLeaf(ctx, fx, fy, r0 * 1.5, r0 * 0.6, ang + (R() - 0.5) * 2, kind === 'mai' ? '#7CB342' : '#8BC34A');
      drawBud(ctx, fx + r0 * 0.5, fy - r0 * 0.4, r0 * 0.35, kind);
    } else {
      drawBlossom(ctx, fx, fy, r0 * (0.8 + R() * 0.45), kind, R() * TAU);
    }
  });
}

export function drawLotus(ctx, cx, cy, s, open = 1) {
  const petal = (ang, len, wid, c0, c1) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(wid, -len * 0.3, wid * 0.6, -len * 0.8, 0, -len);
    ctx.bezierCurveTo(-wid * 0.6, -len * 0.8, -wid, -len * 0.3, 0, 0);
    ctx.fillStyle = lin(ctx, 0, 0, 0, -len, [c0, c1]);
    ctx.fill();
    ctx.strokeStyle = 'rgba(194,24,91,0.35)';
    ctx.lineWidth = s * 0.01;
    ctx.stroke();
    ctx.restore();
  };
  const L = s * 0.5;
  petal(-1.25 * open, L * 0.8, L * 0.32, '#F8BBD0', '#EC407A');
  petal(1.25 * open, L * 0.8, L * 0.32, '#F8BBD0', '#EC407A');
  petal(-0.75 * open, L * 0.95, L * 0.36, '#FCE4EC', '#F06292');
  petal(0.75 * open, L * 0.95, L * 0.36, '#FCE4EC', '#F06292');
  petal(-0.28, L, L * 0.38, '#FFFFFF', '#F48FB1');
  petal(0.28, L, L * 0.38, '#FFFFFF', '#F48FB1');
  petal(0, L * 1.05, L * 0.36, '#FFF5F8', '#F06292');
}

export function drawLotusLeaf(ctx, cx, cy, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0.2, TAU - 0.2);
  ctx.lineTo(cx, cy);
  ctx.closePath();
  ctx.fillStyle = rad(ctx, cx, cy, 0, rx, ['#9CCC65', '#558B2F']);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = rx * 0.03;
  ctx.beginPath();
  for (let i = 0; i < 9; i++) {
    const a = 0.35 + (i * (TAU - 0.7)) / 8;
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * rx * 0.9, cy + Math.sin(a) * ry * 0.9);
  }
  ctx.stroke();
}

// Round red Tết/Trung thu lantern (đèn lồng). s = width.
export function drawLantern(ctx, cx, cy, s, main = '#E53935', gold = '#FFC107', glow = true) {
  const rx = s * 0.5, ry = s * 0.4;
  if (glow) {
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.85, 0, TAU);
    ctx.fillStyle = rad(ctx, cx, cy, 0, s * 0.85, ['rgba(255,200,80,0.35)', 'rgba(255,160,60,0)']);
    ctx.fill();
  }
  ctx.strokeStyle = gold;
  ctx.lineWidth = s * 0.03;
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry - s * 0.35);
  ctx.lineTo(cx, cy - ry);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
  ctx.fillStyle = rad(ctx, cx - rx * 0.25, cy - ry * 0.3, rx * 0.1, rx * 1.1, ['#FF8A65', main, '#8E0000']);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,0,0,0.45)';
  ctx.lineWidth = s * 0.018;
  for (let i = 1; i < 4; i++) {
    const k = i / 4 * 2 - 1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * Math.abs(k) * 0.98 + 0.001, ry, 0, -Math.PI / 2, Math.PI / 2, k < 0);
    ctx.stroke();
  }
  ctx.fillStyle = lin(ctx, cx - rx * 0.4, 0, cx + rx * 0.4, 0, ['#FFB300', '#FFE082', '#FF8F00']);
  ctx.beginPath();
  rrect(ctx, cx - rx * 0.42, cy - ry - s * 0.07, rx * 0.84, s * 0.1, s * 0.02);
  rrect(ctx, cx - rx * 0.42, cy + ry - s * 0.03, rx * 0.84, s * 0.1, s * 0.02);
  ctx.fill();
  ctx.strokeStyle = gold;
  ctx.lineWidth = s * 0.012;
  ctx.beginPath();
  for (let i = -3; i <= 3; i++) {
    ctx.moveTo(cx + i * s * 0.035, cy + ry + s * 0.07);
    ctx.lineTo(cx + i * s * 0.045, cy + ry + s * 0.42);
  }
  ctx.stroke();
}

// Đèn ông sao (5-point star lantern). s = width.
export function drawStarLantern(ctx, cx, cy, s, main = '#FF5252', gold = '#FFD54F', glow = true) {
  const ro = s * 0.5, ri = s * 0.21;
  if (glow) {
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.8, 0, TAU);
    ctx.fillStyle = rad(ctx, cx, cy, 0, s * 0.8, ['rgba(255,220,120,0.35)', 'rgba(255,200,80,0)']);
    ctx.fill();
  }
  ctx.beginPath();
  starPath(ctx, cx, cy, ro, ri);
  ctx.fillStyle = rad(ctx, cx, cy, ri * 0.2, ro, ['#FFF59D', main, '#B71C1C']);
  ctx.fill();
  ctx.strokeStyle = gold;
  ctx.lineWidth = s * 0.028;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.beginPath();
  starPath(ctx, cx, cy, ro * 0.45, ri * 0.45);
  ctx.fillStyle = gold;
  ctx.fill();
  ctx.strokeStyle = gold;
  ctx.lineWidth = s * 0.012;
  ctx.beginPath();
  for (const k of [4, 6]) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const x = cx + Math.cos(a) * ro, y = cy + Math.sin(a) * ro;
    for (let j = -1; j <= 1; j++) { ctx.moveTo(x, y); ctx.lineTo(x + j * s * 0.03, y + s * 0.3); }
  }
  ctx.stroke();
}

// Nón lá (conical hat), w = brim width, (cx, cy) = brim centre.
export function drawNonLa(ctx, cx, cy, w, strap = true) {
  const rx = w / 2, ry = w * 0.1, top = cy - w * 0.36;
  ctx.beginPath();
  ctx.moveTo(cx - rx, cy);
  ctx.lineTo(cx, top);
  ctx.lineTo(cx + rx, cy);
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI);
  ctx.closePath();
  ctx.fillStyle = lin(ctx, cx - rx, 0, cx + rx, 0, ['#C9A063', '#F3DDAF', '#E8C98E', '#B58A4C']);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(120,85,40,0.35)';
  ctx.lineWidth = w * 0.006;
  for (let i = 1; i <= 7; i++) {
    const k = i / 8;
    ctx.beginPath();
    ctx.ellipse(cx, top + (cy - top) * k, rx * k, ry * k, 0, 0, Math.PI);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
  ctx.strokeStyle = '#A1793F';
  ctx.lineWidth = w * 0.012;
  ctx.stroke();
  if (strap) {
    ctx.beginPath();
    ctx.moveTo(cx - rx * 0.45, cy + ry * 0.7);
    ctx.quadraticCurveTo(cx, cy + w * 0.32, cx + rx * 0.45, cy + ry * 0.7);
    ctx.strokeStyle = '#E53935';
    ctx.lineWidth = w * 0.014;
    ctx.stroke();
  }
}

// Stylised áo dài silhouette standing, feet at (cx, by), height hgt.
export function drawAoDai(ctx, cx, by, hgt, fill = '#FFFFFF', accent = '#F48FB1', hat = true) {
  const u = hgt / 10;
  const top = by - hgt;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(cx, top + u * 0.75, u * 0.62, 0, TAU);
  ctx.fill();
  if (hat) drawNonLa(ctx, cx, top + u * 0.45, u * 2.4, false);
  // trousers
  ctx.beginPath();
  ctx.moveTo(cx - u * 0.55, by - u * 4.2);
  ctx.lineTo(cx - u * 0.75, by);
  ctx.lineTo(cx + u * 0.75, by);
  ctx.lineTo(cx + u * 0.55, by - u * 4.2);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  // tunic: fitted bodice, two long flaps (tà áo), one flowing
  ctx.beginPath();
  ctx.moveTo(cx - u * 0.25, top + u * 1.35);
  ctx.lineTo(cx - u * 0.95, top + u * 1.75);
  ctx.quadraticCurveTo(cx - u * 0.7, top + u * 3.0, cx - u * 0.48, top + u * 3.6);
  ctx.quadraticCurveTo(cx - u * 0.9, top + u * 6.5, cx - u * 1.0, by - u * 0.6);
  ctx.lineTo(cx - u * 0.1, by - u * 0.7);
  ctx.lineTo(cx - u * 0.05, top + u * 4.3);
  ctx.lineTo(cx + u * 0.1, top + u * 4.3);
  ctx.quadraticCurveTo(cx + u * 1.6, top + u * 6.4, cx + u * 2.6, by - u * 1.0);
  ctx.quadraticCurveTo(cx + u * 1.4, by - u * 1.5, cx + u * 0.5, top + u * 3.6);
  ctx.quadraticCurveTo(cx + u * 0.75, top + u * 3.0, cx + u * 0.95, top + u * 1.75);
  ctx.lineTo(cx + u * 0.25, top + u * 1.35);
  ctx.closePath();
  ctx.fillStyle = lin(ctx, cx, top, cx + u, by, [fill, accent]);
  ctx.fill();
  // arms
  ctx.strokeStyle = fill;
  ctx.lineCap = 'round';
  ctx.lineWidth = u * 0.32;
  ctx.beginPath();
  ctx.moveTo(cx - u * 0.9, top + u * 1.85);
  ctx.quadraticCurveTo(cx - u * 1.2, top + u * 3.0, cx - u * 0.6, top + u * 3.9);
  ctx.moveTo(cx + u * 0.9, top + u * 1.85);
  ctx.quadraticCurveTo(cx + u * 1.25, top + u * 3.0, cx + u * 0.9, top + u * 3.9);
  ctx.stroke();
}

export function drawSnowflake(ctx, cx, cy, r, color = '#FFFFFF', lw = r * 0.12) {
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6 - Math.PI / 2;
    const c = Math.cos(a), s = Math.sin(a);
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + c * r, cy + s * r);
    for (const k of [0.45, 0.7]) {
      const bx = cx + c * r * k, by = cy + s * r * k, l = r * (0.85 - k) * 0.9;
      for (const sg of [-1, 1]) {
        const b = a + sg * 0.75;
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(b) * l, by + Math.sin(b) * l);
      }
    }
  }
  ctx.stroke();
}

export function drawBalloon(ctx, cx, cy, s, color, stringLen = s * 1.2) {
  const rx = s * 0.4, ry = s * 0.5;
  ctx.strokeStyle = 'rgba(80,80,80,0.6)';
  ctx.lineWidth = s * 0.015;
  ctx.beginPath();
  ctx.moveTo(cx, cy + ry + s * 0.06);
  ctx.bezierCurveTo(cx - s * 0.15, cy + ry + stringLen * 0.4, cx + s * 0.15, cy + ry + stringLen * 0.7, cx, cy + ry + stringLen);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
  ctx.fillStyle = rad(ctx, cx - rx * 0.35, cy - ry * 0.4, rx * 0.05, ry * 1.2, ['#FFFFFF', color, color]);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx, cy + ry - s * 0.01);
  ctx.lineTo(cx - s * 0.06, cy + ry + s * 0.07);
  ctx.lineTo(cx + s * 0.06, cy + ry + s * 0.07);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

export function drawMoon(ctx, cx, cy, r, glow = true) {
  if (glow) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 2.2, 0, TAU);
    ctx.fillStyle = rad(ctx, cx, cy, r * 0.8, r * 2.2, ['rgba(255,236,170,0.45)', 'rgba(255,236,170,0)']);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fillStyle = rad(ctx, cx - r * 0.3, cy - r * 0.3, r * 0.1, r * 1.1, ['#FFFDE7', '#FFE082', '#FFCA28']);
  ctx.fill();
  ctx.fillStyle = 'rgba(214,160,40,0.25)';
  for (const [dx, dy, k] of [[-0.3, 0.1, 0.18], [0.25, -0.25, 0.12], [0.2, 0.35, 0.15], [-0.05, -0.45, 0.08]]) {
    ctx.beginPath();
    ctx.arc(cx + dx * r, cy + dy * r, k * r, 0, TAU);
    ctx.fill();
  }
}

export function drawConfetti(ctx, x0, y0, w, h, n, seed, colors, sz, t = 0) {
  const R = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = x0 + R() * w, y = y0 + R() * h;
    const c = colors[Math.floor(R() * colors.length)];
    const a = R() * TAU + t * (R() - 0.5) * 2;
    const kind = R();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = c;
    ctx.beginPath();
    if (kind < 0.45) rrect(ctx, -sz / 2, -sz / 5, sz, sz / 2.5, sz / 8);
    else if (kind < 0.75) ctx.arc(0, 0, sz * 0.3, 0, TAU);
    else starPath(ctx, 0, 0, sz * 0.45, sz * 0.2);
    ctx.fill();
    ctx.restore();
  }
}

// Butterfly centred at (x, y), wingspan ≈ 1.2·s. flap 0..1 folds the wings (1 = fully open).
export function drawButterfly(ctx, x, y, s, rot = 0, c0 = '#CE93D8', c1 = '#7B1FA2', flap = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  const k = 0.25 + 0.75 * flap;
  for (const sg of [-1, 1]) {
    ctx.save();
    ctx.scale(sg * k, 1);
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.05);
    ctx.bezierCurveTo(s * 0.15, -s * 0.55, s * 0.62, -s * 0.6, s * 0.55, -s * 0.18);
    ctx.bezierCurveTo(s * 0.52, 0, s * 0.2, s * 0.02, 0, 0);
    ctx.bezierCurveTo(s * 0.32, s * 0.05, s * 0.45, s * 0.38, s * 0.25, s * 0.42);
    ctx.bezierCurveTo(s * 0.1, s * 0.45, s * 0.03, s * 0.2, 0, s * 0.05);
    ctx.closePath();
    ctx.fillStyle = rad(ctx, s * 0.05, 0, s * 0.02, s * 0.62, ['#FFFFFF', c0, c1]);
    ctx.fill();
    ctx.strokeStyle = c1;
    ctx.lineWidth = s * 0.03;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (const [dx, dy, r] of [[0.42, -0.34, 0.06], [0.5, -0.22, 0.035], [0.27, 0.3, 0.04]]) {
      ctx.beginPath();
      ctx.arc(dx * s, dy * s, r * s, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.beginPath();
  ctx.ellipse(0, s * 0.04, s * 0.045, s * 0.24, 0, 0, TAU);
  ctx.fillStyle = '#4A2C2A';
  ctx.fill();
  ctx.strokeStyle = '#4A2C2A';
  ctx.lineWidth = s * 0.02;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const sg of [-1, 1]) {
    ctx.moveTo(0, -s * 0.18);
    ctx.quadraticCurveTo(sg * s * 0.05, -s * 0.36, sg * s * 0.15, -s * 0.42);
  }
  ctx.stroke();
  ctx.fillStyle = '#4A2C2A';
  for (const sg of [-1, 1]) { ctx.beginPath(); ctx.arc(sg * s * 0.15, -s * 0.42, s * 0.03, 0, TAU); ctx.fill(); }
  ctx.restore();
}

// Teardrop with its round end centred at (x, y), radius r, tip pointing up.
export function tearPath(ctx, x, y, r) {
  ctx.moveTo(x, y - r * 1.7);
  ctx.arc(x, y, r, -0.5, Math.PI + 0.5);
  ctx.closePath();
}

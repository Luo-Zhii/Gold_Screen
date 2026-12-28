// Stickers: face-tracked AR stickers, static stickers (code-drawn shapes + system emoji) and text stickers.
// All art is original Canvas 2D drawing; no image files.
import {
  TAU, clamp, makeCanvas, lru, rrect, fillStroke, lin, rad, text, FONT,
  heartPath, starPath, sparklePath, cloudPath, leafPath, drawLeaf, drawBlossom, drawBud,
  drawLotus, drawLotusLeaf, drawLantern, drawStarLantern, drawNonLa, drawSnowflake, drawBalloon,
} from './shapes.js';

// ====================================================================== AR
export const AR_STICKERS = [
  { id: 'glasses-round', name: { vi: 'Kính tròn', en: 'Round glasses' } },
  { id: 'glasses-cateye', name: { vi: 'Kính mắt mèo', en: 'Cat-eye glasses' } },
  { id: 'sunglasses', name: { vi: 'Kính râm', en: 'Sunglasses' } },
  { id: 'beret', name: { vi: 'Mũ nồi', en: 'Beret' } },
  { id: 'bunny-ears', name: { vi: 'Tai thỏ', en: 'Bunny ears' } },
  { id: 'cat-ears', name: { vi: 'Tai mèo, ria mèo', en: 'Cat ears & whiskers' } },
  { id: 'blush', name: { vi: 'Má hồng', en: 'Blush' } },
  { id: 'flower-crown', name: { vi: 'Vòng hoa', en: 'Flower crown' } },
  { id: 'hearts', name: { vi: 'Tim bay', en: 'Floating hearts' } },
  { id: 'mustache', name: { vi: 'Ria mép', en: 'Mustache' } },
  { id: 'princess-crown', name: { vi: 'Vương miện', en: 'Princess crown' } },
  { id: 'dog', name: { vi: 'Tai và mũi cún', en: 'Puppy ears & nose' } },
  { id: 'sparkles', name: { vi: 'Lấp lánh', en: 'Sparkles' } },
  { id: 'non-la', name: { vi: 'Nón lá', en: 'Conical hat' } },
  { id: 'party-hat', name: { vi: 'Mũ sinh nhật', en: 'Party hat' } },
  { id: 'santa-hat', name: { vi: 'Mũ Noel', en: 'Santa hat' } },
];

// Approximate landmark positions inside a face box (fractions of box w/h) for when only a box is known.
const BOX_APPROX = {
  33: [0.2, 0.4], 133: [0.4, 0.4], 362: [0.6, 0.4], 263: [0.8, 0.4], 1: [0.5, 0.62], 13: [0.5, 0.76],
  10: [0.5, 0.02], 152: [0.5, 1.0], 50: [0.27, 0.64], 280: [0.73, 0.64], 234: [0.02, 0.45], 454: [0.98, 0.45],
};

// Face coordinate frame: origin = midpoint of outer eye corners, x along the eye line (image left → right),
// unit = outer-eye-corner distance. Works for mirrored and un-mirrored images.
function faceFrame(face, w, h) {
  if (!face) return null;
  const L = face.landmarks;
  let P;
  if (L && L.length >= 468) {
    P = (i) => [L[i].x * w, L[i].y * h];
  } else if (face.box) {
    const b = face.box;
    P = (i) => [(b.x + BOX_APPROX[i][0] * b.w) * w, (b.y + BOX_APPROX[i][1] * b.h) * h];
  } else return null;
  let A = P(33), B = P(263), Ai = P(133), Bi = P(362);
  if (B[0] < A[0]) { [A, B] = [B, A]; [Ai, Bi] = [Bi, Ai]; }
  const o = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
  const u = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
  const roll = Math.atan2(B[1] - A[1], B[0] - A[0]);
  const c = Math.cos(-roll), s = Math.sin(-roll);
  const loc = (p) => [((p[0] - o[0]) * c - (p[1] - o[1]) * s) / u, ((p[0] - o[0]) * s + (p[1] - o[1]) * c) / u];
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const sort2 = (p, q) => (p[0] <= q[0] ? [p, q] : [q, p]);
  const nose = loc(P(1));
  const [sideL, sideR] = sort2(loc(P(234)), loc(P(454)));
  const [cheekL, cheekR] = sort2(loc(P(50)), loc(P(280)));
  const half = Math.max(0.2, (sideR[0] - sideL[0]) / 2);
  const yaw = clamp((nose[0] - (sideL[0] + sideR[0]) / 2) / half, -1, 1);
  return {
    o, u, roll, yaw,
    sx: 1 - 0.3 * Math.min(1, Math.abs(yaw) * 1.4),
    pt: {
      forehead: loc(P(10)), nose, lip: loc(P(13)), chin: loc(P(152)),
      eyeL: loc(mid(A, Ai)), eyeR: loc(mid(B, Bi)), cheekL, cheekR, sideL, sideR,
    },
  };
}

function gloss(c, x, y, rx, ry, a = -0.5, alpha = 0.55) {
  c.beginPath();
  c.ellipse(x, y, rx, ry, a, 0, TAU);
  c.fillStyle = `rgba(255,255,255,${alpha})`;
  c.fill();
}

// Each AR drawer works in face units (see faceFrame); p = landmark points, t = seconds.
const AR = {
  'glasses-round'(c, p) {
    for (const e of [p.eyeL, p.eyeR]) {
      c.beginPath();
      c.arc(e[0], e[1], 0.25, 0, TAU);
      c.fillStyle = 'rgba(200,230,255,0.12)';
      c.fill();
      fillStroke(c, null, '#3E2C23', 0.045);
      c.beginPath();
      c.arc(e[0], e[1], 0.19, -2.4, -1.6);
      c.strokeStyle = 'rgba(255,255,255,0.6)';
      c.lineWidth = 0.03;
      c.stroke();
    }
    c.beginPath();
    c.moveTo(p.eyeL[0] + 0.24, p.eyeL[1] - 0.04);
    c.quadraticCurveTo(0, -0.14, p.eyeR[0] - 0.24, p.eyeR[1] - 0.04);
    c.moveTo(p.eyeL[0] - 0.25, p.eyeL[1] - 0.03);
    c.lineTo(p.sideL[0] + 0.04, p.eyeL[1] - 0.06);
    c.moveTo(p.eyeR[0] + 0.25, p.eyeR[1] - 0.03);
    c.lineTo(p.sideR[0] - 0.04, p.eyeR[1] - 0.06);
    fillStroke(c, null, '#3E2C23', 0.04);
  },
  'glasses-cateye'(c, p) {
    const g = lin(c, -0.6, -0.3, 0.6, 0.2, ['#FF80AB', '#E91E63', '#AD1457']);
    for (const [e, sg] of [[p.eyeL, -1], [p.eyeR, 1]]) {
      c.beginPath();
      c.moveTo(e[0] - sg * 0.2, e[1] - 0.1);
      c.quadraticCurveTo(e[0], e[1] - 0.2, e[0] + sg * 0.34, e[1] - 0.24);
      c.quadraticCurveTo(e[0] + sg * 0.3, e[1] + 0.16, e[0], e[1] + 0.17);
      c.quadraticCurveTo(e[0] - sg * 0.24, e[1] + 0.15, e[0] - sg * 0.2, e[1] - 0.1);
      c.closePath();
      c.fillStyle = 'rgba(255,192,203,0.18)';
      c.fill();
      fillStroke(c, null, g, 0.055);
      gloss(c, e[0] - sg * 0.05, e[1] - 0.06, 0.07, 0.03, -0.4, 0.5);
    }
    c.beginPath();
    c.moveTo(p.eyeL[0] + 0.2, p.eyeL[1] - 0.08);
    c.quadraticCurveTo(0, -0.16, p.eyeR[0] - 0.2, p.eyeR[1] - 0.08);
    fillStroke(c, null, g, 0.04);
  },
  sunglasses(c, p) {
    const lens = lin(c, 0, -0.25, 0, 0.2, ['#0D0D0D', '#2B2B35', '#4A4A58']);
    for (const [e, sg] of [[p.eyeL, -1], [p.eyeR, 1]]) {
      c.beginPath();
      c.moveTo(e[0] - 0.27, e[1] - 0.15);
      c.lineTo(e[0] + 0.27, e[1] - 0.15);
      c.quadraticCurveTo(e[0] + 0.28 * (sg > 0 ? 1.05 : 0.9), e[1] + 0.2, e[0], e[1] + 0.19);
      c.quadraticCurveTo(e[0] - 0.28 * (sg > 0 ? 0.9 : 1.05), e[1] + 0.2, e[0] - 0.27, e[1] - 0.15);
      c.closePath();
      fillStroke(c, lens, '#111', 0.05);
      c.beginPath();
      c.moveTo(e[0] - 0.16, e[1] + 0.08);
      c.lineTo(e[0] + 0.02, e[1] - 0.12);
      c.lineTo(e[0] + 0.09, e[1] - 0.12);
      c.lineTo(e[0] - 0.09, e[1] + 0.08);
      c.closePath();
      c.fillStyle = 'rgba(255,255,255,0.22)';
      c.fill();
    }
    c.beginPath();
    c.moveTo(p.eyeL[0] - 0.3, p.eyeL[1] - 0.16);
    c.lineTo(p.eyeR[0] + 0.3, p.eyeR[1] - 0.16);
    fillStroke(c, null, '#111', 0.07);
  },
  beret(c, p) {
    const f = p.forehead;
    c.save();
    c.translate(f[0] + 0.12, f[1] - 0.2);
    c.rotate(-0.12);
    c.beginPath();
    c.ellipse(0, 0, 0.85, 0.34, 0, 0, TAU);
    fillStroke(c, rad(c, -0.25, -0.15, 0.05, 0.9, ['#EF5350', '#C62828', '#7F0000']), '#6D0A0A', 0.03);
    c.beginPath();
    c.ellipse(0, 0.18, 0.7, 0.13, 0, 0.1, Math.PI - 0.1);
    fillStroke(c, null, '#8E1414', 0.06);
    c.beginPath();
    rrect(c, -0.03, -0.44, 0.06, 0.13, 0.03);
    c.fillStyle = '#7F0000';
    c.fill();
    c.restore();
  },
  'bunny-ears'(c, p, t) {
    const f = p.forehead;
    for (const sg of [-1, 1]) {
      c.save();
      c.translate(f[0] + sg * 0.3, f[1] - 0.15);
      c.rotate(sg * (0.18 + Math.sin(t * 3 + sg) * 0.04));
      c.beginPath();
      c.ellipse(0, -0.6, 0.17, 0.62, 0, 0, TAU);
      fillStroke(c, lin(c, 0, -1.2, 0, 0, ['#FFFFFF', '#F2F2F2']), '#C9C9C9', 0.03);
      c.beginPath();
      c.ellipse(0, -0.58, 0.09, 0.48, 0, 0, TAU);
      c.fillStyle = lin(c, 0, -1.0, 0, -0.1, ['#FFC1D9', '#F48FB1']);
      c.fill();
      c.restore();
    }
  },
  'cat-ears'(c, p) {
    const f = p.forehead;
    for (const sg of [-1, 1]) {
      c.save();
      c.translate(f[0] + sg * 0.48, f[1] - 0.12);
      c.rotate(sg * 0.25);
      c.beginPath();
      c.moveTo(-0.24, 0.05);
      c.quadraticCurveTo(-0.12, -0.45, 0, -0.55);
      c.quadraticCurveTo(0.12, -0.45, 0.24, 0.05);
      c.closePath();
      fillStroke(c, '#424242', '#212121', 0.03);
      c.beginPath();
      c.moveTo(-0.13, 0.0);
      c.quadraticCurveTo(-0.06, -0.3, 0, -0.38);
      c.quadraticCurveTo(0.06, -0.3, 0.13, 0.0);
      c.closePath();
      c.fillStyle = '#F48FB1';
      c.fill();
      c.restore();
    }
    const n = p.nose;
    c.beginPath();
    c.moveTo(n[0] - 0.07, n[1] - 0.02);
    c.lineTo(n[0] + 0.07, n[1] - 0.02);
    c.lineTo(n[0], n[1] + 0.05);
    c.closePath();
    fillStroke(c, '#F06292', '#C2185B', 0.015);
    c.beginPath();
    for (const sg of [-1, 1]) {
      for (const k of [-1, 0, 1]) {
        c.moveTo(n[0] + sg * 0.16, n[1] + 0.1 + k * 0.05);
        c.quadraticCurveTo(n[0] + sg * 0.35, n[1] + 0.08 + k * 0.07, n[0] + sg * 0.58, n[1] + 0.06 + k * 0.12);
      }
    }
    fillStroke(c, null, 'rgba(40,40,40,0.85)', 0.018);
  },
  blush(c, p) {
    for (const ch of [p.cheekL, p.cheekR]) {
      c.beginPath();
      c.ellipse(ch[0], ch[1], 0.2, 0.12, 0, 0, TAU);
      c.fillStyle = rad(c, ch[0], ch[1], 0, 0.2, ['rgba(255,99,132,0.5)', 'rgba(255,99,132,0)']);
      c.fill();
      c.beginPath();
      for (let k = -1; k <= 1; k++) {
        c.moveTo(ch[0] + k * 0.07 - 0.02, ch[1] + 0.03);
        c.lineTo(ch[0] + k * 0.07 + 0.02, ch[1] - 0.03);
      }
      fillStroke(c, null, 'rgba(233,30,99,0.45)', 0.014);
    }
  },
  'flower-crown'(c, p) {
    const f = p.forehead;
    const cy = f[1] + 0.85, R = 1.0;
    const kinds = ['dao', 'white', 'mai', 'dao', 'white', 'dao', 'mai', 'white', 'dao'];
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + (i - 4) * 0.19;
      const x = f[0] + Math.cos(a) * R, y = cy + Math.sin(a) * R;
      drawLeaf(c, x, y, 0.22, 0.09, a + (i % 2 ? 1.2 : -1.2), '#66BB6A');
    }
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + (i - 4) * 0.19;
      drawBlossom(c, f[0] + Math.cos(a) * R, cy + Math.sin(a) * R, i % 2 ? 0.11 : 0.15, kinds[i], i);
    }
  },
  hearts(c, p, t) {
    const cols = ['#FF4F7B', '#FF8FB1', '#E91E63', '#FFB3C7'];
    for (let i = 0; i < 7; i++) {
      const ph = (t * 0.32 + i / 7) % 1;
      const side = i % 2 ? 1 : -1;
      const x = side * (0.8 + 0.15 * Math.sin(ph * 6 + i)) + (i % 3) * 0.05 * side;
      const y = p.chin[1] - ph * 2.6;
      const a = Math.sin(ph * Math.PI);
      c.globalAlpha = a;
      c.beginPath();
      heartPath(c, x, y, 0.16 + (i % 3) * 0.05);
      c.fillStyle = cols[i % 4];
      c.fill();
      c.globalAlpha = 1;
    }
  },
  mustache(c, p) {
    const x = p.nose[0], y = p.nose[1] * 0.35 + p.lip[1] * 0.65;
    c.save();
    c.translate(x, y);
    for (const sg of [-1, 1]) {
      c.save();
      c.scale(sg, 1);
      c.beginPath();
      c.moveTo(0, -0.02);
      c.bezierCurveTo(0.1, -0.12, 0.28, -0.08, 0.36, 0.0);
      c.bezierCurveTo(0.42, 0.05, 0.5, 0.0, 0.48, -0.09);
      c.bezierCurveTo(0.53, 0.06, 0.4, 0.14, 0.26, 0.1);
      c.bezierCurveTo(0.15, 0.07, 0.06, 0.08, 0, 0.06);
      c.closePath();
      fillStroke(c, lin(c, 0, -0.1, 0, 0.1, ['#5D4037', '#3E2723']), '#2B1B17', 0.015);
      c.restore();
    }
    c.restore();
  },
  'princess-crown'(c, p) {
    const f = p.forehead;
    c.save();
    c.translate(f[0], f[1] - 0.1);
    c.beginPath();
    c.moveTo(-0.55, 0);
    c.lineTo(-0.62, -0.42);
    c.lineTo(-0.32, -0.2);
    c.lineTo(-0.16, -0.5);
    c.lineTo(0, -0.24);
    c.lineTo(0.16, -0.5);
    c.lineTo(0.32, -0.2);
    c.lineTo(0.62, -0.42);
    c.lineTo(0.55, 0);
    c.closePath();
    fillStroke(c, lin(c, 0, -0.5, 0, 0, ['#FFF59D', '#FFCA28', '#FF8F00']), '#E65100', 0.025);
    c.beginPath();
    rrect(c, -0.57, -0.08, 1.14, 0.12, 0.04);
    fillStroke(c, lin(c, -0.6, 0, 0.6, 0, ['#FFB300', '#FFE082', '#FFB300']), '#E65100', 0.02);
    const gems = [[-0.62, -0.44, '#F48FB1'], [-0.16, -0.52, '#81D4FA'], [0.16, -0.52, '#81D4FA'], [0.62, -0.44, '#F48FB1']];
    for (const [x, y, col] of gems) { c.beginPath(); c.arc(x, y, 0.045, 0, TAU); fillStroke(c, '#FFFFFF', col, 0.02); }
    for (const [x, col] of [[-0.3, '#EC407A'], [0, '#42A5F5'], [0.3, '#EC407A']]) {
      c.beginPath();
      c.ellipse(x, -0.02, 0.06, 0.045, 0, 0, TAU);
      c.fillStyle = col;
      c.fill();
      gloss(c, x - 0.02, -0.035, 0.02, 0.01, 0, 0.8);
    }
    c.restore();
  },
  dog(c, p) {
    const f = p.forehead;
    for (const sg of [-1, 1]) {
      c.save();
      c.translate(f[0] + sg * 0.62, f[1] + 0.02);
      c.rotate(sg * -0.35);
      c.beginPath();
      c.ellipse(0, 0.25, 0.2, 0.42, 0, 0, TAU);
      fillStroke(c, lin(c, 0, -0.2, 0, 0.7, ['#A1887F', '#6D4C41']), '#4E342E', 0.03);
      c.beginPath();
      c.ellipse(0, 0.3, 0.1, 0.28, 0, 0, TAU);
      c.fillStyle = 'rgba(255,205,210,0.6)';
      c.fill();
      c.restore();
    }
    const n = p.nose;
    c.beginPath();
    c.moveTo(n[0], n[1] + 0.09);
    c.bezierCurveTo(n[0] - 0.2, n[1] + 0.05, n[0] - 0.17, n[1] - 0.1, n[0], n[1] - 0.08);
    c.bezierCurveTo(n[0] + 0.17, n[1] - 0.1, n[0] + 0.2, n[1] + 0.05, n[0], n[1] + 0.09);
    fillStroke(c, rad(c, n[0] - 0.04, n[1] - 0.04, 0, 0.2, ['#555', '#111']), null, 0);
    gloss(c, n[0] - 0.05, n[1] - 0.04, 0.04, 0.02, -0.3, 0.7);
  },
  sparkles(c, p, t) {
    for (let i = 0; i < 9; i++) {
      const a = i * 0.7 + 0.3;
      const x = Math.cos(a) * 1.05, y = 0.15 + Math.sin(a) * 1.35;
      const s = Math.max(0, Math.sin(t * 3.5 + i * 1.7));
      if (s < 0.05) continue;
      const r = 0.06 + 0.1 * s;
      c.beginPath();
      sparklePath(c, x, y, r * 1.8, 0.3);
      c.fillStyle = 'rgba(255,240,180,0.25)';
      c.fill();
      c.beginPath();
      sparklePath(c, x, y, r);
      c.fillStyle = i % 3 ? '#FFFFFF' : '#FFE082';
      c.fill();
    }
  },
  'non-la'(c, p) {
    const f = p.forehead;
    c.beginPath();
    c.moveTo(-0.72, f[1] + 0.05);
    c.quadraticCurveTo(p.sideL[0] - 0.05, 0.7, -0.1, p.chin[1] + 0.03);
    c.moveTo(0.72, f[1] + 0.05);
    c.quadraticCurveTo(p.sideR[0] + 0.05, 0.7, 0.1, p.chin[1] + 0.03);
    fillStroke(c, null, '#E53935', 0.03);
    drawNonLa(c, f[0], f[1] - 0.05, 2.6, false);
  },
  'party-hat'(c, p) {
    const f = p.forehead;
    c.save();
    c.translate(f[0] + 0.28, f[1] - 0.12);
    c.rotate(0.22);
    c.beginPath();
    c.moveTo(-0.32, 0);
    c.lineTo(0, -1.0);
    c.lineTo(0.32, 0);
    c.quadraticCurveTo(0, 0.08, -0.32, 0);
    c.closePath();
    c.save();
    fillStroke(c, lin(c, -0.3, 0, 0.3, 0, ['#7E57C2', '#B39DDB', '#7E57C2']), null, 0);
    c.clip();
    const cols = ['#FFEB3B', '#4FC3F7', '#FF80AB'];
    for (let i = 0; i < 6; i++) {
      c.beginPath();
      c.moveTo(-0.5, -0.12 - i * 0.18);
      c.lineTo(0.5, -0.02 - i * 0.18);
      c.lineTo(0.5, -0.08 - i * 0.18);
      c.lineTo(-0.5, -0.18 - i * 0.18);
      c.closePath();
      c.fillStyle = cols[i % 3];
      c.fill();
    }
    c.restore();
    for (let i = 0; i < 7; i++) {
      const a = (i * TAU) / 7;
      c.beginPath();
      c.ellipse(Math.cos(a) * 0.06, -1.0 + Math.sin(a) * 0.06, 0.07, 0.05, a, 0, TAU);
      c.fillStyle = ['#FF4081', '#FFEB3B', '#40C4FF'][i % 3];
      c.fill();
    }
    c.restore();
  },
  'santa-hat'(c, p) {
    const f = p.forehead;
    c.save();
    c.translate(f[0], f[1] - 0.1);
    c.beginPath();
    c.moveTo(-0.68, 0);
    c.bezierCurveTo(-0.6, -0.7, 0.1, -1.0, 0.55, -0.75);
    c.quadraticCurveTo(0.78, -0.6, 0.82, -0.25);
    c.quadraticCurveTo(0.6, -0.55, 0.38, -0.5);
    c.quadraticCurveTo(0.55, -0.2, 0.68, 0);
    c.closePath();
    fillStroke(c, lin(c, -0.6, -0.8, 0.6, 0, ['#EF5350', '#C62828', '#8E0000']), '#7F0000', 0.025);
    c.beginPath();
    rrect(c, -0.78, -0.12, 1.56, 0.26, 0.13);
    fillStroke(c, lin(c, 0, -0.12, 0, 0.14, ['#FFFFFF', '#E0E0E0']), '#CFCFCF', 0.02);
    c.beginPath();
    c.arc(0.82, -0.2, 0.14, 0, TAU);
    fillStroke(c, rad(c, 0.78, -0.24, 0, 0.16, ['#FFFFFF', '#E6E6E6']), '#CFCFCF', 0.02);
    c.restore();
  },
};

// face: { landmarks: [{x,y,z}]*478 | null, box: {x,y,w,h} } normalised to the frame area; opts: { w, h, t }.
export function drawArSticker(ctx, id, face, opts = {}) {
  const fn = AR[id];
  const F = faceFrame(face, opts.w || ctx.canvas.width, opts.h || ctx.canvas.height);
  if (!fn || !F) return;
  ctx.save();
  ctx.translate(F.o[0], F.o[1]);
  ctx.rotate(F.roll);
  ctx.scale(F.u, F.u);
  ctx.translate(F.yaw * 0.08, 0);
  ctx.scale(F.sx, 1);
  fn(ctx, F.pt, opts.t || 0);
  ctx.restore();
}

// ================================================================= STATIC
// Each drawer paints inside a box of width 1 centred at (0, 0); height = 1 / aspect.
const S = {
  heart(c) {
    c.beginPath();
    heartPath(c, 0, 0.04, 0.96);
    fillStroke(c, lin(c, 0, -0.45, 0, 0.45, ['#FF7A9A', '#E91E63', '#C2185B']), '#8E0E3C', 0.03);
    gloss(c, -0.2, -0.2, 0.12, 0.06, -0.6);
  },
  'hearts-trio'(c) {
    const h = [[-0.2, 0.12, 0.55, ['#FF8FB1', '#E91E63']], [0.25, -0.05, 0.42, ['#FFC1D9', '#F06292']], [0.1, -0.33, 0.26, ['#FFD6E4', '#FF80AB']]];
    for (const [x, y, w, g] of h) {
      c.beginPath();
      heartPath(c, x, y, w);
      fillStroke(c, lin(c, 0, y - w / 2, 0, y + w / 2, g), '#AD1457', 0.025);
      gloss(c, x - w * 0.2, y - w * 0.2, w * 0.12, w * 0.06, -0.6);
    }
  },
  star(c) {
    c.beginPath();
    starPath(c, 0, 0.03, 0.5, 0.23);
    fillStroke(c, lin(c, 0, -0.5, 0, 0.5, ['#FFF176', '#FFC107', '#FF8F00']), '#E65100', 0.035);
    gloss(c, -0.08, -0.12, 0.08, 0.04, -0.6);
  },
  sparkles(c) {
    for (const [x, y, r, col] of [[-0.12, 0.08, 0.36, '#FFE082'], [0.28, -0.25, 0.18, '#FFFFFF'], [0.3, 0.3, 0.12, '#FFF59D']]) {
      c.beginPath();
      sparklePath(c, x, y, r * 1.4, 0.3);
      c.fillStyle = 'rgba(255,213,79,0.25)';
      c.fill();
      c.beginPath();
      sparklePath(c, x, y, r);
      fillStroke(c, col, '#F9A825', 0.02);
    }
  },
  sun(c) {
    c.fillStyle = '#FFB300';
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12;
      c.beginPath();
      c.moveTo(Math.cos(a - 0.12) * 0.3, Math.sin(a - 0.12) * 0.3);
      c.lineTo(Math.cos(a) * 0.49, Math.sin(a) * 0.49);
      c.lineTo(Math.cos(a + 0.12) * 0.3, Math.sin(a + 0.12) * 0.3);
      c.fill();
    }
    c.beginPath();
    c.arc(0, 0, 0.3, 0, TAU);
    fillStroke(c, rad(c, -0.08, -0.1, 0.02, 0.32, ['#FFF59D', '#FFCA28', '#FFA000']), '#F57C00', 0.025);
    c.fillStyle = '#5D4037';
    for (const x of [-0.1, 0.1]) { c.beginPath(); c.arc(x, -0.04, 0.03, 0, TAU); c.fill(); }
    c.beginPath();
    c.arc(0, 0.04, 0.09, 0.3, Math.PI - 0.3);
    fillStroke(c, null, '#5D4037', 0.025);
    for (const x of [-0.18, 0.18]) { c.beginPath(); c.arc(x, 0.06, 0.05, 0, TAU); c.fillStyle = 'rgba(255,112,67,0.45)'; c.fill(); }
  },
  cloud(c) {
    c.beginPath();
    cloudPath(c, 0, 0.05, 0.95);
    fillStroke(c, lin(c, 0, -0.3, 0, 0.3, ['#FFFFFF', '#E3F2FD']), '#90CAF9', 0.03);
  },
  rainbow(c) {
    const cols = ['#EF5350', '#FFA726', '#FFEE58', '#66BB6A', '#42A5F5', '#AB47BC'];
    c.lineCap = 'butt';
    cols.forEach((col, i) => {
      c.beginPath();
      c.arc(0, 0.25, 0.42 - i * 0.05, Math.PI, TAU);
      c.strokeStyle = col;
      c.lineWidth = 0.052;
      c.stroke();
    });
    for (const x of [-0.37, 0.37]) {
      c.beginPath();
      cloudPath(c, x, 0.22, 0.3);
      fillStroke(c, '#FFFFFF', '#BBDEFB', 0.015);
    }
  },
  moon(c) {
    c.beginPath();
    c.arc(0, 0, 0.42, -Math.PI / 2, Math.PI / 2, true);
    c.bezierCurveTo(-0.3, 0.3, -0.3, -0.3, 0, -0.42);
    c.closePath();
    fillStroke(c, lin(c, -0.4, 0, 0, 0, ['#FFE082', '#FFF8E1']), '#FFB300', 0.03);
    c.beginPath();
    starPath(c, 0.22, -0.12, 0.11, 0.05);
    fillStroke(c, '#FFF59D', '#FFB300', 0.015);
    c.beginPath();
    sparklePath(c, 0.28, 0.25, 0.07);
    c.fillStyle = '#FFE082';
    c.fill();
  },
  snowflake(c) {
    drawSnowflake(c, 0, 0, 0.45, '#64B5F6', 0.07);
    drawSnowflake(c, 0, 0, 0.45, '#FFFFFF', 0.03);
  },
  'hoa-mai'(c) {
    drawLeaf(c, 0.05, 0.1, 0.45, 0.17, 0.7, '#7CB342');
    drawLeaf(c, -0.05, 0.05, 0.4, 0.16, 2.6, '#8BC34A');
    drawBlossom(c, 0, 0, 0.36, 'mai', 0.2);
    drawBud(c, 0.36, -0.3, 0.07, 'mai');
  },
  'hoa-dao'(c) {
    drawLeaf(c, 0, 0.05, 0.42, 0.15, 0.9, '#9CCC65');
    drawBlossom(c, -0.05, -0.02, 0.34, 'dao', 0.5);
    drawBlossom(c, 0.3, 0.28, 0.14, 'dao', 1.2);
    drawBud(c, -0.35, -0.32, 0.07, 'dao');
  },
  lotus(c) {
    drawLotusLeaf(c, 0, 0.3, 0.48, 0.13);
    drawLotus(c, 0, 0.27, 1.05);
  },
  lixi(c) {
    c.beginPath();
    rrect(c, -0.5, -0.7, 1, 1.4, 0.07);
    fillStroke(c, lin(c, 0, -0.7, 0, 0.7, ['#E53935', '#C62828', '#B71C1C']), '#7F0000', 0.025);
    c.beginPath();
    rrect(c, -0.42, -0.62, 0.84, 1.24, 0.05);
    fillStroke(c, null, '#FFD54F', 0.02);
    c.beginPath();
    c.moveTo(-0.5, -0.45);
    c.quadraticCurveTo(0, -0.05, 0.5, -0.45);
    fillStroke(c, null, '#FFC107', 0.025);
    drawBlossom(c, 0, 0.12, 0.2, { petal: '#FFE082', edge: '#FFB300', center: '#FF8F00', stamen: '#E65100' });
    text(c, 'Lộc', 0, 0.45, 0.2, FONT.serifUp, '#FFD54F');
  },
  lantern(c) { drawLantern(c, 0, -0.03, 0.8, '#E53935', '#FFC107', false); },
  'star-lantern'(c) {
    c.beginPath();
    c.moveTo(0.18, 0.1);
    c.lineTo(0.42, 0.55);
    fillStroke(c, null, '#8D6E63', 0.035);
    drawStarLantern(c, 0, -0.08, 0.88, '#FF5252', '#FFD54F', false);
  },
  mooncake(c) {
    c.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = (i * TAU) / 48;
      const r = 0.46 + 0.035 * Math.cos(a * 12);
      if (i) c.lineTo(Math.cos(a) * r, Math.sin(a) * r); else c.moveTo(r, 0);
    }
    c.closePath();
    fillStroke(c, rad(c, -0.12, -0.15, 0.05, 0.5, ['#F7C873', '#D99338', '#A0601E']), '#7A4515', 0.025);
    c.beginPath();
    c.arc(0, 0, 0.3, 0, TAU);
    fillStroke(c, null, 'rgba(122,69,21,0.6)', 0.025);
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      c.moveTo(0, 0);
      c.quadraticCurveTo(Math.cos(a + 0.4) * 0.2, Math.sin(a + 0.4) * 0.2, Math.cos(a) * 0.24, Math.sin(a) * 0.24);
    }
    fillStroke(c, null, 'rgba(122,69,21,0.55)', 0.02);
    gloss(c, -0.18, -0.2, 0.1, 0.04, -0.7, 0.35);
  },
  'xmas-tree'(c) {
    c.beginPath();
    rrect(c, -0.07, 0.45, 0.14, 0.15, 0.02);
    c.fillStyle = '#6D4C41';
    c.fill();
    const tiers = [[0.48, 0.45, 0.1], [0.38, 0.18, -0.15], [0.27, -0.08, -0.42]];
    for (const [hw, by, ty] of tiers) {
      c.beginPath();
      c.moveTo(-hw, by);
      c.quadraticCurveTo(0, by + 0.07, hw, by);
      c.lineTo(0.03, ty);
      c.quadraticCurveTo(0, ty - 0.03, -0.03, ty);
      c.closePath();
      fillStroke(c, lin(c, 0, ty, 0, by, ['#66BB6A', '#2E7D32']), '#1B5E20', 0.02);
    }
    c.beginPath();
    c.moveTo(-0.3, 0.1);
    c.quadraticCurveTo(0, 0.25, 0.32, 0.05);
    c.moveTo(-0.2, -0.15);
    c.quadraticCurveTo(0.05, -0.02, 0.22, -0.2);
    fillStroke(c, null, '#FFD54F', 0.02);
    for (const [x, y, col] of [[-0.25, 0.3, '#EF5350'], [0.18, 0.33, '#42A5F5'], [0.05, 0.08, '#FFEB3B'], [-0.12, -0.05, '#EC407A'], [0.12, -0.24, '#EF5350']]) {
      c.beginPath();
      c.arc(x, y, 0.04, 0, TAU);
      c.fillStyle = col;
      c.fill();
    }
    c.beginPath();
    starPath(c, 0, -0.48, 0.1, 0.045);
    fillStroke(c, '#FFD54F', '#FF8F00', 0.015);
  },
  gift(c) {
    c.beginPath();
    rrect(c, -0.38, -0.1, 0.76, 0.5, 0.04);
    fillStroke(c, lin(c, 0, -0.1, 0, 0.4, ['#F06292', '#D81B60']), '#880E4F', 0.025);
    c.beginPath();
    rrect(c, -0.44, -0.24, 0.88, 0.16, 0.04);
    fillStroke(c, lin(c, 0, -0.24, 0, -0.08, ['#F48FB1', '#EC407A']), '#880E4F', 0.025);
    c.fillStyle = '#FFD54F';
    c.fillRect(-0.06, -0.24, 0.12, 0.64);
    for (const sg of [-1, 1]) {
      c.beginPath();
      c.ellipse(sg * 0.14, -0.33, 0.15, 0.08, sg * -0.5, 0, TAU);
      fillStroke(c, '#FFD54F', '#F9A825', 0.02);
    }
    c.beginPath();
    c.arc(0, -0.27, 0.05, 0, TAU);
    c.fillStyle = '#FFB300';
    c.fill();
  },
  cake(c) {
    c.beginPath();
    rrect(c, -0.42, 0.02, 0.84, 0.36, 0.05);
    fillStroke(c, lin(c, 0, 0, 0, 0.4, ['#FFE0B2', '#FFCC80']), '#A1887F', 0.02);
    c.beginPath();
    rrect(c, -0.3, -0.22, 0.6, 0.26, 0.05);
    fillStroke(c, lin(c, 0, -0.22, 0, 0.04, ['#FFFFFF', '#FCE4EC']), '#A1887F', 0.02);
    c.beginPath();
    c.moveTo(-0.42, 0.06);
    for (let i = 0; i <= 8; i++) {
      const x = -0.42 + i * 0.105;
      c.quadraticCurveTo(x - 0.05, 0.16 + (i % 2) * 0.05, x, 0.06);
    }
    c.lineTo(0.42, 0.02);
    c.lineTo(-0.42, 0.02);
    c.closePath();
    c.fillStyle = '#F48FB1';
    c.fill();
    for (const x of [-0.15, 0, 0.15]) {
      c.fillStyle = '#81D4FA';
      c.fillRect(x - 0.02, -0.38, 0.04, 0.16);
      c.beginPath();
      c.ellipse(x, -0.43, 0.03, 0.05, 0, 0, TAU);
      c.fillStyle = rad(c, x, -0.42, 0, 0.05, ['#FFF59D', '#FF9800']);
      c.fill();
    }
    for (const [x, y] of [[-0.3, 0.25], [-0.1, 0.3], [0.12, 0.24], [0.3, 0.29]]) {
      c.beginPath();
      c.arc(x, y, 0.025, 0, TAU);
      c.fillStyle = '#E57373';
      c.fill();
    }
  },
  balloons(c) {
    drawBalloon(c, -0.24, -0.25, 0.42, '#FF5C8A', 0.55);
    drawBalloon(c, 0.24, -0.3, 0.42, '#4FC3F7', 0.6);
    drawBalloon(c, 0.0, -0.08, 0.46, '#FFD54F', 0.42);
  },
  speech(c) {
    c.beginPath();
    rrect(c, -0.48, -0.36, 0.96, 0.6, 0.2);
    c.moveTo(-0.15, 0.22);
    c.lineTo(-0.28, 0.4);
    c.lineTo(0.02, 0.23);
    fillStroke(c, '#FFFFFF', '#263238', 0.035);
    text(c, 'Wow!', 0, -0.06, 0.32, FONT.round, '#FF4081');
  },
  arrow(c) {
    c.beginPath();
    c.moveTo(-0.45, 0.2);
    c.bezierCurveTo(-0.25, -0.25, 0.1, 0.25, 0.38, -0.12);
    fillStroke(c, null, '#FF4081', 0.07);
    c.beginPath();
    c.moveTo(0.42, -0.2);
    c.lineTo(0.22, -0.18);
    c.moveTo(0.42, -0.2);
    c.lineTo(0.4, 0.0);
    fillStroke(c, null, '#FF4081', 0.07);
  },
  plane(c) {
    c.setLineDash([0.04, 0.05]);
    c.beginPath();
    c.moveTo(-0.48, 0.3);
    c.quadraticCurveTo(-0.2, 0.32, 0.05, 0.1);
    fillStroke(c, null, '#90A4AE', 0.025);
    c.setLineDash([]);
    c.save();
    c.translate(0.22, -0.05);
    c.rotate(-0.45);
    c.beginPath();
    rrect(c, -0.28, -0.05, 0.56, 0.1, 0.05);
    fillStroke(c, '#FFFFFF', '#1E88E5', 0.025);
    c.beginPath();
    c.moveTo(-0.02, -0.04);
    c.lineTo(-0.12, -0.26);
    c.lineTo(0.03, -0.26);
    c.lineTo(0.1, -0.04);
    c.moveTo(-0.02, 0.04);
    c.lineTo(-0.12, 0.26);
    c.lineTo(0.03, 0.26);
    c.lineTo(0.1, 0.04);
    c.moveTo(-0.26, -0.03);
    c.lineTo(-0.3, -0.12);
    c.lineTo(-0.22, -0.12);
    c.lineTo(-0.18, -0.03);
    fillStroke(c, '#42A5F5', '#1E88E5', 0.02);
    c.restore();
  },
  palm(c) {
    c.beginPath();
    c.moveTo(-0.05, 0.6);
    c.quadraticCurveTo(-0.08, 0.15, 0.06, -0.12);
    fillStroke(c, null, '#8D6E63', 0.08);
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const y = 0.5 - i * 0.13;
      c.moveTo(-0.1, y);
      c.lineTo(0.0, y - 0.02);
    }
    fillStroke(c, null, '#5D4037', 0.015);
    const fr = [-2.9, -2.3, -1.7, -1.1, -0.4, 0.15];
    for (const a of fr) {
      c.beginPath();
      leafPath(c, 0.06, -0.12, 0.45, 0.16, a);
      fillStroke(c, lin(c, 0, -0.5, 0, 0, ['#81C784', '#388E3C']), '#2E7D32', 0.015);
    }
    for (const [x, y] of [[0.02, -0.07], [0.11, -0.06]]) {
      c.beginPath();
      c.arc(x, y, 0.05, 0, TAU);
      c.fillStyle = '#6D4C41';
      c.fill();
    }
  },
  wave(c) {
    c.beginPath();
    c.moveTo(-0.5, 0.35);
    c.bezierCurveTo(-0.4, -0.1, -0.1, -0.38, 0.22, -0.3);
    c.bezierCurveTo(0.45, -0.24, 0.48, 0.0, 0.3, 0.02);
    c.bezierCurveTo(0.18, 0.03, 0.12, -0.1, 0.2, -0.12);
    c.bezierCurveTo(0.0, -0.1, -0.05, 0.15, 0.1, 0.35);
    c.closePath();
    fillStroke(c, lin(c, 0, -0.35, 0, 0.35, ['#4FC3F7', '#0288D1', '#01579B']), '#01579B', 0.025);
    c.beginPath();
    c.moveTo(-0.35, 0.15);
    c.bezierCurveTo(-0.25, -0.12, 0.0, -0.28, 0.25, -0.25);
    fillStroke(c, null, 'rgba(255,255,255,0.8)', 0.035);
    c.beginPath();
    c.moveTo(-0.5, 0.35);
    c.lineTo(0.5, 0.35);
    fillStroke(c, null, '#81D4FA', 0.05);
  },
  camera(c) {
    c.beginPath();
    rrect(c, -0.46, -0.24, 0.92, 0.56, 0.1);
    fillStroke(c, lin(c, 0, -0.24, 0, 0.32, ['#FF8A80', '#F06292']), '#AD1457', 0.025);
    c.beginPath();
    rrect(c, -0.18, -0.36, 0.3, 0.14, 0.04);
    fillStroke(c, '#F48FB1', '#AD1457', 0.025);
    c.beginPath();
    c.arc(0, 0.05, 0.2, 0, TAU);
    fillStroke(c, '#FFFFFF', '#AD1457', 0.025);
    c.beginPath();
    c.arc(0, 0.05, 0.13, 0, TAU);
    c.fillStyle = rad(c, -0.04, 0.0, 0.01, 0.14, ['#90A4AE', '#263238']);
    c.fill();
    gloss(c, -0.05, 0.0, 0.04, 0.025, -0.6, 0.8);
    c.beginPath();
    c.arc(0.33, -0.13, 0.04, 0, TAU);
    c.fillStyle = '#FFF59D';
    c.fill();
  },
  coffee(c) {
    for (const x of [-0.12, 0.05]) {
      c.beginPath();
      c.moveTo(x, -0.2);
      c.bezierCurveTo(x - 0.08, -0.3, x + 0.08, -0.38, x, -0.48);
      fillStroke(c, null, 'rgba(160,160,160,0.7)', 0.025);
    }
    c.beginPath();
    c.ellipse(0, 0.36, 0.46, 0.08, 0, 0, TAU);
    fillStroke(c, '#FFFFFF', '#B0BEC5', 0.02);
    c.beginPath();
    c.arc(0.3, 0.08, 0.1, -1.2, 1.2);
    fillStroke(c, null, '#FFFFFF', 0.06);
    c.beginPath();
    c.moveTo(-0.34, -0.12);
    c.lineTo(0.3, -0.12);
    c.quadraticCurveTo(0.28, 0.34, 0, 0.34);
    c.quadraticCurveTo(-0.32, 0.34, -0.34, -0.12);
    fillStroke(c, lin(c, -0.3, 0, 0.3, 0, ['#ECEFF1', '#FFFFFF', '#CFD8DC']), '#90A4AE', 0.02);
    c.beginPath();
    c.ellipse(-0.02, -0.12, 0.32, 0.06, 0, 0, TAU);
    c.fillStyle = '#A1714F';
    c.fill();
    c.beginPath();
    heartPath(c, -0.02, -0.12, 0.13);
    c.fillStyle = '#F5E6D3';
    c.fill();
  },
  'bubble-tea'(c) {
    c.beginPath();
    c.moveTo(0.05, -0.55);
    c.lineTo(0.22, -0.72);
    fillStroke(c, null, '#FF4081', 0.07);
    c.beginPath();
    c.moveTo(-0.32, -0.3);
    c.lineTo(-0.24, 0.62);
    c.quadraticCurveTo(0, 0.68, 0.24, 0.62);
    c.lineTo(0.32, -0.3);
    c.closePath();
    fillStroke(c, lin(c, 0, -0.3, 0, 0.65, ['#F1DFC6', '#D7B48F']), '#A1887F', 0.025);
    c.fillStyle = '#3E2723';
    for (let i = 0; i < 11; i++) {
      c.beginPath();
      c.arc(-0.18 + (i % 5) * 0.09 + (i > 4 ? 0.04 : 0), 0.55 - Math.floor(i / 5) * 0.08, 0.04, 0, TAU);
      c.fill();
    }
    c.beginPath();
    c.ellipse(0, -0.3, 0.36, 0.07, 0, 0, TAU);
    fillStroke(c, '#FFFFFF', '#B0BEC5', 0.02);
    c.beginPath();
    c.ellipse(0, -0.32, 0.3, 0.24, 0, Math.PI, TAU);
    fillStroke(c, 'rgba(255,255,255,0.7)', '#B0BEC5', 0.02);
    gloss(c, -0.2, 0.1, 0.03, 0.15, 0.05, 0.45);
  },
  'non-la'(c) { drawNonLa(c, 0, 0.12, 0.96); },
  'badge-ootd'(c) {
    c.beginPath();
    rrect(c, -0.48, -0.19, 0.96, 0.38, 0.19);
    fillStroke(c, lin(c, -0.5, 0, 0.5, 0, ['#FF6FA8', '#B05CFF']), '#FFFFFF', 0.025);
    text(c, 'OOTD', 0, 0.01, 0.25, FONT.bold, '#FFFFFF');
    c.beginPath();
    sparklePath(c, 0.42, -0.2, 0.06);
    c.fillStyle = '#FFE082';
    c.fill();
  },
  'badge-hello'(c) {
    c.beginPath();
    rrect(c, -0.48, -0.2, 0.96, 0.4, 0.12);
    fillStroke(c, lin(c, 0, -0.2, 0, 0.2, ['#FFF176', '#FFD54F']), '#5D4037', 0.025);
    text(c, 'Hello!', 0, 0.01, 0.22, FONT.round, '#5D4037');
  },
  'badge-love'(c) {
    c.beginPath();
    rrect(c, -0.48, -0.2, 0.96, 0.4, 0.2);
    fillStroke(c, lin(c, 0, -0.2, 0, 0.2, ['#FF5C8A', '#D81B60']), '#FFFFFF', 0.025);
    c.beginPath();
    heartPath(c, -0.3, 0.0, 0.2);
    c.fillStyle = '#FFFFFF';
    c.fill();
    text(c, 'Love', 0.08, 0.01, 0.25, FONT.serif, '#FFFFFF');
  },
  crown(c) {
    c.beginPath();
    c.moveTo(-0.45, 0.25);
    c.lineTo(-0.48, -0.25);
    c.lineTo(-0.22, 0.0);
    c.lineTo(0, -0.35);
    c.lineTo(0.22, 0.0);
    c.lineTo(0.48, -0.25);
    c.lineTo(0.45, 0.25);
    c.closePath();
    fillStroke(c, lin(c, 0, -0.35, 0, 0.25, ['#FFF59D', '#FFCA28', '#FF8F00']), '#E65100', 0.03);
    for (const [x, y, col] of [[-0.48, -0.27, '#F48FB1'], [0, -0.37, '#81D4FA'], [0.48, -0.27, '#F48FB1'], [0, 0.12, '#EC407A']]) {
      c.beginPath();
      c.arc(x, y, 0.05, 0, TAU);
      fillStroke(c, col, '#FFFFFF', 0.015);
    }
  },
  bow(c) {
    for (const sg of [-1, 1]) {
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(sg * 0.25, -0.35, sg * 0.55, -0.2, sg * 0.45, 0.02);
      c.bezierCurveTo(sg * 0.4, 0.2, sg * 0.2, 0.15, 0, 0);
      fillStroke(c, lin(c, 0, -0.3, 0, 0.2, ['#FF8FB1', '#E91E63']), '#AD1457', 0.025);
      c.beginPath();
      c.moveTo(sg * 0.03, 0.05);
      c.lineTo(sg * 0.22, 0.4);
      c.lineTo(sg * 0.12, 0.36);
      c.lineTo(sg * 0.06, 0.42);
      c.closePath();
      fillStroke(c, '#E91E63', '#AD1457', 0.02);
    }
    c.beginPath();
    rrect(c, -0.07, -0.08, 0.14, 0.16, 0.05);
    fillStroke(c, '#F06292', '#AD1457', 0.02);
  },
  pin(c) {
    c.beginPath();
    c.moveTo(0, 0.48);
    c.bezierCurveTo(-0.15, 0.25, -0.35, 0.05, -0.35, -0.15);
    c.arc(0, -0.15, 0.35, Math.PI, 0);
    c.bezierCurveTo(0.35, 0.05, 0.15, 0.25, 0, 0.48);
    fillStroke(c, lin(c, 0, -0.5, 0, 0.5, ['#FF6E6E', '#E53935']), '#B71C1C', 0.03);
    c.beginPath();
    c.arc(0, -0.15, 0.13, 0, TAU);
    c.fillStyle = '#FFFFFF';
    c.fill();
    gloss(c, -0.2, -0.3, 0.06, 0.03, -0.8, 0.5);
  },
};

const ASPECT = { rainbow: 1.6, lixi: 1 / 1.4, lantern: 0.7, 'star-lantern': 0.82, 'xmas-tree': 0.82, balloons: 0.72,
  speech: 1.2, arrow: 1.6, plane: 1.4, palm: 0.8, wave: 1.3, camera: 1.3, 'bubble-tea': 0.66, 'non-la': 1.6,
  'badge-ootd': 2.2, 'badge-hello': 2.1, 'badge-love': 2.1, crown: 1.3, bow: 1.25, pin: 0.95, cake: 1.05, coffee: 1.0 };

const NAMES = {
  heart: ['Trái tim', 'Heart'], 'hearts-trio': ['Ba trái tim', 'Hearts'], star: ['Ngôi sao', 'Star'],
  sparkles: ['Lấp lánh', 'Sparkles'], sun: ['Mặt trời', 'Sun'], cloud: ['Mây', 'Cloud'], rainbow: ['Cầu vồng', 'Rainbow'],
  moon: ['Trăng khuyết', 'Crescent moon'], snowflake: ['Bông tuyết', 'Snowflake'], 'hoa-mai': ['Hoa mai', 'Apricot blossom'],
  'hoa-dao': ['Hoa đào', 'Peach blossom'], lotus: ['Hoa sen', 'Lotus'], lixi: ['Bao lì xì', 'Lucky envelope'],
  lantern: ['Đèn lồng', 'Lantern'], 'star-lantern': ['Đèn ông sao', 'Star lantern'], mooncake: ['Bánh trung thu', 'Mooncake'],
  'xmas-tree': ['Cây thông Noel', 'Christmas tree'], gift: ['Hộp quà', 'Gift'], cake: ['Bánh kem', 'Cake'],
  balloons: ['Bóng bay', 'Balloons'], speech: ['Bong bóng thoại', 'Speech bubble'], arrow: ['Mũi tên', 'Arrow'],
  plane: ['Máy bay', 'Plane'], palm: ['Cây dừa', 'Palm tree'], wave: ['Sóng biển', 'Wave'], camera: ['Máy ảnh', 'Camera'],
  coffee: ['Cà phê', 'Coffee'], 'bubble-tea': ['Trà sữa', 'Bubble tea'], 'non-la': ['Nón lá', 'Conical hat'],
  'badge-ootd': ['Nhãn OOTD', 'OOTD badge'], 'badge-hello': ['Nhãn Hello', 'Hello badge'], 'badge-love': ['Nhãn Love', 'Love badge'],
  crown: ['Vương miện', 'Crown'], bow: ['Nơ', 'Bow'], pin: ['Ghim địa điểm', 'Location pin'],
};

const EMOJI = [
  ['emoji-heart-eyes', '😍', 'Mắt tim', 'Heart eyes'], ['emoji-hearts', '🥰', 'Yêu thương', 'Smiling hearts'],
  ['emoji-cool', '😎', 'Ngầu', 'Cool'], ['emoji-sparkles', '✨', 'Lấp lánh', 'Sparkles'], ['emoji-fire', '🔥', 'Cháy', 'Fire'],
  ['emoji-blossom', '🌸', 'Hoa anh đào', 'Blossom'], ['emoji-noodles', '🍜', 'Phở', 'Noodles'], ['emoji-coffee', '☕', 'Cà phê nóng', 'Hot coffee'],
  ['emoji-party', '🎉', 'Tiệc', 'Party'], ['emoji-100', '💯', 'Điểm 100', 'Hundred'], ['emoji-camera', '📸', 'Chụp ảnh', 'Camera flash'],
];
const EMOJI_CHAR = Object.fromEntries(EMOJI.map((e) => [e[0], e[1]]));

export const STATIC_STICKERS = [
  ...Object.keys(S).map((id) => ({ id, name: { vi: NAMES[id][0], en: NAMES[id][1] }, kind: 'shape', aspect: ASPECT[id] || 1 })),
  ...EMOJI.map(([id, , vi, en]) => ({ id, name: { vi, en }, kind: 'emoji', aspect: 1 })),
];
const BY_ID = Object.fromEntries(STATIC_STICKERS.map((s) => [s.id, s]));

function paintStatic(c, id, size) {
  c.save();
  c.scale(size, size);
  if (EMOJI_CHAR[id]) text(c, EMOJI_CHAR[id], 0, 0.04, 0.9, FONT.emoji, '#000');
  else S[id](c);
  c.restore();
}

// Bitmap cache: each sticker is rendered once per size bucket (with one soft shadow pass), then blitted per frame.
const cache = lru(48);
function cached(key, w, h, pad, paint, shadow) {
  let bmp = cache.get(key);
  if (bmp === undefined) {
    const W = w + pad * 2, H = h + pad * 2;
    const a = makeCanvas(W, H);
    if (!a) return null;
    const ac = a.getContext('2d');
    ac.translate(W / 2, H / 2);
    paint(ac);
    bmp = a;
    if (shadow) {
      const b = makeCanvas(W, H);
      const bc = b.getContext('2d');
      bc.shadowColor = 'rgba(0,0,0,0.28)';
      bc.shadowBlur = pad * 0.6;
      bc.shadowOffsetY = pad * 0.25;
      bc.drawImage(a, 0, 0);
      bmp = b;
    }
    cache.set(key, bmp);
  }
  return bmp;
}

const bucket = (px) => Math.max(16, Math.ceil(px / 16) * 16);

// size = width in px. opts: { shadow = true, alpha = 1 }.
export function drawStaticSticker(ctx, id, cx, cy, size, rotationRad = 0, opts = {}) {
  const item = BY_ID[id];
  if (!item) return;
  const shadow = opts.shadow !== false;
  const b = bucket(size);
  const w = b, h = b / item.aspect, pad = Math.ceil(b * 0.08);
  const bmp = cached(`s|${id}|${b}|${shadow ? 1 : 0}`, w, h, pad, (c) => paintStatic(c, id, b), shadow);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotationRad);
  if (opts.alpha != null) ctx.globalAlpha *= opts.alpha;
  if (bmp) {
    const k = size / b;
    ctx.drawImage(bmp, (-bmp.width / 2) * k, (-bmp.height / 2) * k, bmp.width * k, bmp.height * k);
  } else {
    paintStatic(ctx, id, size);
  }
  ctx.restore();
}

// =================================================================== TEXT
const TEXT_FONT = { bold: FONT.bold, script: FONT.script, mono: FONT.mono, round: FONT.round };

function luma(css) {
  const m = /^#?([0-9a-f]{6})$/i.exec(css || '');
  if (!m) return css && /^(white|#fff\b)/i.test(css) ? 1 : 0.5;
  const n = parseInt(m[1], 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
}

let measureCtx = null;
function mctx(ctx) {
  if (ctx) return ctx;
  if (!measureCtx) { const c = makeCanvas(8, 8); measureCtx = c ? c.getContext('2d') : null; }
  return measureCtx;
}

function textBox(ctx, str, size, style) {
  const lines = String(str).split('\n');
  const c = mctx(ctx);
  let w = 0;
  if (c) {
    c.save();
    c.font = (TEXT_FONT[style] || FONT.bold).replace('{S}', `${size}px`);
    for (const l of lines) w = Math.max(w, c.measureText(l).width);
    c.restore();
  } else {
    w = Math.max(...lines.map((l) => l.length)) * size * 0.6;
  }
  const lh = size * 1.18;
  return { lines, lh, w: w + size * 0.3, h: lines.length * lh + size * 0.2 };
}

function paintText(c, box, size, style, color) {
  const font = TEXT_FONT[style] || FONT.bold;
  const light = luma(color) > 0.6;
  const outline = light ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.95)';
  box.lines.forEach((l, i) => {
    const y = (i - (box.lines.length - 1) / 2) * box.lh;
    if (style === 'script') {
      text(c, l, size * 0.04, y + size * 0.05, size, font, 'rgba(0,0,0,0.35)');
      text(c, l, 0, y, size, font, color, outline, 0.06);
    } else {
      text(c, l, 0, y, size, font, color, outline, 0.16);
    }
  });
}

export function drawTextSticker(ctx, str, cx, cy, size, rotationRad = 0, style = 'bold', color = '#FFFFFF') {
  if (!str) return;
  const b = bucket(size);
  const box = textBox(ctx, str, b, style);
  const pad = Math.ceil(b * 0.2);
  const bmp = cached(`t|${style}|${color}|${b}|${str}`, box.w, box.h, pad, (c) => paintText(c, box, b, style, color), false);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotationRad);
  if (bmp) {
    const k = size / b;
    ctx.drawImage(bmp, (-bmp.width / 2) * k, (-bmp.height / 2) * k, bmp.width * k, bmp.height * k);
  } else {
    paintText(ctx, textBox(ctx, str, size, style), size, style, color);
  }
  ctx.restore();
}

// Size of a sticker in px, unrotated. item = { type: 'static' | 'text', id | text, size, style }.
export function measureSticker(item, ctx) {
  if (item.type === 'text') {
    const b = textBox(ctx, item.text || '', item.size, item.style || 'bold');
    return { w: b.w, h: b.h };
  }
  const s = BY_ID[item.id];
  return { w: item.size, h: item.size / (s ? s.aspect : 1) };
}

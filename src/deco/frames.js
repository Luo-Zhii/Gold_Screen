// Photo/video frames. Original code-drawn art; adapts to any output aspect.
import {
  TAU, rng, makeCanvas, lru, rrect, lin, rad, text, fitPx, FONT,
  heartPath, starPath, sparklePath, cloudPath, drawLeaf, drawBlossom, drawBlossomBranch,
  drawLotus, drawLotusLeaf, drawLantern, drawStarLantern, drawNonLa, drawAoDai, drawSnowflake,
  drawBalloon, drawMoon, drawConfetti,
} from './shapes.js';

export const FRAME_GROUPS = ['minimal', 'tet', 'midautumn', 'christmas', 'birthday', 'love', 'travel', 'vietnam', 'cute'];

const DEF_PAL = {
  minimal: { main: '#FFFFFF', accent: '#E0E0E0', light: '#FFFFFF', dark: '#222222' },
  tet: { main: '#C62828', accent: '#FFC107', light: '#FFF3E0', dark: '#7F0000' },
  midautumn: { main: '#1A237E', accent: '#FFC107', light: '#FFF8E1', dark: '#0D1440' },
  christmas: { main: '#C62828', accent: '#2E7D32', light: '#FFFFFF', dark: '#1B3A1B' },
  birthday: { main: '#FF6FA8', accent: '#4FC3F7', light: '#FFF0F6', dark: '#6A1B4D' },
  love: { main: '#F06292', accent: '#FF8A80', light: '#FFE4EC', dark: '#880E4F' },
  travel: { main: '#0288D1', accent: '#FFB300', light: '#FBF6EC', dark: '#263238' },
  vietnam: { main: '#2E7D32', accent: '#F48FB1', light: '#FFFFFF', dark: '#1B3A1B' },
  cute: { main: '#FFB3C7', accent: '#B3E5FC', light: '#FFF5F8', dark: '#6D4C6F' },
};

// ------------------------------------------------------------------ helpers
// Fill everything outside the content rect (optionally rounded).
function border(ctx, o, fill, r = 0) {
  const c = o.c;
  ctx.beginPath();
  ctx.rect(0, 0, o.w, o.h);
  rrect(ctx, c.x, c.y, c.w, c.h, r);
  ctx.fillStyle = fill;
  ctx.fill('evenodd');
}

// Soft shadow cast by the photo onto the border only.
function contentShadow(ctx, o, r = 0, alpha = 0.25) {
  const c = o.c;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, o.w, o.h);
  rrect(ctx, c.x, c.y, c.w, c.h, r);
  ctx.clip('evenodd');
  ctx.shadowColor = `rgba(0,0,0,${alpha})`;
  ctx.shadowBlur = o.m * 0.025;
  ctx.shadowOffsetY = o.m * 0.008;
  ctx.beginPath();
  rrect(ctx, c.x, c.y, c.w, c.h, r);
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.restore();
}

function clipBorder(ctx, o, r = 0) {
  const c = o.c;
  ctx.beginPath();
  ctx.rect(0, 0, o.w, o.h);
  rrect(ctx, c.x, c.y, c.w, c.h, r);
  ctx.clip('evenodd');
}

// Rounded plaque with centred text; returns nothing. Shrinks text to maxW.
function plaque(ctx, o, x, y, str, px, font, fill, ink, edge, maxW = o.w * 0.86) {
  px = fitPx(ctx, str, maxW - px * 1.4, px, font);
  ctx.save();
  ctx.font = font.replace('{S}', `${px}px`);
  const tw = ctx.measureText(str).width;
  ctx.restore();
  const bw = tw + px * 1.4, bh = px * 1.6;
  ctx.beginPath();
  rrect(ctx, x - bw / 2, y - bh / 2, bw, bh, bh * 0.3);
  ctx.fillStyle = fill;
  ctx.fill();
  if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = px * 0.08; ctx.stroke(); }
  text(ctx, str, x, y + px * 0.04, px, font, ink);
}

// Text that stays readable over a photo (outline + fill).
function title(ctx, o, str, x, y, px, font, fill = '#FFFFFF', outline = 'rgba(0,0,0,0.45)', align = 'center', maxW = o.w * 0.86) {
  if (!str) return;
  px = fitPx(ctx, str, maxW, px, font);
  text(ctx, str, x, y, px, font, fill, outline, 0.12, align);
}

const vfont = (o, vi, en) => (o.vi ? vi : en);

function sag(x0, x1, y, depth, u) {
  return [x0 + (x1 - x0) * u, y + depth * 4 * u * (1 - u)];
}

// ------------------------------------------------------------------ frames
const FR = {
  // ============================== minimal
  'thin-white': {
    group: 'minimal', vi: 'Viền trắng mảnh', en: 'Thin white border',
    inset: (m) => [0.035 * m, 0.035 * m, 0.035 * m, 0.035 * m],
    draw(ctx, o) {
      border(ctx, o, '#FFFFFF');
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = Math.max(1, o.m * 0.002);
      ctx.strokeRect(o.c.x, o.c.y, o.c.w, o.c.h);
    },
  },
  polaroid: {
    group: 'minimal', vi: 'Polaroid', en: 'Polaroid', needsText: true,
    inset: (m) => [0.055 * m, 0.055 * m, 0.055 * m, 0.2 * m],
    draw(ctx, o) {
      border(ctx, o, lin(ctx, 0, 0, o.w, o.h, ['#FFFEFB', '#F4EFE4']));
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = Math.max(1, o.m * 0.002);
      ctx.strokeRect(o.c.x, o.c.y, o.c.w, o.c.h);
      const by = o.c.y + o.c.h, mid = by + (o.h - by) / 2;
      const t1 = o.T.title || o.T.date || '';
      const t2 = o.T.title ? o.T.date : '';
      title(ctx, o, t1, o.w / 2, t2 ? mid - o.m * 0.02 : mid, o.m * 0.07, o.vi ? FONT.serif : FONT.script, '#33302B', null);
      if (t2) text(ctx, t2, o.c.x + o.c.w, mid + o.m * 0.05, o.m * 0.032, FONT.mono, '#8A8174', null, 0, 'right');
    },
  },
  'film-strip': {
    group: 'minimal', vi: 'Cuộn phim', en: 'Film strip',
    inset: (m, w, h) => (h >= w ? [0.11 * w, 0.025 * h, 0.11 * w, 0.025 * h] : [0.025 * w, 0.11 * h, 0.025 * w, 0.11 * h]),
    draw(ctx, o) {
      border(ctx, o, '#151515');
      const vert = o.h >= o.w;
      const b = vert ? o.c.x : o.c.y;
      const L = vert ? o.h : o.w;
      const hw = b * 0.34, hl = b * 0.24, gap = hl * 2.1;
      const n = Math.floor(L / gap);
      const off = (L - n * gap) / 2 + gap / 2;
      ctx.fillStyle = '#EFE8D8';
      for (const k of [0.36, 1 - 0.36]) {
        for (let i = 0; i < n; i++) {
          const along = off + i * gap;
          const across = k < 0.5 ? b * 0.5 : (vert ? o.w : o.h) - b * 0.5;
          ctx.beginPath();
          if (vert) rrect(ctx, across - hw / 2, along - hl / 2, hw, hl, hl * 0.25);
          else rrect(ctx, along - hl / 2, across - hw / 2, hl, hw, hl * 0.25);
          ctx.fill();
        }
      }
      ctx.save();
      if (vert) { ctx.translate(b * 0.14, o.h * 0.75); ctx.rotate(-Math.PI / 2); }
      else ctx.translate(o.w * 0.06, o.h - b * 0.12);
      text(ctx, 'KHUNG VÀNG 400  ▸ 12A', 0, 0, b * 0.11, FONT.mono, '#FF9F1C', null, 0, 'left');
      ctx.restore();
    },
  },
  'rounded-card': {
    group: 'minimal', vi: 'Thẻ bo góc', en: 'Rounded card',
    inset: (m) => [0.07 * m, 0.07 * m, 0.07 * m, 0.07 * m],
    draw(ctx, o) {
      const r = o.m * 0.045;
      border(ctx, o, lin(ctx, 0, 0, o.w, o.h, [o.P.light, o.P.light, o.P.main]), r);
      contentShadow(ctx, o, r, 0.22);
    },
  },
  'gradient-glow': {
    group: 'minimal', vi: 'Viền chuyển màu', en: 'Gradient border',
    inset: (m) => [0.045 * m, 0.045 * m, 0.045 * m, 0.045 * m],
    draw(ctx, o) {
      const r = o.m * 0.02;
      const P = o.P.main === '#FFFFFF' ? DEF_PAL.birthday : o.P;
      border(ctx, o, lin(ctx, 0, 0, o.w, o.h, [P.main, P.accent]), r);
      ctx.beginPath();
      rrect(ctx, o.c.x, o.c.y, o.c.w, o.c.h, r);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = o.m * 0.005;
      ctx.stroke();
    },
  },

  // ============================== Tết
  'tet-mai': {
    group: 'tet', vi: 'Tết hoa mai', en: 'Tết apricot blossoms',
    draw(ctx, o) {
      const m = o.m;
      drawBlossomBranch(ctx, -m * 0.03, -m * 0.02, m * 0.58, 0.62, 'mai', 7);
      drawBlossomBranch(ctx, o.w + m * 0.03, m * 0.05, m * 0.42, Math.PI - 0.55, 'mai', 11);
      const R = rng(5);
      for (let i = 0; i < 5; i++) drawBlossom(ctx, o.w * (0.15 + R() * 0.7), o.h * (0.55 + R() * 0.25), m * (0.012 + R() * 0.01), 'mai', R() * TAU);
      plaque(ctx, o, o.w / 2, o.h - m * 0.09, o.T.title || vfont(o, 'Chúc Mừng Năm Mới', 'Happy Lunar New Year'),
        m * 0.055, FONT.serifUp, lin(ctx, 0, o.h - m * 0.14, 0, o.h - m * 0.04, ['#D32F2F', '#9A0007']), '#FFD54F', '#FFC107');
    },
  },
  'tet-dao': {
    group: 'tet', vi: 'Tết hoa đào', en: 'Tết peach blossoms', anim: true,
    draw(ctx, o) {
      const m = o.m;
      drawBlossomBranch(ctx, o.w + m * 0.04, m * 0.04, m * 0.75, Math.PI - 0.32, 'dao', 3);
      drawBlossomBranch(ctx, -m * 0.03, o.h * 0.45, m * 0.3, -0.5, 'dao', 9);
      const R = rng(21);
      for (let i = 0; i < 12; i++) {
        const sp = 0.03 + R() * 0.04;
        const x = (R() * o.w + Math.sin(o.t * 0.8 + i) * m * 0.03) % o.w;
        const y = ((R() + o.t * sp) % 1) * o.h;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(R() * TAU + o.t * (0.5 + R()));
        ctx.beginPath();
        ctx.ellipse(0, 0, m * 0.011, m * 0.007, 0, 0, TAU);
        ctx.fillStyle = 'rgba(248,140,180,0.9)';
        ctx.fill();
        ctx.restore();
      }
      plaque(ctx, o, o.w / 2, o.h - m * 0.09, o.T.title || vfont(o, 'Xuân Vạn Sự Như Ý', 'Happy Lunar New Year'),
        m * 0.052, FONT.serifUp, 'rgba(194,24,91,0.92)', '#FFF0F5', '#FFC1D9');
    },
  },
  'tet-cau-doi': {
    group: 'tet', vi: 'Câu đối Tết', en: 'Tết couplet',
    inset: (m) => [0.15 * m, 0.13 * m, 0.15 * m, 0.035 * m],
    draw(ctx, o) {
      const m = o.m, c = o.c;
      border(ctx, o, lin(ctx, 0, 0, 0, o.h, ['#B71C1C', '#8E0000']));
      ctx.strokeStyle = '#FFC107';
      ctx.lineWidth = m * 0.004;
      ctx.strokeRect(c.x - m * 0.006, c.y - m * 0.006, c.w + m * 0.012, c.h + m * 0.012);
      const bw = c.x * 0.78, bx = [(c.x - bw) / 2, c.x + c.w + (o.w - c.x - c.w - bw) / 2];
      const by = c.y, bh = c.h;
      const words = o.vi ? [['An', 'Khang', 'Thịnh', 'Vượng'], ['Vạn', 'Sự', 'Như', 'Ý']] : [['Peace', 'and', 'Health'], ['Joy', 'and', 'Luck']];
      bx.forEach((x, k) => {
        ctx.beginPath();
        rrect(ctx, x, by, bw, bh, bw * 0.08);
        ctx.fillStyle = lin(ctx, x, 0, x + bw, 0, ['#C62828', '#E53935', '#C62828']);
        ctx.fill();
        ctx.strokeStyle = '#FFD54F';
        ctx.lineWidth = m * 0.005;
        ctx.stroke();
        const ws = words[k];
        let px = Math.min(bw * 0.42, (bh * 0.8) / (ws.length * 1.3));
        for (const wd of ws) px = Math.min(px, fitPx(ctx, wd, bw * 0.8, px, FONT.serifUp));
        ws.forEach((wd, i) => text(ctx, wd, x + bw / 2, by + bh / 2 + (i - (ws.length - 1) / 2) * px * 1.3, px, FONT.serifUp, '#FFD54F'));
        drawBlossom(ctx, x + bw / 2, by, bw * 0.2, 'mai', k);
      });
      const top = o.T.title || vfont(o, 'Chúc Mừng Năm Mới', 'Happy Lunar New Year');
      title(ctx, o, top, o.w / 2, c.y / 2, m * 0.06, FONT.serifUp, '#FFD54F', null, 'center', c.w * 0.9);
    },
  },

  // ============================== Trung thu
  'trungthu-moon': {
    group: 'midautumn', vi: 'Trăng rằm', en: 'Full moon', anim: true,
    draw(ctx, o) {
      const m = o.m;
      ctx.fillStyle = lin(ctx, 0, 0, 0, o.h * 0.4, ['rgba(10,18,60,0.6)', 'rgba(10,18,60,0)']);
      ctx.fillRect(0, 0, o.w, o.h * 0.4);
      drawMoon(ctx, o.w - m * 0.2, m * 0.19, m * 0.11);
      ctx.beginPath();
      cloudPath(ctx, o.w - m * 0.3, m * 0.27, m * 0.22);
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fill();
      const sw = Math.sin(o.t * 1.2) * 0.06;
      for (const [x, len, star] of [[m * 0.12, m * 0.16, false], [m * 0.3, m * 0.08, true]]) {
        ctx.save();
        ctx.translate(x, 0);
        ctx.rotate(star ? -sw : sw);
        ctx.strokeStyle = 'rgba(255,224,130,0.9)';
        ctx.lineWidth = m * 0.003;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, len);
        ctx.stroke();
        if (star) drawStarLantern(ctx, 0, len + m * 0.07, m * 0.15);
        else drawLantern(ctx, 0, len + m * 0.13, m * 0.13);
        ctx.restore();
      }
      title(ctx, o, o.T.title || vfont(o, 'Trung Thu', 'Mid-Autumn'), m * 0.05, o.h - m * 0.08, m * 0.075, FONT.serif, '#FFE082', 'rgba(60,20,0,0.6)', 'left');
    },
  },
  'trungthu-lanterns': {
    group: 'midautumn', vi: 'Dây đèn lồng', en: 'Lantern string', anim: true,
    draw(ctx, o) {
      const m = o.m;
      const y0 = m * 0.03, dep = m * 0.07;
      ctx.strokeStyle = '#5D4037';
      ctx.lineWidth = m * 0.004;
      ctx.beginPath();
      for (let i = 0; i <= 20; i++) {
        const [x, y] = sag(0, o.w, y0, dep, i / 20);
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.stroke();
      const n = Math.max(3, Math.min(7, Math.round(o.w / (m * 0.22))));
      const cols = ['#E53935', '#FB8C00', '#EC407A', '#FDD835'];
      for (let i = 0; i < n; i++) {
        const [x, y] = sag(0, o.w, y0, dep, (i + 0.5) / n);
        const len = m * (0.04 + ((i * 37) % 5) * 0.012);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.sin(o.t * 1.3 + i) * 0.07);
        ctx.strokeStyle = '#5D4037';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, len);
        ctx.stroke();
        if (i % 2) drawStarLantern(ctx, 0, len + m * 0.055, m * 0.11, cols[i % 4]);
        else drawLantern(ctx, 0, len + m * 0.095, m * 0.1, cols[i % 4]);
        ctx.restore();
      }
      if (o.T.title) title(ctx, o, o.T.title, o.w / 2, o.h - m * 0.07, m * 0.065, FONT.serif, '#FFE082', 'rgba(60,20,0,0.6)');
    },
  },

  // ============================== Giáng sinh
  'xmas-lights': {
    group: 'christmas', vi: 'Dây đèn Noel', en: 'Christmas lights', anim: true,
    draw(ctx, o) {
      const m = o.m, y0 = m * 0.02, dep = m * 0.06;
      for (let i = 0; i <= 60; i++) {
        const [x, y] = sag(0, o.w, y0, dep, i / 60);
        for (let k = 0; k < 3; k++) drawLeaf(ctx, x, y, m * 0.045, m * 0.014, 0.5 + k * 1.1 + i, k % 2 ? '#1B5E20' : '#2E7D32', 'rgba(255,255,255,0.15)');
      }
      const n = Math.max(6, Math.round(o.w / (m * 0.08)));
      const cols = ['#FF5252', '#FFD740', '#69F0AE', '#40C4FF', '#E040FB'];
      for (let i = 0; i < n; i++) {
        const [x, y] = sag(0, o.w, y0, dep, (i + 0.5) / n);
        const on = 0.55 + 0.45 * Math.sin(o.t * 3 + i * 2.1);
        const col = cols[i % cols.length];
        ctx.beginPath();
        ctx.arc(x, y + m * 0.03, m * 0.04, 0, TAU);
        ctx.fillStyle = rad(ctx, x, y + m * 0.03, 0, m * 0.04, [col, 'rgba(255,255,255,0)']);
        ctx.globalAlpha = on * 0.6;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.ellipse(x, y + m * 0.028, m * 0.011, m * 0.017, 0, 0, TAU);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.fillStyle = '#455A64';
        ctx.fillRect(x - m * 0.006, y + m * 0.006, m * 0.012, m * 0.008);
      }
      for (const [x, y, a] of [[m * 0.06, o.h - m * 0.06, -0.4], [m * 0.1, o.h - m * 0.04, 0.6]]) drawLeaf(ctx, x - m * 0.05, y, m * 0.1, m * 0.04, a, '#2E7D32');
      for (const [dx, dy] of [[0.075, -0.06], [0.09, -0.045], [0.065, -0.04]]) {
        ctx.beginPath();
        ctx.arc(dx * m, o.h + dy * m, m * 0.012, 0, TAU);
        ctx.fillStyle = '#D32F2F';
        ctx.fill();
      }
      if (o.T.title) title(ctx, o, o.T.title, o.w / 2, o.h - m * 0.07, m * 0.065, FONT.serif);
    },
  },
  'xmas-snow': {
    group: 'christmas', vi: 'Tuyết rơi', en: 'Snowfall', anim: true,
    draw(ctx, o) {
      const m = o.m;
      const R = rng(42);
      for (let i = 0; i < 22; i++) {
        const sp = 0.02 + R() * 0.03, r = m * (0.008 + R() * 0.018);
        const x = (R() * o.w + Math.sin(o.t + i) * m * 0.02 + o.w) % o.w;
        const y = ((R() + o.t * sp) % 1) * o.h * 0.9;
        if (r > m * 0.018) drawSnowflake(ctx, x, y, r, 'rgba(255,255,255,0.9)');
        else { ctx.beginPath(); ctx.arc(x, y, r * 0.5, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill(); }
      }
      const top = o.h - m * 0.1;
      ctx.beginPath();
      ctx.moveTo(0, o.h);
      ctx.lineTo(0, top);
      for (let i = 1; i <= 6; i++) {
        const x = (o.w * i) / 6;
        ctx.quadraticCurveTo(x - o.w / 12, top + (i % 2 ? -m * 0.035 : m * 0.02), x, top + (i % 3) * m * 0.01);
      }
      ctx.lineTo(o.w, o.h);
      ctx.closePath();
      ctx.fillStyle = lin(ctx, 0, top - m * 0.04, 0, o.h, ['#FFFFFF', '#E3F2FD']);
      ctx.fill();
      const tx = m * 0.1, ty = o.h - m * 0.06;
      for (const [hw, by, tp] of [[0.08, 0, -0.08], [0.065, -0.055, -0.13], [0.048, -0.1, -0.17]]) {
        ctx.beginPath();
        ctx.moveTo(tx - hw * m, ty + by * m);
        ctx.lineTo(tx, ty + tp * m);
        ctx.lineTo(tx + hw * m, ty + by * m);
        ctx.closePath();
        ctx.fillStyle = '#2E7D32';
        ctx.fill();
      }
      ctx.beginPath();
      starPath(ctx, tx, ty - m * 0.18, m * 0.02, m * 0.009);
      ctx.fillStyle = '#FFD54F';
      ctx.fill();
      title(ctx, o, o.T.title || vfont(o, 'Giáng Sinh An Lành', 'Merry Christmas'), o.w / 2, o.h - m * 0.045, m * 0.055, FONT.serif, '#C62828', 'rgba(255,255,255,0.9)', 'center', o.w * 0.6);
    },
  },

  // ============================== Sinh nhật
  'birthday-balloons': {
    group: 'birthday', vi: 'Bóng bay sinh nhật', en: 'Birthday balloons',
    draw(ctx, o) {
      const m = o.m;
      const cols = ['#FF5C8A', '#4FC3F7', '#FFD54F', '#B388FF', '#69F0AE'];
      const sets = [[0.1, 0.17, 0], [0.22, 0.11, 1], [0.07, 0.33, 2], [-0.1, 0.15, 3], [-0.22, 0.09, 4], [-0.07, 0.3, 0]];
      for (const [fx, fy, ci] of sets) {
        const x = fx > 0 ? fx * m : o.w + fx * m;
        drawBalloon(ctx, x, fy * m, m * 0.13, cols[ci], m * 0.12);
      }
      drawConfetti(ctx, m * 0.3, 0, o.w - m * 0.6, m * 0.18, 18, 3, cols, m * 0.025);
      title(ctx, o, o.T.title || vfont(o, 'Chúc Mừng Sinh Nhật', 'Happy Birthday'), o.w / 2, o.h - m * 0.08, m * 0.075, FONT.round, '#FFFFFF', '#FF4F8B');
    },
  },
  'birthday-confetti': {
    group: 'birthday', vi: 'Cờ và kim tuyến', en: 'Bunting & confetti', anim: true,
    draw(ctx, o) {
      const m = o.m;
      const cols = ['#FF5C8A', '#4FC3F7', '#FFD54F', '#B388FF', '#69F0AE'];
      const y0 = m * 0.02, dep = m * 0.06;
      const n = Math.max(6, Math.round(o.w / (m * 0.075)));
      ctx.strokeStyle = 'rgba(80,80,80,0.7)';
      ctx.lineWidth = m * 0.003;
      ctx.beginPath();
      for (let i = 0; i <= 20; i++) {
        const [x, y] = sag(0, o.w, y0, dep, i / 20);
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.stroke();
      for (let i = 0; i < n; i++) {
        const [xa, ya] = sag(0, o.w, y0, dep, i / n);
        const [xb, yb] = sag(0, o.w, y0, dep, (i + 0.9) / n);
        ctx.beginPath();
        ctx.moveTo(xa, ya);
        ctx.lineTo(xb, yb);
        ctx.lineTo((xa + xb) / 2, (ya + yb) / 2 + m * 0.07);
        ctx.closePath();
        ctx.fillStyle = cols[i % cols.length];
        ctx.fill();
      }
      drawConfetti(ctx, 0, m * 0.1, o.w, m * 0.12, 16, 8, cols, m * 0.022, o.t);
      drawConfetti(ctx, 0, o.h - m * 0.14, o.w, m * 0.12, 16, 9, cols, m * 0.022, o.t);
      if (o.T.title) title(ctx, o, o.T.title, o.w / 2, o.h - m * 0.08, m * 0.07, FONT.round, '#FFFFFF', '#FF4F8B');
    },
  },

  // ============================== Tình yêu
  'love-hearts': {
    group: 'love', vi: 'Viền trái tim', en: 'Heart border', anim: true,
    draw(ctx, o) {
      const m = o.m;
      const R = rng(77);
      const cols = [o.P.main, o.P.accent, '#FFC1D9', '#FF4F7B'];
      const per = Math.round((2 * (o.w + o.h)) / (m * 0.09));
      for (let i = 0; i < per; i++) {
        const u = (i + R() * 0.5) / per * 2 * (o.w + o.h);
        let x, y;
        const e = m * (0.03 + R() * 0.05);
        if (u < o.w) { x = u; y = e; } else if (u < o.w + o.h) { x = o.w - e; y = u - o.w; } else if (u < 2 * o.w + o.h) { x = 2 * o.w + o.h - u; y = o.h - e; } else { x = e; y = 2 * (o.w + o.h) - u; }
        const s = m * (0.03 + R() * 0.05);
        ctx.save();
        ctx.translate(x, y + Math.sin(o.t * 1.5 + i) * m * 0.006);
        ctx.rotate((R() - 0.5) * 0.8);
        ctx.globalAlpha = 0.75 + R() * 0.25;
        ctx.beginPath();
        heartPath(ctx, 0, 0, s);
        ctx.fillStyle = cols[i % cols.length];
        ctx.fill();
        ctx.restore();
      }
      if (o.T.title) title(ctx, o, o.T.title, o.w / 2, o.h - m * 0.1, m * 0.07, o.vi ? FONT.serif : FONT.script, '#FFFFFF', o.P.dark);
    },
  },
  'love-letter': {
    group: 'love', vi: 'Thiệp yêu thương', en: 'Love card', needsText: true,
    inset: (m) => [0.06 * m, 0.06 * m, 0.06 * m, 0.17 * m],
    draw(ctx, o) {
      const m = o.m, r = m * 0.03;
      border(ctx, o, o.P.light, r);
      ctx.save();
      clipBorder(ctx, o, r);
      const R = rng(13);
      ctx.fillStyle = o.P.main;
      ctx.globalAlpha = 0.22;
      for (let i = 0; i < 70; i++) {
        ctx.beginPath();
        heartPath(ctx, R() * o.w, R() * o.h, m * (0.015 + R() * 0.02));
        ctx.fill();
      }
      ctx.restore();
      contentShadow(ctx, o, r, 0.18);
      const by = o.c.y + o.c.h, mid = by + (o.h - by) / 2;
      const t1 = o.T.title || vfont(o, 'Yêu thương', 'Love you');
      title(ctx, o, t1, o.w / 2, mid - (o.T.date ? m * 0.015 : 0), m * 0.07, o.vi ? FONT.serif : FONT.script, o.P.dark, null);
      if (o.T.date) text(ctx, o.T.date, o.w / 2, mid + m * 0.05, m * 0.03, FONT.mono, o.P.dark);
      ctx.beginPath();
      heartPath(ctx, o.c.x + o.c.w - m * 0.03, by + m * 0.04, m * 0.045);
      ctx.fillStyle = o.P.main;
      ctx.fill();
    },
  },

  // ============================== Du lịch
  'travel-postcard': {
    group: 'travel', vi: 'Bưu thiếp', en: 'Postcard', needsText: true,
    inset: (m) => [0.045 * m, 0.045 * m, 0.045 * m, 0.16 * m],
    draw(ctx, o) {
      const m = o.m, P = o.P;
      border(ctx, o, lin(ctx, 0, 0, 0, o.h, ['#FFFDF7', '#F5EEDF']));
      const s = m * 0.16, sx = o.c.x + o.c.w - s - m * 0.025, sy = o.c.y + m * 0.025;
      ctx.save();
      ctx.beginPath();
      ctx.rect(sx, sy, s, s * 1.15);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.setLineDash([0, s * 0.075]);
      ctx.lineCap = 'round';
      ctx.lineWidth = s * 0.06;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
      ctx.setLineDash([]);
      const ix = sx + s * 0.1, iy = sy + s * 0.1, iw = s * 0.8, ih = s * 0.75;
      ctx.beginPath();
      ctx.rect(ix, iy, iw, ih);
      ctx.fillStyle = lin(ctx, 0, iy, 0, iy + ih, [P.accent, '#FFE0B2']);
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.beginPath();
      ctx.arc(ix + iw * 0.7, iy + ih * 0.35, iw * 0.13, 0, TAU);
      ctx.fillStyle = '#FFF8E1';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(ix, iy + ih);
      ctx.lineTo(ix + iw * 0.3, iy + ih * 0.45);
      ctx.lineTo(ix + iw * 0.55, iy + ih * 0.75);
      ctx.lineTo(ix + iw * 0.75, iy + ih * 0.55);
      ctx.lineTo(ix + iw, iy + ih * 0.8);
      ctx.lineTo(ix + iw, iy + ih);
      ctx.closePath();
      ctx.fillStyle = P.main;
      ctx.fill();
      ctx.restore();
      text(ctx, 'VIỆT NAM', sx + s / 2, sy + s * 1.0, s * 0.11, FONT.bold, P.dark);
      ctx.restore();
      const pcx = sx - s * 0.05, pcy = sy + s * 0.75, pr = s * 0.42;
      ctx.strokeStyle = 'rgba(40,40,60,0.55)';
      ctx.lineWidth = m * 0.004;
      ctx.beginPath();
      ctx.arc(pcx, pcy, pr, 0, TAU);
      ctx.arc(pcx, pcy, pr * 0.78, 0, TAU, true);
      ctx.stroke();
      if (o.T.date) text(ctx, o.T.date, pcx, pcy, pr * 0.28, FONT.mono, 'rgba(40,40,60,0.7)');
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const y = pcy - pr * 0.3 + k * pr * 0.3;
        ctx.moveTo(pcx + pr * 1.05, y);
        for (let i = 1; i <= 4; i++) ctx.quadraticCurveTo(pcx + pr * (1.05 + i * 0.3 - 0.15), y + (i % 2 ? -1 : 1) * pr * 0.1, pcx + pr * (1.05 + i * 0.3), y);
      }
      ctx.stroke();
      const by = o.c.y + o.c.h, mid = by + (o.h - by) / 2;
      const place = (o.T.title || vfont(o, 'Việt Nam', 'Vietnam')).toUpperCase();
      title(ctx, o, place, o.c.x, mid, m * 0.065, FONT.serifUp, P.dark, null, 'left', o.c.w * 0.65);
      if (o.T.date) text(ctx, o.T.date, o.c.x + o.c.w, mid, m * 0.032, FONT.mono, '#7A7265', null, 0, 'right');
    },
  },
  'travel-ticket': {
    group: 'travel', vi: 'Vé du lịch', en: 'Boarding pass', needsText: true,
    inset: (m) => [0.04 * m, 0.04 * m, 0.04 * m, 0.25 * m],
    draw(ctx, o) {
      const m = o.m, P = o.P;
      border(ctx, o, lin(ctx, 0, 0, o.w, 0, [P.main, P.dark]));
      const by = o.c.y + o.c.h + m * 0.025, sh = o.h - by - m * 0.03, sx = o.c.x, sw = o.c.w;
      ctx.beginPath();
      rrect(ctx, sx, by, sw, sh, m * 0.025);
      ctx.fillStyle = P.light;
      ctx.fill();
      ctx.setLineDash([m * 0.012, m * 0.01]);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = m * 0.003;
      ctx.beginPath();
      ctx.moveTo(sx + sw * 0.72, by + m * 0.015);
      ctx.lineTo(sx + sw * 0.72, by + sh - m * 0.015);
      ctx.stroke();
      ctx.setLineDash([]);
      const px = sx + m * 0.035;
      text(ctx, vfont(o, 'VÉ DU LỊCH', 'BOARDING PASS'), px, by + sh * 0.2, m * 0.028, FONT.bold, P.main, null, 0, 'left');
      title(ctx, o, (o.T.title || vfont(o, 'Việt Nam', 'Vietnam')).toUpperCase(), px, by + sh * 0.5, m * 0.07, FONT.bold, P.dark, null, 'left', sw * 0.62);
      text(ctx, o.T.date || '✈', px, by + sh * 0.8, m * 0.032, FONT.mono, '#555', null, 0, 'left');
      const R = rng(hashLen(o.T.title));
      const bx0 = sx + sw * 0.76, bx1 = sx + sw - m * 0.03;
      let x = bx0;
      ctx.fillStyle = '#222';
      while (x < bx1) {
        const bw = m * (0.002 + R() * 0.006);
        ctx.fillRect(x, by + sh * 0.18, bw, sh * 0.64);
        x += bw + m * (0.002 + R() * 0.004);
      }
    },
  },
  'travel-pin': {
    group: 'travel', vi: 'Ghim địa điểm', en: 'Location tag', needsText: true,
    draw(ctx, o) {
      const m = o.m;
      ctx.fillStyle = lin(ctx, 0, o.h * 0.6, 0, o.h, ['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)']);
      ctx.fillRect(0, o.h * 0.6, o.w, o.h * 0.4);
      const x = m * 0.07, y = o.h - m * 0.1, s = m * 0.06;
      ctx.beginPath();
      ctx.moveTo(x, y + s * 0.6);
      ctx.bezierCurveTo(x - s * 0.2, y + s * 0.3, x - s * 0.45, y + s * 0.05, x - s * 0.45, y - s * 0.2);
      ctx.arc(x, y - s * 0.2, s * 0.45, Math.PI, 0);
      ctx.bezierCurveTo(x + s * 0.45, y + s * 0.05, x + s * 0.2, y + s * 0.3, x, y + s * 0.6);
      ctx.fillStyle = '#FF5252';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y - s * 0.2, s * 0.17, 0, TAU);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      const tx = x + s * 0.7;
      title(ctx, o, o.T.title || vfont(o, 'Việt Nam', 'Vietnam'), tx, y - (o.T.date ? m * 0.012 : -m * 0.01), m * 0.065, FONT.bold, '#FFFFFF', 'rgba(0,0,0,0.25)', 'left', o.w - tx - m * 0.05);
      if (o.T.date) text(ctx, o.T.date, tx, y + m * 0.045, m * 0.03, FONT.mono, 'rgba(255,255,255,0.85)', null, 0, 'left');
      ctx.setLineDash([m * 0.012, m * 0.01]);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = m * 0.004;
      ctx.beginPath();
      ctx.moveTo(o.w - m * 0.34, m * 0.16);
      ctx.quadraticCurveTo(o.w - m * 0.22, m * 0.02, o.w - m * 0.1, m * 0.08);
      ctx.stroke();
      ctx.setLineDash([]);
      text(ctx, '✈', o.w - m * 0.08, m * 0.085, m * 0.05, FONT.bold, '#FFFFFF', 'rgba(0,0,0,0.3)', 0.1);
    },
  },

  // ============================== Việt Nam
  'vn-lotus': {
    group: 'vietnam', vi: 'Sen hồng', en: 'Lotus pond',
    draw(ctx, o) {
      const m = o.m, H = o.h;
      drawLotusLeaf(ctx, m * 0.12, H - m * 0.02, m * 0.2, m * 0.06);
      drawLotusLeaf(ctx, o.w - m * 0.1, H - m * 0.03, m * 0.16, m * 0.05);
      ctx.strokeStyle = '#558B2F';
      ctx.lineWidth = m * 0.008;
      ctx.beginPath();
      ctx.moveTo(m * 0.1, H);
      ctx.quadraticCurveTo(m * 0.08, H - m * 0.12, m * 0.11, H - m * 0.2);
      ctx.moveTo(m * 0.25, H);
      ctx.quadraticCurveTo(m * 0.27, H - m * 0.08, m * 0.24, H - m * 0.12);
      ctx.moveTo(o.w - m * 0.12, H);
      ctx.quadraticCurveTo(o.w - m * 0.13, H - m * 0.1, o.w - m * 0.12, H - m * 0.15);
      ctx.stroke();
      drawLotus(ctx, m * 0.11, H - m * 0.2, m * 0.3);
      drawLotus(ctx, o.w - m * 0.12, H - m * 0.15, m * 0.22, 0.85);
      ctx.beginPath();
      ctx.ellipse(m * 0.24, H - m * 0.15, m * 0.025, m * 0.045, 0.1, 0, TAU);
      ctx.fillStyle = lin(ctx, 0, H - m * 0.2, 0, H - m * 0.1, ['#F06292', '#F8BBD0']);
      ctx.fill();
      if (o.T.title) title(ctx, o, o.T.title, o.w / 2, H - m * 0.08, m * 0.065, FONT.serif);
    },
  },
  'vn-bamboo': {
    group: 'vietnam', vi: 'Lá tre', en: 'Bamboo leaves',
    draw(ctx, o) {
      const m = o.m;
      const sx = m * 0.04, sw = m * 0.03;
      ctx.fillStyle = lin(ctx, sx - sw / 2, 0, sx + sw / 2, 0, ['#7CB342', '#AED581', '#558B2F']);
      ctx.fillRect(sx - sw / 2, 0, sw, o.h);
      ctx.fillStyle = '#33691E';
      for (let y = m * 0.18; y < o.h; y += m * 0.22) ctx.fillRect(sx - sw * 0.6, y, sw * 1.2, m * 0.008);
      const cluster = (x, y, base, n, len) => {
        for (let i = 0; i < n; i++) {
          const a = base + (i - (n - 1) / 2) * 0.32;
          drawLeaf(ctx, x, y, len * (0.85 + (i % 2) * 0.2), len * 0.16, a, i % 2 ? '#558B2F' : '#7CB342', 'rgba(255,255,255,0.3)');
        }
      };
      for (let y = m * 0.18; y < o.h * 0.8; y += m * 0.44) cluster(sx, y, 0.75, 4, m * 0.2);
      cluster(o.w + m * 0.01, -m * 0.01, Math.PI - 0.95, 5, m * 0.24);
      cluster(o.w - m * 0.12, -m * 0.02, 1.9, 3, m * 0.18);
      if (o.T.title) title(ctx, o, o.T.title, o.w / 2, o.h - m * 0.08, m * 0.065, FONT.serif);
    },
  },
  'vn-nonla': {
    group: 'vietnam', vi: 'Đồng lúa nón lá', en: 'Rice field & nón lá',
    draw(ctx, o) {
      const m = o.m;
      const layers = [['#AED581', 0.17], ['#8BC34A', 0.12], ['#689F38', 0.07]];
      layers.forEach(([col, hgt], k) => {
        const top = o.h - m * hgt;
        ctx.beginPath();
        ctx.moveTo(0, o.h);
        ctx.lineTo(0, top);
        for (let i = 1; i <= 4; i++) {
          const x = (o.w * i) / 4;
          ctx.quadraticCurveTo(x - o.w / 8, top + ((i + k) % 2 ? -m * 0.025 : m * 0.02), x, top);
        }
        ctx.lineTo(o.w, o.h);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.fill();
      });
      ctx.strokeStyle = 'rgba(51,105,30,0.5)';
      ctx.lineWidth = m * 0.003;
      ctx.beginPath();
      for (let i = 0; i < 40; i++) {
        const x = (i + 0.5) * (o.w / 40), y = o.h - m * (0.02 + (i % 3) * 0.015);
        ctx.moveTo(x, y);
        ctx.lineTo(x + m * 0.008, y - m * 0.03);
      }
      ctx.stroke();
      drawNonLa(ctx, o.w - m * 0.2, o.h - m * 0.11, m * 0.26);
      title(ctx, o, o.T.title || 'Việt Nam', m * 0.05, o.h - m * 0.22, m * 0.07, FONT.serif, '#FFFFFF', 'rgba(0,0,0,0.35)', 'left', o.w * 0.6);
    },
  },
  'vn-aodai': {
    group: 'vietnam', vi: 'Dáng áo dài', en: 'Áo dài silhouette',
    draw(ctx, o) {
      const m = o.m;
      const cx = o.w - m * 0.17, by = o.h - m * 0.03, hh = m * 0.42;
      ctx.beginPath();
      ctx.arc(cx, by - hh * 0.62, hh * 0.38, 0, TAU);
      ctx.fillStyle = rad(ctx, cx, by - hh * 0.62, 0, hh * 0.38, ['rgba(255,236,179,0.75)', 'rgba(255,193,7,0)']);
      ctx.fill();
      drawAoDai(ctx, cx, by, hh, 'rgba(255,255,255,0.95)', o.P.accent);
      drawLotus(ctx, m * 0.09, o.h - m * 0.04, m * 0.13);
      title(ctx, o, o.T.title || 'Áo Dài', m * 0.18, o.h - m * 0.06, m * 0.065, FONT.serif, '#FFFFFF', 'rgba(0,0,0,0.35)', 'left', o.w - m * 0.55);
    },
  },

  // ============================== Dễ thương
  'cute-candy': {
    group: 'cute', vi: 'Kẹo ngọt', en: 'Candy stripes',
    inset: (m) => [0.055 * m, 0.055 * m, 0.055 * m, 0.055 * m],
    draw(ctx, o) {
      const m = o.m, r = m * 0.04;
      border(ctx, o, '#FFFFFF', r);
      ctx.save();
      clipBorder(ctx, o, r);
      ctx.fillStyle = o.P.main;
      const st = m * 0.03, L = o.w + o.h;
      for (let x = -o.h; x < L; x += st * 2) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + st, 0);
        ctx.lineTo(x + st + o.h, o.h);
        ctx.lineTo(x + o.h, o.h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ctx.beginPath();
      rrect(ctx, o.c.x, o.c.y, o.c.w, o.c.h, r);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = m * 0.01;
      ctx.stroke();
      const candy = (x, y, a, col) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        const s = m * 0.05;
        ctx.fillStyle = col;
        for (const sg of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(sg * s * 0.6, 0);
          ctx.lineTo(sg * s * 1.15, -s * 0.4);
          ctx.lineTo(sg * s * 1.15, s * 0.4);
          ctx.closePath();
          ctx.fill();
        }
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 0.7, s * 0.5, 0, 0, TAU);
        ctx.fillStyle = rad(ctx, -s * 0.2, -s * 0.2, 0, s * 0.8, ['#FFFFFF', col]);
        ctx.fill();
        ctx.restore();
      };
      candy(m * 0.06, m * 0.06, -0.6, o.P.accent);
      candy(o.w - m * 0.06, m * 0.06, 0.6, '#FFD54F');
      candy(m * 0.06, o.h - m * 0.06, 0.6, '#FFD54F');
      candy(o.w - m * 0.06, o.h - m * 0.06, -0.6, o.P.accent);
    },
  },
  'cute-clouds': {
    group: 'cute', vi: 'Mây pastel', en: 'Pastel clouds',
    draw(ctx, o) {
      const m = o.m;
      const cols = ['#EF9A9A', '#FFCC80', '#FFF59D', '#A5D6A7', '#90CAF9', '#CE93D8'];
      cols.forEach((col, i) => {
        ctx.beginPath();
        ctx.arc(m * 0.02, m * 0.2, m * (0.18 - i * 0.018), -Math.PI / 2, 0);
        ctx.strokeStyle = col;
        ctx.lineWidth = m * 0.018;
        ctx.stroke();
      });
      const n = Math.ceil(o.w / (m * 0.2)) + 1;
      for (let i = 0; i < n; i++) {
        ctx.beginPath();
        cloudPath(ctx, i * m * 0.2, o.h - m * (0.03 + (i % 2) * 0.02), m * 0.3);
        ctx.fillStyle = lin(ctx, 0, o.h - m * 0.12, 0, o.h, ['#FFFFFF', o.P.accent]);
        ctx.fill();
      }
      ctx.beginPath();
      cloudPath(ctx, m * 0.08, m * 0.04, m * 0.2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      const R = rng(4);
      for (let i = 0; i < 8; i++) {
        const x = o.w * (0.35 + R() * 0.6), y = m * (0.04 + R() * 0.12);
        ctx.beginPath();
        if (i % 2) starPath(ctx, x, y, m * 0.022, m * 0.01); else sparklePath(ctx, x, y, m * 0.022);
        ctx.fillStyle = i % 3 ? '#FFE082' : '#FFFFFF';
        ctx.fill();
      }
      ctx.beginPath();
      heartPath(ctx, o.w - m * 0.08, m * 0.18, m * 0.05);
      ctx.fillStyle = o.P.main;
      ctx.fill();
      if (o.T.title) title(ctx, o, o.T.title, o.w / 2, o.h - m * 0.12, m * 0.065, FONT.round, '#FFFFFF', o.P.dark);
    },
  },
  'cute-bubbles': {
    group: 'cute', vi: 'Bong bóng xà phòng', en: 'Soap bubbles', anim: true,
    draw(ctx, o) {
      const m = o.m;
      const R = rng(99);
      for (let i = 0; i < 16; i++) {
        const side = R();
        const r = m * (0.02 + R() * 0.045);
        const sp = 0.03 + R() * 0.04;
        let x = side < 0.4 ? R() * m * 0.18 : side < 0.8 ? o.w - R() * m * 0.18 : R() * o.w;
        const y = (1 - ((R() + o.t * sp) % 1)) * (o.h + r * 2) - r;
        x += Math.sin(o.t * 1.4 + i) * m * 0.01;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fillStyle = rad(ctx, x, y, r * 0.5, r, ['rgba(255,255,255,0.02)', 'rgba(179,229,252,0.35)', 'rgba(248,187,208,0.5)']);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = Math.max(1, r * 0.06);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(x - r * 0.35, y - r * 0.4, r * 0.22, r * 0.12, -0.6, 0, TAU);
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.fill();
      }
      if (o.T.title) title(ctx, o, o.T.title, o.w / 2, o.h - m * 0.08, m * 0.065, FONT.round, '#FFFFFF', o.P.dark);
    },
  },
};

function hashLen(s) {
  let h = 7;
  for (const ch of String(s || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

export const FRAMES = Object.entries(FR).map(([id, f]) => {
  const item = { id, group: f.group, name: { vi: f.vi, en: f.en } };
  if (f.needsText) item.needsText = true;
  return item;
});

// Where the photo/video goes inside an output of size w×h. Overlay frames return the whole rect.
export function frameLayout(id, w, h) {
  const f = FR[id];
  if (!f || !f.inset) return { content: { x: 0, y: 0, w, h } };
  const m = Math.min(w, h);
  const [l, t, r, b] = f.inset(m, w, h).map(Math.round);
  return { content: { x: l, y: t, w: Math.max(1, w - l - r), h: Math.max(1, h - t - b) } };
}

const frameCache = lru(4);

// Draw the decoration on top of content already drawn into frameLayout(id, w, h).content.
// opts = { palette: {main, accent, light, dark}, text: {title, date}, lang: 'vi'|'en', t }.
export function drawFrame(ctx, id, w, h, opts = {}) {
  const f = FR[id];
  if (!f) return;
  const P = { ...DEF_PAL[f.group], ...(opts.palette || {}) };
  const T = { title: opts.text?.title || '', date: opts.text?.date || '' };
  const lang = opts.lang === 'en' ? 'en' : 'vi';
  const o = { w, h, m: Math.min(w, h), c: frameLayout(id, w, h).content, P, T, vi: lang === 'vi', t: opts.t || 0 };
  if (f.anim) {
    ctx.save();
    f.draw(ctx, o);
    ctx.restore();
    return;
  }
  const key = `${id}|${w}|${h}|${P.main}|${P.accent}|${P.light}|${P.dark}|${T.title}|${T.date}|${lang}`;
  let bmp = frameCache.get(key);
  if (bmp === undefined) {
    bmp = makeCanvas(w, h);
    if (bmp) {
      const bc = bmp.getContext('2d');
      f.draw(bc, o);
    }
    frameCache.set(key, bmp);
  }
  if (bmp) ctx.drawImage(bmp, 0, 0, w, h);
  else { ctx.save(); f.draw(ctx, o); ctx.restore(); }
}

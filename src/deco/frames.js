// Photo/video frames. Original code-drawn art; adapts to any output aspect.
import {
  TAU, rng, makeCanvas, lru, rrect, lin, rad, text, fitPx, FONT,
  heartPath, starPath, sparklePath, cloudPath, drawLeaf, drawBlossom, drawBlossomBranch, drawButterfly,
  drawLotus, drawLotusLeaf, drawLantern, drawStarLantern, drawNonLa, drawAoDai, drawSnowflake,
  drawBalloon, drawMoon, drawConfetti,
} from './shapes.js';

export const FRAME_GROUPS = ['minimal', 'trend', 'tet', 'midautumn', 'christmas', 'birthday', 'love', 'travel', 'vietnam', 'cute'];

const DEF_PAL = {
  minimal: { main: '#FFFFFF', accent: '#E0E0E0', light: '#FFFFFF', dark: '#222222' },
  trend: { main: '#111111', accent: '#FF9F1C', light: '#FFFFFF', dark: '#111111' },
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
  // ============================== Tối giản (thêm)
  'polaroid-dark': {
    group: 'minimal', vi: 'Polaroid đen', en: 'Black polaroid', needsText: true,
    inset: (m) => [0.055 * m, 0.055 * m, 0.055 * m, 0.2 * m],
    draw(ctx, o) {
      border(ctx, o, lin(ctx, 0, 0, o.w, o.h, ['#2A2A2D', '#141416']));
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = Math.max(1, o.m * 0.002);
      ctx.strokeRect(o.c.x, o.c.y, o.c.w, o.c.h);
      const by = o.c.y + o.c.h, mid = by + (o.h - by) / 2;
      const t1 = o.T.title || o.T.date || '';
      const t2 = o.T.title ? o.T.date : '';
      title(ctx, o, t1, o.w / 2, t2 ? mid - o.m * 0.02 : mid, o.m * 0.07, o.vi ? FONT.serif : FONT.script, '#F2EFE8', null);
      if (t2) text(ctx, t2, o.c.x + o.c.w, mid + o.m * 0.05, o.m * 0.032, FONT.mono, '#8C8C90', null, 0, 'right');
    },
  },
  'gallery-mat': {
    group: 'minimal', vi: 'Khung tranh', en: 'Gallery mat',
    inset: (m) => [0.1 * m, 0.1 * m, 0.1 * m, 0.14 * m],
    draw(ctx, o) {
      const m = o.m, c = o.c, fw = m * 0.022;
      border(ctx, o, '#F7F4EE');
      ctx.strokeStyle = lin(ctx, 0, 0, o.w, o.h, ['#3A3A3A', '#151515']);
      ctx.lineWidth = fw;
      ctx.strokeRect(fw / 2, fw / 2, o.w - fw, o.h - fw);
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = Math.max(1, m * 0.003);
      ctx.strokeRect(fw, fw, o.w - fw * 2, o.h - fw * 2);
      const b = m * 0.006;
      ctx.lineWidth = Math.max(1, m * 0.002);
      ctx.strokeStyle = 'rgba(0,0,0,0.14)';
      ctx.strokeRect(c.x - b, c.y - b, c.w + b * 2, c.h + b * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.strokeRect(c.x - b * 2, c.y - b * 2, c.w + b * 4, c.h + b * 4);
      const cap = [o.T.title, o.T.date].filter(Boolean).join('  ·  ');
      if (cap) title(ctx, o, cap, o.w / 2, c.y + c.h + (o.h - fw - c.y - c.h) / 2, m * 0.032, FONT.serif, '#5E5A53', null, 'center', c.w);
    },
  },
  'photo-corners': {
    group: 'minimal', vi: 'Góc dán ảnh', en: 'Photo corners',
    inset: (m) => [0.065 * m, 0.065 * m, 0.065 * m, 0.065 * m],
    draw(ctx, o) {
      const m = o.m, c = o.c, s = m * 0.085, e = s * 0.2;
      border(ctx, o, lin(ctx, 0, 0, o.w, o.h, ['#F3EDE2', '#E6DCCB']));
      contentShadow(ctx, o, 0, 0.2);
      for (const [x, y, dx, dy] of [[c.x, c.y, 1, 1], [c.x + c.w, c.y, -1, 1], [c.x, c.y + c.h, 1, -1], [c.x + c.w, c.y + c.h, -1, -1]]) {
        ctx.beginPath();
        ctx.moveTo(x - dx * e, y - dy * e);
        ctx.lineTo(x + dx * s, y - dy * e);
        ctx.lineTo(x - dx * e, y + dy * s);
        ctx.closePath();
        ctx.fillStyle = lin(ctx, x - dx * e, y - dy * e, x + dx * s * 0.5, y + dy * s * 0.5, ['#3A3A3A', '#1E1E1E']);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x + dx * s * 0.86, y - dy * e * 0.5);
        ctx.lineTo(x - dx * e * 0.5, y + dy * s * 0.86);
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = Math.max(1, m * 0.002);
        ctx.stroke();
      }
    },
  },

  // ============================== Xu hướng (film, tạp chí, mạng xã hội)
  'film-date': {
    group: 'trend', vi: 'Ngày giờ máy film', en: 'Film date stamp',
    draw(ctx, o) {
      const m = o.m;
      ctx.fillStyle = rad(ctx, 0, o.h * 0.25, 0, m * 0.75, ['rgba(255,140,60,0.32)', 'rgba(255,90,60,0.12)', 'rgba(255,60,60,0)']);
      ctx.fillRect(0, 0, o.w, o.h);
      ctx.fillStyle = rad(ctx, o.w / 2, o.h / 2, m * 0.35, Math.hypot(o.w, o.h) * 0.6, ['rgba(0,0,0,0)', 'rgba(0,0,0,0.3)']);
      ctx.fillRect(0, 0, o.w, o.h);
      ctx.save();
      ctx.shadowColor = 'rgba(255,110,20,0.9)';
      ctx.shadowBlur = m * 0.012;
      text(ctx, filmDate(o.T.date), o.w - m * 0.06, o.h - m * 0.07, m * 0.05, FONT.mono, '#FF8A1F', null, 0, 'right');
      ctx.restore();
    },
  },
  'film-viewfinder': {
    group: 'trend', vi: 'Khung ngắm máy quay', en: 'Camcorder viewfinder', anim: true,
    draw(ctx, o) {
      const m = o.m, e = m * 0.05, L = m * 0.08, lw = Math.max(1.5, m * 0.006);
      const ink = '#FFFFFF', sh = 'rgba(0,0,0,0.35)';
      const stroke2 = () => {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = sh;
        ctx.lineWidth = lw * 2.2;
        ctx.stroke();
        ctx.strokeStyle = ink;
        ctx.lineWidth = lw;
        ctx.stroke();
      };
      ctx.beginPath();
      for (const [x, y, dx, dy] of [[e, e, 1, 1], [o.w - e, e, -1, 1], [e, o.h - e, 1, -1], [o.w - e, o.h - e, -1, -1]]) {
        ctx.moveTo(x + dx * L, y);
        ctx.lineTo(x, y);
        ctx.lineTo(x, y + dy * L);
      }
      const cx = o.w / 2, cy = o.h / 2, k = m * 0.025;
      ctx.moveTo(cx - k, cy);
      ctx.lineTo(cx + k, cy);
      ctx.moveTo(cx, cy - k);
      ctx.lineTo(cx, cy + k);
      stroke2();
      const ty = e + m * 0.045, px = m * 0.032;
      if (Math.floor(o.t * 1.6) % 2 === 0) {
        ctx.beginPath();
        ctx.arc(e + m * 0.035, ty, m * 0.014, 0, TAU);
        ctx.fillStyle = '#FF3B30';
        ctx.fill();
      }
      const tc = Math.floor(o.t), two = (n) => String(n).padStart(2, '0');
      text(ctx, `REC  ${two(Math.floor(tc / 3600))}:${two(Math.floor(tc / 60) % 60)}:${two(tc % 60)}`, e + m * 0.065, ty, px, FONT.mono, ink, sh, 0.08, 'left');
      const bw = m * 0.07, bh = m * 0.034, bx = o.w - e - m * 0.03 - bw, by = ty - bh / 2;
      ctx.beginPath();
      rrect(ctx, bx, by, bw, bh, bh * 0.2);
      stroke2();
      ctx.fillStyle = ink;
      const cw = (bw - bh * 0.4) / 3;
      for (let i = 0; i < 3; i++) ctx.fillRect(bx + bh * 0.2 + i * cw + bh * 0.04, by + bh * 0.24, cw - bh * 0.08, bh * 0.52);
      ctx.fillRect(bx + bw + lw * 0.5, by + bh * 0.3, bh * 0.16, bh * 0.4);
      const fy = o.h - e - m * 0.045;
      text(ctx, 'ISO 400   F2.0   1/125', e + m * 0.035, fy, px * 0.85, FONT.mono, ink, sh, 0.08, 'left');
      if (o.T.date) text(ctx, o.T.date, o.w - e - m * 0.035, fy, px * 0.85, FONT.mono, ink, sh, 0.08, 'right');
    },
  },
  'film-lightleak': {
    group: 'trend', vi: 'Lóa sáng phim', en: 'Film light leak',
    draw(ctx, o) {
      const m = o.m;
      ctx.fillStyle = 'rgba(255,214,170,0.07)';
      ctx.fillRect(0, 0, o.w, o.h);
      ctx.fillStyle = rad(ctx, -m * 0.05, o.h * 0.3, 0, m * 0.7, ['rgba(255,120,40,0.5)', 'rgba(255,80,60,0.22)', 'rgba(255,60,60,0)']);
      ctx.fillRect(0, 0, o.w, o.h);
      ctx.fillStyle = rad(ctx, o.w + m * 0.05, o.h * 0.85, 0, m * 0.5, ['rgba(255,210,100,0.4)', 'rgba(255,170,80,0)']);
      ctx.fillRect(0, 0, o.w, o.h);
      ctx.fillStyle = rad(ctx, o.w / 2, o.h / 2, m * 0.3, Math.hypot(o.w, o.h) * 0.62, ['rgba(20,10,0,0)', 'rgba(20,10,0,0.32)']);
      ctx.fillRect(0, 0, o.w, o.h);
      const R = rng(31), n = Math.min(1200, Math.round(((o.w * o.h) / (m * m)) * 550)), g = Math.max(1, m * 0.0018);
      for (const col of ['rgba(255,255,255,0.08)', 'rgba(0,0,0,0.09)']) {
        ctx.fillStyle = col;
        for (let i = 0; i < n; i++) ctx.fillRect(R() * o.w, R() * o.h, g, g);
      }
    },
  },
  'magazine-cover': {
    group: 'trend', vi: 'Bìa tạp chí', en: 'Magazine cover',
    draw(ctx, o) {
      const m = o.m;
      ctx.fillStyle = lin(ctx, 0, 0, 0, o.h * 0.32, ['rgba(0,0,0,0.38)', 'rgba(0,0,0,0)']);
      ctx.fillRect(0, 0, o.w, o.h * 0.32);
      ctx.fillStyle = lin(ctx, 0, o.h * 0.6, 0, o.h, ['rgba(0,0,0,0)', 'rgba(0,0,0,0.4)']);
      ctx.fillRect(0, o.h * 0.6, o.w, o.h * 0.4);
      const head = (o.T.title || vfont(o, 'Phong Cách', 'Style')).toUpperCase();
      title(ctx, o, head, o.w / 2, m * 0.13, m * 0.17, FONT.serifUp, '#FFFFFF', 'rgba(0,0,0,0.18)', 'center', o.w * 0.9);
      const when = o.T.date || String(new Date().getFullYear());
      text(ctx, vfont(o, `SỐ ĐẶC BIỆT · ${when}`, `SPECIAL ISSUE · ${when}`), o.w / 2, m * 0.235, m * 0.024, FONT.bold, '#FFFFFF', 'rgba(0,0,0,0.3)', 0.1);
      const lines = o.vi
        ? [['Mùa này', 'mặc gì?'], ['BÍ QUYẾT', 'ảnh đẹp mỗi ngày'], ['Sống chậm', 'và yêu đời']]
        : [['What to', 'wear now'], ['SECRETS', 'of the perfect shot'], ['Slow living', '& simple joys']];
      const x = m * 0.05;
      let y = o.h - m * 0.36;
      for (const [a, b] of lines) {
        text(ctx, a, x, y, m * 0.042, FONT.bold, '#FFD54F', 'rgba(0,0,0,0.3)', 0.08, 'left');
        text(ctx, b, x, y + m * 0.045, m * 0.032, FONT.serif, '#FFFFFF', 'rgba(0,0,0,0.3)', 0.08, 'left');
        y += m * 0.11;
      }
      const bw = m * 0.13, bh = m * 0.07, bx = o.w - m * 0.05 - bw, by = o.h - m * 0.05 - bh;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(bx, by, bw, bh);
      const R = rng(hashLen(head));
      ctx.fillStyle = '#111111';
      for (let xx = bx + bw * 0.08; xx < bx + bw * 0.9;) {
        const w1 = m * (0.0015 + R() * 0.004);
        ctx.fillRect(xx, by + bh * 0.12, w1, bh * 0.76);
        xx += w1 + m * (0.0015 + R() * 0.003);
      }
    },
  },
  'social-post': {
    group: 'trend', vi: 'Bài đăng mạng xã hội', en: 'Social post', needsText: true,
    inset: (m) => [0, 0.13 * m, 0, 0.2 * m],
    draw(ctx, o) {
      const m = o.m, c = o.c, lw = Math.max(1.5, m * 0.0055);
      border(ctx, o, '#FFFFFF');
      const hy = c.y / 2, ax = m * 0.075, ar = m * 0.036;
      ctx.beginPath();
      ctx.arc(ax, hy, ar + m * 0.006, 0, TAU);
      ctx.fillStyle = lin(ctx, ax - ar, hy + ar, ax + ar, hy - ar, ['#FEDA75', '#FA7E1E', '#D62976', '#962FBF']);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ax, hy, ar - m * 0.002, 0, TAU);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ax, hy, ar - m * 0.007, 0, TAU);
      ctx.fillStyle = lin(ctx, 0, hy - ar, 0, hy + ar, ['#FFD3E0', '#FFB3C7']);
      ctx.fill();
      const name = (o.T.title || 'khungvang').trim() || 'khungvang';
      text(ctx, name.charAt(0).toUpperCase(), ax, hy + m * 0.002, ar, FONT.bold, '#AD1457');
      const handle = name.toLowerCase().replace(/\s+/g, '.');
      const nx = ax + ar + m * 0.03;
      title(ctx, o, handle, nx, hy - (o.T.date ? m * 0.013 : 0), m * 0.032, FONT.bold, '#111111', null, 'left', o.w - nx - m * 0.12);
      if (o.T.date) text(ctx, o.T.date, nx, hy + m * 0.025, m * 0.022, FONT.bold, '#8E8E8E', null, 0, 'left');
      text(ctx, '•••', o.w - m * 0.05, hy, m * 0.03, FONT.bold, '#111111', null, 0, 'right');
      const by = c.y + c.h, iy = by + m * 0.055, s = m * 0.05;
      ctx.lineWidth = lw;
      ctx.strokeStyle = '#111111';
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      let x = m * 0.05;
      ctx.beginPath();
      heartPath(ctx, x + s / 2, iy, s);
      ctx.fillStyle = '#FF3040';
      ctx.fill();
      x += s * 1.6;
      ctx.beginPath();
      ctx.arc(x + s / 2, iy, s * 0.42, 0.9, 0.4 + TAU);
      ctx.lineTo(x + s * 0.95, iy + s * 0.48);
      ctx.closePath();
      ctx.stroke();
      x += s * 1.6;
      ctx.beginPath();
      ctx.moveTo(x, iy - s * 0.38);
      ctx.lineTo(x + s, iy - s * 0.42);
      ctx.lineTo(x + s * 0.45, iy + s * 0.45);
      ctx.lineTo(x + s * 0.35, iy - s * 0.02);
      ctx.closePath();
      ctx.moveTo(x + s * 0.35, iy - s * 0.02);
      ctx.lineTo(x + s, iy - s * 0.42);
      ctx.stroke();
      const bx = o.w - m * 0.05 - s * 0.7;
      ctx.beginPath();
      ctx.moveTo(bx, iy - s * 0.45);
      ctx.lineTo(bx + s * 0.7, iy - s * 0.45);
      ctx.lineTo(bx + s * 0.7, iy + s * 0.45);
      ctx.lineTo(bx + s * 0.35, iy + s * 0.18);
      ctx.lineTo(bx, iy + s * 0.45);
      ctx.closePath();
      ctx.stroke();
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.arc(o.w / 2 + i * m * 0.018, iy, m * 0.006, 0, TAU);
        ctx.fillStyle = i ? '#C7C7C7' : '#0095F6';
        ctx.fill();
      }
      text(ctx, vfont(o, '1.234 lượt thích', '1,234 likes'), m * 0.05, by + m * 0.12, m * 0.03, FONT.bold, '#111111', null, 0, 'left');
      title(ctx, o, `${handle}  ${vfont(o, 'Một ngày thật đẹp', 'Such a lovely day')}`, m * 0.05, by + m * 0.165, m * 0.028, FONT.bold, '#333333', null, 'left', o.w - m * 0.1);
    },
  },

  // ============================== Tết (thêm)
  'tet-lixi': {
    group: 'tet', vi: 'Bao lì xì', en: 'Red envelope',
    inset: (m) => [0.08 * m, 0.17 * m, 0.08 * m, 0.15 * m],
    draw(ctx, o) {
      const m = o.m, c = o.c, gold = '#FFD54F';
      border(ctx, o, lin(ctx, 0, 0, 0, o.h, ['#D32F2F', '#B71C1C', '#8E0000']));
      ctx.save();
      clipBorder(ctx, o);
      ctx.strokeStyle = 'rgba(255,213,79,0.16)';
      ctx.lineWidth = Math.max(1, m * 0.003);
      const st = m * 0.07;
      for (let y = st / 2, row = 0; y < o.h + st; y += st, row++) {
        for (let x = (row % 2) * st / 2; x < o.w + st; x += st) {
          ctx.beginPath();
          ctx.arc(x, y, st * 0.3, 0, TAU);
          ctx.rect(x - st * 0.08, y - st * 0.08, st * 0.16, st * 0.16);
          ctx.stroke();
        }
      }
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(o.w, 0);
      ctx.lineTo(o.w, c.y * 0.3);
      ctx.quadraticCurveTo(o.w / 2, c.y * 1.15, 0, c.y * 0.3);
      ctx.closePath();
      ctx.fillStyle = lin(ctx, 0, 0, 0, c.y, ['#C62828', '#9A0007']);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(o.w, c.y * 0.3);
      ctx.quadraticCurveTo(o.w / 2, c.y * 1.15, 0, c.y * 0.3);
      ctx.strokeStyle = gold;
      ctx.lineWidth = m * 0.004;
      ctx.stroke();
      const sx = o.w / 2, sy = c.y * 0.72, sr = c.y * 0.24;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, TAU);
      ctx.fillStyle = rad(ctx, sx - sr * 0.3, sy - sr * 0.3, sr * 0.1, sr, ['#FFF3C4', '#FFC107', '#E6A100']);
      ctx.fill();
      ctx.strokeStyle = '#FFF3C4';
      ctx.lineWidth = m * 0.003;
      ctx.stroke();
      text(ctx, 'Lộc', sx, sy + sr * 0.04, sr * 0.85, FONT.serifUp, '#B71C1C');
      ctx.strokeStyle = gold;
      ctx.lineWidth = Math.max(1, m * 0.004);
      const g = m * 0.01;
      ctx.strokeRect(c.x - g, c.y - g, c.w + g * 2, c.h + g * 2);
      const by = c.y + c.h, mid = by + (o.h - by) / 2;
      title(ctx, o, o.T.title || vfont(o, 'An Khang Thịnh Vượng', 'Wishing you prosperity'), o.w / 2, mid, m * 0.055, FONT.serifUp, gold, null, 'center', c.w * 0.78);
      for (const x of [c.x / 2 + m * 0.02, o.w - c.x / 2 - m * 0.02]) drawBlossom(ctx, x, mid, m * 0.035, 'mai', x);
    },
  },
  'tet-fireworks': {
    group: 'tet', vi: 'Pháo hoa năm mới', en: 'New Year fireworks',
    draw(ctx, o) {
      const m = o.m;
      ctx.fillStyle = lin(ctx, 0, 0, 0, o.h * 0.4, ['rgba(20,0,30,0.45)', 'rgba(20,0,30,0)']);
      ctx.fillRect(0, 0, o.w, o.h * 0.4);
      const burst = (x, y, r, c0, c1, seed) => {
        const R = rng(seed);
        ctx.beginPath();
        ctx.arc(x, y, r * 1.1, 0, TAU);
        ctx.fillStyle = rad(ctx, x, y, 0, r * 1.1, ['rgba(255,230,170,0.22)', 'rgba(255,230,170,0)']);
        ctx.fill();
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(1, r * 0.025);
        for (let i = 0; i < 22; i++) {
          const a = (i * TAU) / 22 + R() * 0.1, r0 = r * (0.2 + R() * 0.15), r1 = r * (0.75 + R() * 0.25);
          const ca = Math.cos(a), sa = Math.sin(a);
          ctx.strokeStyle = lin(ctx, x + ca * r0, y + sa * r0, x + ca * r1, y + sa * r1, ['rgba(255,255,255,0)', c0]);
          ctx.beginPath();
          ctx.moveTo(x + ca * r0, y + sa * r0);
          ctx.lineTo(x + ca * r1, y + sa * r1);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(x + ca * r1, y + sa * r1, r * 0.035, 0, TAU);
          ctx.fillStyle = i % 2 ? c0 : c1;
          ctx.fill();
        }
        ctx.fillStyle = c1;
        for (let i = 0; i < 12; i++) {
          const a = (i * TAU) / 12 + 0.13;
          ctx.beginPath();
          ctx.arc(x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45, r * 0.022, 0, TAU);
          ctx.fill();
        }
      };
      burst(m * 0.18, m * 0.17, m * 0.15, '#FFD54F', '#FF7043', 3);
      burst(o.w - m * 0.2, m * 0.13, m * 0.12, '#FF80AB', '#FFF59D', 5);
      burst(o.w * 0.55, m * 0.07, m * 0.07, '#80DEEA', '#FFFFFF', 8);
      const R = rng(12);
      ctx.fillStyle = '#FFF8E1';
      for (let i = 0; i < 10; i++) {
        ctx.beginPath();
        sparklePath(ctx, R() * o.w, R() * m * 0.32, m * (0.008 + R() * 0.012));
        ctx.fill();
      }
      title(ctx, o, o.T.title || vfont(o, 'Chúc Mừng Năm Mới', 'Happy New Year'), o.w / 2, o.h - m * 0.08, m * 0.07, FONT.serifUp, '#FFD54F', 'rgba(120,0,0,0.65)');
    },
  },

  // ============================== Sinh nhật (thêm)
  'birthday-gold': {
    group: 'birthday', vi: 'Sinh nhật đen vàng', en: 'Black & gold birthday',
    inset: (m) => [0.06 * m, 0.06 * m, 0.06 * m, 0.17 * m],
    draw(ctx, o) {
      const m = o.m, c = o.c, gold = '#E6C068';
      border(ctx, o, lin(ctx, 0, 0, o.w, o.h, ['#1F2340', '#0E1024']));
      ctx.save();
      clipBorder(ctx, o);
      drawConfetti(ctx, 0, 0, o.w, o.h, 60, 17, [gold, '#F7E7B4', '#C9A24B', '#FFFFFF'], m * 0.016);
      ctx.restore();
      ctx.strokeStyle = gold;
      ctx.lineWidth = Math.max(1, m * 0.004);
      const g1 = m * 0.014, g2 = m * 0.026;
      ctx.strokeRect(c.x - g1, c.y - g1, c.w + g1 * 2, c.h + g1 * 2);
      ctx.lineWidth = Math.max(1, m * 0.0018);
      ctx.strokeRect(c.x - g2, c.y - g2, c.w + g2 * 2, c.h + g2 * 2);
      const by = c.y + c.h, mid = by + (o.h - by) / 2;
      const t1 = o.T.title || vfont(o, 'Chúc Mừng Sinh Nhật', 'Happy Birthday');
      title(ctx, o, t1, o.w / 2, mid - (o.T.date ? m * 0.018 : 0), m * 0.07, FONT.serif, gold, 'rgba(14,16,36,0.9)', 'center', c.w * 0.78);
      if (o.T.date) text(ctx, o.T.date, o.w / 2, mid + m * 0.048, m * 0.026, FONT.mono, '#F7E7B4', 'rgba(14,16,36,0.9)', 0.12);
      ctx.fillStyle = gold;
      for (const sg of [-1, 1]) {
        ctx.beginPath();
        sparklePath(ctx, o.w / 2 + sg * c.w * 0.44, mid, m * 0.022);
        ctx.fill();
      }
    },
  },

  // ============================== Tình yêu (thêm)
  'love-ribbon': {
    group: 'love', vi: 'Nơ hồng', en: 'Pink bow',
    inset: (m) => [0.06 * m, 0.1 * m, 0.06 * m, 0.06 * m],
    draw(ctx, o) {
      const m = o.m, r = m * 0.035, P = o.P;
      border(ctx, o, P.light, r);
      ctx.save();
      clipBorder(ctx, o, r);
      ctx.fillStyle = P.main;
      ctx.globalAlpha = 0.28;
      const st = m * 0.045;
      for (let y = st / 2, row = 0; y < o.h; y += st, row++) {
        for (let x = (row % 2) * st / 2 + st / 4; x < o.w; x += st) {
          ctx.beginPath();
          ctx.arc(x, y, m * 0.006, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
      contentShadow(ctx, o, r, 0.18);
      ctx.beginPath();
      rrect(ctx, o.c.x, o.c.y, o.c.w, o.c.h, r);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = m * 0.008;
      ctx.stroke();
      drawBow(ctx, o.w / 2, o.c.y, m * 0.2, P.main, P.dark);
      for (const [x, y, a] of [[o.c.x + m * 0.01, o.c.y + o.c.h - m * 0.01, -0.3], [o.c.x + o.c.w - m * 0.01, o.c.y + o.c.h - m * 0.01, 0.3]]) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.beginPath();
        heartPath(ctx, 0, 0, m * 0.055);
        ctx.fillStyle = P.main;
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = m * 0.005;
        ctx.stroke();
        ctx.restore();
      }
      if (o.T.title) title(ctx, o, o.T.title, o.w / 2, o.c.y + o.c.h - m * 0.08, m * 0.065, o.vi ? FONT.serif : FONT.script, '#FFFFFF', P.dark);
    },
  },
  'love-bokeh': {
    group: 'love', vi: 'Tim mờ ảo', en: 'Heart bokeh',
    draw(ctx, o) {
      const m = o.m, R = rng(52);
      const cols = ['#FF8FB1', '#FFC1D9', '#FF4F7B', '#FFD6E4', o.P.main];
      ctx.fillStyle = lin(ctx, 0, o.h * 0.7, 0, o.h, ['rgba(255,182,203,0)', 'rgba(255,182,203,0.35)']);
      ctx.fillRect(0, o.h * 0.7, o.w, o.h * 0.3);
      for (let i = 0; i < 26; i++) {
        const left = R() < 0.5;
        const x = left ? R() * m * 0.28 : o.w - R() * m * 0.28;
        const y = R() * o.h, s = m * (0.035 + R() * 0.09), col = cols[i % cols.length];
        ctx.save();
        ctx.globalAlpha = 0.15 + R() * 0.3;
        ctx.shadowColor = col;
        ctx.shadowBlur = s * 0.6;
        ctx.beginPath();
        heartPath(ctx, x, y, s);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.restore();
      }
      if (o.T.title) title(ctx, o, o.T.title, o.w / 2, o.h - m * 0.09, m * 0.07, o.vi ? FONT.serif : FONT.script, '#FFFFFF', o.P.dark);
    },
  },

  // ============================== Du lịch (thêm)
  'travel-stamp': {
    group: 'travel', vi: 'Tem bưu chính', en: 'Postage stamp', needsText: true,
    inset: (m) => [0.09 * m, 0.09 * m, 0.09 * m, 0.2 * m],
    draw(ctx, o) {
      const m = o.m, c = o.c, P = o.P, e = m * 0.035, r = m * 0.012, kraft = '#E3D7C1';
      border(ctx, o, kraft);
      ctx.beginPath();
      ctx.rect(e, e, o.w - e * 2, o.h - e * 2);
      ctx.rect(c.x, c.y, c.w, c.h);
      ctx.fillStyle = '#FFFDF7';
      ctx.fill('evenodd');
      ctx.fillStyle = kraft;
      const holes = (x0, y0, x1, y1) => {
        const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / (r * 2.7)));
        for (let i = 0; i <= n; i++) {
          ctx.beginPath();
          ctx.arc(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, r, 0, TAU);
          ctx.fill();
        }
      };
      holes(e, e, o.w - e, e);
      holes(e, o.h - e, o.w - e, o.h - e);
      holes(e, e, e, o.h - e);
      holes(o.w - e, e, o.w - e, o.h - e);
      ctx.strokeStyle = P.main;
      ctx.lineWidth = Math.max(1, m * 0.003);
      const g = m * 0.012;
      ctx.strokeRect(c.x - g, c.y - g, c.w + g * 2, c.h + g * 2);
      const by = c.y + c.h, mid = by + (o.h - e - by) / 2;
      const place = (o.T.title || vfont(o, 'Việt Nam', 'Vietnam')).toUpperCase();
      title(ctx, o, place, c.x, mid - m * 0.012, m * 0.06, FONT.serifUp, P.dark, null, 'left', c.w * 0.62);
      text(ctx, vfont(o, 'BƯU CHÍNH', 'POSTAGE'), c.x, mid + m * 0.04, m * 0.022, FONT.bold, P.main, null, 0, 'left');
      text(ctx, vfont(o, '5000đ', '₫5000'), c.x + c.w, mid, m * 0.05, FONT.bold, P.main, null, 0, 'right');
      const pcx = c.x + c.w - m * 0.07, pcy = c.y + m * 0.08, pr = m * 0.075;
      ctx.strokeStyle = 'rgba(30,30,45,0.55)';
      ctx.lineWidth = Math.max(1, m * 0.004);
      ctx.beginPath();
      ctx.arc(pcx, pcy, pr, 0, TAU);
      ctx.moveTo(pcx + pr * 0.78, pcy);
      ctx.arc(pcx, pcy, pr * 0.78, 0, TAU);
      ctx.stroke();
      const pm = o.T.date || place;
      text(ctx, pm, pcx, pcy, fitPx(ctx, pm, pr * 1.35, pr * 0.3, FONT.mono), FONT.mono, 'rgba(30,30,45,0.7)');
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const y = pcy - pr * 0.35 + k * pr * 0.35, x0 = pcx - pr * 1.05;
        ctx.moveTo(x0, y);
        for (let i = 1; i <= 4; i++) ctx.quadraticCurveTo(x0 - pr * (i * 0.3 - 0.15), y + (i % 2 ? -1 : 1) * pr * 0.1, x0 - pr * i * 0.3, y);
      }
      ctx.stroke();
    },
  },
  'travel-passport': {
    group: 'travel', vi: 'Dấu hộ chiếu', en: 'Passport stamps', needsText: true,
    draw(ctx, o) {
      const m = o.m, date = o.T.date || '';
      const place = (o.T.title || vfont(o, 'Việt Nam', 'Vietnam')).toUpperCase();
      const stamp = (x, y, rot, col, fn) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.5, m * 0.005);
        fn(col);
        ctx.restore();
      };
      stamp(o.w - m * 0.2, o.h - m * 0.2, -0.25, '#1E5AA8', (col) => {
        const r = m * 0.13;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, TAU);
        ctx.moveTo(r * 0.8, 0);
        ctx.arc(0, 0, r * 0.8, 0, TAU);
        ctx.moveTo(-r * 0.6, -r * 0.22);
        ctx.lineTo(r * 0.6, -r * 0.22);
        ctx.moveTo(-r * 0.6, r * 0.22);
        ctx.lineTo(r * 0.6, r * 0.22);
        ctx.stroke();
        text(ctx, vfont(o, 'NHẬP CẢNH', 'ARRIVED'), 0, -r * 0.47, r * 0.15, FONT.bold, col);
        text(ctx, place, 0, 0, fitPx(ctx, place, r * 1.25, r * 0.26, FONT.bold), FONT.bold, col);
        text(ctx, date || '★ ★ ★', 0, r * 0.45, fitPx(ctx, date || '★ ★ ★', r * 1.0, r * 0.14, FONT.mono), FONT.mono, col);
      });
      stamp(m * 0.21, m * 0.15, 0.14, '#C62828', (col) => {
        const w = m * 0.3, h = m * 0.13, k = m * 0.008;
        ctx.beginPath();
        rrect(ctx, -w / 2, -h / 2, w, h, h * 0.12);
        rrect(ctx, -w / 2 + k, -h / 2 + k, w - k * 2, h - k * 2, h * 0.08);
        ctx.stroke();
        const a = '✈  ' + vfont(o, 'KHỞI HÀNH', 'DEPARTED'), b = date || place;
        text(ctx, a, 0, -h * 0.15, fitPx(ctx, a, w * 0.8, h * 0.26, FONT.bold), FONT.bold, col);
        text(ctx, b, 0, h * 0.22, fitPx(ctx, b, w * 0.8, h * 0.2, FONT.mono), FONT.mono, col);
      });
      stamp(o.w - m * 0.43, o.h - m * 0.1, 0.2, '#2E7D32', (col) => {
        const r = m * 0.06;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * TAU) / 6;
          if (i) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.8); else ctx.moveTo(r, 0);
        }
        ctx.closePath();
        ctx.stroke();
        text(ctx, 'VISA', 0, -r * 0.15, r * 0.34, FONT.bold, col);
        text(ctx, 'OK', 0, r * 0.32, r * 0.24, FONT.mono, col);
      });
    },
  },

  // ============================== Việt Nam (thêm)
  'vn-hoian': {
    group: 'vietnam', vi: 'Phố Hội đèn lồng', en: 'Hội An lanterns',
    draw(ctx, o) {
      const m = o.m, R = rng(64);
      const cols = ['#FFC107', '#E53935', '#8E24AA', '#1E88E5', '#43A047', '#FB8C00', '#EC407A'];
      ctx.fillStyle = lin(ctx, 0, 0, 0, m * 0.3, ['rgba(40,20,0,0.35)', 'rgba(40,20,0,0)']);
      ctx.fillRect(0, 0, o.w, m * 0.3);
      ctx.fillStyle = lin(ctx, 0, o.h * 0.75, 0, o.h, ['rgba(255,170,60,0)', 'rgba(255,150,50,0.28)']);
      ctx.fillRect(0, o.h * 0.75, o.w, o.h * 0.25);
      const side = (x0, dir, n, ci) => {
        for (let i = 0; i < n; i++) {
          const x = x0 + dir * (m * 0.06 + i * m * 0.085 + R() * m * 0.02);
          const len = m * (0.04 + R() * 0.12 + (n - i) * 0.025);
          const s = m * (0.08 + R() * 0.03);
          ctx.strokeStyle = 'rgba(60,40,20,0.8)';
          ctx.lineWidth = Math.max(1, m * 0.003);
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, len);
          ctx.stroke();
          drawLantern(ctx, x, len + s * 0.75, s, cols[(i * 3 + ci) % cols.length], '#FFD54F');
        }
      };
      side(0, 1, 4, 0);
      side(o.w, -1, 4, 2);
      title(ctx, o, o.T.title || 'Hội An', m * 0.05, o.h - m * 0.08, m * 0.075, FONT.serif, '#FFE082', 'rgba(60,20,0,0.6)', 'left', o.w * 0.7);
    },
  },

  // ============================== Giáng sinh (thêm)
  'xmas-sweater': {
    group: 'christmas', vi: 'Áo len Noel', en: 'Christmas sweater',
    inset: (m) => [0.035 * m, 0.13 * m, 0.035 * m, 0.13 * m],
    draw(ctx, o) {
      const m = o.m, c = o.c;
      border(ctx, o, '#B71C1C');
      const q = c.y / 9.5;
      const motif = ['..#..', '.###.', '#####', '.###.', '..#..'];
      const band = (y0, flip) => {
        const rowY = (r) => (flip ? y0 + (8 - r) * q : y0 + r * q) + q * 0.25;
        const cols = Math.ceil(o.w / q);
        ctx.fillStyle = '#FFF8E7';
        for (const r of [1, 8]) for (let i = 0; i < cols; i += 2) ctx.fillRect(i * q + ((r === 8) ? q : 0), rowY(r), q, q);
        for (let i = 0; i < cols; i++) {
          const mx = i % 8;
          if (mx > 4) continue;
          for (let r = 0; r < 5; r++) if (motif[r][mx] === '#') ctx.fillRect(i * q, rowY(r + 3), q, q);
        }
        ctx.fillStyle = '#2E7D32';
        for (let i = 6; i < cols; i += 8) ctx.fillRect(i * q, rowY(5), q, q);
      };
      band(0, false);
      band(c.y + c.h, true);
      ctx.strokeStyle = '#FFF8E7';
      ctx.lineWidth = Math.max(1, m * 0.003);
      ctx.strokeRect(c.x, c.y, c.w, c.h);
      if (o.T.title) title(ctx, o, o.T.title, o.w / 2, c.y + c.h - m * 0.07, m * 0.065, FONT.serif);
    },
  },

  // ============================== Dễ thương (thêm)
  'cute-gingham': {
    group: 'cute', vi: 'Caro pastel', en: 'Pastel gingham',
    inset: (m) => [0.06 * m, 0.06 * m, 0.06 * m, 0.06 * m],
    draw(ctx, o) {
      const m = o.m, c = o.c, r = m * 0.035, st = m * 0.03;
      border(ctx, o, '#FFFFFF', r);
      ctx.save();
      clipBorder(ctx, o, r);
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = o.P.main;
      for (let x = 0; x < o.w; x += st * 2) ctx.fillRect(x, 0, st, o.h);
      for (let y = 0; y < o.h; y += st * 2) ctx.fillRect(0, y, o.w, st);
      ctx.restore();
      contentShadow(ctx, o, r, 0.15);
      ctx.beginPath();
      rrect(ctx, c.x, c.y, c.w, c.h, r);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = m * 0.008;
      ctx.stroke();
      ctx.save();
      ctx.translate(c.x + m * 0.012, c.y + m * 0.012);
      ctx.rotate(-0.3);
      ctx.beginPath();
      heartPath(ctx, 0, 0, m * 0.07);
      ctx.fillStyle = '#FF6F91';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = m * 0.006;
      ctx.stroke();
      ctx.restore();
      ctx.beginPath();
      starPath(ctx, c.x + c.w - m * 0.012, c.y + c.h - m * 0.012, m * 0.045, m * 0.02);
      ctx.fillStyle = '#FFD54F';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = m * 0.006;
      ctx.stroke();
      drawButterfly(ctx, c.x + c.w - m * 0.015, c.y + m * 0.01, m * 0.08, 0.3, '#B3E5FC', '#0288D1');
      if (o.T.title) title(ctx, o, o.T.title, o.w / 2, c.y + c.h - m * 0.07, m * 0.06, FONT.round, '#FFFFFF', o.P.dark);
    },
  },
  'cute-scallop': {
    group: 'cute', vi: 'Viền ren', en: 'Lace scallop',
    inset: (m) => [0.075 * m, 0.075 * m, 0.075 * m, 0.075 * m],
    draw(ctx, o) {
      const m = o.m, c = o.c, P = o.P, g = m * 0.012, rr = m * 0.02;
      border(ctx, o, P.light);
      ctx.save();
      clipBorder(ctx, o);
      ctx.fillStyle = P.main;
      ctx.globalAlpha = 0.35;
      const st = m * 0.05;
      for (let y = st / 2, row = 0; y < o.h; y += st, row++) {
        for (let x = (row % 2) * st / 2 + st / 4; x < o.w; x += st) {
          ctx.beginPath();
          heartPath(ctx, x, y, m * 0.014);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      const x0 = c.x - g, y0 = c.y - g, x1 = c.x + c.w + g, y1 = c.y + c.h + g;
      const pts = [];
      const edge = (ax, ay, bx, by) => {
        const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / (rr * 1.7)));
        for (let i = 0; i < n; i++) pts.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
      };
      edge(x0, y0, x1, y0);
      edge(x1, y0, x1, y1);
      edge(x1, y1, x0, y1);
      edge(x0, y1, x0, y0);
      ctx.beginPath();
      ctx.rect(x0, y0, x1 - x0, y1 - y0);
      for (const [x, y] of pts) { ctx.moveTo(x + rr, y); ctx.arc(x, y, rr, 0, TAU); }
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.fillStyle = P.light;
      for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(x, y, rr * 0.3, 0, TAU); ctx.fill(); }
      ctx.restore();
    },
  },
};

function hashLen(s) {
  let h = 7;
  for (const ch of String(s || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

// "28.12.2026" → "28 12 '26" (film-camera date imprint); falls back to today.
function filmDate(s) {
  const d = /(\d{1,2})\D+(\d{1,2})(?:\D+(\d{2,4}))?/.exec(s || '');
  const now = new Date();
  const dd = d ? d[1] : String(now.getDate());
  const mm = d ? d[2] : String(now.getMonth() + 1);
  const yy = (d && d[3] ? d[3] : String(now.getFullYear())).slice(-2);
  return `${dd.padStart(2, '0')} ${mm.padStart(2, '0')} '${yy}`;
}

// Ribbon bow centred at (x, y), width ≈ s.
function drawBow(ctx, x, y, s, col, dark) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  for (const sg of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(sg * 0.03, 0.05);
    ctx.lineTo(sg * 0.2, 0.42);
    ctx.lineTo(sg * 0.11, 0.37);
    ctx.lineTo(sg * 0.05, 0.44);
    ctx.closePath();
    ctx.fillStyle = dark;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(sg * 0.25, -0.35, sg * 0.55, -0.2, sg * 0.45, 0.02);
    ctx.bezierCurveTo(sg * 0.4, 0.2, sg * 0.2, 0.15, 0, 0);
    ctx.fillStyle = lin(ctx, 0, -0.3, 0, 0.2, ['#FFE3EC', col]);
    ctx.fill();
    ctx.strokeStyle = dark;
    ctx.lineWidth = 0.02;
    ctx.stroke();
  }
  ctx.beginPath();
  rrect(ctx, -0.07, -0.08, 0.14, 0.16, 0.05);
  ctx.fillStyle = col;
  ctx.fill();
  ctx.strokeStyle = dark;
  ctx.lineWidth = 0.02;
  ctx.stroke();
  ctx.restore();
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

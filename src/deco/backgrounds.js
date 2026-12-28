// Code-drawn backdrops for background replacement. Deterministic (seeded); opts.t only adds gentle motion.
import { TAU, rng, hashStr, makeCanvas, lru, lin, rad, drawBlossom, cloudPath } from './shapes.js';

function bokeh(ctx, w, h, R, n, cols, rMin, rMax, t, drift, yRange = [0, 1]) {
  const m = Math.min(w, h);
  for (let i = 0; i < n; i++) {
    const r = m * (rMin + R() * (rMax - rMin));
    const ph = R() * TAU, sp = 0.2 + R() * 0.3;
    const x = R() * w + Math.sin(t * sp + ph) * m * drift;
    const y = h * (yRange[0] + R() * (yRange[1] - yRange[0])) + Math.cos(t * sp * 0.8 + ph) * m * drift;
    const col = cols[Math.floor(R() * cols.length)];
    const a = 0.25 + R() * 0.35;
    ctx.globalAlpha = a;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = rad(ctx, x, y, r * 0.55, r, [col, `${col}00`]);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function grain(ctx, w, h, R, alpha) {
  const n = Math.round((w * h) / 500);
  ctx.fillStyle = `rgba(80,60,40,${alpha})`;
  for (let i = 0; i < n; i++) ctx.fillRect(R() * w, R() * h, 1.2, 1.2);
}

function vignette(ctx, w, h, a = 0.35) {
  ctx.fillStyle = rad(ctx, w / 2, h / 2, Math.min(w, h) * 0.35, Math.hypot(w, h) * 0.6, ['rgba(0,0,0,0)', `rgba(0,0,0,${a})`]);
  ctx.fillRect(0, 0, w, h);
}

function paper(c0, c1, blob) {
  return {
    base(ctx, w, h, R) {
      ctx.fillStyle = lin(ctx, 0, 0, w, h, [c0, c1]);
      ctx.fillRect(0, 0, w, h);
      const m = Math.min(w, h);
      for (let i = 0; i < 5; i++) {
        const x = R() * w, y = R() * h, r = m * (0.2 + R() * 0.3);
        ctx.fillStyle = rad(ctx, x, y, 0, r, [`${blob}55`, `${blob}00`]);
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      grain(ctx, w, h, R, 0.035);
      vignette(ctx, w, h, 0.08);
    },
  };
}

const BD = {
  'night-bokeh': {
    vi: 'Phố đêm', en: 'Night city bokeh',
    base(ctx, w, h) {
      ctx.fillStyle = lin(ctx, 0, 0, 0, h, ['#0B1026', '#1B1F3B', '#2A1B3D']);
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = rad(ctx, w * 0.5, h * 0.9, 0, h * 0.7, ['rgba(255,140,60,0.25)', 'rgba(255,140,60,0)']);
      ctx.fillRect(0, 0, w, h);
    },
    live(ctx, w, h, t, R) {
      bokeh(ctx, w, h, R, 34, ['#FFC107', '#FF7043', '#4FC3F7', '#F06292', '#FFF59D'], 0.025, 0.11, t, 0.02, [0.2, 1]);
    },
  },
  beach: {
    vi: 'Biển xanh', en: 'Beach',
    base(ctx, w, h, R) {
      const hz = h * 0.52;
      ctx.fillStyle = lin(ctx, 0, 0, 0, hz, ['#6EC6FF', '#BDE7FF', '#E8F7FF']);
      ctx.fillRect(0, 0, w, hz);
      const m = Math.min(w, h);
      ctx.fillStyle = rad(ctx, w * 0.75, h * 0.18, 0, m * 0.4, ['rgba(255,255,240,0.9)', 'rgba(255,255,240,0)']);
      ctx.fillRect(0, 0, w, hz);
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        cloudPath(ctx, R() * w, h * (0.08 + R() * 0.25), m * (0.2 + R() * 0.25));
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fill();
      }
      const sand = h * 0.74;
      ctx.fillStyle = lin(ctx, 0, hz, 0, sand, ['#0277BD', '#29B6F6', '#80DEEA']);
      ctx.fillRect(0, hz, w, sand - hz + 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = Math.max(1, m * 0.003);
      for (let k = 0; k < 7; k++) {
        const y = hz + (sand - hz) * (0.15 + k * 0.12);
        ctx.beginPath();
        for (let x = 0; x <= w; x += w / 24) ctx.lineTo(x, y + Math.sin(x / (m * 0.05) + k) * m * 0.004);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(0, sand);
      for (let x = 0; x <= w; x += w / 16) ctx.lineTo(x, sand + Math.sin(x / (m * 0.12)) * m * 0.015);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fillStyle = lin(ctx, 0, sand, 0, h, ['#F3E0B5', '#E9CC92']);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = m * 0.008;
      ctx.beginPath();
      for (let x = 0; x <= w; x += w / 16) ctx.lineTo(x, sand + Math.sin(x / (m * 0.12)) * m * 0.015);
      ctx.stroke();
    },
  },
  sunset: {
    vi: 'Hoàng hôn', en: 'Sunset',
    base(ctx, w, h) {
      const hz = h * 0.62, m = Math.min(w, h);
      ctx.fillStyle = lin(ctx, 0, 0, 0, hz, ['#2E1A47', '#7B2D5B', '#FF6B6B', '#FFB347']);
      ctx.fillRect(0, 0, w, hz);
      ctx.fillStyle = rad(ctx, w * 0.5, hz, 0, m * 0.6, ['rgba(255,220,150,0.8)', 'rgba(255,160,90,0)']);
      ctx.fillRect(0, 0, w, hz);
      ctx.beginPath();
      ctx.arc(w * 0.5, hz, m * 0.13, Math.PI, TAU);
      ctx.fillStyle = lin(ctx, 0, hz - m * 0.13, 0, hz, ['#FFF3C4', '#FFB74D']);
      ctx.fill();
      ctx.fillStyle = lin(ctx, 0, hz, 0, h, ['#4A3466', '#24183A']);
      ctx.fillRect(0, hz, w, h - hz);
      for (let k = 0; k < 9; k++) {
        const y = hz + m * (0.01 + k * 0.022), hw = m * (0.13 - k * 0.012);
        ctx.fillStyle = `rgba(255,200,120,${0.55 - k * 0.05})`;
        ctx.fillRect(w * 0.5 - hw, y, hw * 2, m * 0.006);
      }
    },
  },
  'paper-pink': { vi: 'Giấy hồng', en: 'Pink paper', ...paper('#FFE4EC', '#FAD0DC', '#FFFFFF') },
  'paper-mint': { vi: 'Giấy bạc hà', en: 'Mint paper', ...paper('#E3F6EE', '#C8EBDD', '#FFFFFF') },
  'paper-lilac': { vi: 'Giấy tím nhạt', en: 'Lilac paper', ...paper('#EEE6FA', '#D9CCF2', '#FFF7E0') },
  'studio-gray': {
    vi: 'Phông studio xám', en: 'Studio gray',
    base(ctx, w, h) {
      ctx.fillStyle = rad(ctx, w * 0.5, h * 0.35, 0, Math.hypot(w, h) * 0.65, ['#D9D9D9', '#9E9E9E', '#5A5A5A']);
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = lin(ctx, 0, h * 0.7, 0, h, ['rgba(0,0,0,0)', 'rgba(0,0,0,0.18)']);
      ctx.fillRect(0, h * 0.7, w, h * 0.3);
    },
  },
  'garden-bokeh': {
    vi: 'Vườn xanh', en: 'Garden bokeh',
    base(ctx, w, h) {
      ctx.fillStyle = lin(ctx, w, 0, 0, h, ['#C5E1A5', '#66BB6A', '#1B5E20']);
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = rad(ctx, w * 0.8, h * 0.1, 0, Math.min(w, h) * 0.7, ['rgba(255,250,210,0.7)', 'rgba(255,250,210,0)']);
      ctx.fillRect(0, 0, w, h);
    },
    live(ctx, w, h, t, R) {
      bokeh(ctx, w, h, R, 30, ['#DCEDC8', '#FFF59D', '#A5D6A7', '#FFFFFF'], 0.03, 0.12, t, 0.015);
    },
  },
  'tet-red-gold': {
    vi: 'Tết đỏ vàng', en: 'Tết red & gold',
    base(ctx, w, h, R) {
      const m = Math.min(w, h);
      ctx.fillStyle = rad(ctx, w * 0.5, h * 0.45, 0, Math.hypot(w, h) * 0.6, ['#E53935', '#B71C1C', '#6D0000']);
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255,213,79,0.13)';
      ctx.lineWidth = m * 0.004;
      const s = m * 0.12;
      for (let y = 0; y < h + s; y += s * 0.6) {
        for (let x = ((y / (s * 0.6)) % 2) * s * 0.5; x < w + s; x += s) {
          ctx.beginPath();
          ctx.arc(x, y, s * 0.3, Math.PI, TAU);
          ctx.arc(x, y, s * 0.18, TAU, Math.PI, true);
          ctx.stroke();
        }
      }
      bokeh(ctx, w, h, R, 18, ['#FFD54F', '#FFECB3'], 0.02, 0.07, 0, 0);
      for (let i = 0; i < 9; i++) drawBlossom(ctx, R() * w, R() * h, m * (0.025 + R() * 0.03), 'mai', R() * TAU);
    },
  },
  'starry-sky': {
    vi: 'Trời sao', en: 'Starry sky',
    base(ctx, w, h, R) {
      ctx.fillStyle = lin(ctx, 0, 0, 0, h, ['#020111', '#191654', '#3A1C71']);
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w * 0.5, h * 0.45);
      ctx.rotate(-0.5);
      ctx.scale(1, 0.25);
      const r = Math.hypot(w, h) * 0.5;
      ctx.fillStyle = rad(ctx, 0, 0, 0, r, ['rgba(180,170,255,0.22)', 'rgba(180,170,255,0)']);
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.restore();
      const n = Math.round((w * h) / 2500);
      for (let i = 0; i < n; i++) {
        ctx.globalAlpha = 0.2 + R() * 0.6;
        ctx.fillStyle = '#FFFFFF';
        const s = 0.6 + R() * 1.4;
        ctx.fillRect(R() * w, R() * h, s, s);
      }
      ctx.globalAlpha = 1;
    },
    live(ctx, w, h, t, R) {
      const m = Math.min(w, h);
      for (let i = 0; i < 28; i++) {
        const x = R() * w, y = R() * h, ph = R() * TAU;
        const a = 0.4 + 0.6 * Math.max(0, Math.sin(t * 2 + ph));
        const r = m * (0.004 + R() * 0.006);
        ctx.globalAlpha = a;
        ctx.fillStyle = rad(ctx, x, y, 0, r * 3, ['#FFFFFF', 'rgba(255,255,255,0)']);
        ctx.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
      }
      ctx.globalAlpha = 1;
    },
  },
};

export const BACKDROPS = Object.entries(BD).map(([id, b]) => ({ id, name: { vi: b.vi, en: b.en } }));

const cache = lru(3);

// Fills w×h fully. opts = { t } (seconds) for gentle motion on bokeh/stars.
export function drawBackdrop(ctx, id, w, h, opts = {}) {
  const b = BD[id] || BD['studio-gray'];
  const seed = hashStr(id);
  const key = `${id}|${w}|${h}`;
  let bmp = cache.get(key);
  if (bmp === undefined) {
    bmp = makeCanvas(w, h);
    if (bmp) b.base(bmp.getContext('2d'), w, h, rng(seed));
    cache.set(key, bmp);
  }
  ctx.save();
  if (bmp) ctx.drawImage(bmp, 0, 0, w, h);
  else b.base(ctx, w, h, rng(seed));
  if (b.live) b.live(ctx, w, h, opts.t || 0, rng(seed ^ 0x9e3779b9));
  ctx.restore();
}

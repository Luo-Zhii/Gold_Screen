// Suggest frame / stickers / AR sticker / backdrop from scene + date, and place stickers in empty areas.

// Tết Nguyên Đán (mùng 1) and Tết Trung thu (15/8 âm lịch), Gregorian dates [month(1-12), day].
const TET = { 2025: [1, 29], 2026: [2, 17], 2027: [2, 6], 2028: [1, 26], 2029: [2, 13], 2030: [2, 3], 2031: [1, 23], 2032: [2, 11], 2033: [1, 31], 2034: [2, 19], 2035: [2, 8] };
const TRUNG_THU = { 2025: [10, 6], 2026: [9, 25], 2027: [9, 15], 2028: [10, 3], 2029: [9, 22], 2030: [9, 12], 2031: [10, 1], 2032: [9, 19], 2033: [9, 8], 2034: [9, 27], 2035: [9, 16] };
const DAY = 86400000;

function daysFrom(date, md, year) {
  const ref = Date.UTC(year, md[0] - 1, md[1]);
  const d = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((d - ref) / DAY);
}

export function season(date = new Date()) {
  const y = date.getFullYear(), mo = date.getMonth() + 1, d = date.getDate();
  const tet = TET[y] || [2, 5];
  const dt = daysFrom(date, tet, y);
  if (dt >= -21 && dt <= 15) return 'tet';
  const nextTet = TET[y + 1] || [2, 5];
  if (mo === 12 && daysFrom(date, nextTet, y + 1) >= -21 && d > 26) return 'tet';
  const tt = TRUNG_THU[y] || [9, 20];
  const dm = daysFrom(date, tt, y);
  if (dm >= -14 && dm <= 3) return 'midautumn';
  if (mo === 12 && d <= 26) return 'christmas';
  if (mo === 2 && d >= 10 && d <= 14) return 'love';
  if ((mo === 3 && d >= 7 && d <= 8) || (mo === 10 && d >= 19 && d <= 20)) return 'women';
  return null;
}

const isFace = (scene) => scene === 'portrait' || scene === 'selfie' || scene === 'group';

// scene: portrait|group|selfie|landscape|object|food|architecture|night|other
export function suggestDeco({ scene = 'other', people = 0, date = new Date(), place } = {}) {
  const s = season(date);
  const face = isFace(scene) || people > 0;
  if (s === 'tet') {
    return {
      frame: people >= 2 ? 'tet-cau-doi' : scene === 'landscape' ? 'tet-dao' : 'tet-mai',
      stickers: ['hoa-mai', 'lixi', 'lantern'],
      ar: face ? 'flower-crown' : null,
    };
  }
  if (s === 'midautumn') {
    return {
      frame: scene === 'landscape' || scene === 'night' ? 'trungthu-moon' : 'trungthu-lanterns',
      stickers: ['star-lantern', 'mooncake', 'moon'],
      ar: face ? 'sparkles' : null,
    };
  }
  if (s === 'christmas') {
    return {
      frame: face ? 'xmas-snow' : 'xmas-lights',
      stickers: ['xmas-tree', 'gift', 'snowflake'],
      ar: face ? 'santa-hat' : null,
    };
  }
  if (s === 'love' || s === 'women') {
    return {
      frame: people === 2 ? 'love-letter' : 'love-hearts',
      stickers: s === 'women' ? ['hoa-dao', 'heart', 'bow'] : ['heart', 'badge-love', 'hearts-trio'],
      ar: face ? 'blush' : null,
    };
  }
  switch (scene) {
    case 'selfie':
      return { frame: 'cute-clouds', stickers: ['hearts-trio', 'sparkles', 'emoji-heart-eyes'], ar: 'blush' };
    case 'group':
      return { frame: 'film-strip', stickers: ['star', 'emoji-party', 'sparkles'], ar: null };
    case 'portrait':
      if (people === 2) return { frame: 'love-letter', stickers: ['heart', 'badge-love'], ar: null };
      return { frame: 'polaroid', stickers: ['sparkles', 'badge-ootd'], ar: null };
    case 'landscape':
      return { frame: place ? 'travel-postcard' : 'thin-white', stickers: ['plane', 'pin', 'sun'], ar: null };
    case 'architecture':
      return { frame: place ? 'travel-pin' : 'thin-white', stickers: ['pin', 'camera'], ar: null };
    case 'food':
      return { frame: 'cute-candy', stickers: ['emoji-noodles', 'sparkles', 'heart'], ar: null };
    case 'object':
      return { frame: 'rounded-card', stickers: ['sparkles', 'arrow'], ar: null };
    case 'night':
      return { frame: 'gradient-glow', stickers: ['moon', 'star', 'sparkles'], ar: null };
    default:
      return { frame: 'rounded-card', stickers: ['sparkles'], ar: null };
  }
}

export function suggestBackdrop({ scene = 'other', date = new Date() } = {}) {
  const s = season(date);
  if (s === 'tet') return 'tet-red-gold';
  if (s === 'midautumn') return 'starry-sky';
  if (s === 'christmas') return 'night-bokeh';
  const mo = date.getMonth() + 1;
  switch (scene) {
    case 'selfie': return 'paper-pink';
    case 'group': return 'garden-bokeh';
    case 'portrait': return 'studio-gray';
    case 'landscape': return mo >= 4 && mo <= 9 ? 'beach' : 'sunset';
    case 'architecture': return 'sunset';
    case 'food': case 'object': return 'paper-mint';
    case 'night': return 'night-bokeh';
    default: return 'paper-lilac';
  }
}

// Positions for n stickers in empty, low-saliency areas, away from faces and edges.
// Returns [{cx, cy, size, rot}] normalised: cx, cy in 0..1 of the frame, size = fraction of frame WIDTH.
// faces: [{x,y,w,h}] normalised; saliency: { width, height, data: Float32Array 0..1 } (optional).
export function placeStickers(n, { w, h, faces = [], saliency } = {}) {
  if (!n || !w || !h) return [];
  const ar = w / h;
  const size = ar < 1 ? 0.2 : 0.13;
  const hx = size / 2, hy = (size * ar) / 2;
  const margin = 0.035;
  const G = 14;
  const sal = (x, y) => {
    if (!saliency) return 0;
    const { width: sw, height: sh, data } = saliency;
    let s = 0;
    for (const [dx, dy] of [[0, 0], [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
      const px = Math.min(sw - 1, Math.max(0, Math.round((x + dx * hx) * (sw - 1))));
      const py = Math.min(sh - 1, Math.max(0, Math.round((y + dy * hy) * (sh - 1))));
      s += data[py * sw + px] || 0;
    }
    return s / 5;
  };
  const cands = [];
  for (let gy = 0; gy < G; gy++) {
    for (let gx = 0; gx < G; gx++) {
      const x = margin + hx + ((1 - 2 * (margin + hx)) * (gx + 0.5)) / G;
      const y = margin + hy + ((1 - 2 * (margin + hy)) * (gy + 0.5)) / G;
      let cost = sal(x, y) * 3;
      for (const f of faces) {
        const ex = f.w * 0.35, ey = f.h * 0.35;
        const dx = Math.max(f.x - ex - (x + hx), x - hx - (f.x + f.w + ex), 0);
        const dy = Math.max(f.y - ey - (y + hy), y - hy - (f.y + f.h + ey), 0);
        const d = Math.hypot(dx, dy / ar);
        cost += d === 0 ? 10 : Math.exp(-d / 0.06) * 2;
      }
      const cxd = Math.abs(x - 0.5), cyd = Math.abs(y - 0.5);
      cost += (0.5 - Math.max(cxd, cyd)) * 0.8; // prefer the outer ring, not the centre
      cands.push({ x, y, cost });
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    let best = null;
    for (const c of cands) {
      let cost = c.cost;
      for (const p of out) {
        const d = Math.hypot(c.x - p.cx, (c.y - p.cy) / ar);
        cost += d < size * 1.1 ? 20 : Math.exp(-d / 0.15) * 1.5;
      }
      if (!best || cost < best.cost) best = { ...c, cost };
    }
    if (!best) break;
    const rot = (((i * 0.618) % 1) - 0.5) * 0.5;
    out.push({ cx: best.x, cy: best.y, size: size * (1 - (i % 3) * 0.12), rot });
  }
  return out;
}

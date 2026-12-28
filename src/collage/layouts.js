// Collage layouts as data. cells(n, ar, orients) → cells normalised to the output (before gaps).
// ar = output width / height (number). orients = per photo 'p' | 'l' | 's'.
// Cell: { x, y, w, h, weight, rot?, style?: 'polaroid' | 'film' | 'circle' | null, poly?: [[x,y]...], free?: true }
//   poly  = clip polygon (normalised output coords) for diagonal/circle cells; x/y/w/h is its bounding box.
//   free  = floating cell (scatter, film, cards, circle): no gap inset is applied to it.
// Layout: { id, name, min, max, ok?(n), prior?(n, ar) (lower = preferred), deco?(n, ar) → [{type:'film', x,y,w,h, vertical}] }

const PA = { p: 0.75, l: 4 / 3, s: 1 };
export const photoAr = (o) => PA[o] || 1;

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 1; };

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const C = (x, y, w, h, weight = w * h, extra) => ({ x, y, w, h, weight, ...extra });

// Best rows × cols for n cells in an area whose pixel aspect is areaAr, for photos of aspect pa.
function bestGrid(n, areaAr, pa) {
  let best = null;
  for (let r = 1; r <= n; r++) {
    const c = Math.ceil(n / r);
    if (r * c - n >= c) continue;
    const cost = Math.abs(Math.log((areaAr * r) / c / pa)) + (r * c - n) * 0.12;
    if (!best || cost < best.cost) best = { r, c, cost };
  }
  return best;
}

// n cells in rect (x,y,w,h); last row widened to fill.
function gridIn(n, x, y, w, h, ar, pa, rc) {
  const { r, c } = rc || bestGrid(n, (w / h) * ar, pa);
  const out = [];
  for (let i = 0; i < r; i++) {
    const cnt = i === r - 1 ? n - c * (r - 1) : c;
    for (let j = 0; j < cnt; j++) out.push(C(x + (w * j) / cnt, y + (h * i) / r, w / cnt, h / r));
  }
  return out;
}

function stack(fracs, x, y, w, h, vertical) {
  const tot = fracs.reduce((a, b) => a + b, 0);
  let acc = 0;
  return fracs.map((f) => {
    const s = acc / tot, e = (acc + f) / tot;
    acc += f;
    return vertical ? C(x, y + h * s, w, h * (e - s)) : C(x + w * s, y, w * (e - s), h);
  });
}

const tr = (cells) => cells.map((c) => ({ ...c, x: c.y, y: c.x, w: c.h, h: c.w, poly: c.poly && c.poly.map(([a, b]) => [b, a]) }));
const heroW = (cells, k = 3) => { cells[0].weight *= k; return cells; };
const bbox = (poly) => {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};
const polyCell = (poly, weight) => { const b = bbox(poly); return { ...b, weight: weight ?? b.w * b.h, poly }; };

// Polaroid-style scatter. cover = share of area covered by cards; hero (index of slot nearest centre) drawn last & bigger.
function scatter(n, ar, cover, seed, jitter) {
  const total = ar >= 1 ? ar : 1 / ar;
  const s = Math.sqrt((cover * total) / (1.2 * n));
  const cw = ar >= 1 ? s / ar : s, ch = ar >= 1 ? 1.2 * s : 1.2 * s * ar;
  const slots = gridIn(n, 0.04, 0.04, 0.92, 0.92, ar, 0.83);
  const R = rng(seed);
  const rots = [-0.12, 0.08, -0.05, 0.11, -0.09, 0.06, -0.03, 0.1, -0.07];
  let hero = 0, hd = Infinity;
  slots.forEach((sl, i) => {
    const d = Math.hypot(sl.x + sl.w / 2 - 0.5, sl.y + sl.h / 2 - 0.5);
    if (d < hd) { hd = d; hero = i; }
  });
  const cells = slots.map((sl, i) => {
    const k = i === hero ? 1.15 : 1;
    const w = cw * k, h = ch * k;
    const cx = Math.min(1 - w / 2 - 0.02, Math.max(w / 2 + 0.02, sl.x + sl.w / 2 + (R() - 0.5) * jitter));
    const cy = Math.min(1 - h / 2 - 0.02, Math.max(h / 2 + 0.02, sl.y + sl.h / 2 + (R() - 0.5) * jitter));
    return C(cx - w / 2, cy - h / 2, w, h, i === hero ? 2.5 : 1, { rot: rots[i % rots.length] * (i === hero ? 0.4 : 1), style: 'polaroid', free: true });
  });
  const h0 = cells.splice(hero, 1)[0];
  cells.push(h0);
  return cells;
}

function film(n, vertical) {
  const sw = 0.7, sx = (1 - sw) / 2, g = 0.025;
  const win = (1 - (n + 1) * g) / n;
  const cells = [];
  for (let i = 0; i < n; i++) cells.push(C(sx + sw * 0.12, g + i * (win + g), sw * 0.76, win, 1, { style: 'film', free: true }));
  cells[0].weight = 1.2;
  return vertical ? cells : tr(cells);
}

const BENTO = {
  4: [[0, 0, 0.6, 0.6], [0.6, 0, 0.4, 0.35], [0.6, 0.35, 0.4, 0.65], [0, 0.6, 0.6, 0.4]],
  5: [[0, 0, 0.55, 0.5], [0.55, 0, 0.45, 0.3], [0.55, 0.3, 0.45, 0.45], [0, 0.5, 0.55, 0.5], [0.55, 0.75, 0.45, 0.25]],
  6: [[0, 0, 0.62, 0.42], [0.62, 0, 0.38, 0.42], [0, 0.42, 0.38, 0.33], [0.38, 0.42, 0.62, 0.33], [0, 0.75, 0.5, 0.25], [0.5, 0.75, 0.5, 0.25]],
  7: [[0, 0, 0.5, 0.36], [0.5, 0, 0.5, 0.24], [0.5, 0.24, 0.5, 0.24], [0, 0.36, 0.5, 0.28], [0.5, 0.48, 0.5, 0.28], [0, 0.64, 0.5, 0.36], [0.5, 0.76, 0.5, 0.24]],
};

const PYRAMID = { 3: [[1, 2], [0.55, 0.45]], 4: [[1, 3], [0.58, 0.42]], 5: [[2, 3], [0.5, 0.5]], 6: [[1, 2, 3], [0.4, 0.32, 0.28]] };

export const LAYOUTS = [
  { id: 'grid', name: { vi: 'Lưới đều', en: 'Even grid' }, min: 2, max: 9, prior: () => -0.05,
    cells: (n, ar, o) => gridIn(n, 0, 0, 1, 1, ar, median(o.map(photoAr))) },
  { id: 'columns', name: { vi: 'Cột dọc', en: 'Columns' }, min: 2, max: 4,
    cells: (n) => stack(Array(n).fill(1), 0, 0, 1, 1, false) },
  { id: 'rows', name: { vi: 'Xếp tầng', en: 'Stacked rows' }, min: 2, max: 4,
    cells: (n) => stack(Array(n).fill(1), 0, 0, 1, 1, true) },
  { id: 'split', name: { vi: 'Một to một nhỏ', en: 'Big & small' }, min: 2, max: 2,
    cells: (n, ar) => heroW(stack([2, 1], 0, 0, 1, 1, ar <= 1), 1.5) },
  { id: 'hero-left', name: { vi: 'Ảnh chính bên trái', en: 'Hero left' }, min: 3, max: 7,
    cells: (n, ar, o) => {
      const hw = n >= 6 ? 0.5 : 0.6, k = n - 1;
      const rest = k <= 3 ? stack(Array(k).fill(1), hw, 0, 1 - hw, 1, true) : gridIn(k, hw, 0, 1 - hw, 1, ar, median(o.map(photoAr)));
      return heroW([C(0, 0, hw, 1), ...rest]);
    } },
  { id: 'hero-right', name: { vi: 'Ảnh chính bên phải', en: 'Hero right' }, min: 3, max: 5, prior: () => 0.04,
    cells: (n) => heroW([C(0.4, 0, 0.6, 1), ...stack(Array(n - 1).fill(1), 0, 0, 0.4, 1, true)]) },
  { id: 'hero-top', name: { vi: 'Ảnh chính phía trên', en: 'Hero top' }, min: 3, max: 7,
    cells: (n, ar, o) => {
      const hh = n >= 5 ? 0.55 : 0.6, k = n - 1;
      const rest = k <= 3 ? stack(Array(k).fill(1), 0, hh, 1, 1 - hh, false) : gridIn(k, 0, hh, 1, 1 - hh, ar, median(o.map(photoAr)));
      return heroW([C(0, 0, 1, hh), ...rest]);
    } },
  { id: 'hero-bottom', name: { vi: 'Ảnh chính phía dưới', en: 'Hero bottom' }, min: 3, max: 5, prior: () => 0.04,
    cells: (n) => heroW([C(0, 0.4, 1, 0.6), ...stack(Array(n - 1).fill(1), 0, 0, 1, 0.4, false)]) },
  { id: 'hero-corner', name: { vi: 'Ảnh chính góc chữ L', en: 'Hero corner' }, min: 6, max: 8, ok: (n) => n === 6 || n === 8,
    cells: (n) => {
      const k = n === 6 ? 3 : 4, u = 1 / k;
      const cells = [C(0, 0, u * (k - 1), u * (k - 1))];
      for (let i = 0; i < k - 1; i++) cells.push(C(u * (k - 1), u * i, u, u));
      for (let j = 0; j < k; j++) cells.push(C(u * j, u * (k - 1), u, u));
      return heroW(cells, 2);
    } },
  { id: 'magazine', name: { vi: 'Tạp chí', en: 'Magazine' }, min: 3, max: 8,
    cells: (n, ar) => {
      const a = Math.ceil(n / 2), b = n - a;
      const pat = [1.3, 0.8, 1.1, 0.9];
      const L = stack(pat.slice(0, a), 0, 0, 0.55, 1, true);
      const R = stack(pat.slice(0, b).reverse(), 0.55, 0, 0.45, 1, true);
      const cells = heroW([...L, ...R], 1.6);
      return ar <= 1 ? cells : tr(cells);
    } },
  { id: 'masonry', name: { vi: 'Gạch so le', en: 'Masonry' }, min: 3, max: 9,
    cells: (n, ar, o) => {
      const cols = (n <= 4 ? 2 : 3) + (ar > 1.2 ? 1 : 0);
      const colH = Array(cols).fill(0), items = Array.from({ length: cols }, () => []);
      o.slice(0, n).forEach((or, i) => {
        const j = colH.indexOf(Math.min(...colH));
        const h = 1 / photoAr(or);
        items[j].push({ i, h });
        colH[j] += h;
      });
      const out = Array(n);
      items.forEach((col, j) => {
        let y = 0;
        const tot = col.reduce((s, it) => s + it.h, 0) || 1;
        for (const it of col) { out[it.i] = C(j / cols, y, 1 / cols, it.h / tot); y += it.h / tot; }
      });
      if (out.some((c) => !c)) return null;
      return out;
    } },
  { id: 'justified', name: { vi: 'Hàng tự cân', en: 'Justified rows' }, min: 2, max: 9,
    cells: (n, ar, o) => {
      const pa = o.slice(0, n).map(photoAr);
      let best = null;
      for (let R = 1; R <= n; R++) {
        const tot = pa.reduce((s, v) => s + v, 0);
        const rows = [];
        let cur = [], acc = 0;
        pa.forEach((v, i) => {
          cur.push(i);
          acc += v;
          if (rows.length < R - 1 && acc >= (tot / R) * (rows.length + 1) - v / 2 && i < n - 1) { rows.push(cur); cur = []; }
        });
        rows.push(cur);
        if (rows.some((r) => !r.length)) continue;
        const hs = rows.map((r) => 1 / r.reduce((s, i) => s + pa[i], 0));
        const cost = Math.abs(Math.log(hs.reduce((s, h) => s + h, 0) * ar));
        if (!best || cost < best.cost) best = { cost, rows, hs };
      }
      const H = best.hs.reduce((s, h) => s + h, 0);
      const out = Array(n);
      let y = 0;
      best.rows.forEach((r, k) => {
        const h = best.hs[k] / H, S = r.reduce((s, i) => s + pa[i], 0);
        let x = 0;
        for (const i of r) { out[i] = C(x, y, pa[i] / S, h); x += pa[i] / S; }
        y += h;
      });
      return out;
    } },
  { id: 'bento', name: { vi: 'Hộp bento', en: 'Bento' }, min: 4, max: 7,
    cells: (n, ar) => {
      const cells = heroW(BENTO[n].map(([x, y, w, h]) => C(x, y, w, h)), 1.5);
      return ar <= 1 ? cells : tr(cells);
    } },
  { id: 'pyramid', name: { vi: 'Kim tự tháp', en: 'Pyramid' }, min: 3, max: 6, prior: () => 0.03,
    cells: (n, ar) => {
      const [counts, hs] = PYRAMID[n];
      const cells = [];
      let y = 0;
      counts.forEach((k, i) => { cells.push(...stack(Array(k).fill(1), 0, y, 1, hs[i], false)); y += hs[i]; });
      heroW(cells, counts[0] === 1 ? 2 : 1.3);
      return ar <= 1 ? cells : tr(cells);
    } },
  { id: 'center-hero', name: { vi: 'Ảnh chính ở giữa', en: 'Centre hero' }, min: 5, max: 9,
    cells: (n, ar) => {
      const t = Math.floor((n - 1) / 2), b = n - 1 - t;
      const cells = [C(0, 0.2, 1, 0.6), ...stack(Array(t).fill(1), 0, 0, 1, 0.2, false), ...stack(Array(b).fill(1), 0, 0.8, 1, 0.2, false)];
      heroW(cells, 3);
      return ar <= 1 ? cells : tr(cells);
    } },
  { id: 'circle-center', name: { vi: 'Ảnh tròn ở giữa', en: 'Circle centre' }, min: 3, max: 5, ok: (n) => n === 3 || n === 5, prior: () => 0.1,
    cells: (n, ar) => {
      const bg = n === 3 ? stack([1, 1], 0, 0, 1, 1, ar <= 1) : gridIn(4, 0, 0, 1, 1, ar, 1, { r: 2, c: 2 });
      const w = ar >= 1 ? 0.56 / ar : 0.56, h = ar >= 1 ? 0.56 : 0.56 * ar;
      const poly = [];
      for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2; poly.push([0.5 + (Math.cos(a) * w) / 2, 0.5 + (Math.sin(a) * h) / 2]); }
      return [...bg, { ...polyCell(poly, 4), style: 'circle', free: true }];
    } },
  { id: 'diagonal', name: { vi: 'Chéo đôi', en: 'Diagonal split' }, min: 2, max: 2, prior: () => 0.08,
    cells: (n, ar) => {
      const cells = [polyCell([[0, 0], [1, 0], [1, 0.4], [0, 0.6]]), polyCell([[0, 0.6], [1, 0.4], [1, 1], [0, 1]])];
      return ar <= 1 ? cells : tr(cells);
    } },
  { id: 'slant', name: { vi: 'Ba dải nghiêng', en: 'Slanted bands' }, min: 3, max: 3, prior: () => 0.12,
    cells: (n, ar) => {
      const a = [0.4, 0.27], b = [0.73, 0.6];
      const cells = [
        polyCell([[0, 0], [a[0], 0], [a[1], 1], [0, 1]]),
        polyCell([[a[0], 0], [b[0], 0], [b[1], 1], [a[1], 1]]),
        polyCell([[b[0], 0], [1, 0], [1, 1], [b[1], 1]]),
      ];
      return ar >= 1 ? cells : tr(cells);
    } },
  { id: 'polaroid', name: { vi: 'Ảnh polaroid rải', en: 'Polaroid scatter' }, min: 2, max: 6, prior: () => 0.08,
    cells: (n, ar) => scatter(n, ar, 0.55, n * 7 + 1, 0.06) },
  { id: 'scrapbook', name: { vi: 'Sổ lưu niệm', en: 'Scrapbook' }, min: 4, max: 9, prior: () => 0.12,
    cells: (n, ar) => scatter(n, ar, 0.85, n * 13 + 5, 0.03) },
  { id: 'film-v', name: { vi: 'Cuộn phim dọc', en: 'Film strip (vertical)' }, min: 2, max: 5, prior: (n, ar) => (ar < 0.9 ? 0.02 : 2),
    deco: () => [{ type: 'film', x: 0.15, y: 0, w: 0.7, h: 1, vertical: true }],
    cells: (n) => film(n, true) },
  { id: 'film-h', name: { vi: 'Cuộn phim ngang', en: 'Film strip (horizontal)' }, min: 2, max: 5, prior: (n, ar) => (ar > 1.1 ? 0.02 : 2),
    deco: () => [{ type: 'film', x: 0, y: 0.15, w: 1, h: 0.7, vertical: false }],
    cells: (n) => film(n, false) },
  { id: 'story-cards', name: { vi: 'Thẻ xếp dọc', en: 'Story cards' }, min: 2, max: 4, prior: (n, ar) => (ar < 0.9 ? 0.06 : 2),
    cells: (n) => {
      const g = 0.035, ch = (1 - g * (n + 1)) / n, rots = [-0.03, 0.025, -0.02, 0.03];
      return Array.from({ length: n }, (_, i) => C(i % 2 ? 0.12 : 0.04, g + i * (ch + g), 0.84, ch, i === 0 ? 1.3 : 1, { rot: rots[i], free: true }));
    } },
];

export const LAYOUT_BY_ID = Object.fromEntries(LAYOUTS.map((l) => [l.id, l]));

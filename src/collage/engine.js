// Collage engine: layout choice, photo↔cell assignment, smart crops, rendering and hit testing.
import { LAYOUTS, LAYOUT_BY_ID, photoAr } from './layouts.js';
import { paletteFromImage } from '../deco/palette.js';
import { rrect } from '../deco/shapes.js';
import { clamp, srcSize } from '../util.js';

export const OUT_ASPECTS = ['1:1', '4:5', '9:16', '16:9'];
export const ASPECT_RATIO = { '1:1': 1, '4:5': 4 / 5, '9:16': 9 / 16, '16:9': 16 / 9 };
const ASPECT_BIAS = { '4:5': 0, '1:1': 0.03, '9:16': 0.06, '16:9': 0.08 };
const GAP = { none: 0, thin: 0.008, thick: 0.025 };
const RADIUS = { none: 0, thin: 0.006, thick: 0.014 };

export const orientOf = (p) => { const a = p.w / p.h; return a > 1.1 ? 'l' : a < 0.9 ? 'p' : 's'; };
const toRatio = (a) => (typeof a === 'number' ? a : ASPECT_RATIO[a] || 1);
const logGap = (a, b) => Math.abs(Math.log(a / b));

// Polaroid photo window inside its card (px or normalised, same units).
function polaroidWindow(c) {
  const b = c.w * 0.055, bb = c.w * 0.2;
  return { x: c.x + b, y: c.y + b, w: c.w - 2 * b, h: Math.max(1e-6, c.h - b - bb) };
}

// Pixel aspect of a normalised cell's photo window.
function cellAspect(c, ar) {
  const win = c.style === 'polaroid' ? polaroidWindow(c) : c;
  return (win.w / win.h) * ar;
}

// ------------------------------------------------------------------ assignment
// Photo index per cell. Higher score → higher-weight cell; photo aspect close to cell aspect.
// cells may be normalised (pass ar) or in px (ar = 1).
export function assign(cells, photos, ar = 1) {
  const n = Math.min(cells.length, photos.length);
  const maxW = Math.max(...cells.slice(0, n).map((c) => c.weight || 1));
  const val = (ci, pi) => {
    const c = cells[ci], p = photos[pi];
    const wn = (c.weight || 1) / maxW;
    return 2.5 * wn * ((p.score ?? 50) / 100) - logGap(p.w / p.h, cellAspect(c, ar));
  };
  const byWeight = [...Array(n).keys()].sort((a, b) => (cells[b].weight || 1) - (cells[a].weight || 1));
  const order = Array(n).fill(-1);
  const used = new Set();
  for (const ci of byWeight) {
    let best = -1, bv = -Infinity;
    for (let pi = 0; pi < n; pi++) {
      if (used.has(pi)) continue;
      const v = val(ci, pi);
      if (v > bv) { bv = v; best = pi; }
    }
    order[ci] = best;
    used.add(best);
  }
  // 2-opt improvement
  for (let it = 0, improved = true; improved && it < 40; it++) {
    improved = false;
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        const cur = val(a, order[a]) + val(b, order[b]);
        const sw = val(a, order[b]) + val(b, order[a]);
        if (sw > cur + 1e-9) { [order[a], order[b]] = [order[b], order[a]]; improved = true; }
      }
    }
  }
  return order;
}

// ------------------------------------------------------------------ choosing layouts
function layoutCost(L, n, ar, orients) {
  if (n < L.min || n > L.max || (L.ok && !L.ok(n))) return Infinity;
  const cells = L.cells(n, ar, orients);
  if (!cells || cells.length !== n) return Infinity;
  const photos = orients.map((o) => ({ w: photoAr(o), h: 1, score: 50 }));
  const ord = assign(cells, photos, ar);
  let loss = 0, tiny = 0;
  cells.forEach((c, i) => {
    loss += logGap(photos[ord[i]].w, cellAspect(c, ar));
    if (c.w * c.h < 0.035) tiny += 0.3;
  });
  return loss / n + tiny + (L.prior ? L.prior(n, ar) : 0);
}

// Layout ids that fit, best first.
export function layoutsFor(n, aspect, orients = []) {
  const ar = toRatio(aspect);
  const o = Array.from({ length: n }, (_, i) => orients[i] || 's');
  const ids = LAYOUTS.map((L) => ({ id: L.id, c: layoutCost(L, n, ar, o) }))
    .filter((x) => x.c < 1.5)
    .sort((a, b) => a.c - b.c)
    .map((x) => x.id);
  if (!ids.includes('grid')) ids.push('grid'); // always at least one choice
  return ids;
}

export function suggestAspect(photos) {
  const o = photos.map(orientOf);
  let best = '4:5', bc = Infinity;
  for (const a of OUT_ASPECTS) {
    const ar = ASPECT_RATIO[a];
    let c = Infinity;
    for (const L of LAYOUTS) c = Math.min(c, layoutCost(L, o.length, ar, o));
    c += ASPECT_BIAS[a];
    if (c < bc) { bc = c; best = a; }
  }
  return best;
}

// ------------------------------------------------------------------ smart crop
const subjCache = new WeakMap();

// Attention point + must-keep region (normalised photo coords).
function subjectOf(photo) {
  if (subjCache.has(photo)) return subjCache.get(photo);
  let s;
  const faces = photo.faces || [];
  if (faces.length) {
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0, sx = 0, sy = 0, sw = 0;
    for (const f of faces) {
      x0 = Math.min(x0, f.x - f.w * 0.3);
      x1 = Math.max(x1, f.x + f.w * 1.3);
      y0 = Math.min(y0, f.y - f.h * 0.55);
      y1 = Math.max(y1, f.y + f.h * 1.15);
      const a = f.w * f.h;
      sx += (f.x + f.w / 2) * a;
      sy += (f.y + f.h * 0.4) * a;
      sw += a;
    }
    s = { pt: [sx / sw, sy / sw], req: [clamp(x0, 0, 1), clamp(y0, 0, 1), clamp(x1, 0, 1), clamp(y1, 0, 1)], face: true, n: faces.length };
  } else if (photo.subject) {
    s = { pt: [photo.subject.x, photo.subject.y], req: null, face: false };
  } else if (photo.saliency && photo.saliency.data) {
    const { width: W, height: H, data } = photo.saliency;
    let sx = 0, sy = 0, sw = 0, vx = 0, vy = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = data[y * W + x];
      const q = v * v;
      sx += q * (x + 0.5) / W; sy += q * (y + 0.5) / H; sw += q;
    }
    if (sw > 0) {
      const cx = sx / sw, cy = sy / sw;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const q = data[y * W + x] ** 2;
        vx += q * ((x + 0.5) / W - cx) ** 2; vy += q * ((y + 0.5) / H - cy) ** 2;
      }
      const dx = Math.sqrt(vx / sw) * 1.1, dy = Math.sqrt(vy / sw) * 1.1;
      s = { pt: [cx, cy], req: [clamp(cx - dx, 0, 1), clamp(cy - dy, 0, 1), clamp(cx + dx, 0, 1), clamp(cy + dy, 0, 1)], face: false };
    }
  }
  if (!s) s = { pt: [0.5, 0.45], req: null, face: false };
  subjCache.set(photo, s);
  return s;
}

// Returns { crop, auto } in normalised photo coords; auto = crop position before the user's pan.
function cropInfo(photo, A, pan) {
  const pw = photo.w, ph = photo.h;
  let cw, ch;
  if (pw / ph > A) { ch = ph; cw = ph * A; } else { cw = pw; ch = pw / A; }
  const s = subjectOf(photo);
  const px = s.pt[0] * pw, py = s.pt[1] * ph;
  // horizontal: subject on the nearer third if there is room, centred when it is near the middle or a group
  let left;
  if (pw - cw < 1) left = 0;
  else if (Math.abs(s.pt[0] - 0.5) < 0.08 || (s.n || 0) > 1) left = px - cw / 2;
  else left = px - cw * (s.pt[0] < 0.5 ? 1 / 3 : 2 / 3);
  // vertical: eyes on the upper third for faces; subject centred otherwise
  let top = s.face ? py - ch / 3 : py - ch / 2;
  if (s.req) {
    const [x0, y0, x1, y1] = [s.req[0] * pw, s.req[1] * ph, s.req[2] * pw, s.req[3] * ph];
    left = x1 - x0 <= cw ? clamp(left, x1 - cw, x0) : (x0 + x1) / 2 - cw / 2;
    if (y1 - y0 <= ch) top = clamp(top, y1 - ch, y0);
    else top = s.face ? y0 : (y0 + y1) / 2 - ch / 2; // never cut heads: keep the top of the head region
  }
  left = clamp(left, 0, pw - cw);
  top = clamp(top, 0, ph - ch);
  const auto = { x: left / pw, y: top / ph, w: cw / pw, h: ch / ph };
  const x = clamp(auto.x + (pan?.x || 0), 0, 1 - auto.w);
  const y = clamp(auto.y + (pan?.y || 0), 0, 1 - auto.h);
  return { crop: { x, y, w: auto.w, h: auto.h }, auto };
}

export function cellCrop(photo, cellAspectPx, pan = { x: 0, y: 0 }) {
  return cropInfo(photo, cellAspectPx, pan).crop;
}

// ------------------------------------------------------------------ layout in px
function cellsOf(state, W, H) {
  const L = LAYOUT_BY_ID[state.layoutId] || LAYOUT_BY_ID.grid;
  const n = state.photos.length;
  const ar = W / H;
  if (!n) return { L, cells: [] };
  const o = state.photos.map(orientOf);
  let cells = n >= L.min && n <= L.max && (!L.ok || L.ok(n)) ? L.cells(n, ar, o) : null;
  let lay = L;
  if (!cells || cells.length !== n) { lay = LAYOUT_BY_ID.grid; cells = lay.cells(n, ar, o); }
  return { L: lay, cells };
}

// state = { layoutId, aspect, photos, order, gap, pans, bg }. Returns px cells (after gaps) + decorations.
export function layout(state, W, H) {
  const { L, cells } = cellsOf(state, W, H);
  const n = cells.length;
  const m = Math.min(W, H);
  const g = (GAP[state.gap] ?? 0) * m;
  const r = (RADIUS[state.gap] ?? 0) * m;
  let order = state.order;
  if (!Array.isArray(order) || order.length !== n || new Set(order).size !== n || order.some((v) => v < 0 || v >= n)) {
    order = assign(cells, state.photos, W / H);
  }
  // Area inset g/2, each grid cell inset g/2 → outer margin g, inner gaps g. Polygon cells get stroked gaps at render.
  const ax = g / 2, aw = W - g, ah = H - g;
  const out = cells.map((c, i) => {
    let box;
    if (c.free) box = { x: c.x * W, y: c.y * H, w: c.w * W, h: c.h * H };
    else if (c.poly) box = { x: ax + c.x * aw, y: ax + c.y * ah, w: c.w * aw, h: c.h * ah };
    else box = { x: ax + c.x * aw + g / 2, y: ax + c.y * ah + g / 2, w: Math.max(1, c.w * aw - g), h: Math.max(1, c.h * ah - g) };
    const card = c.style === 'polaroid' ? box : null;
    const win = card ? polaroidWindow(card) : box;
    const photo = order[i];
    const P = state.photos[photo];
    const crop = cellCrop(P, win.w / win.h, state.pans?.[i]);
    const cell = { ...win, rot: c.rot || 0, style: c.style || null, photo, crop, weight: c.weight, r: c.style === 'film' ? m * 0.004 : c.style === 'circle' || card ? 0 : r };
    if (card) cell.card = card;
    if (c.poly) cell.poly = c.free ? c.poly.map(([x, y]) => [x * W, y * H]) : c.poly.map(([x, y]) => [ax + x * aw, ax + y * ah]);
    return cell;
  });
  const deco = (L.deco ? L.deco(n, W / H) : []).map((d) => ({ ...d, x: d.x * W, y: d.y * H, w: d.w * W, h: d.h * H }));
  return { cells: out, deco, order, gap: g, radius: r };
}

// ------------------------------------------------------------------ render
function drawFilm(ctx, d) {
  ctx.fillStyle = '#121212';
  ctx.fillRect(d.x, d.y, d.w, d.h);
  const short = d.vertical ? d.w : d.h, long = d.vertical ? d.h : d.w;
  const hw = short * 0.055, hl = short * 0.04, gap = hl * 1.9, inset = short * 0.035;
  const cnt = Math.floor(long / gap);
  const off = (long - cnt * gap) / 2 + (gap - hl) / 2;
  ctx.fillStyle = '#EDE5D3';
  for (let i = 0; i < cnt; i++) {
    const a = off + i * gap;
    for (const side of [inset, short - inset - hw]) {
      ctx.beginPath();
      if (d.vertical) rrect(ctx, d.x + side, d.y + a, hw, hl, hl * 0.25);
      else rrect(ctx, d.x + a, d.y + side, hl, hw, hl * 0.25);
      ctx.fill();
    }
  }
  ctx.save();
  ctx.fillStyle = '#FF9F1C';
  ctx.font = `700 ${Math.max(8, short * 0.035)}px ui-monospace, Menlo, monospace`;
  if (d.vertical) { ctx.translate(d.x + short * 0.115, d.y + long * 0.97); ctx.rotate(-Math.PI / 2); }
  else ctx.translate(d.x + long * 0.03, d.y + short * 0.115);
  ctx.textBaseline = 'middle';
  ctx.fillText('KHUNG VÀNG 400', 0, 0);
  ctx.restore();
}

function pivot(cell) {
  const b = cell.card || cell;
  return [b.x + b.w / 2, b.y + b.h / 2];
}

export function renderCollage(ctx, W, H, state, sources) {
  const L = layout(state, W, H);
  const m = Math.min(W, H);
  const bg = state.bg || '#FFFFFF';
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  for (const d of L.deco) if (d.type === 'film') drawFilm(ctx, d);
  L.cells.forEach((cell) => {
    const src = sources?.[cell.photo];
    const [cx, cy] = pivot(cell);
    ctx.save();
    if (cell.rot) { ctx.translate(cx, cy); ctx.rotate(cell.rot); ctx.translate(-cx, -cy); }
    if (cell.style === 'polaroid' || cell.rot) {
      const b = cell.card || cell;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.shadowBlur = m * 0.022;
      ctx.shadowOffsetY = m * 0.007;
      ctx.beginPath();
      rrect(ctx, b.x, b.y, b.w, b.h, cell.card ? m * 0.004 : cell.r);
      ctx.fillStyle = cell.card ? '#FFFFFF' : bg;
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    if (cell.poly) cell.poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    else rrect(ctx, cell.x, cell.y, cell.w, cell.h, cell.r);
    ctx.closePath();
    ctx.save();
    ctx.clip();
    const { w: sw, h: sh } = srcSize(src);
    if (sw && sh) {
      const k = cell.crop;
      ctx.drawImage(src, k.x * sw, k.y * sh, k.w * sw, k.h * sh, cell.x, cell.y, cell.w, cell.h);
    } else {
      ctx.fillStyle = '#D9D9D9';
      ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
    }
    ctx.restore();
    if (cell.style === 'circle') {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = m * 0.012;
      ctx.stroke();
    }
    ctx.restore();
  });
  // gaps between polygon cells: stroke their edges in the background colour
  if (L.gap > 0) {
    ctx.strokeStyle = bg;
    ctx.lineWidth = L.gap;
    ctx.lineJoin = 'round';
    for (const cell of L.cells) {
      if (!cell.poly || cell.style === 'circle') continue;
      ctx.beginPath();
      cell.poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ------------------------------------------------------------------ interaction
function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Topmost cell under (px, py) in output px, or -1.
export function hitCell(state, W, H, px, py) {
  const { cells } = layout(state, W, H);
  for (let i = cells.length - 1; i >= 0; i--) {
    const c = cells[i];
    if (c.poly) { if (inPoly(px, py, c.poly)) return i; continue; }
    const [cx, cy] = pivot(c);
    const co = Math.cos(-c.rot), si = Math.sin(-c.rot);
    const x = cx + (px - cx) * co - (py - cy) * si;
    const y = cy + (px - cx) * si + (py - cy) * co;
    const b = c.card || c;
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return i;
  }
  return -1;
}

// Move the crop of a cell with the finger (dx, dy in output px). Mutates state.pans[cellIndex].
export function panBy(state, cellIndex, dxPx, dyPx, W, H) {
  const L = layout(state, W, H);
  const c = L.cells[cellIndex];
  if (!c) return;
  const photo = state.photos[c.photo];
  const co = Math.cos(-c.rot), si = Math.sin(-c.rot);
  const dx = dxPx * co - dyPx * si, dy = dxPx * si + dyPx * co;
  const pan = state.pans?.[cellIndex] || { x: 0, y: 0 };
  const want = { x: pan.x - (dx / c.w) * c.crop.w, y: pan.y - (dy / c.h) * c.crop.h };
  const { crop, auto } = cropInfo(photo, c.w / c.h, want);
  state.pans = state.pans || {};
  state.pans[cellIndex] = { x: crop.x - auto.x, y: crop.y - auto.y };
}

// Swap the photos of two cells (and reset their pans).
export function swapCells(state, a, b, W, H) {
  const L = layout(state, W, H);
  const order = [...L.order];
  [order[a], order[b]] = [order[b], order[a]];
  state.order = order;
  if (state.pans) { delete state.pans[a]; delete state.pans[b]; }
}

// ------------------------------------------------------------------ background
function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

export function autoBackground(sources) {
  const list = (sources || []).filter(Boolean).slice(0, 4);
  if (!list.length) return '#F7F4EF';
  const acc = [0, 0, 0];
  for (const s of list) {
    const p = paletteFromImage(s);
    const rgb = hexToRgb(p.light);
    acc[0] += rgb[0]; acc[1] += rgb[1]; acc[2] += rgb[2];
  }
  let [r, g, b] = acc.map((v) => v / list.length / 255);
  // light, low-saturation neutral leaning toward the photos' hue
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let h = 0;
  const d = mx - mn;
  if (d > 1e-6) {
    if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (mx === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  const s = d < 1e-6 ? 0 : Math.min(0.22, d / (1 - Math.abs(mx + mn - 1)));
  const l = 0.95;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  [r, g, b] = [f(0), f(8), f(4)];
  return `#${[r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
}

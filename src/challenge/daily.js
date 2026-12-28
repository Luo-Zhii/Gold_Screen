// Thử thách bố cục mỗi ngày: cố định theo ngày (ai cũng cùng đề), chấm bằng kết quả composition.evaluate, giữ chuỗi ngày.
import { sunTimes } from '../sun/sun.js';

/**
 * rule → cách chấm từ evaluate(): comps (0..1) gồm P vị trí, H khoảng trên đầu, L chừa chỗ nhìn, C không cắt khớp, F độ lấp khung,
 * T thẳng chân trời, K đường dọc thẳng, E mép sạch, B cân bằng, G nhóm, A góc chụp món ăn; guide.type: thirds|phi|center|spiral|triangle|horizon.
 * 'frame' và 'leading' không đo được từ ảnh → chấm theo điểm tổng (người chơi tự canh).
 */
export const CHALLENGES = [
  { id: 'thirds', rule: 'thirds', scenes: ['portrait', 'landscape', 'other', 'object'] },
  { id: 'symmetry', rule: 'symmetry', scenes: ['architecture', 'landscape', 'other'] },
  { id: 'horizon', rule: 'horizon', scenes: ['landscape'] },
  { id: 'negative', rule: 'negative', scenes: ['object', 'other', 'portrait'] },
  { id: 'golden_hour', rule: 'golden_hour', scenes: ['portrait', 'landscape', 'other'] },
  { id: 'headroom', rule: 'headroom', scenes: ['portrait', 'selfie'] },
  { id: 'lead_room', rule: 'lead_room', scenes: ['portrait'] },
  { id: 'verticals', rule: 'verticals', scenes: ['architecture'] },
  { id: 'food_angle', rule: 'food_angle', scenes: ['food'] },
  { id: 'group', rule: 'group', scenes: ['group'] },
  { id: 'spiral', rule: 'spiral', scenes: ['landscape', 'other', 'object'] },
  { id: 'leading', rule: 'leading', scenes: ['landscape', 'architecture', 'other'] },
  { id: 'frame', rule: 'frame', scenes: ['landscape', 'architecture', 'portrait', 'other'] },
  { id: 'clean_edges', rule: 'clean_edges', scenes: ['object', 'food', 'other'] },
];

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayNum = (d) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Đề của ngày (theo ngày địa phương). Mỗi vòng 14 ngày không lặp đề. */
export function todayChallenge(date = new Date()) {
  const n = dayNum(date), L = CHALLENGES.length;
  const cycle = Math.floor(n / L), R = rng(cycle * 2654435761);
  const order = CHALLENGES.map((_, i) => i);
  for (let i = L - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const c = CHALLENGES[order[((n % L) + L) % L]];
  return { ...c, date: dayKey(date), title: `ch.${c.id}`, tip: `ch.${c.id}_tip` };
}

const g = (o, k, d = 0) => (o && Number.isFinite(o[k]) ? o[k] : d);

/**
 * @param ch todayChallenge()
 * @param ev composition.evaluate() → {score, comps, guide}
 * @param ctx {date?: lúc chụp, lat?, lon?} — cho golden_hour
 * @returns {score 0..100, pass, ruleScore 0..1}
 */
export function scoreChallenge(ch, ev, ctx = {}) {
  if (!ch || !ev) return { score: 0, pass: false, ruleScore: 0 };
  const C = ev.comps || {}, type = ev.guide && ev.guide.type;
  let r;
  switch (ch.rule) {
    case 'thirds': r = (type === 'thirds' || type === 'phi' ? 1 : 0.4) * g(C, 'P', 0.5); break;
    case 'symmetry': r = (type === 'center' ? 1 : 0.3) * (0.6 * g(C, 'P', 0.5) + 0.4 * g(C, 'T', 1)); break;
    case 'horizon': r = 0.6 * g(C, 'T', 0) + 0.4 * (type === 'horizon' ? g(C, 'P', 0.5) : 0.3); break;
    case 'negative': r = 0.5 * g(C, 'E', 0.5) + 0.5 * (1 - Math.abs(g(C, 'F', 0.5) - 0.6)); break;
    case 'headroom': r = g(C, 'H', 0); break;
    case 'lead_room': r = g(C, 'L', 0); break;
    case 'verticals': r = g(C, 'K', 0); break;
    case 'food_angle': r = g(C, 'A', 0); break;
    case 'group': r = g(C, 'G', 0); break;
    case 'spiral': r = (type === 'spiral' ? 1 : 0.3) * g(C, 'P', 0.5); break;
    case 'clean_edges': r = g(C, 'E', 0); break;
    case 'golden_hour': {
      const t = ctx.date || new Date();
      let inGold = null;
      if (Number.isFinite(ctx.lat) && Number.isFinite(ctx.lon)) {
        inGold = sunTimes(t, ctx.lat, ctx.lon).intervals.some((iv) => iv.kind === 'golden' && t >= iv.start && t <= iv.end);
      } else {
        const h = t.getHours() + t.getMinutes() / 60; // không có vị trí: khung giờ VN gần đúng
        inGold = (h >= 5.25 && h <= 7) || (h >= 16.5 && h <= 18);
      }
      r = inGold ? 0.5 + 0.5 * (ev.score / 100) : 0;
      break;
    }
    default: r = ev.score / 100; // leading, frame
  }
  r = Math.max(0, Math.min(1, r));
  const score = Math.round(60 * r + 40 * (ev.score / 100));
  return { score, pass: r >= 0.7 && ev.score >= 55, ruleScore: r };
}

/**
 * Cập nhật chuỗi ngày. state = {streak, best, last ('YYYY-MM-DD' ngày qua đề gần nhất)}.
 * Qua đề hôm nay: liền hôm qua → +1, cách quãng → 1, đã tính hôm nay → giữ. Không qua: giữ nguyên.
 */
export function updateStreak(state, date = new Date(), pass = false) {
  const s = { streak: 0, best: 0, last: null, ...(state || {}) };
  if (!pass) return s;
  const today = dayKey(date);
  if (s.last === today) return s;
  const y = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);
  s.streak = s.last === dayKey(y) ? s.streak + 1 : 1;
  s.best = Math.max(s.best, s.streak);
  s.last = today;
  return s;
}

/** Chuỗi còn sống không (đã qua đề hôm nay hoặc hôm qua). */
export function streakAlive(state, date = new Date()) {
  if (!state || !state.last) return false;
  const y = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);
  return state.last === dayKey(date) || state.last === dayKey(y);
}

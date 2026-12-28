// Phụ trợ thư viện: đánh chỉ mục ảnh (dHash + độ nét) chạy nền, thử thách hôm nay + chuỗi ngày, mở chọn ảnh để ghép.
import { blobToBitmap } from '../util.js';
import { t, getLang } from '../i18n.js';
import { go, screen, toast } from './shell.js';
import { getItem, updateItem, settings } from '../store.js';
import { dHash, blurScore, groupForCleanup } from '../library/cleanup.js';
import { todayChallenge, scoreChallenge, updateStreak, streakAlive } from '../challenge/daily.js';
import { STRINGS as LIB } from '../library/strings.js';
import { STRINGS as CH } from '../challenge/strings.js';

/** t() cho chuỗi lib.* / ch.* (i18n.js chưa gộp 2 bảng này). */
export function lt(key, vars) {
  const L = getLang() === 'en' ? 'en' : 'vi';
  let s = (LIB[L] && LIB[L][key]) ?? (CH[L] && CH[L][key]) ?? LIB.vi[key] ?? CH.vi[key];
  if (s == null) return t(key, vars);
  if (vars) for (const k in vars) s = s.replace(`{${k}}`, vars[k]);
  return s;
}

// ---------------------------------------------------------------- chỉ mục dọn ảnh
/** Ảnh chưa có hash/độ nét (tính từ thumb). */
export const needsIndex = (it) => !!(it && it.type === 'photo' && it.thumb && (typeof it.hash !== 'string' || !Number.isFinite(it.sharp)));

async function indexItem(it) {
  let bmp = null;
  try {
    bmp = window.createImageBitmap ? await createImageBitmap(it.thumb) : await blobToBitmap(it.thumb);
    const hash = dHash(bmp);
    const sharp = Math.round(blurScore(bmp) * 10) / 10;
    it.hash = hash; it.sharp = sharp;
    // đọc lại bản mới nhất: ảnh đã xoá thì bỏ (put sẽ tạo lại), ảnh vừa sửa thì không ghi đè
    const cur = await getItem(it.id);
    if (!cur) return;
    await updateItem({ ...cur, hash, sharp });
  } finally {
    try { bmp && bmp.close && bmp.close(); } catch (_) { /* */ }
  }
}

const idle = (fn) => (window.requestIdleCallback
  ? window.requestIdleCallback(fn, { timeout: 2000 })
  : setTimeout(() => fn({ timeRemaining: () => 10, didTimeout: true }), 150));
const cancelIdle = (id) => (window.cancelIdleCallback ? window.cancelIdleCallback(id) : clearTimeout(id));

/** Chạy nền khi rảnh: mỗi lượt một ảnh, không chặn cuộn. onChange() gọi sau mỗi 16 ảnh và khi xong. */
export class Indexer {
  constructor(onChange) { this.onChange = onChange; this.q = []; this.id = 0; this.tok = 0; this.n = 0; }
  run(items) {
    this.stop();
    this.q = (items || []).filter(needsIndex);
    if (!this.q.length) return;
    const tok = ++this.tok;
    const step = async (dl) => {
      if (tok !== this.tok) return;
      while (this.q.length && (dl.didTimeout || dl.timeRemaining() > 6)) {
        const it = this.q.shift();
        try { await indexItem(it); } catch (e) { console.warn('[gallery] index', e); }
        if (tok !== this.tok) return;
        if (++this.n % 16 === 0) this.onChange();
        if (dl.didTimeout) break;
      }
      if (this.q.length) this.id = idle(step);
      else this.onChange();
    };
    this.id = idle(step);
  }
  stop() { this.tok++; cancelIdle(this.id); this.q = []; }
}

/** Danh sách gợi ý xoá cho các ảnh đang có. */
export function cleanupOf(items) {
  return groupForCleanup((items || []).filter((x) => x.type === 'photo').map((x) => ({
    id: x.id, hash: x.hash, sharp: x.sharp, created: x.created, score: x.meta && Number.isFinite(x.meta.score) ? x.meta.score : undefined,
  })));
}

// ---------------------------------------------------------------- thử thách hôm nay
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Dữ liệu cho dòng thử thách: {challenge, streak, doneToday}. */
export function challengeState(now = new Date()) {
  const challenge = todayChallenge(now);
  const st = settings.challenge;
  const streak = st && streakAlive(st, now) ? st.streak : 0;
  return { challenge, streak, doneToday: !!(st && st.last === dayKey(now)) };
}

// Đề chấm được không cần comps (đo theo giờ chụp hoặc điểm tổng).
const NO_COMPS = new Set(['golden_hour', 'leading', 'frame']);

/**
 * Chấm ảnh vừa lưu theo đề hôm nay và cập nhật chuỗi ngày (settings.challenge).
 * Dùng item.meta: score (bắt buộc), scene, comps (evaluate().comps), guide (evaluate().guide.type), lat/lon (tuỳ chọn).
 * Thiếu comps: đề cần comps chấm theo điểm tổng (≥ 75).
 * @returns {challenge, score, pass, streak, newly} | null
 */
export function scoreLatest(item) {
  const m = item && item.meta;
  if (!m || !Number.isFinite(m.score)) return null;
  const date = new Date(item.created || Date.now());
  const ch = todayChallenge(date);
  const sceneOk = !m.scene || ch.scenes.includes(m.scene);
  let res;
  if (m.comps || NO_COMPS.has(ch.rule)) {
    const guideType = typeof m.guide === 'string' ? m.guide : m.guide && m.guide.type;
    res = scoreChallenge(ch, { score: m.score, comps: m.comps || {}, guide: { type: guideType || null } }, { date, lat: m.lat, lon: m.lon });
  } else {
    res = { score: Math.round(m.score), pass: m.score >= 75, ruleScore: m.score / 100 };
  }
  const pass = res.pass && sceneOk;
  const prev = settings.challenge;
  const next = updateStreak(prev, date, pass);
  const newly = pass && next.last !== (prev && prev.last);
  if (newly) {
    settings.challenge = next;
    toast(lt('ch.pass', { n: next.streak }));
    try { window.dispatchEvent(new CustomEvent('kv:challenge', { detail: next })); } catch (_) { /* */ }
  }
  return { challenge: ch, score: res.score, pass, streak: next.streak, newly };
}

// ---------------------------------------------------------------- mở chọn ảnh để ghép
/** Vào thư viện ở chế độ chọn ảnh, chọn sẵn n ảnh mới nhất; nút "Ghép" ở thanh dưới. */
export function openCollagePick(app, n = 4) {
  if (!app || !app.gallery) return;
  app.gallery.pickForCollage(n);
  if (screen() === 'gallery') app.gallery.load();
  else go('gallery');
}

// Cài đặt (localStorage) + thư viện ảnh/video (IndexedDB). Không gửi gì lên mạng.
const DEFAULTS = {
  autoShot: true, timer: 0, voice: false, haptics: true, showGuide: true,
  tone: 'natural', strength: 0.7, beauty: 'natural', slim: false, bg: 'none', bgAmount: 0.6,
  night: 'auto', aspect: 'full', facing: 'environment', onboarded: false,
  liveBeauty: 'off', liveTone: 'natural', frame: null, arSticker: null, place: '',
  // tiện ích
  oneHand: false, handSide: 'right', smileShot: false, voiceCmd: false,
  watermark: false, watermarkText: '', keepDate: true, challenge: null, geoOk: false,
  geo: null, idSpec: 'vn_3x4', productN: 0,
};

const KEY = 'kv.settings';
let cache = null;

export const settings = new Proxy({}, {
  get(_, k) { load(); return k in cache ? cache[k] : DEFAULTS[k]; },
  set(_, k, v) { load(); cache[k] = v; try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (_) { /* */ } return true; },
});
function load() {
  if (cache) return;
  try { cache = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) { cache = {}; }
  // v2 (28/12): bỏ giá trị cũ của tự chụp + làm đẹp trực tiếp để mặc định mới có hiệu lực
  if ((cache._v || 1) < 2) { delete cache.autoShot; delete cache.liveBeauty; cache._v = 2; try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (_) { /* */ } }
  // 28/12 tối: user muốn tự chụp lại, nhưng CHỈ khi đúng dáng mẫu / bố cục chuẩn (cổng ready ở camera-screen)
  if (cache._v < 3) { delete cache.autoShot; cache._v = 3; try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (_) { /* */ } }
}

// ---------------- IndexedDB ----------------
const DB_NAME = 'khung-vang';
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('items')) {
        const s = d.createObjectStore('items', { keyPath: 'id' });
        s.createIndex('created', 'created');
      }
      if (!d.objectStoreNames.contains('stickers')) d.createObjectStore('stickers', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  // Xin lưu trữ bền vững (Safari có thể xoá dữ liệu site sau 7 ngày không dùng nếu chưa cài PWA).
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (_) { /* */ }
  return dbp;
}

function tx(store, mode, fn) {
  return db().then((d) => new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((v) => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  }));
}
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

/** item: {type:'photo'|'video', blob, thumb, width, height, duration?, meta?} */
export async function addItem(item) {
  const rec = { id: newId(), created: Date.now(), ...item };
  await tx('items', 'readwrite', (s) => req(s.put(rec)));
  return rec;
}
export async function updateItem(rec) { await tx('items', 'readwrite', (s) => req(s.put(rec))); return rec; }
export async function getItem(id) { return tx('items', 'readonly', (s) => req(s.get(id))); }
export async function deleteItem(id) { return tx('items', 'readwrite', (s) => req(s.delete(id))); }

/** Danh sách mới nhất trước, không kèm blob lớn (trả về cả bản ghi; blob trong IDB được lazy-load bởi trình duyệt). */
export async function listItems(type = null) {
  const all = await tx('items', 'readonly', (s) => req(s.getAll()));
  return all.filter((x) => !type || x.type === type).sort((a, b) => b.created - a.created);
}

export async function addUserSticker(blob, w, h) {
  const rec = { id: 'u-' + newId(), created: Date.now(), blob, w, h };
  await tx('stickers', 'readwrite', (s) => req(s.put(rec)));
  return rec;
}
export async function listUserStickers() {
  const all = await tx('stickers', 'readonly', (s) => req(s.getAll()));
  return all.sort((a, b) => b.created - a.created);
}
export async function deleteUserSticker(id) { return tx('stickers', 'readwrite', (s) => req(s.delete(id))); }

export function isQuotaError(e) { return e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || '')); }

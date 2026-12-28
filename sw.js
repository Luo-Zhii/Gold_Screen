// Service worker: chạy offline. Vỏ app tải trước; mọi tệp cùng nguồn (mã, mô hình) lưu dần khi dùng.
// Đổi VERSION mỗi lần phát hành để xoá cache cũ.
const VERSION = 'kv-1.0.0';
const SHELL = ['./', './index.html', './css/app.css', './src/app.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
const HEAVY = /\/vendor\//; // wasm + mô hình: ưu tiên cache, không tải lại

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    // giữ cache vendor của bản cũ nếu chưa có ở bản mới: chép sang để khỏi tải lại ~44MB
    const cur = await caches.open(VERSION);
    for (const k of keys) {
      if (k === VERSION) continue;
      const old = await caches.open(k);
      for (const req of await old.keys()) {
        if (HEAVY.test(req.url) && !(await cur.match(req))) {
          const res = await old.match(req);
          if (res) await cur.put(req, res);
        }
      }
      await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.headers.has('range')) return; // video đang phát
  if (HEAVY.test(url.pathname)) { e.respondWith(cacheFirst(req)); return; }
  e.respondWith(staleWhileRevalidate(req, e));
});

async function cacheFirst(req) {
  const c = await caches.open(VERSION);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) c.put(req, res.clone()).catch(() => {});
  return res;
}

async function staleWhileRevalidate(req, e) {
  const c = await caches.open(VERSION);
  const hit = await c.match(req, { ignoreSearch: req.mode === 'navigate' });
  const net = fetch(req).then((res) => {
    if (res.ok) c.put(req, res.clone()).catch(() => {});
    return res;
  }).catch(() => null);
  if (hit) { e.waitUntil(net); return hit; }
  const res = await net;
  if (res) return res;
  if (req.mode === 'navigate') { const shell = await c.match('./index.html'); if (shell) return shell; }
  return new Response('', { status: 504 });
}

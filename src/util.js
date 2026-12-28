// Tiện ích dùng chung.
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// iOS Safari: một canvas tối đa 16.777.216 px. Giữ an toàn cho bộ nhớ.
export const MAX_CANVAS_AREA = 16777216;
export const SAFE_EXPORT_AREA = 12.6e6;
export const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function fitArea(w, h, maxArea = SAFE_EXPORT_AREA, maxSide = 8192) {
  let s = 1;
  if (w * h > maxArea) s = Math.sqrt(maxArea / (w * h));
  if (Math.max(w, h) * s > maxSide) s = maxSide / Math.max(w, h);
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)), s };
}

export function fitSide(w, h, maxSide) {
  const s = Math.min(1, maxSide / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)), s };
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function freeCanvas(c) {
  if (c && 'width' in c) { try { c.width = 0; c.height = 0; } catch (_) { /* */ } }
}

export function ctx2d(c, readback = false) {
  return c.getContext('2d', readback ? { willReadFrequently: true } : undefined);
}

export function srcSize(s) {
  if (!s) return { w: 0, h: 0 };
  if (s.videoWidth !== undefined) return { w: s.videoWidth, h: s.videoHeight };
  if (s.naturalWidth !== undefined) return { w: s.naturalWidth, h: s.naturalHeight };
  if (s.displayWidth !== undefined) return { w: s.displayWidth, h: s.displayHeight };
  return { w: s.width, h: s.height };
}

/** Khung tỉ lệ `aspect` (w/h) ở giữa nguồn w×h → rect chuẩn hoá. */
export function centerCrop(w, h, aspect) {
  if (!aspect || !w || !h) return { x: 0, y: 0, w: 1, h: 1 };
  const a = w / h;
  if (a > aspect) { const cw = aspect / a; return { x: (1 - cw) / 2, y: 0, w: cw, h: 1 }; }
  const ch = a / aspect;
  return { x: 0, y: (1 - ch) / 2, w: 1, h: ch };
}

export function toBlob(canvas, type = 'image/jpeg', quality = 0.92) {
  return new Promise((res, rej) => {
    if (canvas.convertToBlob) { canvas.convertToBlob({ type, quality }).then(res, rej); return; }
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), type, quality);
  });
}

/** Giải mã ảnh, giữ đúng hướng EXIF. */
export async function blobToBitmap(blob) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (_) { /* */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img; // <img> tự xoay theo EXIF (image-orientation: from-image mặc định)
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}

/**
 * Vẽ nguồn ra canvas mới: cắt rect chuẩn hoá (trong hệ ảnh ĐÃ xoay rotateDeg quanh tâm), giới hạn kích thước.
 */
export function drawToCanvas(src, rect = null, maxSide = 0, maxArea = SAFE_EXPORT_AREA, rotateDeg = 0) {
  const { w: sw, h: sh } = srcSize(src);
  const r = rect || { x: 0, y: 0, w: 1, h: 1 };
  const cw = sw * r.w, ch = sh * r.h;
  let f = fitArea(cw, ch, maxArea);
  if (maxSide) { const g = fitSide(f.w, f.h, maxSide); f = { w: g.w, h: g.h }; }
  const c = makeCanvas(f.w, f.h);
  const g = ctx2d(c);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  if (rotateDeg) {
    const k = f.w / cw;
    g.translate(f.w / 2, f.h / 2);
    g.scale(k, k);
    // tâm rect trong hệ ảnh đã xoay → dịch về tâm ảnh rồi xoay
    g.translate(-((r.x + r.w / 2) - 0.5) * sw, -((r.y + r.h / 2) - 0.5) * sh);
    g.rotate((rotateDeg * Math.PI) / 180);
    g.drawImage(src, -sw / 2, -sh / 2, sw, sh);
  } else {
    g.drawImage(src, r.x * sw, r.y * sh, cw, ch, 0, 0, f.w, f.h);
  }
  return c;
}

/** Hệ số thu nhỏ để hình chữ nhật cùng tỉ lệ nằm trọn trong ảnh xoay θ. */
export function rotatedInnerScale(w, h, deg) {
  const t = Math.abs((deg * Math.PI) / 180);
  const c = Math.cos(t), s = Math.sin(t);
  return Math.min(w / (w * c + h * s), h / (w * s + h * c));
}

/** Cầu nối khi chạy trong app Android (android/…/MainActivity.java), null khi chạy trên trình duyệt. */
export const native = typeof window !== 'undefined' && window.KVNative ? window.KVNative : null;

export function vibrate(p) {
  try {
    if (native) { native.vibrate(Array.isArray(p) ? p.reduce((a, b, i) => (i % 2 ? a : a + b), 0) : (p | 0) || 20); return; }
    navigator.vibrate && navigator.vibrate(p);
  } catch (_) { /* */ }
}

let voices = [];
function loadVoices() { try { voices = window.speechSynthesis.getVoices() || []; } catch (_) { /* */ } }
if (window.speechSynthesis) { loadVoices(); window.speechSynthesis.onvoiceschanged = loadVoices; }
export function canSpeak(lang = 'vi') {
  if (native) { try { return native.canSpeak(lang); } catch (_) { return false; } }
  if (!window.speechSynthesis) return false;
  if (!voices.length) loadVoices();
  return voices.some((x) => x.lang && x.lang.toLowerCase().startsWith(lang));
}
export function speak(text, lang = 'vi') {
  if (native) { try { return !!text && native.speak(String(text), lang); } catch (_) { return false; } }
  try {
    const ss = window.speechSynthesis;
    if (!ss || !text) return false;
    if (!voices.length) loadVoices();
    const v = voices.find((x) => x.lang && x.lang.toLowerCase().startsWith(lang));
    if (!v && lang === 'vi') return false; // không có giọng Việt thì im lặng
    ss.cancel();
    const u = new SpeechSynthesisUtterance(text);
    if (v) u.voice = v;
    u.lang = v ? v.lang : 'en-US';
    u.rate = 1.05;
    ss.speak(u);
    return true;
  } catch (_) { return false; }
}

/** Gửi blob sang app Android theo từng khúc base64; action 'save' | 'share'. */
async function nativeSend(blob, name, action, title = '') {
  const id = native.begin(name, blob.type || 'application/octet-stream');
  if (!id) return false;
  const CH = 3 * 256 * 1024; // bội số của 3 ⇒ base64 từng khúc ghép lại vẫn đúng
  for (let off = 0; off < blob.size; off += CH) {
    const buf = new Uint8Array(await blob.slice(off, off + CH).arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    if (!native.append(id, btoa(bin))) return false;
  }
  return native.finish(id, action, title || '') === 'ok';
}

export function download(blob, name) {
  if (native) { return nativeSend(blob, name, 'save'); }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Chia sẻ (Web Share Level 2) hoặc tải về. Ảnh xuất từ canvas KHÔNG mang EXIF (không vị trí GPS, không
 * hãng máy) — toBlob/convertToBlob chỉ ghi pixel. takenAt: giữ ngày chụp ở lastModified của tệp.
 */
export async function shareOrDownload(blob, name, title, { takenAt = null } = {}) {
  if (native) { return (await nativeSend(blob, name, 'share', title)) ? 'shared' : 'error'; }
  const file = new File([blob], name, { type: blob.type, lastModified: takenAt || Date.now() });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
  }
  download(blob, name);
  return 'downloaded';
}

export function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function fmtTime(s) {
  s = Math.max(0, Math.floor(s));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Pin yếu → giảm tải phân tích/hiệu ứng. */
export const power = { low: false };
(async () => {
  try {
    if (navigator.getBattery) {
      const b = await navigator.getBattery();
      const upd = () => { power.low = !b.charging && b.level < 0.2; };
      upd(); b.addEventListener('levelchange', upd); b.addEventListener('chargingchange', upd);
    }
  } catch (_) { /* */ }
})();

export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}

export function isAbort(e) { return e && (e.name === 'AbortError' || e.message === 'stale'); }

/** Đo fps trung bình động. */
export class FpsMeter {
  constructor() { this.t = 0; this.fps = 30; }
  tick(now = performance.now()) {
    if (this.t) { const d = now - this.t; if (d > 0 && d < 1000) this.fps = this.fps * 0.92 + (1000 / d) * 0.08; }
    this.t = now;
    return this.fps;
  }
}

/** Ghép kích thước (w,h) vừa trong hộp (bw,bh) giữ tỉ lệ. */
export function containIn(w, h, bw, bh) {
  const s = Math.min(bw / w, bh / h);
  return { w: w * s, h: h * s, x: (bw - w * s) / 2, y: (bh - h * s) / 2, s };
}
export function coverIn(w, h, bw, bh) {
  const s = Math.max(bw / w, bh / h);
  return { w: w * s, h: h * s, x: (bw - w * s) / 2, y: (bh - h * s) / 2, s };
}

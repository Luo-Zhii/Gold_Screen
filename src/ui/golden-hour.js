// Giờ vàng / giờ xanh: một chip nhỏ trên camera khi ánh sáng đẹp sắp tới (≤ 45 phút) hoặc đang diễn ra.
// Tính offline (src/sun/sun.js). Vị trí: chỉ dùng khi người dùng đã cho phép (Cài đặt) hoặc trình duyệt đã cấp sẵn;
// chưa có thì ước theo múi giờ (VN ≈ 16°B, 106,5°Đ — lệch vài chục phút giữa Bắc/Nam). Không gửi vị trí đi đâu.
import { t } from '../i18n.js';
import { settings } from '../store.js';
import { toast } from './shell.js';
import { nextGoodLight, sunPosition, compassHeading, bearingTo } from '../sun/sun.js';

const TZ_GUESS = { 'Asia/Ho_Chi_Minh': [16, 106.5], 'Asia/Saigon': [16, 106.5], 'Asia/Bangkok': [13.7, 100.5], 'Asia/Phnom_Penh': [11.6, 104.9], 'Asia/Vientiane': [18, 102.6] };

export class GoldenHour {
  constructor(onChange) {
    this.onChange = onChange;
    this.pos = settings.geo && Number.isFinite(settings.geo.lat) ? settings.geo : null;
    this._cache = { t: 0, v: null };
  }

  _coords() {
    if (this.pos) return this.pos;
    let tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) { /* */ }
    const g = TZ_GUESS[tz];
    return g ? { lat: g[0], lon: g[1], guess: true } : null;
  }

  /** Lấy vị trí (không hỏi quyền nếu chưa được phép). ask = true khi người dùng bật trong Cài đặt. */
  async refresh(ask = false) {
    if (!('geolocation' in navigator)) return;
    let granted = !!settings.geoOk;
    if (!granted && !ask) {
      try { const p = await navigator.permissions.query({ name: 'geolocation' }); granted = p.state === 'granted'; } catch (_) { /* */ }
    }
    if (!granted && !ask) return;
    if (this.pos && Date.now() - (this.pos.t || 0) < 6 * 3600e3) return;
    navigator.geolocation.getCurrentPosition((p) => {
      // làm tròn 0,1° (~10 km): đủ cho giờ mặt trời, không giữ vị trí chính xác
      this.pos = { lat: Math.round(p.coords.latitude * 10) / 10, lon: Math.round(p.coords.longitude * 10) / 10, t: Date.now() };
      settings.geo = this.pos; settings.geoOk = true;
      this._cache.t = 0; this.onChange && this.onChange();
    }, () => { if (ask) { settings.geoOk = false; toast(t('sun.no_location')); } }, { enableHighAccuracy: false, maximumAge: 6 * 3600e3, timeout: 15000 });
  }

  _next() {
    const now = Date.now();
    if (now - this._cache.t < 30000) return this._cache.v;
    const c = this._coords();
    let v = null;
    try { v = c ? nextGoodLight(new Date(), c.lat, c.lon) : null; } catch (_) { v = null; }
    this._cache = { t: now, v };
    return v;
  }

  /** Nhãn chip, hoặc null khi không cần hiện. */
  chip() {
    const n = this._next();
    if (!n) return null;
    const now = Date.now();
    if (n.active) return t('sun.' + n.kind) + ' · ' + Math.max(1, Math.round((n.end - now) / 60000)) + '′';
    const m = Math.round((n.start - now) / 60000);
    return m <= 45 ? t('sun.' + n.kind) + ' ' + m + '′' : null;
  }

  /** Chạm chip: còn bao lâu + Mặt Trời ở phía nào so với hướng máy (nếu có la bàn). */
  explain() {
    const n = this._next();
    if (!n) return;
    const now = Date.now();
    const k = t('sun.' + n.kind);
    let msg = n.active ? t('sun.now', { k, m: Math.max(1, Math.round((n.end - now) / 60000)) }) : t('sun.in', { k, m: Math.round((n.start - now) / 60000) });
    const c = this._coords();
    const done = (h) => {
      window.removeEventListener('deviceorientationabsolute', on);
      window.removeEventListener('deviceorientation', on);
      clearTimeout(tm);
      if (h && c) {
        const b = bearingTo(h.heading, sunPosition(new Date(), c.lat, c.lon).azimuth);
        msg += ' ' + (Math.abs(b) < 35 ? t('sun.front') : Math.abs(b) > 145 ? t('sun.behind') : t(b > 0 ? 'sun.right' : 'sun.left'));
      }
      toast(msg, 4200);
    };
    const on = (ev) => { const h = compassHeading(ev); if (h) done(h); };
    const tm = setTimeout(() => done(null), 900);
    window.addEventListener('deviceorientationabsolute', on);
    window.addEventListener('deviceorientation', on);
  }
}

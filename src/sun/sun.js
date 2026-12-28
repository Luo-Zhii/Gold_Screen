// Mặt trời ngoại tuyến: giờ mọc/lặn, giờ vàng, giờ xanh, vị trí; hướng la bàn của máy.
// Công thức thiên văn rút gọn theo Astronomy Answers ("Position of the Sun", Dr. Louis Strous,
// https://www.aa.quae.nl/en/reken/zonpositie.html) — cùng cách tiếp cận với thư viện SunCalc (V. Agafonkin, BSD)
// và NOAA Solar Calculator; sai số vài phút ở vĩ độ trung bình, đủ cho lịch chụp.
// Giờ vàng: Mặt Trời từ −4° đến +6°; giờ xanh: −6° đến −4° (định nghĩa phổ biến của giới nhiếp ảnh, như SunCalc).

const RAD = Math.PI / 180, DAY_MS = 864e5, J1970 = 2440588, J2000 = 2451545;
const E = RAD * 23.4397; // độ nghiêng trục Trái Đất

const toJulian = (d) => d.valueOf() / DAY_MS - 0.5 + J1970;
const fromJulian = (j) => new Date((j + 0.5 - J1970) * DAY_MS);
const toDays = (d) => toJulian(d) - J2000;

const rightAscension = (l, b) => Math.atan2(Math.sin(l) * Math.cos(E) - Math.tan(b) * Math.sin(E), Math.cos(l));
const declination = (l, b) => Math.asin(Math.sin(b) * Math.cos(E) + Math.cos(b) * Math.sin(E) * Math.sin(l));
const azimuthS = (H, phi, dec) => Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)); // tính từ hướng Nam
const altitudeOf = (H, phi, dec) => Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
const siderealTime = (d, lw) => RAD * (280.16 + 360.9856235 * d) - lw;
const solarMeanAnomaly = (d) => RAD * (357.5291 + 0.98560028 * d);
function eclipticLongitude(M) {
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const P = RAD * 102.9372; // cận điểm
  return M + C + P + Math.PI;
}
function sunCoords(d) {
  const L = eclipticLongitude(solarMeanAnomaly(d));
  return { dec: declination(L, 0), ra: rightAscension(L, 0) };
}

/** Vị trí Mặt Trời: azimuth độ tính từ Bắc theo chiều kim đồng hồ, altitude độ trên chân trời (chưa tính khúc xạ). */
export function sunPosition(date, lat, lon) {
  const lw = RAD * -lon, phi = RAD * lat, d = toDays(date);
  const c = sunCoords(d);
  const H = siderealTime(d, lw) - c.ra;
  const az = azimuthS(H, phi, c.dec) / RAD + 180;
  return { azimuth: ((az % 360) + 360) % 360, altitude: altitudeOf(H, phi, c.dec) / RAD };
}

// ---- giờ theo độ cao Mặt Trời
const J0 = 0.0009;
const julianCycle = (d, lw) => Math.round(d - J0 - lw / (2 * Math.PI));
const approxTransit = (Ht, lw, n) => J0 + (Ht + lw) / (2 * Math.PI) + n;
const solarTransitJ = (ds, M, L) => J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
const hourAngle = (h, phi, dec) => Math.acos((Math.sin(h) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec)));

/**
 * Các mốc trong ngày (theo NGÀY ĐỊA PHƯƠNG của `date`). Mốc không xảy ra (vùng cực) → null.
 * @returns {noon, sunrise, sunset, blueMorning, blueMorningEnd, goldenMorning, goldenMorningEnd, goldenEvening, goldenEveningEnd, blueEvening, blueEveningEnd,
 *           intervals:[{kind:'blue'|'golden', part:'morning'|'evening', start, end}]}
 *   blueMorning (−6°) → goldenMorning (−4°) → goldenMorningEnd (+6°); goldenEvening (+6°) → blueEvening (−4°) → blueEveningEnd (−6°).
 */
export function sunTimes(date = new Date(), lat, lon) {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
  const lw = RAD * -lon, phi = RAD * lat, d = toDays(local);
  const n = julianCycle(d, lw), ds = approxTransit(0, lw, n);
  const M = solarMeanAnomaly(ds), L = eclipticLongitude(M), dec = declination(L, 0);
  const Jnoon = solarTransitJ(ds, M, L);
  const pair = (deg) => {
    const w = hourAngle(deg * RAD, phi, dec);
    if (!Number.isFinite(w)) return [null, null];
    const Jset = solarTransitJ(approxTransit(w, lw, n), M, L);
    return [fromJulian(Jnoon - (Jset - Jnoon)), fromJulian(Jset)];
  };
  const [sunrise, sunset] = pair(-0.833);
  const [b0, b1] = pair(-6);
  const [g0, g1] = pair(-4);
  const [h0, h1] = pair(6);
  const iv = [];
  const push = (kind, part, start, end) => { if (start && end && end > start) iv.push({ kind, part, start, end }); };
  push('blue', 'morning', b0, g0);
  push('golden', 'morning', g0, h0);
  push('golden', 'evening', h1, g1);
  push('blue', 'evening', g1, b1);
  return {
    noon: fromJulian(Jnoon), sunrise, sunset,
    blueMorning: b0, blueMorningEnd: g0, goldenMorning: g0, goldenMorningEnd: h0,
    goldenEvening: h1, goldenEveningEnd: g1, blueEvening: g1, blueEveningEnd: b1,
    intervals: iv,
  };
}

/**
 * Khoảng ánh sáng đẹp kế tiếp (đang diễn ra hoặc sắp tới), xét hôm nay và 2 ngày sau.
 * @returns {kind:'golden'|'blue', part, start, end, inMinutes (0 nếu đang diễn ra), active} | null
 */
export function nextGoodLight(now = new Date(), lat, lon) {
  for (let k = 0; k < 3; k++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + k, 12);
    for (const it of sunTimes(day, lat, lon).intervals) {
      if (it.end <= now) continue;
      const active = it.start <= now;
      return { ...it, active, inMinutes: active ? 0 : Math.round((it.start - now) / 60000) };
    }
  }
  return null;
}

// ---------------------------------------------------------------- la bàn
/**
 * Hướng máy (độ từ Bắc, chiều kim đồng hồ) từ sự kiện deviceorientation / deviceorientationabsolute.
 * - iOS Safari: event.webkitCompassHeading (độ từ Bắc từ tính; WebKit DeviceOrientationEvent) + góc xoay màn hình.
 * - Android Chrome: 'deviceorientationabsolute' (absolute = true), alpha theo hệ Trái Đất (W3C DeviceOrientation Event spec).
 *   Máy dựng đứng (|beta| > 45°): hướng ống kính sau theo công thức nghiêng ở phụ lục "Worked example" của
 *   W3C spec (https://www.w3.org/TR/orientation-event/) — không phụ thuộc xoay màn hình.
 *   Máy gần nằm ngang: heading = 360 − alpha + screen.orientation.angle.
 * @returns {heading, accuracy|null, source:'ios'|'absolute'} | null (sự kiện không tuyệt đối → không dùng được)
 */
export function compassHeading(ev, screenAngle = null) {
  if (!ev) return null;
  let ang = screenAngle;
  if (ang == null) {
    if (typeof screen !== 'undefined' && screen.orientation && Number.isFinite(screen.orientation.angle)) ang = screen.orientation.angle;
    else if (typeof window !== 'undefined' && typeof window.orientation === 'number') ang = window.orientation;
    else ang = 0;
  }
  if (ev.webkitCompassHeading != null && Number.isFinite(ev.webkitCompassHeading)) {
    return { heading: (((ev.webkitCompassHeading + ang) % 360) + 360) % 360, accuracy: Number.isFinite(ev.webkitCompassAccuracy) ? ev.webkitCompassAccuracy : null, source: 'ios' };
  }
  if (!ev.absolute || ev.alpha == null) return null;
  let heading;
  if (Math.abs(ev.beta || 0) > 45) {
    const a = ev.alpha * RAD, b = (ev.beta || 0) * RAD, g = (ev.gamma || 0) * RAD;
    const cA = Math.cos(a), sA = Math.sin(a), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
    const Vx = -cA * sG - sA * sB * cG;
    const Vy = -sA * sG + cA * sB * cG;
    heading = Math.atan(Vx / Vy);
    if (Vy < 0) heading += Math.PI;
    else if (Vx < 0) heading += 2 * Math.PI;
    heading /= RAD;
  } else heading = 360 - ev.alpha + ang;
  return { heading: ((heading % 360) + 360) % 360, accuracy: null, source: 'absolute' };
}

/** Góc lệch (−180..180) từ hướng máy tới phương vị Mặt Trời: > 0 = Mặt Trời ở bên phải. */
export function bearingTo(heading, azimuth) {
  return ((((azimuth - heading) % 360) + 540) % 360) - 180;
}

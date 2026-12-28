// Cảm biến: nghiêng (thước thăng bằng), góc ngửa/cúi, độ rung, máy đặt cố định.
import { isIOS } from '../util.js';

export const sensors = {
  available: false,   // đã nhận dữ liệu
  roll: 0,            // độ, + = máy xoay theo chiều kim đồng hồ (theo hướng màn hình)
  pitch: 0,           // độ, + = camera sau chếch lên trời; -90 = chĩa thẳng xuống
  shake: 0,           // 0..1 (EMA tốc độ xoay)
  rot: 0,             // deg/s EMA
  steadyMs: 0,        // thời gian liên tục đứng yên
  tripod: false,      // gần như bất động > 1.2 s (đặt trên vật chắc)
  panSpeed: 0,        // deg/s quanh trục dọc (lia ngang)
};

let started = false;
let lastT = 0;

export function needsPermission() {
  return typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function' && !started;
}

/** Gọi trong sự kiện chạm (iOS bắt buộc). */
export async function requestPermission() {
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission) {
      const r = await DeviceMotionEvent.requestPermission();
      if (r !== 'granted') return false;
    }
    if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
      try { await DeviceOrientationEvent.requestPermission(); } catch (_) { /* */ }
    }
  } catch (_) { return false; }
  start();
  return true;
}

function screenAngle() {
  const a = (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (window.orientation || 0);
  return ((a % 360) + 360) % 360;
}

/*
 * DẤU GIA TỐC — W3C DeviceOrientation and Motion (w3.org/TR/orientation-event) + MDN accelerationIncludingGravity:
 *   trục máy: x sang phải màn hình, y lên đỉnh máy, z ra khỏi mặt màn hình;
 *   máy nằm ngửa yên: accelerationIncludingGravity.z = +9.8 (vector "phản lực" hướng LÊN trời).
 * Safari iOS từng báo NGƯỢC dấu cả 3 trục (W3C public-geolocation, 2014: iOS {0,0,-9.81} vs Android {0,0,+9.81});
 * chưa có nguồn khẳng định bản iOS mới đã sửa. Nên không đoán theo trình duyệt mà TỰ HIỆU CHỈNH:
 * deviceorientation (beta/gamma) thì iOS và Android cùng theo spec — beta = nghiêng trước/sau (90° khi máy dựng
 * đứng), gamma = nghiêng trái/phải. Theo spec, phản lực trong hệ máy ≈ g·(−cosβ·sinγ, sinβ, cosβ·cosγ).
 * So tích vô hướng với số đo: dương → dấu đúng spec, âm → đảo. Trong lúc chưa đủ mẫu thì tạm đoán theo isIOS.
 */
let signVotes = 0;          // >0: theo spec, <0: đảo
let lastOri = null;
function onOrientation(e) {
  if (e.beta == null || e.gamma == null) return;
  lastOri = { beta: e.beta, gamma: e.gamma, t: performance.now() };
}
function accelSign(ax, ay, az) {
  if (lastOri && performance.now() - lastOri.t < 500) {
    const b = lastOri.beta * Math.PI / 180, c = lastOri.gamma * Math.PI / 180;
    const ex = -Math.cos(b) * Math.sin(c), ey = Math.sin(b), ez = Math.cos(b) * Math.cos(c);
    const G = Math.hypot(ax, ay, az) || 1;
    const dot = (ax * ex + ay * ey + az * ez) / G;
    if (Math.abs(dot) > 0.5) signVotes = Math.max(-50, Math.min(50, signVotes + (dot > 0 ? 1 : -1)));
  }
  if (Math.abs(signVotes) >= 5) return signVotes > 0 ? 1 : -1;
  return isIOS ? -1 : 1;
}

function onMotion(e) {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null) return;
  sensors.available = true;
  let ax = g.x, ay = g.y, az = g.z;
  const sg = accelSign(ax, ay, az);
  ax *= sg; ay *= sg; az *= sg;
  // Từ đây theo spec. roll: xoay vector lên-trời từ hệ máy sang hệ MÀN HÌNH theo screen.orientation.angle
  // (Screen Orientation API: angle = 90 khi máy xoay ngược chiều kim đồng hồ 90°, tức "landscape-primary"
  // trên điện thoại); cộng góc màn hình vào atan2 tương đương phép xoay đó. + = máy xoay theo chiều kim đồng hồ.
  const G = Math.hypot(ax, ay, az) || 9.81;
  let roll = Math.atan2(-ax, ay) * 180 / Math.PI + screenAngle();
  roll = ((roll + 540) % 360) - 180;
  const pitch = Math.asin(Math.max(-1, Math.min(1, -az / G))) * 180 / Math.PI;
  // làm mượt
  const k = 0.25;
  sensors.roll = Math.abs(roll - sensors.roll) > 90 ? roll : sensors.roll + (roll - sensors.roll) * k;
  sensors.pitch += (pitch - sensors.pitch) * k;
  const rr = e.rotationRate;
  const now = performance.now();
  const dt = lastT ? Math.min(200, now - lastT) : 16;
  lastT = now;
  if (rr && rr.alpha != null) {
    const mag = Math.hypot(rr.alpha || 0, rr.beta || 0, rr.gamma || 0);
    sensors.rot += (mag - sensors.rot) * 0.15;
    sensors.shake = Math.min(1, sensors.rot / 40);
    // lia ngang = quay quanh trục dọc của màn hình: dọc → gamma (trục y), ngang → beta (trục x)
    const yawRate = Math.abs(screenAngle() % 180 === 0 ? (rr.gamma || 0) : (rr.beta || 0));
    sensors.panSpeed += (yawRate - sensors.panSpeed) * 0.15;
    if (mag < 2.5) sensors.steadyMs += dt; else sensors.steadyMs = 0;
    sensors.tripod = mag < 0.6 && sensors.steadyMs > 1200;
  }
}

export function start() {
  if (started) return;
  started = true;
  window.addEventListener('devicemotion', onMotion, { passive: true });
  window.addEventListener('deviceorientation', onOrientation, { passive: true });
}

// Trong app Android: WebView không phát devicemotion ⇒ MainActivity đẩy số đo cảm biến vào đây (~20 Hz).
// Trục giống W3C: gia tốc kế Android = accelerationIncludingGravity; rotationRate alpha=z, beta=x, gamma=y (độ/s).
if (typeof window !== 'undefined' && window.KVNative) {
  window.__kvMotion = (ax, ay, az, ra, rb, rg) => onMotion({ accelerationIncludingGravity: { x: ax, y: ay, z: az }, rotationRate: { alpha: ra, beta: rb, gamma: rg } });
  started = true;
}
// Trình duyệt không cần xin quyền (Android) → bật luôn.
if (!needsPermission()) start();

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

function onMotion(e) {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null) return;
  sensors.available = true;
  let ax = g.x, ay = g.y, az = g.z;
  if (isIOS) { ax = -ax; ay = -ay; az = -az; } // iOS đảo dấu so với Android/spec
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
}

// Trình duyệt không cần xin quyền (Android) → bật luôn.
if (!needsPermission()) start();

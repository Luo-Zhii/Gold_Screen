// Hướng dẫn chụp chân dung tổng hợp: khung + ánh sáng + biểu cảm + tư thế + góc máy + khoảng cách (méo ống kính).
import { clamp, P, pv, faceGeom } from './common.js';
import { suggestShot, framingScore } from './shots.js';
import { analyzeFaceLight } from './light.js';
import { expression, groupReady } from './expression.js';

const FACE_W_M = 0.15;       // bề ngang mặt (hai gò má, gồm vùng box lưới điểm) ~15 cm
const FOCAL_EQ = 26;         // tiêu cự tương đương 35 mm của camera chính / trước (ước lượng)
const SENSOR_EQ = { long: 34.6, short: 26 }; // khổ 4:3 quy đổi 35 mm

/**
 * Khoảng cách máy–mặt (mét) từ bề ngang box mặt. aspect = W/H khung; zoom = hệ số zoom hiện tại.
 * Khung dọc → cạnh ngang là cạnh ngắn của cảm biến.
 */
export function estimateDistance(face, { aspect = 0.75, zoom = 1, focalEq = FOCAL_EQ } = {}) {
  const g = faceGeom(face);
  if (!g || !(g.w > 0)) return null;
  const frameWmm = aspect > 1.01 ? SENSOR_EQ.long : SENSOR_EQ.short; // khung ngang giữ cạnh dài; dọc/vuông giữ cạnh ngắn
  return (FACE_W_M * focalEq * (zoom || 1)) / (g.w * frameWmm);
}

/** Góc xoay vai so với máy (độ), từ pose (z cùng thang với x). null nếu không thấy rõ hai vai. */
export function shoulderAngle(pose, aspect = 0.75) {
  const a = pv(pose, P.L_SH, 0.6), b = pv(pose, P.R_SH, 0.6);
  if (!a || !b || !Number.isFinite(a.z) || !Number.isFinite(b.z)) return null;
  const dx = Math.abs(a.x - b.x) * aspect, dz = Math.abs(a.z - b.z) * aspect;
  return (Math.atan2(dz, dx) * 180) / Math.PI;
}

/**
 * @param o {face, faces?, pose?, luma?:{luma,w,h}, sensors?:{pitch,roll,available?}, shot?, purpose?, zoom?:{min,max,current}|null, facing?:'user'|'environment', aspect?}
 * @returns {{score, shot, tips:[{key,prio,vars?,dir?}], framing, light, expression, distance, shoulders, ready, zoomSuggest?}}
 * tips đã sắp theo prio giảm dần, mỗi key một lần.
 */
export function portraitGuide(o = {}) {
  const { face, faces = null, pose = null, luma = null, sensors = null, zoom = null, facing = 'environment', purpose = null } = o;
  const aspect = o.aspect || (luma && luma.w && luma.h ? luma.w / luma.h : 0.75);
  if (!face || !face.box) {
    return { score: 0, shot: o.shot || null, tips: [{ key: 'pt.no_face', prio: 100 }], framing: null, light: null, expression: null, distance: null, shoulders: null, ready: false };
  }
  const isId = purpose === 'id';
  const shot = o.shot || suggestShot({ face, pose, purpose });
  const framing = framingScore(face, pose, shot, { aspect });
  const light = luma && luma.luma ? analyzeFaceLight(luma.luma, luma.w, luma.h, face) : null;
  const expr = expression(face, { smile: !isId });
  const g = faceGeom(face);
  const tips = [...framing.tips];
  const add = (key, prio, extra) => tips.push({ key, prio, ...extra });
  let posture = 0;

  // ánh sáng: xoay mặt 3/4 về phía nguồn sáng
  if (light) {
    if (light.tip) tips.push(light.tip);
    const lx = light.dir.x;
    if (!isId && !light.backlit && Math.abs(lx) > 0.15) {
      const toward = lx > 0 ? 'right' : 'left';
      if (Math.abs(g.turn) < 0.15) { add('pt.turn_to_light', 25, { dir: toward }); posture += 15; }
      else if (Math.abs(g.turn) > 0.2 && Math.sign(g.turn) !== Math.sign(lx)) { add('pt.turn_to_light', 20, { dir: toward }); posture += 10; }
    }
  }

  // cằm — quy ước góc mặt ở analysis/vision-worker.js (anglesFromMatrix, có nguồn):
  // pitch > 0 = ngửa cằm/nhìn lên (so với trục máy), pitch < 0 = cúi.
  if (Number.isFinite(face.pitch)) {
    if (face.pitch > 12) { add('pt.chin_down', 30); posture += 15; }          // ngửa quá → "Hạ cằm nhẹ"
    else if (face.pitch < -14) { add('pt.chin_forward', 25); posture += 12; } // cúi quá → dễ nọng cằm
  }

  // vai chéo 45°
  const shoulders = pose ? shoulderAngle(pose, aspect) : null;
  if (!isId && shoulders != null && shoulders < 15 && shot !== 'environment') { add('pt.shoulders_45', shot === 'headshot' ? 15 : 20); posture += 10; }

  // góc máy: ngang tầm mắt (pitch: + = camera sau chếch lên trời)
  if (sensors && sensors.available !== false && Number.isFinite(sensors.pitch)) {
    const camPitch = facing === 'user' ? -sensors.pitch : sensors.pitch;
    if (facing === 'user') {
      if (camPitch > 5) { add('pt.cam_low', 35); posture += 18; }
      else if (camPitch < -35) { add('pt.cam_high', 15); posture += 8; }
    } else if (camPitch < -12) { add('pt.cam_high', 30); posture += 15; }
    else if (camPitch > 10) { add('pt.cam_low', 30); posture += 15; }
    if (facing !== 'user' && Number.isFinite(sensors.roll) && Math.abs(sensors.roll) > 3) { add('pt.level', 15, { dir: sensors.roll > 0 ? 'ccw' : 'cw' }); posture += 6; }
  }

  // khoảng cách: quá gần → méo mũi/mặt
  const zc = zoom && zoom.current ? zoom.current : 1;
  const distance = estimateDistance(face, { aspect, zoom: zc });
  let zoomSuggest;
  if (distance != null) {
    if (facing === 'user') {
      if (distance < 0.3) { add('pt.selfie_close', 30); posture += 10; }
    } else if (distance < 0.7) {
      if (zoom && zoom.max >= 2 && zc < 1.6) { zoomSuggest = 2; add('pt.too_close_zoom', 45, { vars: { z: 2 } }); }
      else add('pt.too_close', 40);
      posture += 20;
    }
  }

  if (expr.tip) tips.push(expr.tip);
  if (faces && faces.length > 1) { const gr = groupReady(faces, { smile: !isId }); if (gr.tip) tips.push(gr.tip); }

  // gộp, mỗi key một lần (giữ prio cao nhất)
  const byKey = new Map();
  for (const t of tips) { const p = byKey.get(t.key); if (!p || t.prio > p.prio) byKey.set(t.key, t); }
  const list = [...byKey.values()].sort((a, b) => b.prio - a.prio);

  const exprScore = expr.ready ? 85 + 15 * Math.min(1, expr.smile * 2) : expr.half ? 50 : 25;
  const lightScore = light ? light.score : 75;
  const postureScore = clamp(100 - posture, 0, 100);
  const score = Math.round(framing.score * 0.45 + lightScore * 0.2 + exprScore * 0.2 + postureScore * 0.15);
  const ready = expr.ready && framing.score >= 55 && !list.some((t) => t.prio >= 70);
  const out = { score, shot, tips: list, framing, light, expression: expr, distance, shoulders, ready };
  if (zoomSuggest) out.zoomSuggest = zoomSuggest;
  if (!list.length) out.tips = [{ key: 'pt.good', prio: 1 }];
  return out;
}

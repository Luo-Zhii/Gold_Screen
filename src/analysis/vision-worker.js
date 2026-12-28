/* Worker cổ điển chạy MediaPipe Tasks Vision (vendor/mediapipe 1.5.0).
 * Dùng bundle CJS + shim `exports` vì loader wasm cần importScripts (module worker không có).
 * Mọi toạ độ trả về chuẩn hoá 0..1 theo ảnh đầu vào. */
/* global importScripts, FilesetResolver */
'use strict';
self.exports = {};
self.module = { exports: self.exports };
let MP = null;
let loadErr = null;
try {
  importScripts('../../vendor/mediapipe/vision_bundle.cjs.js'); // đuôi .js: importScripts chỉ nhận MIME JavaScript
  MP = self.module.exports && self.module.exports.FaceLandmarker ? self.module.exports : self.exports;
} catch (e) { loadErr = String(e && e.message || e); }

const BASE = new URL('../../', self.location.href).href;
const FILESET = {
  wasmLoaderPath: BASE + 'vendor/mediapipe/wasm/vision_wasm_internal.js',
  wasmBinaryPath: BASE + 'vendor/mediapipe/wasm/vision_wasm_internal.wasm',
};
const MODELS = {
  face: BASE + 'vendor/models/face_landmarker.task',
  pose: BASE + 'vendor/models/pose_landmarker_lite.task',
  object: BASE + 'vendor/models/efficientdet_lite0.tflite',
  seg: BASE + 'vendor/models/selfie_multiclass_256x256.tflite',
};

const tasks = {};   // name -> { inst, mode }
const failed = {};
let delegate = 'GPU';
let tsLast = 0;
const nextTs = () => { const n = Math.max(performance.now(), tsLast + 1); tsLast = n; return n; };

async function create(name, mode) {
  if (!MP) throw new Error(loadErr || 'mediapipe missing');
  const base = (d) => ({ baseOptions: { modelAssetPath: MODELS[name], delegate: d }, runningMode: mode });
  const opts = (d) => {
    const o = base(d);
    if (name === 'face') Object.assign(o, { numFaces: 6, minFaceDetectionConfidence: 0.45, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
    if (name === 'pose') Object.assign(o, { numPoses: 4, minPoseDetectionConfidence: 0.45, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5, outputSegmentationMasks: false });
    if (name === 'object') Object.assign(o, { maxResults: 6, scoreThreshold: 0.35 });
    if (name === 'seg') Object.assign(o, { outputCategoryMask: true, outputConfidenceMasks: false });
    return o;
  };
  const Cls = { face: MP.FaceLandmarker, pose: MP.PoseLandmarker, object: MP.ObjectDetector, seg: MP.ImageSegmenter }[name];
  // tách nền: hậu xử lý GPU cần texture float, máy Android tầm trung (Mali) không có ⇒ wasm abort cả worker. Model nhỏ, CPU đủ nhanh.
  if (name === 'seg') return Cls.createFromOptions(FILESET, opts('CPU'));
  try {
    return await Cls.createFromOptions(FILESET, opts(delegate));
  } catch (e) {
    if (delegate === 'GPU') { // GPU trong worker có thể không có (Safari cũ) → CPU
      delegate = 'CPU';
      return Cls.createFromOptions(FILESET, opts('CPU'));
    }
    throw e;
  }
}

async function get(name, mode) {
  if (failed[name]) return null;
  // mỗi chế độ (VIDEO cho khung ngắm, IMAGE cho ảnh chụp) một bản riêng: đổi runningMode bằng setOptions
  // dựng lại cả graph (vài giây trên máy tầm trung) mỗi lần qua lại camera ↔ sửa ảnh
  const key = name + ':' + mode;
  let t = tasks[key];
  try {
    if (!t) t = tasks[key] = { inst: await create(name, mode), mode };
    return t.inst;
  } catch (e) {
    failed[name] = String(e && e.message || e);
    delete tasks[key];
    return null;
  }
}

/*
 * GÓC MẶT — quy ước dùng trong toàn app (ảnh camera CHƯA lật gương):
 *   pitch > 0 : ngửa cằm / nhìn lên      pitch < 0 : cúi / nhìn xuống
 *   yaw   > 0 : mặt quay về phía PHẢI ẢNH (cùng dấu với `turn` ở vision.js)
 *   roll  > 0 : đỉnh đầu nghiêng về phía phải ảnh (theo chiều kim đồng hồ trên ảnh)
 *
 * Nguồn:
 * - MediaPipe Face Transform (developers.googleblog.com/2020/09/mediapipe-3d-face-transform.html):
 *   "Metric 3D space … right-handed orthonormal … virtual perspective camera located at the space origin
 *   and pointed in the negative direction of the Z-axis" ⇒ X sang phải ảnh, Y lên trên, Z hướng về máy.
 * - face_geometry.proto: pose_transform_matrix biến mô hình mặt chuẩn → mặt thật (scale đều + xoay + dời),
 *   "the last row is guaranteed to be [0 0 0 1]". Mặt nhìn thẳng ≈ ma trận xoay đơn vị ⇒ mặt chuẩn nhìn theo +Z
 *   (về phía máy), trục lên theo +Y.
 * - matrix_data.proto: layout mặc định COLUMN_MAJOR — nhưng không chắc bản JS giữ nguyên, nên tự nhận dạng:
 *   phần dời (tz ≈ −30…−80 cm) nằm ở d[12..14] (cột) hay d[3,7,11] (hàng).
 * Vì vậy không dùng góc Euler (dễ nhầm thứ tự trục) mà đọc thẳng 2 vector:
 *   f = R·(0,0,1) hướng mũi;  u = R·(0,1,0) hướng đỉnh đầu (đều trong hệ máy).
 */
function anglesFromMatrix(d) {
  const colMajor = Math.abs(d[14]) + Math.abs(d[12]) + Math.abs(d[13]) >= Math.abs(d[11]) + Math.abs(d[3]) + Math.abs(d[7]);
  const R = (i, j) => (colMajor ? d[j * 4 + i] : d[i * 4 + j]);
  let fx = R(0, 2), fy = R(1, 2), fz = R(2, 2);
  let ux = R(0, 1), uy = R(1, 1);
  const fn = Math.hypot(fx, fy, fz) || 1, un = Math.hypot(ux, uy) || 1; // bỏ scale đều
  fx /= fn; fy /= fn; fz /= fn; ux /= un; uy /= un;
  if (!Number.isFinite(fx + fy + fz + ux + uy)) return null;
  const deg = 180 / Math.PI;
  return {
    pitch: Math.asin(Math.max(-1, Math.min(1, fy))) * deg, // Y lên: mũi chếch lên = ngửa
    yaw: Math.atan2(fx, fz) * deg,                          // X phải ảnh
    roll: Math.atan2(ux, uy) * deg,                         // đỉnh đầu lệch sang phải ảnh
  };
}

/*
 * Dự phòng khi không có ma trận: từ landmark (tài liệu Face Landmarker: x,y chuẩn hoá theo rộng/cao ảnh,
 * y hướng XUỐNG; z = độ sâu, "the smaller the value the closer the landmark is to the camera",
 * cùng thang với x). aspect = rộng/cao ảnh để đổi y sang thang của x.
 */
function anglesFromLandmarks(L, aspect) {
  const P = (k) => L[k];
  if (!P(10) || !P(152) || !P(234) || !P(454)) return { yaw: 0, pitch: 0, roll: 0 };
  const deg = 180 / Math.PI, ky = 1 / (aspect || 1);
  // trục lên của mặt: cằm(152) → trán(10)
  const ux = P(10).x - P(152).x, uy = (P(10).y - P(152).y) * ky, uz = P(10).z - P(152).z;
  // trục ngang: má phải-ảnh(454) − má trái-ảnh(234)
  const rx = P(454).x - P(234).x, rz = P(454).z - P(234).z;
  return {
    pitch: Math.atan2(uz, Math.hypot(ux, uy)) * deg,  // ngửa: trán lùi xa (z tăng) so với cằm
    yaw: Math.atan2(rz, rx) * deg,                    // quay phải ảnh: má 454 lùi xa hơn má 234
    roll: Math.atan2(ux, -uy) * deg,                  // y ảnh hướng xuống ⇒ "lên" là −uy
  };
}

function faceOut(r, aspect = 1) {
  const out = [];
  const n = r.faceLandmarks ? r.faceLandmarks.length : 0;
  for (let i = 0; i < n; i++) {
    const L = r.faceLandmarks[i];
    const arr = new Float32Array(L.length * 3);
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (let j = 0; j < L.length; j++) {
      const p = L[j];
      arr[j * 3] = p.x; arr[j * 3 + 1] = p.y; arr[j * 3 + 2] = p.z;
      if (j < 468) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
    }
    const bs = {};
    const cats = r.faceBlendshapes && r.faceBlendshapes[i] && r.faceBlendshapes[i].categories;
    if (cats) for (const c of cats) if (/eyeBlink|mouthSmile|jawOpen/.test(c.categoryName)) bs[c.categoryName] = c.score;
    const m = r.facialTransformationMatrixes && r.facialTransformationMatrixes[i];
    const ang = (m && m.data && m.data.length >= 16 ? anglesFromMatrix(m.data) : null) || anglesFromLandmarks(L, aspect);
    const { yaw, pitch, roll } = ang;
    out.push({ lm: arr, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, blink: [bs.eyeBlinkLeft || 0, bs.eyeBlinkRight || 0], smile: ((bs.mouthSmileLeft || 0) + (bs.mouthSmileRight || 0)) / 2, yaw, pitch, roll });
  }
  return out;
}

function poseOut(r) {
  const out = [];
  for (const L of r.landmarks || []) {
    const arr = new Float32Array(33 * 4);
    for (let j = 0; j < 33 && j < L.length; j++) {
      arr[j * 4] = L[j].x; arr[j * 4 + 1] = L[j].y; arr[j * 4 + 2] = L[j].z; arr[j * 4 + 3] = L[j].visibility ?? 1;
    }
    out.push(arr);
  }
  return out;
}

function objOut(r, w, h) {
  return (r.detections || []).map((d) => ({
    label: d.categories && d.categories[0] ? d.categories[0].categoryName : '',
    score: d.categories && d.categories[0] ? d.categories[0].score : 0,
    box: d.boundingBox ? { x: d.boundingBox.originX / w, y: d.boundingBox.originY / h, w: d.boundingBox.width / w, h: d.boundingBox.height / h } : null,
  })).filter((d) => d.box);
}

function segOut(r) {
  const m = r.categoryMask;
  if (!m) return null;
  const data = new Uint8Array(m.getAsUint8Array());
  const out = { width: m.width, height: m.height, categories: data };
  try { m.close(); } catch (_) { /* */ }
  try { r.close && r.close(); } catch (_) { /* */ }
  return out;
}

async function run(msg) {
  const { bitmap, want = {}, still } = msg;
  // ảnh tĩnh cũng chạy bản VIDEO (dấu thời gian tăng dần): mỗi bản model giữ một WebGL context riêng,
  // thêm bản IMAGE ⇒ quá giới hạn context, trình duyệt huỷ context cũ ⇒ dò mặt/dáng chập chờn
  const mode = 'VIDEO';
  const res = { type: 'result', id: msg.id, faces: null, poses: null, objects: null, seg: null, ms: 0 };
  const t0 = performance.now();
  const w = bitmap.width, h = bitmap.height;
  const call = (inst, fnImg, fnVid) => inst[fnVid](bitmap, nextTs());
  let stage = '';
  try {
    stage = 'face'; if (want.face) { const f = await get('face', mode); if (f) res.faces = faceOut(call(f, 'detect', 'detectForVideo'), w / h); }
    stage = 'pose'; if (want.pose) { const p = await get('pose', mode); if (p) res.poses = poseOut(call(p, 'detect', 'detectForVideo')); }
    stage = 'object'; if (want.object) { const o = await get('object', mode); if (o) res.objects = objOut(call(o, 'detect', 'detectForVideo'), w, h); }
    stage = 'seg'; if (want.seg) { const s = await get('seg', mode); if (s) res.seg = segOut(call(s, 'segment', 'segmentForVideo')); }
  } catch (e) {
    res.error = String(e && e.message || e);
    res.errorIn = stage;
  }
  try { bitmap.close(); } catch (_) { /* */ }
  res.ms = performance.now() - t0;
  res.failed = failed;
  if (res.error && /Abort|RuntimeError|memory access/i.test(res.error)) { res.fatal = true; res.fatalIn = res.errorIn; } // wasm đã chết: client dựng lại worker
  const transfer = [];
  if (res.faces) for (const f of res.faces) transfer.push(f.lm.buffer);
  if (res.poses) for (const p of res.poses) transfer.push(p.buffer);
  if (res.seg) transfer.push(res.seg.categories.buffer);
  self.postMessage(res, transfer);
}

let chain = Promise.resolve();
self.onmessage = (ev) => {
  const msg = ev.data;
  chain = chain.then(async () => {
    if (msg.type === 'init') {
      const ok = {};
      for (const n of msg.preload || []) ok[n] = !!(await get(n, 'VIDEO'));
      self.postMessage({ type: 'ready', ok, delegate, loadErr, failed });
    } else if (msg.type === 'frame') {
      await run(msg);
    } else if (msg.type === 'warm') {
      await get(msg.task, msg.mode || 'VIDEO');
      self.postMessage({ type: 'warmed', task: msg.task, ok: !failed[msg.task] });
    }
  }).catch((e) => self.postMessage({ type: 'error', id: msg.id, error: String(e && e.message || e) }));
};

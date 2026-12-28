// Pose templates for Khung Vàng.
// Every pose is modelled by hand with 2D forward kinematics (see docs/pose-sources.md);
// no images or third-party keypoint data are included.

// Joint order (13 joints), MediaPipe Pose indices:
// 0 nose, 11 left_shoulder, 12 right_shoulder, 13 left_elbow, 14 right_elbow, 15 left_wrist, 16 right_wrist,
// 23 left_hip, 24 right_hip, 25 left_knee, 26 right_knee, 27 left_ankle, 28 right_ankle.
// "left" = the SUBJECT's left. Facing the camera, the subject's left appears on the IMAGE RIGHT (larger x).
export const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

export const POSE_GROUPS = ['female', 'male', 'couple', 'group', 'selfie'];

// Frame width / height for each aspect value used below.
export const ASPECTS = { '4:5': 4 / 5, '3:4': 3 / 4, '9:16': 9 / 16, '1:1': 1, '16:9': 16 / 9, '3:2': 3 / 2 };

// ---------------------------------------------------------------------------
// Skeleton builder. Units: person standing height H = 1, image axes (y down),
// origin at the hip midpoint.
// Limb angles are ABSOLUTE in the image plane: 0 = straight down, +90 = image right,
// -90 = image left, ±180 = up. Limb spec: [upperAngle, lowerAngle, upperScale = 1, lowerScale = 1]
// (scale < 1 = foreshortened toward/away from camera, > 1 = enlarged by perspective).
// ---------------------------------------------------------------------------
const SEG = { torso: 0.29, neck: 0.08, shoulder: 0.23, hip: 0.15, upperArm: 0.17, forearm: 0.15, thigh: 0.245, shin: 0.245 };

const ARM_L = [6, 2];
const ARM_R = [-6, -2];
const LEG_L = [3, 0];
const LEG_R = [-3, 0];

const rad = (d) => (d * Math.PI) / 180;
const step = (p, angle, len) => [p[0] + Math.sin(rad(angle)) * len, p[1] + Math.cos(rad(angle)) * len];

function limb(start, spec, upperLen, lowerLen) {
  const [a1, a2, s1 = 1, s2 = 1] = spec;
  const mid = step(start, a1, upperLen * s1);
  return [mid, step(mid, a2, lowerLen * s2)];
}

// b: { turn, lean, tilt, hipTilt, head: [dx, dy], aL, aR, lL, lR }
function skeleton(b) {
  const turn = b.turn ?? 1;
  const lean = b.lean ?? 0;
  const hip = [0, 0];
  const sh = step(hip, 180 - lean, SEG.torso);
  const sa = rad(lean - (b.tilt ?? 0));
  const hs = (SEG.shoulder * turn) / 2;
  const shL = [sh[0] + Math.cos(sa) * hs, sh[1] + Math.sin(sa) * hs];
  const shR = [sh[0] - Math.cos(sa) * hs, sh[1] - Math.sin(sa) * hs];
  const ha = rad(-(b.hipTilt ?? 0));
  const hh = (SEG.hip * turn) / 2;
  const hipL = [Math.cos(ha) * hh, Math.sin(ha) * hh];
  const hipR = [-hipL[0], -hipL[1]];
  const head = b.head ?? [0, 0];
  const n = step(sh, 180 - lean * 0.5, SEG.neck);
  const nose = [n[0] + head[0], n[1] + head[1]];
  const [elL, wrL] = limb(shL, b.aL ?? ARM_L, SEG.upperArm, SEG.forearm);
  const [elR, wrR] = limb(shR, b.aR ?? ARM_R, SEG.upperArm, SEG.forearm);
  const [knL, anL] = limb(hipL, b.lL ?? LEG_L, SEG.thigh, SEG.shin);
  const [knR, anR] = limb(hipR, b.lR ?? LEG_R, SEG.thigh, SEG.shin);
  return { 0: nose, 11: shL, 12: shR, 13: elL, 14: elR, 15: wrL, 16: wrR, 23: hipL, 24: hipR, 25: knL, 26: knR, 27: anL, 28: anR };
}

const r3 = (v) => Math.round(v * 1000) / 1000;

// Place a skeleton in the frame: b.at = nose position in the frame, b.h = person height / frame height.
// Joints listed in b.hide (MediaPipe indices) or farther than [-0.5, 1.5] become null.
function place(b, aspect) {
  const s = skeleton(b);
  const ar = ASPECTS[aspect];
  const [nx, ny] = b.at;
  const hide = b.hide ?? [];
  return JOINTS.map((j) => {
    if (hide.includes(j)) return null;
    const x = nx + ((s[j][0] - s[0][0]) * b.h) / ar;
    const y = ny + (s[j][1] - s[0][1]) * b.h;
    if (x < -0.5 || x > 1.5 || y < -0.5 || y > 1.5) return null;
    return [r3(x), r3(y)];
  });
}

// Common limb presets (absolute angles, see above).
const HIP_HAND_L = [35, -43];
const HIP_HAND_R = [-35, 43];
const POCKET_L = [12, -12];
const POCKET_R = [-12, 12];
const CLASP_L = [-5, -40];
const CLASP_R = [5, 40];
const HAIR_L = [150, -87];
const CHIN_L = [-10, -149, 0.7, 1];
const SIT_L = [6, 2, 0.4, 0.95];
const SIT_R = [-6, -2, 0.4, 0.95];
const WALK_A = { lL: [2, 3, 0.92, 1.05], lR: [-3, -6, 0.95, 0.85] };
const WALK_B = { lL: [3, 6, 0.95, 0.85], lR: [-2, -3, 0.92, 1.05] };
const JUMP = { aL: [155, 165], aR: [-155, -165], lL: [6, 12, 0.95, 0.5], lR: [-6, -12, 0.95, 0.5] };
const PHONE_R = [-45, -30, 1.2, 1.5];
const NO_LEGS = [25, 26, 27, 28];

// ---------------------------------------------------------------------------
// Raw templates. tips: [[vi, en], ...]
// ---------------------------------------------------------------------------
const RAW = [
  // ----------------------------- FEMALE -----------------------------
  { id: 'f-stand-hip-hand', group: 'female', vi: 'Chống hông nghiêng người', en: 'Hand on hip lean',
    tags: ['standing', 'fullbody'], scenes: ['street', 'cafe', 'travel'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.44, 0.14], h: 0.84, turn: 0.85, lean: -3, tilt: 3, hipTilt: -5, head: [0.01, 0.004],
      aL: HIP_HAND_L, aR: [-5, -2], lL: [-7, 5], lR: [-2, 0] }],
    tips: [['Dồn trọng tâm chân sau', 'Weight on back foot'], ['Tay chạm nhẹ hông', 'Hand lightly on hip']] },
  { id: 'f-stand-cross-legs', group: 'female', vi: 'Đứng bắt chéo chân', en: 'Crossed-leg stand',
    tags: ['standing', 'fullbody', 'elegant'], scenes: ['street', 'travel', 'studio'], aspect: '9:16', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.16], h: 0.8, turn: 0.9, aL: [8, 3], aR: [-8, -3], lL: [-2, -1], lR: [14, 14] }],
    tips: [['Bắt chéo chân, mũi chân thẳng', 'Cross legs, toes forward'], ['Thả lỏng vai', 'Relax your shoulders']] },
  { id: 'f-wall-lean', group: 'female', vi: 'Tựa vai vào tường', en: 'Shoulder on the wall',
    tags: ['wall', 'standing', 'fullbody'], scenes: ['street', 'cafe', 'indoor'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.42, 0.14], h: 0.84, turn: 0.75, lean: -7, tilt: 3, head: [-0.01, 0.005],
      aL: [22, -35], aR: [-3, 2], lL: [-4, 14, 0.97, 0.95], lR: [8, 4] }],
    tips: [['Tựa nhẹ vai vào tường', 'Lean shoulder lightly on wall'], ['Co nhẹ một chân', 'Bend one knee slightly']] },
  { id: 'f-walk-toward', group: 'female', vi: 'Bước đi tự nhiên', en: 'Natural walk',
    tags: ['walking', 'fullbody', 'travel'], scenes: ['street', 'travel', 'nature'], aspect: '9:16', shot: 'full', gaze: 'down',
    people: [{ at: [0.5, 0.17], h: 0.78, turn: 0.95, head: [0, 0.008], aL: [-8, -12, 0.95, 0.9], aR: [-10, -4], ...WALK_A }],
    tips: [['Bước chậm, nhìn xuống đất', 'Walk slowly, look down'], ['Đung đưa tay tự nhiên', 'Let arms swing naturally']] },
  { id: 'f-hat-brim', group: 'female', vi: 'Giữ vành mũ nhìn xa', en: 'Hat brim, distant gaze',
    tags: ['standing', 'fullbody', 'travel', 'elegant'], scenes: ['beach', 'travel', 'nature'], aspect: '4:5', shot: 'full', gaze: 'right',
    people: [{ at: [0.38, 0.14], h: 0.84, turn: 0.6, hipTilt: -4, head: [0.025, 0], aL: HAIR_L, aR: [-4, -2], lL: [-5, 6], lR: [2, 0] }],
    tips: [['Một tay giữ vành mũ', 'One hand holds hat brim'], ['Nhìn về phía xa', 'Gaze into the distance']] },
  { id: 'f-cafe-chin', group: 'female', vi: 'Chống cằm bên bàn cà phê', en: 'Chin on hand at café',
    tags: ['sitting', 'halfbody'], scenes: ['cafe', 'indoor'], aspect: '4:5', shot: 'medium', gaze: 'camera',
    people: [{ at: [0.46, 0.28], h: 1.5, turn: 0.9, head: [0.012, 0.006], aL: [5, -165, 0.9, 1], aR: [-15, 80, 0.9, 0.9], hide: NO_LEGS }],
    tips: [['Tay đỡ nhẹ dưới cằm', 'Rest chin lightly on hand'], ['Hơi nghiêng đầu', 'Tilt head slightly']] },
  { id: 'f-chair-cross', group: 'female', vi: 'Ngồi ghế vắt chân', en: 'Seated, knees crossed',
    tags: ['sitting', 'fullbody', 'elegant'], scenes: ['cafe', 'studio', 'indoor'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.48, 0.17], h: 1.0, turn: 0.85, head: [0.008, 0.005], aL: [8, -25], aR: [-10, 40],
      lL: [8, 0, 0.4, 0.95], lR: [35, 10, 0.45, 0.95] }],
    tips: [['Ngồi mép ghế, lưng thẳng', 'Sit on chair edge, back straight'], ['Vắt chân, tay đặt đùi', 'Cross knees, hands on lap']] },
  { id: 'f-hug-knees', group: 'female', vi: 'Ngồi ôm gối', en: 'Hugging knees',
    tags: ['sitting', 'fullbody'], scenes: ['beach', 'nature'], aspect: '1:1', shot: 'full', gaze: 'right',
    people: [{ at: [0.38, 0.28], h: 1.35, turn: 0.9, head: [0.02, 0.01], aL: [5, -95], aR: [-5, 95],
      lL: [175, 0, 0.55, 0.95], lR: [-175, 0, 0.55, 0.95] }],
    tips: [['Ôm gối, cằm hơi nâng', 'Hug knees, chin slightly up'], ['Nhìn về phía xa', 'Look into the distance']] },
  { id: 'f-aodai-hat', group: 'female', vi: 'Áo dài ôm nón lá', en: 'Áo dài with conical hat',
    tags: ['aodai', 'standing', 'fullbody', 'elegant'], scenes: ['travel', 'street', 'nature'], aspect: '9:16', shot: 'full', gaze: 'down',
    people: [{ at: [0.5, 0.17], h: 0.78, turn: 0.7, head: [0.006, 0.012], aL: CLASP_L, aR: CLASP_R, lL: [-4, 3], lR: [2, 0] }],
    tips: [['Ôm nón trước bụng', 'Hold the hat at waist'], ['Cúi nhẹ, mắt nhìn nón', 'Head down, eyes on hat']] },
  { id: 'f-aodai-hair', group: 'female', vi: 'Áo dài vén tóc', en: 'Áo dài, hand in hair',
    tags: ['aodai', 'standing', 'fullbody', 'elegant'], scenes: ['travel', 'nature', 'street'], aspect: '4:5', shot: 'full', gaze: 'left',
    people: [{ at: [0.58, 0.14], h: 0.84, turn: 0.75, hipTilt: 4, head: [-0.015, 0.004], aL: HAIR_L, aR: [-12, -6], lL: [2, 0], lR: [6, -3] }],
    tips: [['Một tay vén tóc', 'One hand touches hair'], ['Nhìn sang ngang, cằm hạ', 'Look sideways, chin down']] },
  { id: 'f-aodai-sit', group: 'female', vi: 'Áo dài ngồi nghiêng', en: 'Áo dài, side-seated',
    tags: ['aodai', 'sitting', 'fullbody', 'elegant'], scenes: ['cafe', 'nature', 'studio', 'indoor'], aspect: '4:5', shot: 'full', gaze: 'left',
    people: [{ at: [0.62, 0.18], h: 1.1, turn: 0.55, head: [-0.02, 0.006], aL: [-15, -70], aR: [-5, -60],
      lL: [-75, -5, 0.85, 0.95], lR: [-70, -2, 0.85, 0.95] }],
    tips: [['Ngồi lệch một phần ghế', 'Sit sideways on chair edge'], ['Hai gối dồn một bên', 'Knees together to one side']] },
  { id: 'f-over-shoulder', group: 'female', vi: 'Ngoái nhìn qua vai', en: 'Over-the-shoulder look',
    tags: ['halfbody', 'elegant'], scenes: ['studio', 'street'], aspect: '4:5', shot: 'medium', gaze: 'camera',
    people: [{ at: [0.42, 0.23], h: 1.5, turn: 0.45, tilt: 5, head: [0.03, 0.01], aL: [-8, -10], aR: [-4, -2] }],
    tips: [['Xoay người, ngoái lại máy', 'Turn body, look back at camera'], ['Cằm sát vai trước', 'Chin near front shoulder']] },
  { id: 'f-jump', group: 'female', vi: 'Nhảy lên vui vẻ', en: 'Happy jump',
    tags: ['playful', 'fullbody'], scenes: ['beach', 'nature', 'travel'], aspect: '9:16', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.27], h: 0.74, head: [0, -0.006], ...JUMP }],
    tips: [['Đếm 1-2-3 rồi nhảy', 'Count 1-2-3 then jump'], ['Co chân ra sau', 'Kick feet back']] },
  { id: 'f-arms-open', group: 'female', vi: 'Dang tay đón gió', en: 'Arms open to the wind',
    tags: ['travel', 'fullbody', 'playful'], scenes: ['travel', 'beach', 'nature'], aspect: '3:2', shot: 'full', gaze: 'camera',
    people: [{ at: [0.33, 0.3], h: 0.6, head: [0, -0.008], aL: [100, 95], aR: [-100, -95] }],
    tips: [['Dang rộng hai tay', 'Open your arms wide'], ['Ngẩng mặt, cười tươi', 'Lift your face, smile']] },
  { id: 'f-closeup-cheek', group: 'female', vi: 'Cận mặt tay chạm má', en: 'Close-up, hand on cheek',
    tags: ['closeup', 'elegant'], scenes: ['studio', 'indoor', 'cafe'], aspect: '4:5', shot: 'closeup', gaze: 'camera',
    people: [{ at: [0.5, 0.37], h: 3.0, turn: 0.85, head: [0.01, 0.004], aR: [10, 167, 0.6, 1] }],
    tips: [['Đầu ngón tay chạm má', 'Fingertips touch your cheek'], ['Mắt nhìn thẳng ống kính', 'Eyes straight to lens']] },

  // ------------------------------ MALE ------------------------------
  { id: 'm-pockets', group: 'male', vi: 'Đút tay túi quần', en: 'Hands in pockets',
    tags: ['standing', 'fullbody'], scenes: ['street', 'studio', 'travel'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.14], h: 0.86, turn: 0.95, aL: POCKET_L, aR: POCKET_R, lL: [6, 2], lR: [-6, -2] }],
    tips: [['Đút hờ tay vào túi', 'Hands loosely in pockets'], ['Đứng rộng bằng vai', 'Feet shoulder-width apart']] },
  { id: 'm-arms-crossed', group: 'male', vi: 'Khoanh tay tự tin', en: 'Confident crossed arms',
    tags: ['standing', 'halfbody'], scenes: ['studio', 'street', 'indoor'], aspect: '4:5', shot: 'medium', gaze: 'camera',
    people: [{ at: [0.5, 0.23], h: 1.5, turn: 0.9, head: [0, -0.004], aL: [3, -100], aR: [-3, 100], lL: [5, 0], lR: [-5, 0] }],
    tips: [['Khoanh tay, vai thả lỏng', 'Cross arms, relax shoulders'], ['Hạ nhẹ cằm', 'Lower your chin slightly']] },
  { id: 'm-wall-foot', group: 'male', vi: 'Tựa tường co một chân', en: 'Wall lean, foot up',
    tags: ['wall', 'standing', 'fullbody'], scenes: ['street', 'cafe'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.45, 0.14], h: 0.86, turn: 0.9, aL: POCKET_L, aR: [-6, -2], lL: [3, 1], lR: [-15, 30, 0.85, 0.55] }],
    tips: [['Lưng tựa tường, co một chân', 'Back on wall, bend one leg'], ['Bàn chân áp lên tường', 'Foot flat on the wall']] },
  { id: 'm-walk-side', group: 'male', vi: 'Sải bước ngang khung', en: 'Side stride',
    tags: ['walking', 'fullbody', 'travel'], scenes: ['street', 'travel'], aspect: '3:2', shot: 'full', gaze: 'right',
    people: [{ at: [0.36, 0.2], h: 0.72, turn: 0.3, head: [0.04, 0], aL: [-18, -10], aR: [20, 35], lL: [22, 6], lR: [-18, -40] }],
    tips: [['Bước dài, mắt nhìn phía trước', 'Long stride, eyes ahead'], ['Vung tay tự nhiên', 'Swing arms naturally']] },
  { id: 'm-sit-steps', group: 'male', vi: 'Ngồi bậc thềm', en: 'Sitting on steps',
    tags: ['sitting', 'fullbody'], scenes: ['street', 'travel'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.3], h: 1.3, turn: 0.95, head: [0, 0.006], aL: [8, -30], aR: [-8, 30],
      lL: [160, 2, 0.6, 0.95], lR: [-160, -2, 0.6, 0.95] }],
    tips: [['Khuỷu tay tì lên gối', 'Elbows resting on knees'], ['Thả lỏng hai bàn tay', 'Let hands hang loosely']] },
  { id: 'm-cafe-cup', group: 'male', vi: 'Cầm ly cà phê nhìn ra ngoài', en: 'Coffee cup, looking out',
    tags: ['sitting', 'halfbody'], scenes: ['cafe', 'indoor'], aspect: '4:5', shot: 'medium', gaze: 'right',
    people: [{ at: [0.4, 0.27], h: 1.5, turn: 0.8, head: [0.025, 0], aL: [5, -150, 1, 0.6], aR: [-15, 80, 0.9, 0.9], hide: NO_LEGS }],
    tips: [['Cầm ly ngang ngực', 'Hold cup at chest level'], ['Nhìn ra cửa sổ', 'Look out the window']] },
  { id: 'm-jacket-shoulder', group: 'male', vi: 'Vắt áo khoác qua vai', en: 'Jacket over shoulder',
    tags: ['standing', 'fullbody', 'elegant'], scenes: ['street', 'studio'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.48, 0.14], h: 0.86, turn: 0.85, head: [0.01, 0], aL: [25, -158], aR: POCKET_R, lL: [4, 0], lR: [-8, 4] }],
    tips: [['Vắt áo khoác qua vai', 'Jacket slung over shoulder'], ['Tay kia đút túi', 'Other hand in pocket']] },
  { id: 'm-adjust-cuff', group: 'male', vi: 'Chỉnh cổ tay áo', en: 'Adjusting the cuff',
    tags: ['halfbody', 'elegant'], scenes: ['studio', 'indoor'], aspect: '4:5', shot: 'medium', gaze: 'down',
    people: [{ at: [0.5, 0.23], h: 1.5, turn: 0.8, head: [0.005, 0.014], aL: [10, -75], aR: [-12, 77] }],
    tips: [['Chỉnh cổ tay áo', 'Adjust your shirt cuff'], ['Mắt nhìn xuống tay', 'Eyes down to hands']] },
  { id: 'm-railing', group: 'male', vi: 'Tì lan can ngắm cảnh', en: 'Leaning on the railing',
    tags: ['standing', 'fullbody', 'travel'], scenes: ['travel', 'beach', 'nature'], aspect: '3:2', shot: 'full', gaze: 'right',
    people: [{ at: [0.42, 0.25], h: 0.7, turn: 0.6, lean: 8, head: [0.03, 0.004],
      aL: [45, 95, 0.9, 0.8], aR: [40, 100, 0.9, 0.8], lL: [6, 2], lR: [10, 8] }],
    tips: [['Tì tay lên lan can', 'Rest forearms on the railing'], ['Nhìn về phía cảnh', 'Look toward the view']] },
  { id: 'm-closeup-chin', group: 'male', vi: 'Cận mặt tay chống cằm', en: 'Close-up, hand under chin',
    tags: ['closeup'], scenes: ['studio', 'indoor', 'cafe'], aspect: '4:5', shot: 'closeup', gaze: 'camera',
    people: [{ at: [0.5, 0.37], h: 3.0, turn: 0.85, aL: CHIN_L }],
    tips: [['Tay chống nhẹ dưới cằm', 'Knuckles lightly under chin'], ['Hơi nghiêng người tới', 'Lean slightly forward']] },
  { id: 'm-squat', group: 'male', vi: 'Ngồi xổm đường phố', en: 'Street squat',
    tags: ['sitting', 'fullbody', 'playful'], scenes: ['street', 'travel'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.3], h: 1.4, aL: [20, -40], aR: [-20, 40], lL: [150, 10, 0.7, 0.95], lR: [-150, -10, 0.7, 0.95] }],
    tips: [['Ngồi xổm, tay tì gối', 'Squat, forearms on knees'], ['Lưng thẳng, nhìn máy', 'Back straight, look at lens']] },
  { id: 'm-hair-swipe', group: 'male', vi: 'Vuốt tóc', en: 'Hand through hair',
    tags: ['halfbody', 'playful'], scenes: ['street', 'studio'], aspect: '4:5', shot: 'medium', gaze: 'down',
    people: [{ at: [0.5, 0.24], h: 1.5, turn: 0.85, head: [-0.01, 0.01], aL: HAIR_L, aR: [-8, -2] }],
    tips: [['Vuốt tóc ra sau', 'Run hand through hair'], ['Nhìn xuống, cười nhẹ', 'Look down, slight smile']] },
  { id: 'm-beach-pockets', group: 'male', vi: 'Đứng ngắm biển', en: 'Looking out to sea',
    tags: ['standing', 'fullbody', 'travel'], scenes: ['beach', 'nature'], aspect: '16:9', shot: 'full', gaze: 'left',
    people: [{ at: [0.64, 0.3], h: 0.62, turn: 0.65, hipTilt: 3, head: [-0.03, 0], aL: POCKET_L, aR: [-10, 10], lL: [3, 0], lR: [8, -4] }],
    tips: [['Tay đút túi, nhìn ra biển', 'Hands in pockets, face the sea'], ['Dồn trọng tâm một chân', 'Weight on one leg']] },
  { id: 'm-landmark-point', group: 'male', vi: 'Chỉ tay về công trình', en: 'Pointing at the landmark',
    tags: ['travel', 'fullbody', 'playful'], scenes: ['travel'], aspect: '3:2', shot: 'full', gaze: 'right',
    people: [{ at: [0.32, 0.28], h: 0.64, turn: 0.8, head: [0.025, 0], aL: [120, 115], aR: [-6, -2] }],
    tips: [['Chỉ tay về công trình', 'Point toward the landmark'], ['Mắt nhìn theo tay', 'Eyes follow your hand']] },
  { id: 'm-chair-wide', group: 'male', vi: 'Ngồi ghế, tay đan gối', en: 'Seated, hands clasped',
    tags: ['sitting', 'fullbody'], scenes: ['studio', 'indoor'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.2], h: 1.0, aL: [5, -35], aR: [-5, 35], lL: [25, 4, 0.45, 0.95], lR: [-25, -4, 0.45, 0.95] }],
    tips: [['Ngồi rộng chân, lưng thẳng', 'Knees apart, back straight'], ['Hai tay đan vào nhau', 'Clasp hands together']] },

  // ----------------------------- COUPLE -----------------------------
  { id: 'c-walk-hand', group: 'couple', vi: 'Nắm tay đi dạo', en: 'Walking hand in hand',
    tags: ['walking', 'fullbody'], scenes: ['street', 'beach', 'nature', 'travel'], aspect: '4:5', shot: 'full', gaze: 'away',
    people: [
      { at: [0.34, 0.19], h: 0.78, turn: 0.95, head: [0.01, 0], aL: [12, 8], aR: [-8, -3], ...WALK_B },
      { at: [0.66, 0.14], h: 0.84, turn: 0.95, head: [-0.01, 0], aL: [8, 3], aR: [-12, -8], ...WALK_A },
    ],
    tips: [['Nắm tay, bước về phía máy', 'Hold hands, walk toward camera'], ['Nhìn nhau và cười', 'Look at each other, laugh']] },
  { id: 'c-back-hug', group: 'couple', vi: 'Ôm từ phía sau', en: 'Back hug',
    tags: ['standing', 'fullbody'], scenes: ['nature', 'beach', 'studio'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.45, 0.2], h: 0.78, turn: 0.95, aL: [0, -56, 1, 0.5], aR: [0, 68, 1, 0.8], lL: [-4, 2], lR: [3, 0] },
      { at: [0.56, 0.13], h: 0.82, turn: 0.95, head: [-0.01, 0.01], aL: [-20, -41], aR: [-25, 30], hide: [23, 24, 25, 26, 27, 28] },
    ],
    tips: [['Ôm nhẹ eo từ phía sau', 'Hug gently from behind'], ['Tựa cằm cạnh đầu nàng', 'Rest chin beside her head']] },
  { id: 'c-forehead', group: 'couple', vi: 'Chạm trán', en: 'Forehead touch',
    tags: ['closeup', 'elegant'], scenes: ['studio', 'nature', 'beach'], aspect: '4:5', shot: 'closeup', gaze: 'down',
    people: [
      { at: [0.455, 0.42], h: 2.2, turn: 0.3, head: [0.035, 0.01], aL: [15, 175, 0.7, 0.8], aR: [10, 170, 0.7, 0.8] },
      { at: [0.545, 0.39], h: 2.35, turn: 0.3, head: [-0.035, 0.01], aL: [-25, -70], aR: [-30, -75] },
    ],
    tips: [['Nhắm mắt, chạm nhẹ trán', 'Close eyes, touch foreheads'], ['Hít thở chậm, thả lỏng', 'Breathe slowly, relax']] },
  { id: 'c-piggyback', group: 'couple', vi: 'Cõng trên lưng', en: 'Piggyback',
    tags: ['playful', 'halfbody'], scenes: ['beach', 'street', 'travel', 'nature'], aspect: '4:5', shot: 'medium', gaze: 'camera',
    people: [
      { at: [0.45, 0.34], h: 1.3, turn: 0.95, aL: [20, 5], aR: [-20, -5] },
      { at: [0.6, 0.18], h: 1.25, turn: 0.9, head: [-0.015, 0.005], aL: [5, -70], aR: [-5, 55], hide: [23, 24, 25, 26, 27, 28] },
    ],
    tips: [['Nàng ôm cổ từ phía sau', 'She hugs his neck from behind'], ['Cả hai cười thật tươi', 'Both laugh big']] },
  { id: 'c-bench', group: 'couple', vi: 'Ngồi ghế tựa vai', en: 'Bench, head on shoulder',
    tags: ['sitting', 'fullbody'], scenes: ['nature', 'street', 'travel', 'cafe'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.455, 0.255], h: 0.9, turn: 0.9, lean: 12, head: [0.02, 0.01], aL: [8, -40], aR: [-2, 35], lL: [10, 0, 0.4, 0.95], lR: [-2, 4, 0.4, 0.95] },
      { at: [0.6, 0.22], h: 0.95, turn: 0.95, aL: [6, -20], aR: [-4, 30], lL: SIT_L, lR: SIT_R },
    ],
    tips: [['Tựa đầu lên vai anh', 'Rest head on his shoulder'], ['Hai tay đặt trên đùi', 'Hands resting on laps']] },
  { id: 'c-look-eyes', group: 'couple', vi: 'Nhìn nhau cười', en: 'Eye to eye',
    tags: ['standing', 'halfbody'], scenes: ['street', 'studio', 'cafe', 'nature'], aspect: '4:5', shot: 'medium', gaze: 'away',
    people: [
      { at: [0.42, 0.27], h: 1.35, turn: 0.6, head: [0.025, 0.005], aL: [10, 170], aR: [-6, -2] },
      { at: [0.6, 0.22], h: 1.45, turn: 0.6, head: [-0.025, 0], aL: [6, 2], aR: [-15, -25], hide: [16] },
    ],
    tips: [['Nhìn vào mắt nhau', "Look into each other's eyes"], ['Tay nàng đặt lên ngực anh', 'Her hand on his chest']] },
  { id: 'c-twirl', group: 'couple', vi: 'Xoay người dưới tay', en: 'Twirl under his hand',
    tags: ['playful', 'standing', 'fullbody'], scenes: ['studio', 'street', 'beach'], aspect: '4:5', shot: 'full', gaze: 'away',
    people: [
      { at: [0.38, 0.24], h: 0.74, turn: 0.9, head: [0, -0.005], aL: [-160, -160], aR: [-60, -75], lL: [-6, -8], lR: [4, 2] },
      { at: [0.66, 0.2], h: 0.78, turn: 0.9, aL: [6, 2], aR: [-125, -165], lL: [5, 0], lR: [-5, 0] },
    ],
    tips: [['Anh giơ tay, nàng xoay người', 'He raises hand, she spins'], ['Chụp liên tục khi xoay', 'Burst shoot during the spin']] },
  { id: 'c-back-to-back', group: 'couple', vi: 'Tựa lưng vào nhau', en: 'Back to back',
    tags: ['standing', 'fullbody', 'playful'], scenes: ['street', 'studio', 'travel'], aspect: '3:2', shot: 'full', gaze: 'away',
    people: [
      { at: [0.45, 0.24], h: 0.73, turn: 0.3, head: [-0.03, 0], aL: [-8, -100, 0.9, 0.6], aR: [-12, -95, 0.9, 0.7], lL: [2, 0], lR: [-4, 0] },
      { at: [0.55, 0.2], h: 0.78, turn: 0.3, head: [0.03, 0], aL: [12, 95, 0.9, 0.7], aR: [8, 100, 0.9, 0.6], lL: [4, 0], lR: [-2, 0] },
    ],
    tips: [['Tựa lưng vào nhau', 'Stand back to back'], ['Khoanh tay, nhìn hai phía', 'Cross arms, look opposite ways']] },
  { id: 'c-kiss-cheek', group: 'couple', vi: 'Hôn má', en: 'Cheek kiss',
    tags: ['closeup', 'playful'], scenes: ['studio', 'street', 'cafe', 'travel'], aspect: '4:5', shot: 'closeup', gaze: 'camera',
    people: [
      { at: [0.42, 0.42], h: 2.6, turn: 0.9, head: [0.005, 0] },
      { at: [0.585, 0.37], h: 2.45, turn: 0.3, head: [-0.035, 0.01] },
    ],
    tips: [['Nàng hôn nhẹ lên má', 'She kisses his cheek'], ['Anh cười, nhìn ống kính', 'He smiles at the lens']] },
  { id: 'c-aodai-pair', group: 'couple', vi: 'Đôi áo dài đứng cạnh nhau', en: 'Áo dài pair',
    tags: ['aodai', 'standing', 'fullbody', 'elegant'], scenes: ['travel', 'nature', 'street', 'studio'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.37, 0.18], h: 0.79, turn: 0.7, head: [0.012, 0.008], aL: CLASP_L, aR: CLASP_R, lL: [-4, 3], lR: [2, 0] },
      { at: [0.62, 0.14], h: 0.84, turn: 0.8, head: [-0.008, 0], aL: CLASP_L, aR: CLASP_R, lL: [4, 0], lR: [-4, 0] },
    ],
    tips: [['Xoay người về phía nhau', 'Angle bodies toward each other'], ['Nàng ôm nón, anh chắp tay', 'She holds hat, he clasps hands']] },

  // ------------------------------ GROUP ------------------------------
  { id: 'g-three-triangle', group: 'group', vi: 'Ba người khoác vai', en: 'Trio, arms on shoulders',
    tags: ['standing', 'fullbody'], scenes: ['travel', 'street', 'nature'], aspect: '3:2', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.33, 0.24], h: 0.74, turn: 0.9, aL: [25, -10], aR: [-8, -3], hide: [15] },
      { at: [0.5, 0.18], h: 0.8, aL: [55, 80], aR: [-55, -80] },
      { at: [0.67, 0.24], h: 0.74, turn: 0.9, aL: [8, 3], aR: [-25, 10], hide: [16] },
    ],
    tips: [['Người cao đứng giữa', 'Tallest in the middle'], ['Khoác vai, đầu so le', 'Arms around, heads staggered']] },
  { id: 'g-two-sit-one-stand', group: 'group', vi: 'Hai ngồi một đứng', en: 'Two seated, one standing',
    tags: ['sitting', 'standing', 'fullbody'], scenes: ['cafe', 'indoor', 'studio', 'street'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.33, 0.38], h: 0.8, turn: 0.95, aL: [8, -25], aR: [-8, 25], lL: SIT_L, lR: SIT_R },
      { at: [0.5, 0.14], h: 0.82, aL: [40, 10], aR: [-40, -10] },
      { at: [0.67, 0.38], h: 0.8, turn: 0.95, aL: [8, -25], aR: [-8, 25], lL: SIT_L, lR: SIT_R },
    ],
    tips: [['Hai người ngồi, một đứng giữa', 'Two sit, one stands centre'], ['Tay đặt lên vai người ngồi', 'Hands on seated shoulders']] },
  { id: 'g-four-stagger', group: 'group', vi: 'Bốn người đứng so le', en: 'Staggered four',
    tags: ['standing', 'fullbody', 'travel'], scenes: ['travel', 'beach', 'nature', 'street'], aspect: '16:9', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.22, 0.24], h: 0.66, turn: 0.85, lean: 4, aL: [25, -10], aR: HIP_HAND_R, hide: [15] },
      { at: [0.4, 0.19], h: 0.72, turn: 0.9, aL: [25, -10], aR: [-25, 10], hide: [15, 16] },
      { at: [0.6, 0.2], h: 0.7, turn: 0.9, aL: [25, -10], aR: [-25, 10], hide: [15, 16] },
      { at: [0.78, 0.25], h: 0.64, turn: 0.85, lean: -4, aL: HIP_HAND_L, aR: [-25, 10], hide: [16] },
    ],
    tips: [['Đứng so le, đừng thẳng hàng', 'Stagger, not in a line'], ['Người ngoài xoay vào giữa', 'Outer people angle inward']] },
  { id: 'g-three-walk', group: 'group', vi: 'Ba người sải bước', en: 'Trio walking',
    tags: ['walking', 'fullbody', 'playful'], scenes: ['street', 'travel', 'beach'], aspect: '3:2', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.32, 0.24], h: 0.72, turn: 0.95, aL: [-8, -12, 0.95, 0.9], aR: [-10, -4], ...WALK_A },
      { at: [0.5, 0.2], h: 0.76, turn: 0.95, aL: [10, 4], aR: [8, 12, 0.95, 0.9], ...WALK_B },
      { at: [0.68, 0.25], h: 0.7, turn: 0.95, aL: [-8, -12, 0.95, 0.9], aR: [-10, -4], ...WALK_A },
    ],
    tips: [['Cùng bước về phía máy', 'Walk toward camera together'], ['Nói chuyện, cười tự nhiên', 'Chat and laugh naturally']] },
  { id: 'g-four-jump', group: 'group', vi: 'Bốn người cùng nhảy', en: 'Group jump',
    tags: ['playful', 'fullbody'], scenes: ['beach', 'nature', 'travel'], aspect: '16:9', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.2, 0.31], h: 0.58, ...JUMP },
      { at: [0.4, 0.28], h: 0.62, ...JUMP },
      { at: [0.6, 0.29], h: 0.6, ...JUMP },
      { at: [0.8, 0.32], h: 0.57, ...JUMP },
    ],
    tips: [['Đếm 1-2-3 cùng nhảy', 'Count 1-2-3, jump together'], ['Giơ cao hai tay', 'Throw both arms up']] },
  { id: 'g-three-heads', group: 'group', vi: 'Ba người chụm đầu', en: 'Heads together',
    tags: ['closeup', 'playful'], scenes: ['cafe', 'indoor', 'travel', 'street'], aspect: '3:2', shot: 'closeup', gaze: 'camera',
    people: [
      { at: [0.3, 0.44], h: 2.0, turn: 0.75, lean: 6, head: [0.015, 0.005] },
      { at: [0.5, 0.36], h: 2.0, turn: 0.8 },
      { at: [0.7, 0.45], h: 2.0, turn: 0.75, lean: -6, head: [-0.015, 0.005] },
    ],
    tips: [['Chụm đầu sát nhau', 'Lean heads close together'], ['Người giữa hơi cao hơn', 'Middle person slightly higher']] },
  { id: 'g-four-bench', group: 'group', vi: 'Bốn người ngồi ghế dài', en: 'Four on a bench',
    tags: ['sitting', 'fullbody'], scenes: ['street', 'nature', 'cafe', 'travel'], aspect: '16:9', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.22, 0.33], h: 0.72, turn: 0.9, lean: 4, aL: [8, -25], aR: [-8, 25], lL: SIT_L, lR: SIT_R },
      { at: [0.41, 0.3], h: 0.75, turn: 0.95, aL: [8, -25], aR: [-8, 25], lL: SIT_L, lR: SIT_R },
      { at: [0.59, 0.31], h: 0.74, turn: 0.95, aL: [8, -25], aR: [-8, 25], lL: SIT_L, lR: SIT_R },
      { at: [0.78, 0.33], h: 0.7, turn: 0.9, lean: -4, aL: [8, -25], aR: [-8, 25], lL: SIT_L, lR: SIT_R },
    ],
    tips: [['Ngồi sát nhau trên ghế', 'Sit close on the bench'], ['Nghiêng nhẹ vào giữa', 'Lean slightly toward centre']] },

  // ------------------------------ SELFIE ------------------------------
  { id: 's-high-angle', group: 'selfie', vi: 'Selfie giơ máy cao', en: 'High-angle selfie',
    tags: ['closeup'], scenes: ['street', 'cafe', 'travel', 'indoor'], aspect: '3:4', shot: 'closeup', gaze: 'camera',
    people: [{ at: [0.5, 0.42], h: 2.6, turn: 0.85, head: [0.012, -0.004], aR: [-140, -150, 1.1, 1.3] }],
    tips: [['Giơ máy cao hơn mắt', 'Hold phone above eye level'], ['Hơi nghiêng mặt, cằm đưa ra', 'Turn face, chin forward']] },
  { id: 's-side-arm', group: 'selfie', vi: 'Selfie duỗi tay ngang', en: 'Side-arm selfie',
    tags: ['closeup', 'travel'], scenes: ['travel', 'beach', 'nature'], aspect: '3:4', shot: 'closeup', gaze: 'camera',
    people: [{ at: [0.45, 0.42], h: 2.6, turn: 0.8, head: [-0.012, 0.004], aL: [70, 100, 1.2, 1.4] }],
    tips: [['Duỗi tay sang ngang', 'Extend arm to the side'], ['Nghiêng đầu về phía máy', 'Tilt head toward phone']] },
  { id: 's-mirror', group: 'selfie', vi: 'Selfie gương toàn thân', en: 'Full-body mirror selfie',
    tags: ['standing', 'fullbody'], scenes: ['indoor', 'studio', 'cafe'], aspect: '9:16', shot: 'full', gaze: 'down',
    people: [{ at: [0.5, 0.18], h: 0.78, turn: 0.85, head: [0.01, 0.012], aL: HIP_HAND_L, aR: [-10, 160], lL: [-7, 5], lR: [-2, 0] }],
    tips: [['Cầm máy lệch sang bên mặt', 'Hold phone beside your face'], ['Một tay chống hông', 'One hand on hip']] },
  { id: 's-duo-cheek', group: 'selfie', vi: 'Selfie đôi má kề má', en: 'Cheek-to-cheek duo selfie',
    tags: ['closeup', 'playful'], scenes: ['cafe', 'travel', 'street', 'beach'], aspect: '3:4', shot: 'closeup', gaze: 'camera',
    people: [
      { at: [0.37, 0.46], h: 2.3, turn: 0.85, head: [0.015, 0.005], aR: [-50, -40, 1.2, 1.5] },
      { at: [0.63, 0.44], h: 2.4, turn: 0.85, head: [-0.015, 0.005] },
    ],
    tips: [['Áp má sát nhau', 'Press cheeks together'], ['Cùng nhìn vào ống kính', 'Both look into the lens']] },
  { id: 's-group-wide', group: 'selfie', vi: 'Selfie nhóm giơ cao', en: 'Group selfie from above',
    tags: ['halfbody', 'playful'], scenes: ['travel', 'cafe', 'street', 'beach'], aspect: '1:1', shot: 'medium', gaze: 'camera',
    people: [
      { at: [0.27, 0.46], h: 1.7, turn: 0.85, lean: 5, head: [0.01, 0.005] },
      { at: [0.5, 0.38], h: 1.85, aR: [-150, -160, 1.1, 1.3] },
      { at: [0.73, 0.47], h: 1.7, turn: 0.85, lean: -5, head: [-0.01, 0.005] },
    ],
    tips: [['Giơ máy cao, chúc xuống', 'Phone high, angled down'], ['Mọi người chụm vào giữa', 'Everyone squeeze to the middle']] },
  { id: 's-chin-hand', group: 'selfie', vi: 'Selfie tay đỡ cằm', en: 'Chin-on-hand selfie',
    tags: ['closeup', 'elegant'], scenes: ['cafe', 'indoor'], aspect: '3:4', shot: 'closeup', gaze: 'camera',
    people: [{ at: [0.5, 0.4], h: 2.6, turn: 0.85, aL: CHIN_L, aR: PHONE_R }],
    tips: [['Tay đỡ nhẹ dưới cằm', 'Hand lightly under chin'], ['Mắt nhìn ống kính', 'Eyes on the lens']] },
  { id: 's-peace', group: 'selfie', vi: 'Selfie giơ tay chữ V', en: 'Peace-sign selfie',
    tags: ['closeup', 'playful'], scenes: ['street', 'cafe', 'travel', 'beach'], aspect: '3:4', shot: 'closeup', gaze: 'camera',
    people: [{ at: [0.44, 0.42], h: 2.6, turn: 0.9, head: [0.01, 0], aL: [10, 175, 0.6, 1], aR: PHONE_R }],
    tips: [['Giơ chữ V cạnh má', 'Peace sign beside cheek'], ['Cười thật tươi', 'Big smile']] },
];

function compile(p) {
  return {
    id: p.id,
    group: p.group,
    name: { vi: p.vi, en: p.en },
    tags: p.tags,
    scenes: p.scenes,
    aspect: p.aspect,
    shot: p.shot,
    gaze: p.gaze,
    people: p.people.map((b) => ({ kp: place(b, p.aspect) })),
    tips: { vi: p.tips.map((t) => t[0]), en: p.tips.map((t) => t[1]) },
  };
}

export const POSES = RAW.map(compile);

// Suggestion list. group: one of POSE_GROUPS; scene: one of the scene tags; people: number of people in view.
// Exact group match first, then people count, then scene match; original order breaks ties.
export function posesFor({ group, scene, people } = {}) {
  const scored = [];
  POSES.forEach((p, i) => {
    if (group && p.group !== group) return;
    const n = p.people.length;
    let s = 0;
    if (people) {
      if (n === people) s += 4;
      else if (people >= 3 && n >= 3) s += 2;
      else if (!group) return;
      else s -= 2;
    }
    if (scene && p.scenes.includes(scene)) s += 2;
    scored.push({ p, s, i });
  });
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  return scored.map((x) => x.p);
}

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
const HAIR_R = [-150, 87];
const CROSS_L = [3, -100];
const CROSS_R = [-3, 100];
const KNEE_UP_L = [160, 2, 0.6, 0.95];
const KNEE_UP_R = [-160, -2, 0.6, 0.95];
const CROSS_SIT = { lL: [72, -80, 0.7, 0.65], lR: [-72, 80, 0.7, 0.65] };
const SQUAT = { aL: [20, -40], aR: [-20, 40], lL: [150, 10, 0.7, 0.95], lR: [-150, -10, 0.7, 0.95] };
const STAR = { aL: [135, 140], aR: [-135, -140], lL: [22, 22], lR: [-22, -22] };
const RUN_L = { lL: [20, 45, 1, 0.85], lR: [-28, -8] };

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
    people: [{ at: [0.5, 0.37], h: 3.0, turn: 0.85, head: [0.01, 0.004], aR: [25, 168, 0.5, 0.97] }],
    tips: [['Đầu ngón tay chạm má', 'Fingertips touch your cheek'], ['Mắt nhìn thẳng ống kính', 'Eyes straight to lens']] },

  { id: 'f-hair-both', group: 'female', vi: 'Hai tay vén tóc', en: 'Both hands in hair',
    tags: ['halfbody', 'elegant'], scenes: ['studio', 'beach', 'street'], aspect: '4:5', shot: 'medium', gaze: 'camera',
    people: [{ at: [0.5, 0.25], h: 1.5, turn: 0.85, tilt: -3, head: [0.008, 0.006], aL: HAIR_L, aR: HAIR_R }],
    tips: [['Hai tay luồn nhẹ vào tóc', 'Run both hands into your hair'], ['Mở rộng khuỷu tay, hạ cằm', 'Elbows wide, chin down']] },
  { id: 'f-walk-glance', group: 'female', vi: 'Bước ngang ngoái nhìn', en: 'Walking past, glance back',
    tags: ['walking', 'fullbody', 'travel'], scenes: ['street', 'travel', 'beach'], aspect: '9:16', shot: 'full', gaze: 'camera',
    people: [{ at: [0.42, 0.17], h: 0.78, turn: 0.4, head: [0.012, 0.004], aL: [-15, -8], aR: [18, 25], lL: [14, 4], lR: [-14, -30] }],
    tips: [['Bước ngang qua khung', 'Walk across the frame'], ['Quay đầu nhìn máy giữa bước', 'Turn your head to camera mid-step']] },
  { id: 'f-steps-knees-side', group: 'female', vi: 'Ngồi bậc thềm, gối nghiêng', en: 'Steps, knees to one side',
    tags: ['sitting', 'fullbody'], scenes: ['street', 'travel', 'cafe'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [{ at: [0.46, 0.3], h: 1.3, turn: 0.9, head: [0.012, 0.006], aL: [60, -60], aR: [-30, 80],
      lL: [150, -12, 0.6, 0.95], lR: [160, -8, 0.6, 0.95] }],
    tips: [['Chụm gối, nghiêng về một bên', 'Knees together, tipped to one side'], ['Hai tay gác hờ lên gối', 'Forearms resting on knees']] },
  { id: 'f-cross-legged', group: 'female', vi: 'Ngồi xếp bằng', en: 'Cross-legged on the floor',
    tags: ['sitting', 'fullbody'], scenes: ['nature', 'beach', 'indoor'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.3], h: 1.35, turn: 0.95, head: [0.006, 0.006], aL: [12, 10], aR: [-12, -10], ...CROSS_SIT }],
    tips: [['Ngồi xếp bằng, lưng thẳng', 'Sit cross-legged, back tall'], ['Tay đặt hờ trên đùi', 'Hands resting on thighs']] },
  { id: 'f-both-hips', group: 'female', vi: 'Hai tay chống hông', en: 'Hands on both hips',
    tags: ['standing', 'fullbody'], scenes: ['street', 'studio', 'travel'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.14], h: 0.84, turn: 0.95, head: [0, -0.003], aL: HIP_HAND_L, aR: HIP_HAND_R, lL: [7, 3], lR: [-7, -3] }],
    tips: [['Hai tay chống vào eo', 'Both hands on your waist'], ['Đứng rộng chân, ngẩng cao đầu', 'Feet apart, chin up']] },
  { id: 'f-twirl', group: 'female', vi: 'Xoay váy', en: 'Dress twirl',
    tags: ['playful', 'standing', 'fullbody'], scenes: ['beach', 'nature', 'studio'], aspect: '9:16', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.17], h: 0.78, turn: 0.85, lean: 4, head: [0.012, -0.002], aL: [65, 80], aR: [-60, -75], lL: [-3, 0], lR: [-8, 12, 1, 0.95] }],
    tips: [['Xoay một vòng cho váy bay', 'Spin so the dress flares'], ['Chụp liên tục, giữ nụ cười', 'Burst shoot, keep smiling']] },
  { id: 'f-curtsy', group: 'female', vi: 'Nhún chào nắm vạt váy', en: 'Curtsy, holding the skirt',
    tags: ['standing', 'fullbody', 'elegant'], scenes: ['studio', 'nature', 'travel'], aspect: '4:5', shot: 'full', gaze: 'down',
    people: [{ at: [0.5, 0.15], h: 0.84, turn: 0.85, lean: -3, head: [0.01, 0.012], aL: [35, 25], aR: [-35, -25], lL: [-4, 2], lR: [12, 25, 0.95, 0.8] }],
    tips: [['Hai tay nắm nhẹ hai bên váy', 'Lightly pinch the skirt on both sides'], ['Chéo một chân ra sau, nhún nhẹ', 'Cross one leg back, dip a little']] },
  { id: 'f-sit-lean-back', group: 'female', vi: 'Ngồi bệt chống tay ra sau', en: 'Seated, leaning back on hands',
    tags: ['sitting', 'fullbody'], scenes: ['beach', 'nature'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [{ at: [0.45, 0.33], h: 1.3, turn: 0.9, head: [0.01, -0.004], aL: [30, 20], aR: [-30, -20],
      lL: [160, 8, 0.6, 0.95], lR: [-25, -15, 0.45, 0.5] }],
    tips: [['Chống hai tay ra sau, ngả nhẹ', 'Hands behind you, lean back'], ['Co một gối, duỗi chân kia', 'One knee up, the other leg long']] },
  { id: 'f-wall-hands-behind', group: 'female', vi: 'Tựa lưng tường, tay sau lưng', en: 'Back to wall, hands behind',
    tags: ['wall', 'standing', 'fullbody'], scenes: ['street', 'cafe', 'indoor'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.14], h: 0.84, turn: 0.9, head: [0.006, -0.004], aL: [12, -20, 1, 0.6], aR: [-12, 20, 1, 0.6], hide: [15, 16],
      lL: [-2, 0], lR: [6, 6] }],
    tips: [['Tựa lưng, hai tay giấu sau lưng', 'Back on the wall, hands tucked behind'], ['Bắt chéo cổ chân', 'Cross your ankles']] },
  { id: 'f-umbrella', group: 'female', vi: 'Gác ô lên vai', en: 'Umbrella on the shoulder',
    tags: ['standing', 'fullbody', 'elegant'], scenes: ['street', 'travel', 'nature'], aspect: '9:16', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.17], h: 0.78, turn: 0.85, head: [0.008, 0.006], aL: [25, -150, 1, 0.8], aR: [-6, -2], lL: [-6, 4], lR: [-2, 0] }],
    tips: [['Gác cán ô lên vai', 'Rest the umbrella on your shoulder'], ['Nghiêng ô để lộ mặt', 'Tilt it so your face shows']] },
  { id: 'f-bag-strap', group: 'female', vi: 'Giữ quai túi bước đi', en: 'Bag strap, mid-stride',
    tags: ['walking', 'fullbody'], scenes: ['street', 'travel', 'cafe'], aspect: '9:16', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.17], h: 0.78, turn: 0.9, head: [0.01, 0.004], aL: [8, 178, 1, 0.75], aR: [-12, -8], ...WALK_B }],
    tips: [['Một tay giữ quai túi', 'One hand on the bag strap'], ['Bước chéo chân, nhìn máy', 'Step across, glance at camera']] },
  { id: 'f-flowers', group: 'female', vi: 'Ôm hoa sát cằm', en: 'Flowers under the chin',
    tags: ['halfbody', 'elegant'], scenes: ['studio', 'nature', 'cafe'], aspect: '4:5', shot: 'medium', gaze: 'down',
    people: [{ at: [0.5, 0.25], h: 1.5, turn: 0.85, head: [0.005, 0.012], aL: [0, -135, 0.8, 0.85], aR: [0, 135, 0.8, 0.85] }],
    tips: [['Ôm bó hoa sát cằm', 'Hold the bouquet near your chin'], ['Cúi nhẹ, mắt nhìn hoa', 'Head down, eyes on the flowers']] },
  { id: 'f-sit-heels', group: 'female', vi: 'Ngồi quỳ trên gót', en: 'Kneeling, sitting back',
    tags: ['sitting', 'fullbody'], scenes: ['beach', 'nature', 'indoor'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.32], h: 1.35, turn: 0.9, head: [0.008, 0.006], aL: [10, -15], aR: [-10, 15],
      lL: [10, -170, 0.45, 0.55], lR: [-10, 170, 0.45, 0.55], hide: [27, 28] }],
    tips: [['Quỳ rồi ngồi lên gót chân', 'Kneel and sit back on your heels'], ['Hai tay đặt nhẹ trên đùi', 'Hands resting on thighs']] },
  { id: 'f-side-sit', group: 'female', vi: 'Ngồi gập chân một bên', en: 'Legs folded to one side',
    tags: ['sitting', 'fullbody', 'elegant'], scenes: ['beach', 'nature', 'studio'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [{ at: [0.52, 0.32], h: 1.35, turn: 0.85, lean: 5, head: [0.004, 0.006], aL: [35, 25], aR: [-8, 35],
      lL: [-65, -120, 0.75, 0.6], lR: [-60, -125, 0.7, 0.55] }],
    tips: [['Gập hai chân sang một bên', 'Fold both legs to one side'], ['Chống tay phía sau, vai thả lỏng', 'Prop on one hand, shoulders soft']] },
  { id: 'f-stretch-up', group: 'female', vi: 'Vươn hai tay lên trời', en: 'Reaching for the sky',
    tags: ['standing', 'fullbody', 'playful'], scenes: ['beach', 'nature', 'travel'], aspect: '9:16', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.21], h: 0.76, turn: 0.9, head: [0, -0.008], aL: [-175, -160], aR: [175, 160], lL: [3, 0], lR: [-3, 0] }],
    tips: [['Vươn thẳng hai tay qua đầu', 'Stretch both arms overhead'], ['Ngẩng mặt, hít thở sâu', 'Lift your face, breathe in']] },
  { id: 'f-heart-chest', group: 'female', vi: 'Tay tạo tim trước ngực', en: 'Hand heart at the chest',
    tags: ['halfbody', 'playful'], scenes: ['street', 'cafe', 'studio', 'travel'], aspect: '4:5', shot: 'medium', gaze: 'camera',
    people: [{ at: [0.5, 0.23], h: 1.5, turn: 0.95, head: [0.006, 0.004], aL: [15, -100, 0.95, 0.85], aR: [-15, 100, 0.95, 0.85] }],
    tips: [['Hai tay ghép hình trái tim', 'Make a heart with both hands'], ['Đưa tim ngang ngực, cười tươi', 'Hold it at chest height, big smile']] },
  { id: 'f-heart-overhead', group: 'female', vi: 'Vòng tay tim trên đầu', en: 'Big heart overhead',
    tags: ['standing', 'fullbody', 'playful'], scenes: ['beach', 'travel', 'nature'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.18], h: 0.8, turn: 0.95, aL: [160, -115], aR: [-160, 115], lL: [6, 2], lR: [-3, 0] }],
    tips: [['Vòng hai tay thành trái tim', 'Arc both arms into a heart'], ['Ngón tay chạm nhau trên đỉnh đầu', 'Fingertips meet above your head']] },
  { id: 'f-coffee-walk', group: 'female', vi: 'Cầm ly cà phê dạo phố', en: 'Coffee walk',
    tags: ['walking', 'fullbody'], scenes: ['street', 'cafe', 'travel'], aspect: '9:16', shot: 'full', gaze: 'down',
    people: [{ at: [0.5, 0.17], h: 0.78, turn: 0.9, head: [0.01, 0.008], aL: [12, 8], aR: [-10, 140, 0.95, 0.7], ...WALK_A }],
    tips: [['Cầm ly ngang ngực', 'Hold the cup at chest height'], ['Bước chậm, nhìn xuống ly', 'Walk slowly, eyes on the cup']] },
  { id: 'f-kick-back', group: 'female', vi: 'Co một chân ra sau', en: 'One foot kicked back',
    tags: ['standing', 'fullbody', 'playful'], scenes: ['street', 'beach', 'travel'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.14], h: 0.84, turn: 0.9, head: [0.01, 0.004], aL: [15, 8], aR: [-15, -10], lL: [-3, 0], lR: [4, 170, 1, 0.5] }],
    tips: [['Co một chân ra sau, duỗi mũi chân', 'Kick one foot back, toes pointed'], ['Đứng vững trên chân kia', 'Balance on the other leg']] },
  { id: 'f-closeup-cheeks', group: 'female', vi: 'Cận mặt hai tay ôm má', en: 'Close-up, hands on cheeks',
    tags: ['closeup', 'playful'], scenes: ['studio', 'indoor', 'cafe'], aspect: '4:5', shot: 'closeup', gaze: 'camera',
    people: [{ at: [0.5, 0.37], h: 3.0, turn: 0.95, head: [0, 0.004], aL: [-25, -168, 0.5, 0.97], aR: [25, 168, 0.5, 0.97] }],
    tips: [['Hai lòng bàn tay áp nhẹ hai má', 'Palms lightly on both cheeks'], ['Cười híp mắt', 'Smile with your eyes']] },
  { id: 'f-railing-back', group: 'female', vi: 'Tựa lưng lan can', en: 'Back against the railing',
    tags: ['standing', 'fullbody', 'travel'], scenes: ['travel', 'beach', 'street'], aspect: '3:2', shot: 'full', gaze: 'camera',
    people: [{ at: [0.4, 0.26], h: 0.7, turn: 0.9, lean: -3, head: [0.01, -0.004], aL: [55, 20, 1, 0.9], aR: [-55, -20, 1, 0.9], lL: [-3, 0], lR: [10, 8] }],
    tips: [['Gác hai khuỷu tay lên lan can', 'Rest both elbows on the railing'], ['Ngả nhẹ ra sau, nhìn máy', 'Lean back slightly, eyes to camera']] },
  { id: 'f-stool', group: 'female', vi: 'Ngồi ghế cao, một chân chạm đất', en: 'High stool, one foot down',
    tags: ['sitting', 'fullbody', 'elegant'], scenes: ['cafe', 'studio', 'indoor'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.15], h: 0.92, turn: 0.85, head: [0.01, 0.006], aL: [12, -30], aR: [-15, 30],
      lL: [14, 3, 0.55, 0.95], lR: [-10, 30, 0.5, 0.55] }],
    tips: [['Ngồi mép ghế cao, một chân chạm đất', 'Perch on the stool, one foot down'], ['Chân kia gác lên thanh ghế', 'Other foot on the rung']] },
  { id: 'f-closeup-shoulder', group: 'female', vi: 'Cận mặt cằm tựa vai', en: 'Close-up, chin on shoulder',
    tags: ['closeup', 'elegant'], scenes: ['studio', 'indoor', 'street'], aspect: '4:5', shot: 'closeup', gaze: 'camera',
    people: [{ at: [0.45, 0.36], h: 3.0, turn: 0.35, tilt: 6, head: [0.03, 0.01] }],
    tips: [['Xoay vai về phía máy, cằm tựa lên vai', 'Turn a shoulder to camera, chin on it'], ['Mắt nhìn ống kính, môi thả lỏng', 'Eyes to the lens, lips relaxed']] },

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

  { id: 'm-chair-backwards', group: 'male', vi: 'Ngồi ngược ghế', en: 'Chair backwards',
    tags: ['sitting', 'fullbody', 'playful'], scenes: ['studio', 'indoor', 'cafe'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.2], h: 1.0, turn: 0.95, head: [0, 0.004], aL: [20, -98, 0.9, 1], aR: [-20, 98, 0.9, 1],
      lL: [40, 4, 0.5, 0.95], lR: [-40, -4, 0.5, 0.95] }],
    tips: [['Ngồi ngược ghế, tay gác lưng ghế', 'Straddle the chair, arms on the backrest'], ['Hơi đổ người về trước', 'Lean in a little']] },
  { id: 'm-wall-crossed', group: 'male', vi: 'Tựa tường khoanh tay', en: 'Wall lean, arms crossed',
    tags: ['wall', 'standing', 'fullbody'], scenes: ['street', 'cafe', 'indoor'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.46, 0.14], h: 0.86, turn: 0.85, lean: -5, tilt: 2, aL: CROSS_L, aR: CROSS_R, lL: [-6, 2], lR: [12, 12] }],
    tips: [['Tựa vai vào tường, khoanh tay', 'Shoulder on the wall, arms crossed'], ['Bắt chéo cổ chân', 'Cross your ankles']] },
  { id: 'm-walk-toward', group: 'male', vi: 'Bước về phía máy', en: 'Walking toward camera',
    tags: ['walking', 'fullbody'], scenes: ['street', 'travel', 'nature'], aspect: '9:16', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.16], h: 0.8, turn: 0.95, head: [0, 0.004], aL: POCKET_L, aR: [-14, -8, 0.95, 0.9], ...WALK_B }],
    tips: [['Một tay đút túi, bước thong thả', 'One hand in pocket, easy steps'], ['Mặt thả lỏng, nhìn qua ống kính', 'Relaxed face, look past the lens']] },
  { id: 'm-steps-lean-back', group: 'male', vi: 'Ngồi bậc thềm ngả người', en: 'Steps, leaning back',
    tags: ['sitting', 'fullbody'], scenes: ['street', 'travel'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.3], h: 1.3, turn: 0.9, head: [0.008, -0.002], aL: [60, -60], aR: [-45, -30],
      lL: [155, 5, 0.6, 0.95], lR: [-20, -8, 0.6, 0.95] }],
    tips: [['Chống một tay ra sau, ngả người', 'Prop one hand behind, lean back'], ['Một chân co, một chân duỗi xuống bậc', 'One knee up, one leg down the step']] },
  { id: 'm-one-knee', group: 'male', vi: 'Quỳ một gối', en: 'Down on one knee',
    tags: ['sitting', 'fullbody'], scenes: ['street', 'nature', 'studio'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.24], h: 1.0, turn: 0.85, head: [0.008, 0], aL: [15, 35], aR: [-8, -3],
      lL: [40, 0, 0.45, 0.95], lR: [-5, 0, 1, 0.3] }],
    tips: [['Một gối chạm đất, gối kia dựng', 'One knee down, the other up'], ['Tay gác lên gối trước', 'Forearm on the front knee']] },
  { id: 'm-collar', group: 'male', vi: 'Chỉnh cổ áo', en: 'Fixing the collar',
    tags: ['halfbody', 'elegant'], scenes: ['studio', 'street', 'indoor'], aspect: '4:5', shot: 'medium', gaze: 'down',
    people: [{ at: [0.5, 0.24], h: 1.5, turn: 0.85, head: [0.006, 0.01], aL: [18, -150, 0.9, 0.95], aR: [-18, 150, 0.9, 0.95] }],
    tips: [['Hai tay chỉnh cổ áo', 'Both hands on your collar'], ['Mắt nhìn xuống hoặc ra xa', 'Eyes down or off to the side']] },
  { id: 'm-phone-call', group: 'male', vi: 'Nghe điện thoại bước đi', en: 'On the phone, walking',
    tags: ['walking', 'fullbody'], scenes: ['street', 'travel'], aspect: '9:16', shot: 'full', gaze: 'away',
    people: [{ at: [0.5, 0.16], h: 0.8, turn: 0.85, head: [-0.008, 0.002], aL: POCKET_L, aR: [-15, 150, 0.7, 1], ...WALK_A }],
    tips: [['Áp máy vào tai, tay kia đút túi', 'Phone to ear, other hand in pocket'], ['Vừa đi vừa nói, nhìn ra xa', 'Walk and talk, look ahead']] },
  { id: 'm-pole', group: 'male', vi: 'Một tay vịn cột', en: 'Hand up on a pole',
    tags: ['standing', 'fullbody'], scenes: ['street', 'travel'], aspect: '9:16', shot: 'full', gaze: 'camera',
    people: [{ at: [0.46, 0.21], h: 0.76, turn: 0.8, lean: -4, head: [0.006, 0], aL: [162, 172], aR: POCKET_R, lL: [-4, 2], lR: [10, 10] }],
    tips: [['Một tay vịn cao lên cột', 'Grip the pole above your head'], ['Ngả người nhẹ ra xa cột', 'Let your body lean away from it']] },
  { id: 'm-ground-knee', group: 'male', vi: 'Ngồi bệt gác tay lên gối', en: 'Seated, arm over the knee',
    tags: ['sitting', 'fullbody'], scenes: ['beach', 'nature', 'street'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [{ at: [0.47, 0.3], h: 1.3, turn: 0.9, head: [0.01, 0], aL: [28, 10], aR: [-45, -30],
      lL: [165, 5, 0.6, 0.95], lR: [-75, 85, 0.65, 0.7] }],
    tips: [['Dựng một gối, gác tay lên', 'One knee up, arm draped over it'], ['Tay kia chống ra sau', 'Other hand propped behind']] },
  { id: 'm-jump-fist', group: 'male', vi: 'Bật nhảy đấm tay', en: 'Jump, fist in the air',
    tags: ['playful', 'fullbody'], scenes: ['beach', 'nature', 'travel'], aspect: '9:16', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.25], h: 0.76, turn: 0.9, head: [0, -0.006], aL: [172, 178], aR: [-15, 160],
      lL: [25, -15, 0.95, 0.7], lR: [-10, 30, 0.9, 0.5] }],
    tips: [['Bật cao, một tay đấm lên trời', 'Jump high, one fist to the sky'], ['Co gối ở điểm cao nhất', 'Tuck your knees at the peak']] },
  { id: 'm-backpack', group: 'male', vi: 'Nắm quai ba lô', en: 'Backpack straps',
    tags: ['walking', 'fullbody', 'travel'], scenes: ['travel', 'nature', 'street'], aspect: '9:16', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.16], h: 0.8, turn: 0.95, head: [0.008, 0], aL: [10, 175, 1, 0.6], aR: [-10, -175, 1, 0.6], ...WALK_A }],
    tips: [['Hai tay nắm quai ba lô', 'Both hands on the backpack straps'], ['Bước tới, mắt nhìn phía trước', 'Step forward, eyes ahead']] },
  { id: 'm-chin-clasp', group: 'male', vi: 'Đan tay tì cằm', en: 'Hands laced under chin',
    tags: ['sitting', 'halfbody'], scenes: ['cafe', 'indoor', 'studio'], aspect: '4:5', shot: 'medium', gaze: 'camera',
    people: [{ at: [0.5, 0.27], h: 1.5, turn: 0.9, head: [0, 0.006], aL: [-25, -165, 0.75, 0.95], aR: [25, 165, 0.75, 0.95], hide: NO_LEGS }],
    tips: [['Tì khuỷu tay lên bàn, đan tay dưới cằm', 'Elbows on the table, hands laced under chin'], ['Nhìn thẳng, ánh mắt chắc', 'Look straight in, steady eyes']] },
  { id: 'm-cap-brim', group: 'male', vi: 'Kéo vành mũ', en: 'Tugging the cap',
    tags: ['standing', 'fullbody'], scenes: ['street', 'studio'], aspect: '4:5', shot: 'full', gaze: 'down',
    people: [{ at: [0.5, 0.14], h: 0.86, turn: 0.85, head: [-0.006, 0.012], aL: POCKET_L, aR: [-148, 95], lL: [8, 2], lR: [-4, 0] }],
    tips: [['Một tay kéo vành mũ', 'Pull the cap brim with one hand'], ['Cúi mặt, che bớt mắt', 'Head down, eyes half-hidden']] },
  { id: 'm-ankle-knee', group: 'male', vi: 'Ngồi gác cổ chân lên gối', en: 'Ankle over the knee',
    tags: ['sitting', 'fullbody'], scenes: ['studio', 'indoor', 'cafe'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.2], h: 1.0, turn: 0.9, head: [0.006, 0.004], aL: [15, -25], aR: [-15, 10],
      lL: [8, 2, 0.4, 0.95], lR: [-55, 83, 0.5, 1] }],
    tips: [['Gác cổ chân lên gối kia', 'Rest one ankle on the other knee'], ['Ngả lưng, tay đặt lên chân', 'Sit back, hand on your shin']] },
  { id: 'm-wall-arm', group: 'male', vi: 'Một tay chống tường', en: 'Hand on the wall',
    tags: ['wall', 'standing', 'fullbody'], scenes: ['street', 'cafe'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [{ at: [0.42, 0.14], h: 0.86, turn: 0.8, lean: 4, head: [0.01, 0], aL: [108, 100], aR: POCKET_R, lL: [-10, 2], lR: [3, 0] }],
    tips: [['Duỗi một tay chống vào tường', 'Stretch one arm to the wall'], ['Tay kia đút túi, ngả nhẹ', 'Other hand in pocket, slight lean']] },
  { id: 'm-ledge', group: 'male', vi: 'Ngồi mép tường thả chân', en: 'Sitting on a ledge',
    tags: ['sitting', 'fullbody'], scenes: ['street', 'travel', 'nature'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.24], h: 1.2, turn: 0.95, aL: [28, 5], aR: [-28, -5], lL: [12, -4, 0.45, 1], lR: [-10, 8, 0.45, 1] }],
    tips: [['Ngồi mép tường, thả lỏng hai chân', 'Sit on the ledge, legs dangling'], ['Hai tay chống hai bên hông', 'Hands planted beside you']] },
  { id: 'm-run', group: 'male', vi: 'Chạy về phía máy', en: 'Running toward camera',
    tags: ['walking', 'playful', 'fullbody'], scenes: ['street', 'beach', 'nature'], aspect: '9:16', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.2], h: 0.78, turn: 0.95, aL: [15, 150, 0.85, 0.8], aR: [-10, -30, 0.9, 0.85],
      lL: [2, 25, 0.85, 0.55], lR: [-6, -3, 0.95, 1] }],
    tips: [['Chạy chậm về phía máy', 'Jog slowly toward the camera'], ['Chụp liên tục, chọn bước đẹp', 'Burst shoot, pick the best stride']] },
  { id: 'm-watch', group: 'male', vi: 'Xem đồng hồ', en: 'Checking the watch',
    tags: ['halfbody', 'elegant'], scenes: ['street', 'studio', 'indoor'], aspect: '4:5', shot: 'medium', gaze: 'down',
    people: [{ at: [0.5, 0.24], h: 1.5, turn: 0.8, head: [0.008, 0.014], aL: [15, -95, 0.9, 0.8], aR: POCKET_R }],
    tips: [['Nâng cổ tay xem đồng hồ', 'Raise your wrist to check the watch'], ['Mắt nhìn đồng hồ, vai thả lỏng', 'Eyes on the watch, shoulders relaxed']] },
  { id: 'm-closeup-side', group: 'male', vi: 'Cận mặt xoay ¾ nhìn xa', en: 'Close-up, ¾ turn, distant gaze',
    tags: ['closeup'], scenes: ['studio', 'street', 'travel'], aspect: '4:5', shot: 'closeup', gaze: 'right',
    people: [{ at: [0.42, 0.37], h: 3.0, turn: 0.6, head: [0.03, 0.004] }],
    tips: [['Xoay mặt ¾, mắt nhìn ra xa', 'Turn your face ¾, eyes into the distance'], ['Hạ cằm, siết nhẹ hàm', 'Chin down, jaw lightly set']] },
  { id: 'm-closeup-glasses', group: 'male', vi: 'Cận mặt chỉnh gọng kính', en: 'Close-up, adjusting glasses',
    tags: ['closeup', 'elegant'], scenes: ['studio', 'indoor', 'cafe'], aspect: '4:5', shot: 'closeup', gaze: 'camera',
    people: [{ at: [0.5, 0.37], h: 3.0, turn: 0.85, head: [0.006, 0.004], aL: [-25, -170, 0.5, 1.05] }],
    tips: [['Hai ngón tay chạm gọng kính', 'Two fingers on the frame of your glasses'], ['Nhìn thẳng ống kính', 'Look straight into the lens']] },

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

  { id: 'c-heart-overhead', group: 'couple', vi: 'Ghép tim trên đầu', en: 'Heart overhead together',
    tags: ['playful', 'standing', 'fullbody'], scenes: ['beach', 'travel', 'nature'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.33, 0.18], h: 0.78, turn: 0.9, lean: 4, head: [0.008, 0], aL: [150, -173, 1, 1.05], aR: HIP_HAND_R, lL: [3, 0], lR: [-6, -2] },
      { at: [0.67, 0.14], h: 0.84, turn: 0.9, lean: -4, head: [-0.008, 0], aL: HIP_HAND_L, aR: [-135, 161, 1, 0.85], lL: [6, 2], lR: [-3, 0] },
    ],
    tips: [['Mỗi người vòng một tay lên', 'Each arcs one arm up'], ['Hai bàn tay chạm nhau thành tim', 'Hands meet to form a heart']] },
  { id: 'c-arm-around', group: 'couple', vi: 'Khoác vai ôm eo', en: 'Arm around her shoulders',
    tags: ['standing', 'fullbody'], scenes: ['street', 'travel', 'nature'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.4, 0.2], h: 0.78, turn: 0.9, lean: 3, head: [0.01, 0.004], aL: [30, 40, 0.9, 0.8], aR: [-6, -2], hide: [15], lL: [-5, 3], lR: [-2, 0] },
      { at: [0.6, 0.14], h: 0.84, turn: 0.9, aL: POCKET_L, aR: [-56, -76, 0.55, 0.65], lL: [5, 0], lR: [-5, 0] },
    ],
    tips: [['Anh khoác vai, nàng ôm eo', 'His arm on her shoulders, hers round his waist'], ['Cả hai cười nhìn máy', 'Both smile at the camera']] },
  { id: 'c-run-pull', group: 'couple', vi: 'Kéo tay nhau chạy', en: 'Running, pulling his hand',
    tags: ['playful', 'walking', 'fullbody'], scenes: ['beach', 'street', 'nature', 'travel'], aspect: '3:2', shot: 'full', gaze: 'away',
    people: [
      { at: [0.33, 0.26], h: 0.7, turn: 0.6, head: [0.015, 0], aL: [100, 95], aR: [-30, -60], ...RUN_L },
      { at: [0.66, 0.23], h: 0.74, turn: 0.6, head: [-0.015, 0], aL: [20, 40], aR: [-95, -90], lL: [18, 40, 1, 0.85], lR: [-25, -5] },
    ],
    tips: [['Nàng chạy trước kéo tay anh', 'She runs ahead, pulling his hand'], ['Ngoái lại nhìn nhau cười', 'Glance back and laugh']] },
  { id: 'c-steps', group: 'couple', vi: 'Ngồi bậc thềm tựa nhau', en: 'Sitting on steps together',
    tags: ['sitting', 'fullbody'], scenes: ['street', 'travel', 'nature'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.4, 0.33], h: 1.0, turn: 0.9, lean: 10, head: [0.012, 0.008], aL: [5, -95], aR: [-5, 95],
        lL: [170, 0, 0.6, 0.95], lR: [-172, 0, 0.6, 0.95] },
      { at: [0.62, 0.28], h: 1.05, turn: 0.9, aL: [8, -30], aR: [-8, 30], lL: KNEE_UP_L, lR: KNEE_UP_R },
    ],
    tips: [['Ngồi sát nhau trên bậc thềm', 'Sit close on the steps'], ['Nàng tựa đầu, anh nhìn máy', 'She leans in, he looks at the lens']] },
  { id: 'c-dance', group: 'couple', vi: 'Dìu nhau khiêu vũ', en: 'Slow dance',
    tags: ['standing', 'fullbody', 'elegant'], scenes: ['studio', 'street', 'beach'], aspect: '4:5', shot: 'full', gaze: 'away',
    people: [
      { at: [0.42, 0.19], h: 0.78, turn: 0.5, head: [0.02, -0.004], aL: [60, 175, 0.9, 0.85], aR: [100, -176, 1, 0.71], lL: [-3, 0], lR: [-8, 4] },
      { at: [0.58, 0.14], h: 0.84, turn: 0.5, head: [-0.02, 0.008], aL: [-75, 174, 1, 0.7], aR: [-70, -90], hide: [16], lL: [6, 0], lR: [3, 0] },
    ],
    tips: [['Nắm tay nâng cao, tay kia ôm lưng', 'Raise joined hands, other hand on the back'], ['Nhìn nhau, bước chậm', 'Eyes on each other, slow steps']] },
  { id: 'c-forehead-kiss', group: 'couple', vi: 'Hôn trán', en: 'Forehead kiss',
    tags: ['halfbody', 'elegant'], scenes: ['studio', 'nature', 'beach', 'street'], aspect: '4:5', shot: 'medium', gaze: 'down',
    people: [
      { at: [0.45, 0.34], h: 1.35, turn: 0.7, head: [0.015, 0.006], aL: [25, -140, 0.9, 0.8], aR: [-6, -2] },
      { at: [0.475, 0.27], h: 1.5, turn: 0.5, head: [-0.03, 0.012], aL: [-10, -40], aR: [-45, -85, 0.9, 0.8], hide: [15, 16] },
    ],
    tips: [['Anh hôn nhẹ lên trán nàng', 'He kisses her forehead'], ['Nàng nhắm mắt, mỉm cười', 'She closes her eyes and smiles']] },
  { id: 'c-cup-face', group: 'couple', vi: 'Nâng mặt nàng', en: 'Cupping her face',
    tags: ['halfbody', 'elegant'], scenes: ['studio', 'nature', 'street'], aspect: '4:5', shot: 'medium', gaze: 'away',
    people: [
      { at: [0.42, 0.33], h: 1.45, turn: 0.6, head: [0.025, 0], aL: [20, -40], aR: [-6, -2], hide: [15] },
      { at: [0.6, 0.27], h: 1.55, turn: 0.5, head: [-0.025, 0.006], aL: [-70, -125, 0.6, 0.8], aR: [-30, -175, 0.4, 0.48] },
    ],
    tips: [['Anh nâng nhẹ mặt nàng bằng hai tay', 'He cups her face with both hands'], ['Nhìn sâu vào mắt nhau', "Look deep into each other's eyes"]] },
  { id: 'c-head-shoulder', group: 'couple', vi: 'Tựa đầu vai anh', en: 'Head on his shoulder',
    tags: ['standing', 'fullbody'], scenes: ['nature', 'beach', 'travel', 'street'], aspect: '4:5', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.45, 0.21], h: 0.78, turn: 0.9, lean: 9, head: [0.015, 0.01], aL: [25, -30, 0.9, 0.9], aR: [-6, -2], lL: [-5, 3], lR: [-2, 0] },
      { at: [0.6, 0.14], h: 0.84, turn: 0.95, aL: POCKET_L, aR: [-6, -2], lL: [5, 0], lR: [-5, 0] },
    ],
    tips: [['Nàng tựa đầu lên vai anh', 'She rests her head on his shoulder'], ['Khoác tay nhau, cùng nhìn máy', 'Arms linked, both to camera']] },
  { id: 'c-sit-between', group: 'couple', vi: 'Ngồi tựa vào lòng anh', en: 'Sitting between his knees',
    tags: ['sitting', 'fullbody'], scenes: ['beach', 'nature', 'indoor'], aspect: '1:1', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.47, 0.38], h: 1.1, turn: 0.9, head: [0.006, 0.006], aL: [10, -60], aR: [-10, 60], lL: [168, 0, 0.55, 0.95], lR: [-168, 0, 0.55, 0.95] },
      { at: [0.53, 0.2], h: 1.2, turn: 0.95, aL: [40, -60], aR: [-40, 60], lL: [140, 5, 0.6, 0.95], lR: [-140, -5, 0.6, 0.95] },
    ],
    tips: [['Anh ngồi sau, nàng ngồi giữa hai gối', 'He sits behind, she sits between his knees'], ['Anh vòng tay ôm nàng', 'He wraps his arms around her']] },
  { id: 'c-umbrella', group: 'couple', vi: 'Chung một chiếc ô', en: 'Sharing an umbrella',
    tags: ['walking', 'fullbody'], scenes: ['street', 'travel'], aspect: '4:5', shot: 'full', gaze: 'away',
    people: [
      { at: [0.4, 0.19], h: 0.78, turn: 0.9, head: [0.015, 0.006], aL: [30, -40, 0.9, 0.8], aR: [-8, -3], ...WALK_B },
      { at: [0.6, 0.14], h: 0.84, turn: 0.9, head: [-0.01, 0.004], aL: POCKET_L, aR: [-20, 165, 0.9, 0.95], ...WALK_A },
    ],
    tips: [['Anh cầm ô che cả hai', 'He holds the umbrella over both'], ['Đi sát nhau, nhìn nhau cười', 'Walk close, smile at each other']] },
  { id: 'c-high-five', group: 'couple', vi: 'Đập tay', en: 'High five',
    tags: ['playful', 'standing', 'fullbody'], scenes: ['street', 'beach', 'travel'], aspect: '3:2', shot: 'full', gaze: 'away',
    people: [
      { at: [0.39, 0.25], h: 0.7, turn: 0.6, head: [0.02, 0], aL: [140, 145], aR: [-8, -3], lL: [8, 2], lR: [-10, 20, 1, 0.7] },
      { at: [0.61, 0.22], h: 0.74, turn: 0.6, head: [-0.02, 0], aL: [8, 3], aR: [-135, -145, 1, 0.85], lL: [10, -20, 1, 0.7], lR: [-8, -2] },
    ],
    tips: [['Cùng giơ tay đập vào nhau', 'Raise hands and high-five'], ['Cười lớn, chụp liên tục', 'Laugh, burst shoot']] },
  { id: 'c-jump-hands', group: 'couple', vi: 'Nắm tay cùng nhảy', en: 'Jumping hand in hand',
    tags: ['playful', 'fullbody'], scenes: ['beach', 'nature', 'travel'], aspect: '3:2', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.38, 0.3], h: 0.66, aL: [40, 30], aR: [-155, -165], lL: [6, 12, 0.95, 0.5], lR: [-6, -12, 0.95, 0.5] },
      { at: [0.62, 0.27], h: 0.7, aL: [155, 165], aR: [-40, -30], lL: [6, 12, 0.95, 0.5], lR: [-6, -12, 0.95, 0.5] },
    ],
    tips: [['Nắm tay, đếm 1-2-3 cùng nhảy', 'Hold hands, count 1-2-3, jump'], ['Tay còn lại giơ cao', 'Free arms up high']] },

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

  { id: 'g-two-rows-five', group: 'group', vi: 'Hai ngồi xổm, ba đứng sau', en: 'Two crouch, three stand',
    tags: ['standing', 'fullbody'], scenes: ['travel', 'street', 'nature', 'studio'], aspect: '3:2', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.3, 0.2], h: 0.64, turn: 0.9, lean: 3, aL: [8, 3], aR: HIP_HAND_R, hide: NO_LEGS },
      { at: [0.5, 0.17], h: 0.66, aL: CROSS_L, aR: CROSS_R, hide: NO_LEGS },
      { at: [0.7, 0.2], h: 0.64, turn: 0.9, lean: -3, aL: HIP_HAND_L, aR: [-8, -3], hide: NO_LEGS },
      { at: [0.4, 0.55], h: 0.66, turn: 0.95, ...SQUAT },
      { at: [0.6, 0.55], h: 0.66, turn: 0.95, ...SQUAT },
    ],
    tips: [['Hàng trước ngồi xổm, hàng sau đứng', 'Front row crouches, back row stands'], ['Đầu so le, không ai che ai', 'Stagger heads so no one is hidden']] },
  { id: 'g-star-jump', group: 'group', vi: 'Ba người nhảy dang tay chân', en: 'Trio star jump',
    tags: ['playful', 'fullbody'], scenes: ['beach', 'nature', 'travel'], aspect: '3:2', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.25, 0.29], h: 0.6, ...STAR },
      { at: [0.5, 0.26], h: 0.64, ...STAR },
      { at: [0.75, 0.29], h: 0.6, ...STAR },
    ],
    tips: [['Nhảy lên, dang rộng tay chân', 'Jump and spread arms and legs'], ['Cùng nhảy theo hiệu lệnh', 'Jump on the count together']] },
  { id: 'g-cheer-five', group: 'group', vi: 'Năm người giơ tay hò reo', en: 'Five cheering',
    tags: ['playful', 'standing', 'fullbody'], scenes: ['travel', 'beach', 'nature', 'street'], aspect: '16:9', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.14, 0.3], h: 0.6, turn: 0.9, aL: [8, 3], aR: [-165, -172], lL: [5, 0], lR: [-5, 0] },
      { at: [0.32, 0.27], h: 0.62, turn: 0.95, aL: [165, 172], aR: [-8, -3], lL: [5, 0], lR: [-5, 0] },
      { at: [0.5, 0.24], h: 0.64, aL: [150, 160], aR: [-150, -160], lL: [7, 2], lR: [-7, -2] },
      { at: [0.68, 0.27], h: 0.62, turn: 0.95, aL: [8, 3], aR: [-165, -172], lL: [5, 0], lR: [-5, 0] },
      { at: [0.86, 0.3], h: 0.6, turn: 0.9, aL: [165, 172], aR: [-8, -3], lL: [5, 0], lR: [-5, 0] },
    ],
    tips: [['Cùng giơ tay hò reo', 'Throw arms up and cheer'], ['Người giữa giơ cả hai tay', 'Middle person raises both arms']] },
  { id: 'g-steps-four', group: 'group', vi: 'Bốn người ngồi bậc thang so le', en: 'Four on staggered steps',
    tags: ['sitting', 'fullbody'], scenes: ['street', 'travel', 'indoor'], aspect: '3:2', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.2, 0.42], h: 0.66, turn: 0.9, aL: [60, -60], aR: [-60, 60], lL: KNEE_UP_L, lR: KNEE_UP_R },
      { at: [0.4, 0.2], h: 0.62, turn: 0.9, aL: [5, -95], aR: [-5, 95], lL: [172, 0, 0.6, 0.95], lR: [-172, 0, 0.6, 0.95] },
      { at: [0.6, 0.44], h: 0.66, turn: 0.9, aL: [60, -60], aR: [-30, 80], lL: [150, -12, 0.6, 0.95], lR: [160, -8, 0.6, 0.95] },
      { at: [0.8, 0.22], h: 0.62, turn: 0.9, aL: [8, -30], aR: [-8, 30], lL: KNEE_UP_L, lR: KNEE_UP_R },
    ],
    tips: [['Mỗi người ngồi một bậc khác nhau', 'Each sits on a different step'], ['Đầu so le, cùng nhìn máy', 'Staggered heads, all to camera']] },
  { id: 'g-team-crossed', group: 'group', vi: 'Hàng ngang khoanh tay', en: 'Team line, arms crossed',
    tags: ['standing', 'fullbody'], scenes: ['studio', 'street', 'indoor'], aspect: '16:9', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.15, 0.22], h: 0.62, turn: 0.75, lean: 3, aL: CROSS_L, aR: CROSS_R, lL: [6, 2], lR: [-4, 0] },
      { at: [0.32, 0.2], h: 0.64, turn: 0.85, aL: CROSS_L, aR: CROSS_R, lL: [6, 2], lR: [-4, 0] },
      { at: [0.5, 0.18], h: 0.67, aL: CROSS_L, aR: CROSS_R, lL: [7, 2], lR: [-7, -2] },
      { at: [0.68, 0.2], h: 0.64, turn: 0.85, aL: CROSS_L, aR: CROSS_R, lL: [4, 0], lR: [-6, -2] },
      { at: [0.85, 0.22], h: 0.62, turn: 0.75, lean: -3, aL: CROSS_L, aR: CROSS_R, lL: [4, 0], lR: [-6, -2] },
    ],
    tips: [['Khoanh tay, xoay nhẹ vào giữa', 'Arms crossed, angled toward centre'], ['Người giữa bước lên nửa bước', 'Centre person half a step forward']] },
  { id: 'g-walk-arms-four', group: 'group', vi: 'Bốn người khoác vai đi', en: 'Four walking arm in arm',
    tags: ['walking', 'fullbody', 'travel'], scenes: ['street', 'travel', 'beach'], aspect: '16:9', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.24, 0.25], h: 0.64, turn: 0.9, aL: [25, -10], aR: [-12, -8], hide: [15], ...WALK_A },
      { at: [0.41, 0.22], h: 0.68, turn: 0.95, aL: [25, -10], aR: [-25, 10], hide: [15, 16], ...WALK_B },
      { at: [0.59, 0.23], h: 0.67, turn: 0.95, aL: [25, -10], aR: [-25, 10], hide: [15, 16], ...WALK_A },
      { at: [0.76, 0.26], h: 0.63, turn: 0.9, aL: [12, 8], aR: [-25, 10], hide: [16], ...WALK_B },
    ],
    tips: [['Khoác vai nhau, cùng bước', 'Arms over shoulders, step together'], ['Bước cùng chân cho đều', 'Step in sync']] },
  { id: 'g-peace-three', group: 'group', vi: 'Ba người giơ chữ V', en: 'Trio peace signs',
    tags: ['halfbody', 'playful'], scenes: ['cafe', 'street', 'travel', 'indoor'], aspect: '3:2', shot: 'medium', gaze: 'camera',
    people: [
      { at: [0.28, 0.33], h: 1.25, turn: 0.85, lean: 5, head: [0.01, 0.004], aR: [-35, 165, 0.5, 1], hide: NO_LEGS },
      { at: [0.5, 0.27], h: 1.3, turn: 0.95, aL: [35, -165, 0.5, 1], aR: [-35, 165, 0.5, 1], hide: NO_LEGS },
      { at: [0.72, 0.33], h: 1.25, turn: 0.85, lean: -5, head: [-0.01, 0.004], aL: [35, -165, 0.5, 1], hide: NO_LEGS },
    ],
    tips: [['Mỗi người giơ chữ V cạnh mặt', 'Peace sign beside each face'], ['Chụm vai lại, cười tươi', 'Shoulders together, big smiles']] },
  { id: 'g-grass-four', group: 'group', vi: 'Bốn người ngồi bệt trên cỏ', en: 'Four sitting on the grass',
    tags: ['sitting', 'fullbody'], scenes: ['nature', 'beach', 'travel'], aspect: '16:9', shot: 'full', gaze: 'camera',
    people: [
      { at: [0.2, 0.42], h: 0.75, turn: 0.9, aL: [30, 20], aR: [-30, -20], lL: [160, 8, 0.6, 0.95], lR: [-25, -15, 0.45, 0.5] },
      { at: [0.4, 0.4], h: 0.78, turn: 0.95, aL: [12, 10], aR: [-12, -10], ...CROSS_SIT },
      { at: [0.6, 0.4], h: 0.78, turn: 0.9, aL: [5, -95], aR: [-5, 95], lL: [172, 0, 0.55, 0.95], lR: [-172, 0, 0.55, 0.95] },
      { at: [0.8, 0.42], h: 0.75, turn: 0.9, aL: [28, 10], aR: [-45, -30], lL: [165, 5, 0.6, 0.95], lR: [-75, 85, 0.65, 0.7] },
    ],
    tips: [['Ngồi bệt thành hàng cong nhẹ', 'Sit on the ground in a gentle curve'], ['Mỗi người một kiểu ngồi', 'Vary how each person sits']] },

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
  { id: 's-mirror-sit', group: 'selfie', vi: 'Selfie gương ngồi vắt chân', en: 'Seated mirror selfie',
    tags: ['sitting', 'fullbody'], scenes: ['indoor', 'studio', 'cafe'], aspect: '9:16', shot: 'full', gaze: 'down',
    people: [{ at: [0.5, 0.22], h: 0.95, turn: 0.85, head: [0.01, 0.012], aL: [10, -30], aR: [-15, 140, 0.9, 0.8],
      lL: [8, 0, 0.4, 0.95], lR: [35, 10, 0.45, 0.95] }],
    tips: [['Ngồi trước gương, vắt chân', 'Sit facing the mirror, knees crossed'], ['Cầm máy ngang ngực', 'Hold the phone at chest height']] },
  { id: 's-mirror-side', group: 'selfie', vi: 'Selfie gương đứng nghiêng', en: 'Side-on mirror selfie',
    tags: ['standing', 'fullbody'], scenes: ['indoor', 'studio'], aspect: '9:16', shot: 'full', gaze: 'down',
    people: [{ at: [0.5, 0.17], h: 0.78, turn: 0.4, head: [0.02, 0.01], aL: [15, 8], aR: [-5, 155, 0.9, 0.8], lL: [-3, 0], lR: [8, 14] }],
    tips: [['Đứng nghiêng người với gương', 'Stand side-on to the mirror'], ['Co nhẹ gối chân trước', 'Bend the front knee a little']] },
  { id: 's-hair', group: 'selfie', vi: 'Selfie vén tóc', en: 'Hair-touch selfie',
    tags: ['closeup', 'elegant'], scenes: ['street', 'cafe', 'beach', 'indoor'], aspect: '3:4', shot: 'closeup', gaze: 'camera',
    people: [{ at: [0.5, 0.42], h: 2.6, turn: 0.85, head: [0.01, 0.004], aL: [5, -175, 0.45, 1.1], aR: PHONE_R }],
    tips: [['Một tay vén tóc sau tai', 'Tuck your hair behind one ear'], ['Nghiêng đầu về phía tay', 'Tilt your head toward that hand']] },
  { id: 's-wave', group: 'selfie', vi: 'Selfie vẫy tay chào', en: 'Waving selfie',
    tags: ['closeup', 'playful', 'travel'], scenes: ['travel', 'beach', 'street'], aspect: '3:4', shot: 'closeup', gaze: 'camera',
    people: [{ at: [0.42, 0.44], h: 2.4, turn: 0.9, head: [0.006, 0], aL: [95, 175, 0.9, 0.9], aR: PHONE_R }],
    tips: [['Giơ tay vẫy cạnh đầu', 'Wave beside your head'], ['Mở bàn tay, cười tươi', 'Open palm, big smile']] },
  { id: 's-duo-peace', group: 'selfie', vi: 'Selfie đôi giơ chữ V', en: 'Duo peace-sign selfie',
    tags: ['closeup', 'playful'], scenes: ['cafe', 'street', 'travel', 'beach'], aspect: '3:4', shot: 'closeup', gaze: 'camera',
    people: [
      { at: [0.36, 0.46], h: 2.3, turn: 0.85, head: [0.012, 0.004], aL: [5, 178, 0.55, 0.9], aR: [-50, -40, 1.2, 1.5] },
      { at: [0.64, 0.44], h: 2.4, turn: 0.85, head: [-0.012, 0.004], aL: [10, 175, 0.6, 1] },
    ],
    tips: [['Cả hai giơ chữ V', 'Both throw peace signs'], ['Chụm đầu, cười tươi', 'Heads close, big smiles']] },
  { id: 's-duo-hug', group: 'selfie', vi: 'Selfie đôi khoác vai', en: 'Arm-around duo selfie',
    tags: ['halfbody', 'playful'], scenes: ['travel', 'street', 'cafe', 'beach'], aspect: '3:4', shot: 'medium', gaze: 'camera',
    people: [
      { at: [0.36, 0.42], h: 1.8, turn: 0.85, head: [0.01, 0.004], aR: [-60, -50, 1.2, 1.4] },
      { at: [0.62, 0.4], h: 1.85, turn: 0.85, head: [-0.008, 0.004], aL: [6, 2], aR: [-75, -100, 0.6, 0.6], hide: [16] },
    ],
    tips: [['Một người cầm máy, người kia khoác vai', 'One holds the phone, the other hugs'], ['Đầu nghiêng vào nhau', 'Lean heads together']] },
  { id: 's-view-behind', group: 'selfie', vi: 'Selfie lấy cảnh phía sau', en: 'Selfie with the view',
    tags: ['halfbody', 'travel'], scenes: ['travel', 'nature', 'beach'], aspect: '3:4', shot: 'medium', gaze: 'camera',
    people: [{ at: [0.3, 0.58], h: 1.8, turn: 0.85, head: [0.01, 0], aL: [60, 80, 1.2, 1.4] }],
    tips: [['Đứng lệch sang một bên', 'Stand off to one side'], ['Chừa 2/3 khung cho cảnh', 'Leave two-thirds for the view']] },
  { id: 's-trio-close', group: 'selfie', vi: 'Selfie ba người chụm má', en: 'Trio cheek-to-cheek selfie',
    tags: ['closeup', 'playful'], scenes: ['cafe', 'street', 'travel', 'indoor'], aspect: '3:4', shot: 'closeup', gaze: 'camera',
    people: [
      { at: [0.25, 0.47], h: 2.0, turn: 0.8, lean: 6, head: [0.012, 0.004] },
      { at: [0.5, 0.41], h: 2.1, turn: 0.85, aR: [-140, -150, 1.1, 1.3] },
      { at: [0.75, 0.47], h: 2.0, turn: 0.8, lean: -6, head: [-0.012, 0.004] },
    ],
    tips: [['Áp má sát nhau', 'Squeeze cheeks together'], ['Người giữa giơ máy cao', 'Middle person holds the phone high']] },
  { id: 's-stick-full', group: 'selfie', vi: 'Selfie gậy toàn thân', en: 'Selfie-stick full body',
    tags: ['standing', 'fullbody', 'travel'], scenes: ['travel', 'beach', 'nature'], aspect: '3:4', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.2], h: 0.72, turn: 0.9, head: [0, -0.006], aL: HIP_HAND_L, aR: [-150, -160], lL: [7, 3], lR: [-3, 0] }],
    tips: [['Giơ gậy cao chếch trên đầu', 'Raise the stick high overhead'], ['Kéo dài gậy để lấy toàn thân', 'Extend it to fit your whole body']] },
  { id: 's-group-four', group: 'selfie', vi: 'Selfie bốn người', en: 'Four-person selfie',
    tags: ['halfbody', 'playful'], scenes: ['travel', 'cafe', 'street', 'beach'], aspect: '1:1', shot: 'medium', gaze: 'camera',
    people: [
      { at: [0.2, 0.5], h: 1.5, turn: 0.8, lean: 6, head: [0.01, 0.004] },
      { at: [0.4, 0.42], h: 1.6, turn: 0.9, aR: [-150, -160, 1.1, 1.3] },
      { at: [0.6, 0.43], h: 1.6, turn: 0.9 },
      { at: [0.8, 0.5], h: 1.5, turn: 0.8, lean: -6, head: [-0.01, 0.004] },
    ],
    tips: [['Hai người giữa cao hơn, hai bên chụm vào', 'Middle two higher, sides lean in'], ['Giơ máy cao để thấy đủ mặt', 'Phone high so every face shows']] },
  { id: 's-over-shoulder', group: 'selfie', vi: 'Selfie ngoái qua vai', en: 'Over-the-shoulder selfie',
    tags: ['closeup', 'elegant'], scenes: ['street', 'travel', 'indoor'], aspect: '3:4', shot: 'closeup', gaze: 'camera',
    people: [{ at: [0.45, 0.42], h: 2.4, turn: 0.4, tilt: 5, head: [0.03, 0.008], aL: [-30, -20, 1.2, 1.4] }],
    tips: [['Xoay lưng nửa người, ngoái lại máy', 'Turn half away, look back at the phone'], ['Cằm sát vai', 'Chin close to your shoulder']] },
  { id: 's-knees-up', group: 'selfie', vi: 'Selfie ngồi ôm gối', en: 'Knees-up selfie',
    tags: ['sitting', 'fullbody'], scenes: ['beach', 'nature', 'indoor'], aspect: '3:4', shot: 'full', gaze: 'camera',
    people: [{ at: [0.5, 0.3], h: 1.3, turn: 0.9, head: [0.008, -0.004], aL: [5, -95], aR: [-140, -150, 1.1, 1.3],
      lL: [175, 0, 0.55, 0.95], lR: [-175, 0, 0.55, 0.95] }],
    tips: [['Ngồi ôm gối, giơ máy cao', 'Hug your knees, phone held high'], ['Cằm hơi đưa ra trước', 'Chin slightly forward']] },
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

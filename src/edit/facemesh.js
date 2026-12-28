// MediaPipe FaceMesh (478-point) canonical index sets.
export const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
  152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

// Subject's right eye (image left) / left eye (image right): full lid contour.
export const RIGHT_EYE = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
export const LEFT_EYE = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
export const RIGHT_EYE_LOWER = [33, 7, 163, 144, 145, 153, 154, 155, 133];
export const LEFT_EYE_LOWER = [263, 249, 390, 373, 374, 380, 381, 382, 362];

export const RIGHT_BROW = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46];
export const LEFT_BROW = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276];

export const LIPS_OUTER = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
export const LIPS_INNER = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];

export const RIGHT_IRIS = [468, 469, 470, 471, 472]; // 468 = centre
export const LEFT_IRIS = [473, 474, 475, 476, 477]; // 473 = centre

// Lower nose / nostrils (used as convex hull, order irrelevant).
export const NOSTRILS = [2, 97, 326, 98, 327, 64, 294, 240, 460, 75, 305, 79, 309, 166, 392, 219, 439, 218, 438, 94];

export const NOSE_TIP = 1;
export const MOUTH_UPPER_INNER = 13;
export const MOUTH_LOWER_INNER = 14;

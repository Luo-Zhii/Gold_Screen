// Guided shot scripts ("kịch bản cảnh quay") and camera-move definitions.
// expected.panDegPerSec: rough target speed from gyro (deg/s); dir: which way the operator should move.

export const MOVES = [
  { id: 'static', name: { vi: 'Đứng yên', en: 'Static' }, expected: { panDegPerSec: 0 } },
  { id: 'push-in', name: { vi: 'Tiến vào', en: 'Push in' }, expected: { dir: 'in' } },
  { id: 'pull-out', name: { vi: 'Lùi ra', en: 'Pull out' }, expected: { dir: 'out' } },
  { id: 'pan-left', name: { vi: 'Lia trái', en: 'Pan left' }, expected: { panDegPerSec: 15, dir: 'left' } },
  { id: 'pan-right', name: { vi: 'Lia phải', en: 'Pan right' }, expected: { panDegPerSec: 15, dir: 'right' } },
  { id: 'tilt-up', name: { vi: 'Ngửa lên', en: 'Tilt up' }, expected: { panDegPerSec: 12, dir: 'up' } },
  { id: 'tilt-down', name: { vi: 'Cúi xuống', en: 'Tilt down' }, expected: { panDegPerSec: 12, dir: 'down' } },
  { id: 'orbit-left', name: { vi: 'Vòng trái', en: 'Orbit left' }, expected: { panDegPerSec: 10, dir: 'right' } },
  { id: 'orbit-right', name: { vi: 'Vòng phải', en: 'Orbit right' }, expected: { panDegPerSec: 10, dir: 'left' } },
  { id: 'low-angle', name: { vi: 'Góc thấp', en: 'Low angle' }, expected: { panDegPerSec: 0 } },
  { id: 'closeup-hands', name: { vi: 'Cận tay', en: 'Hands close-up' }, expected: { panDegPerSec: 0 } },
  { id: 'follow', name: { vi: 'Đi theo', en: 'Follow' }, expected: { panDegPerSec: 5 } },
  { id: 'reveal', name: { vi: 'Hé lộ', en: 'Reveal' }, expected: { panDegPerSec: 10, dir: 'up' } },
];

export const MOVE_BY_ID = Object.fromEntries(MOVES.map((m) => [m.id, m]));

const s = (dur, move, title, say, tip) => ({ dur, move, title, say, tip });
const t = (vi, en) => ({ vi, en });

export const SCRIPTS = [
  {
    id: 'vlog-walk', name: t('Vlog đi bộ', 'Walking vlog'), aspect: '9:16',
    shots: [
      s(4, 'follow', t('Mở đầu đi bộ', 'Walking intro'), t('Chào mọi người, hôm nay mình đi dạo nhé', 'Hi everyone, let\'s take a walk'), t('Giơ máy ngang mặt', 'Phone at face height')),
      s(3, 'pan-right', t('Toàn cảnh con phố', 'Street overview'), t('Đây là nơi mình đang đến', 'This is where I am'), t('Lia chậm, đều tay', 'Pan slow and steady')),
      s(3, 'closeup-hands', t('Chi tiết nhỏ', 'Small detail'), t('Nhìn cái này xinh chưa', 'Look at this detail'), t('Đưa máy sát vật', 'Get close to it')),
      s(4, 'pull-out', t('Kết thúc vlog', 'Vlog outro'), t('Hẹn gặp lại lần sau', 'See you next time'), t('Lùi chậm, mỉm cười', 'Step back, smile')),
    ],
  },
  {
    id: 'food', name: t('Giới thiệu món ăn', 'Food showcase'), aspect: '9:16',
    shots: [
      s(3, 'reveal', t('Hé lộ món ăn', 'Reveal the dish'), t('Món hôm nay là đây', 'Here is today\'s dish'), t('Từ mép bàn lên', 'Rise from table edge')),
      s(4, 'orbit-right', t('Vòng quanh đĩa', 'Circle the plate'), t('Nhìn màu sắc này', 'Look at these colours'), t('Giữ đĩa ở giữa', 'Keep plate centred')),
      s(3, 'push-in', t('Cận cảnh hấp dẫn', 'Tasty close-up'), t('Phần ngon nhất ở đây', 'Best part is here'), t('Tiến sát thật chậm', 'Move in very slowly')),
      s(3, 'closeup-hands', t('Gắp miếng đầu', 'First bite'), t('Mình thử nhé', 'Let me try it'), t('Ánh sáng từ cửa sổ', 'Light from the window')),
    ],
  },
  {
    id: 'product', name: t('Review sản phẩm', 'Product review'), aspect: '9:16',
    shots: [
      s(3, 'static', t('Giới thiệu sản phẩm', 'Introduce the product'), t('Hôm nay mình review món này', 'Today I review this'), t('Nền gọn, sáng', 'Clean, bright background')),
      s(4, 'orbit-left', t('Xoay quanh sản phẩm', 'Around the product'), t('Thiết kế nhìn từ mọi phía', 'Design from every side'), t('Vòng chậm nửa vòng', 'Slow half circle')),
      s(4, 'closeup-hands', t('Dùng thử', 'Hands-on'), t('Cầm lên thì cảm giác thế này', 'In the hand it feels like this'), t('Tay chậm, rõ ràng', 'Slow, clear hands')),
      s(3, 'push-in', t('Chi tiết đáng giá', 'Key detail'), t('Điểm mình thích nhất', 'My favourite detail'), t('Lấy nét vào chi tiết', 'Focus on the detail')),
      s(3, 'static', t('Kết luận', 'Verdict'), t('Có nên mua không? Có', 'Worth it? Yes'), t('Nhìn thẳng ống kính', 'Look into the lens')),
    ],
  },
  {
    id: 'travel', name: t('Du lịch toàn cảnh', 'Travel panorama'), aspect: '16:9',
    shots: [
      s(5, 'pan-left', t('Toàn cảnh rộng', 'Wide panorama'), t('Cảnh ở đây đẹp quá', 'What a view'), t('Lia rất chậm', 'Pan very slowly')),
      s(4, 'tilt-up', t('Từ đất lên trời', 'Ground to sky'), t('Nhìn lên trên này', 'Look up here'), t('Ngửa máy đều tay', 'Tilt up smoothly')),
      s(4, 'follow', t('Bước vào khung', 'Walk into frame'), t('Đi cùng mình nhé', 'Come along with me'), t('Máy ngang hông', 'Phone at hip height')),
      s(5, 'pull-out', t('Khép lại chuyến đi', 'Trip closing shot'), t('Một ngày thật tuyệt', 'What a great day'), t('Lùi chậm, giữ ngang', 'Back off, keep level')),
    ],
  },
  {
    id: 'portrait-motion', name: t('Chân dung chuyển động', 'Portrait in motion'), aspect: '9:16',
    shots: [
      s(3, 'low-angle', t('Góc thấp ấn tượng', 'Heroic low angle'), t('Nhìn xa, không nhìn máy', 'Look away from camera'), t('Hạ máy ngang hông', 'Phone at waist level')),
      s(4, 'orbit-right', t('Vòng quanh người', 'Orbit the subject'), t('Quay đầu về phía máy', 'Turn your head to me'), t('Giữ mặt ở giữa', 'Keep face centred')),
      s(3, 'push-in', t('Cận khuôn mặt', 'Face close-up'), t('Cười nhẹ thôi', 'Just a soft smile'), t('Sáng từ phía trước', 'Light from the front')),
      s(3, 'tilt-down', t('Từ mặt xuống', 'Face down to outfit'), t('Đứng yên tạo dáng', 'Hold the pose'), t('Cúi máy chậm', 'Tilt down slowly')),
    ],
  },
  {
    id: 'reels-3', name: t('Reels/TikTok 3 cảnh', 'Reels/TikTok 3 shots'), aspect: '9:16',
    shots: [
      s(2, 'push-in', t('Móc câu mở đầu', 'Opening hook'), t('Bạn sẽ không tin đâu', 'You won\'t believe this'), t('Nhanh, dứt khoát', 'Quick and decisive')),
      s(4, 'pan-right', t('Nội dung chính', 'Main content'), t('Đây là lý do', 'Here is why'), t('Lia đều tay', 'Steady pan')),
      s(3, 'static', t('Kêu gọi theo dõi', 'Call to action'), t('Theo dõi để xem thêm', 'Follow for more'), t('Nhìn thẳng ống kính', 'Look into the lens')),
    ],
  },
  {
    id: 'cafe-day', name: t('Một ngày ở quán cà phê', 'A day at the café'), aspect: '9:16',
    shots: [
      s(3, 'reveal', t('Bước vào quán', 'Entering the café'), t('Quán quen của mình đây', 'My favourite café'), t('Từ cửa nhìn vào', 'Shoot from the door')),
      s(4, 'closeup-hands', t('Pha cà phê', 'Coffee being made'), t('Mùi thơm lắm', 'Smells amazing'), t('Cận tay pha chế', 'Close on the hands')),
      s(3, 'push-in', t('Ly cà phê', 'The cup'), t('Ly của mình đây', 'Here is my cup'), t('Tiến chậm về ly', 'Move slowly to cup')),
      s(4, 'pan-left', t('Không gian quán', 'Café ambience'), t('Không gian yên tĩnh', 'Quiet, cosy space'), t('Lia ngang chậm', 'Slow horizontal pan')),
      s(3, 'static', t('Ngồi thư giãn', 'Relaxing moment'), t('Chill một chút thôi', 'Just chilling a bit'), t('Đặt máy cố định', 'Rest the phone')),
    ],
  },
  {
    id: 'outfit', name: t('Khoe trang phục', 'Outfit of the day'), aspect: '9:16',
    shots: [
      s(3, 'tilt-up', t('Từ giày lên', 'Shoes up'), t('Outfit hôm nay', 'Today\'s outfit'), t('Bắt đầu từ chân', 'Start at the feet')),
      s(4, 'orbit-left', t('Xoay một vòng', 'Full spin'), t('Xoay người chậm', 'Turn around slowly'), t('Máy đứng yên', 'Keep camera still')),
      s(3, 'closeup-hands', t('Phụ kiện', 'Accessories'), t('Chi tiết nhỏ xinh', 'Little details'), t('Cận túi, vòng tay', 'Close on bag, bracelet')),
      s(3, 'pull-out', t('Toàn thân', 'Full body'), t('Thế nào, đẹp không?', 'So, how do I look?'), t('Lùi lấy cả người', 'Back off to full body')),
    ],
  },
];

export const scriptById = (id) => SCRIPTS.find((x) => x.id === id) || null;
export const scriptDuration = (sc) => sc.shots.reduce((a, b) => a + b.dur, 0);

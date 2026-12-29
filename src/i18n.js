// Song ngữ Việt (mặc định) / Anh. t('key', {n: 3}) thay {n}.
import { STRINGS as EDIT_PORTRAIT } from './edit/portrait-strings.js';
import { STRINGS as PORTRAIT } from './portrait/strings.js';
import { STRINGS as EDIT_EXTRA } from './edit/extra-strings.js';
import { STRINGS as ASSIST } from './assist/strings.js';
import { STRINGS as IDPHOTO } from './idphoto/strings.js';
import { STRINGS as PRODUCT } from './product/strings.js';
import { STRINGS as SUN } from './sun/strings.js';
import { STRINGS as LIBRARY } from './library/strings.js';
import { STRINGS as CHALLENGE } from './challenge/strings.js';
const VI = {
  app: 'Khung Vàng',
  // chế độ
  'mode.photo': 'Ảnh', 'mode.portrait': 'Chân dung', 'mode.video': 'Video', 'mode.night': 'Đêm',
  'night.auto': 'Đêm: Tự động', 'night.on': 'Đêm: Bật', 'night.off': 'Đêm: Tắt',
  // cảnh
  'scene.portrait': 'Chân dung', 'scene.group': 'Nhóm', 'scene.selfie': 'Selfie', 'scene.landscape': 'Phong cảnh',
  'scene.object': 'Đồ vật', 'scene.food': 'Món ăn', 'scene.architecture': 'Kiến trúc', 'scene.night': 'Đêm', 'scene.other': 'Tự do',
  // lưới
  'grid.thirds': '1/3', 'grid.phi': 'Phi', 'grid.spiral': 'Xoắn ốc', 'grid.triangle': 'Tam giác', 'grid.center': 'Giữa', 'grid.horizon': 'Chân trời',
  // gợi ý chụp
  'g.back': 'Lùi ra một chút', 'g.closer': 'Lại gần hơn',
  'g.left': 'Lia sang trái', 'g.right': 'Lia sang phải', 'g.up': 'Nâng máy lên', 'g.down': 'Hạ máy xuống',
  'g.tiltL': 'Nghiêng trái {d}°', 'g.tiltR': 'Nghiêng phải {d}°',
  'g.face_point': 'Đưa mặt vào điểm sáng', 'g.subject_point': 'Đưa chủ thể vào điểm sáng', 'g.center': 'Đặt chủ thể vào giữa',
  'g.lead': 'Chừa khoảng trước mặt', 'g.lead_move': 'Chừa khoảng phía trước',
  'g.headroom_more': 'Chừa thêm khoảng trên đầu', 'g.headroom_less': 'Bớt khoảng trống trên đầu',
  'g.cut_head': 'Đừng cắt mất đầu', 'g.cut_neck': 'Đừng cắt ngang cổ', 'g.cut_knee': 'Đừng cắt ngang đầu gối',
  'g.cut_ankle': 'Đừng cắt cổ chân', 'g.cut_wrist': 'Đừng cắt cổ tay', 'g.cut_elbow': 'Đừng cắt khuỷu tay', 'g.cut_feet': 'Lấy trọn bàn chân',
  'g.cut_person': 'Đừng cắt người ở mép',
  'g.horizon_low': 'Đường chân trời xuống 1/3', 'g.horizon_high': 'Đường chân trời lên 1/3',
  'g.backlight': 'Ngược sáng — đổi góc', 'g.dark': 'Thiếu sáng', 'g.harsh': 'Nắng gắt — tìm bóng râm', 'g.face_dark': 'Mặt tối — quay về phía sáng',
  'g.eyes': 'Mắt nhắm', 'g.shake': 'Rung tay — giữ yên', 'g.level': 'Giữ máy thẳng', 'g.keystone': 'Giữ máy thẳng đứng',
  'g.edge': 'Tránh vật lấn mép', 'g.group_tight': 'Mọi người đứng sát lại', 'g.group_fit': 'Lùi ra cho đủ người',
  'g.selfie_high': 'Giơ máy cao hơn mắt', 'g.selfie_far': 'Đưa máy xa hơn', 'g.food_angle': 'Chụp chéo 45° hoặc từ trên',
  'g.great': 'Đẹp rồi!', 'g.hold': 'Giữ yên {n} giây', 'g.brace': 'Tựa máy vào vật chắc', 'g.torch': 'Bật đèn cho mặt sáng hơn',
  'g.screenlight': 'Màn hình sẽ làm đèn', 'g.pan_slow': 'Lia chậm lại', 'g.too_close': 'Quá gần', 'g.too_far': 'Quá xa',
  'g.find_subject': 'Tìm chủ thể rõ ràng',
  // dáng
  'p.raise_l': 'Nâng tay trái lên', 'p.raise_r': 'Nâng tay phải lên', 'p.lower_l': 'Hạ tay trái xuống', 'p.lower_r': 'Hạ tay phải xuống',
  'p.bend_le': 'Gập khuỷu tay trái', 'p.bend_re': 'Gập khuỷu tay phải', 'p.open_le': 'Duỗi tay trái ra', 'p.open_re': 'Duỗi tay phải ra',
  'p.step_l': 'Bước chân trái ra', 'p.step_r': 'Bước chân phải ra', 'p.close_l': 'Thu chân trái lại', 'p.close_r': 'Thu chân phải lại',
  'p.bend_lk': 'Khuỵu nhẹ gối trái', 'p.bend_rk': 'Khuỵu nhẹ gối phải', 'p.straight_lk': 'Duỗi thẳng chân trái', 'p.straight_rk': 'Duỗi thẳng chân phải',
  'p.turn_cam': 'Xoay vai về phía máy', 'p.turn_side': 'Xoay người nghiêng đi', 'p.lean_l': 'Nghiêng người sang trái', 'p.lean_r': 'Nghiêng người sang phải',
  'p.head_l': 'Nghiêng đầu sang trái', 'p.head_r': 'Nghiêng đầu sang phải', 'p.into_ghost': 'Đứng vào bóng mờ', 'p.match': 'Khớp dáng!',
  'p.closer_ghost': 'Bước lại gần máy', 'p.farther_ghost': 'Lùi xa máy hơn',
  // giao diện
  'ui.shutter': 'Chụp', 'ui.record': 'Quay', 'ui.stop': 'Dừng', 'ui.flip': 'Đổi camera', 'ui.gallery': 'Thư viện', 'ui.settings': 'Cài đặt',
  'ui.auto_shot': 'Tự chụp', 'ui.timer': 'Hẹn giờ', 'ui.timer_off': 'Không hẹn giờ', 'ui.pose': 'Dáng', 'ui.deco': 'Trang trí', 'ui.beauty': 'Làm đẹp',
  'ui.tone': 'Tông', 'ui.bg': 'Phông nền', 'ui.aspect': 'Khung', 'ui.aspect_full': 'Đầy đủ', 'ui.torch': 'Đèn', 'ui.close': 'Đóng', 'ui.back': 'Quay lại',
  'ui.save': 'Lưu', 'ui.saved': 'Đã lưu', 'ui.share': 'Chia sẻ', 'ui.delete': 'Xoá', 'ui.edit': 'Sửa', 'ui.done': 'Xong', 'ui.cancel': 'Huỷ',
  'ui.keep_original': 'Giữ khung gốc', 'ui.auto_crop': 'Khung đã cắt', 'ui.hold_compare': 'Giữ để xem gốc', 'ui.strength': 'Mức', 'ui.blur_amount': 'Mức mờ',
  'ui.open_photo': 'Sửa ảnh cũ', 'ui.open_video': 'Sửa video', 'ui.collage': 'Ghép ảnh', 'ui.retake': 'Chụp lại', 'ui.processing': 'Đang xử lý…',
  'ui.exporting': 'Đang xuất {p}%', 'ui.lang': 'Ngôn ngữ', 'ui.about': 'Giới thiệu', 'ui.voice': 'Đọc to hướng dẫn', 'ui.haptics': 'Rung khi đạt',
  'ui.grid_show': 'Hiện lưới bố cục', 'ui.slim': 'Thon mặt nhẹ', 'ui.suggest': 'Gợi ý', 'ui.none': 'Không', 'ui.fix_edge': 'Sửa viền',
  'ui.brush_add': 'Thêm', 'ui.brush_remove': 'Bớt', 'ui.make_sticker': 'Thành sticker', 'ui.empty_gallery': 'Chưa có ảnh nào',
  'ui.photos': 'Ảnh', 'ui.videos': 'Video', 'ui.select': 'Chọn', 'ui.selected': 'Đã chọn {n}', 'ui.make_collage': 'Ghép {n} ảnh',
  'ui.change_layout': 'Đổi bố cục', 'ui.gap': 'Viền', 'ui.gap_none': 'Không', 'ui.gap_thin': 'Mảnh', 'ui.gap_thick': 'Dày',
  'ui.script': 'Kịch bản', 'ui.free': 'Tự do', 'ui.shot_n': 'Cảnh {i}/{n}', 'ui.next_shot': 'Cảnh tiếp', 'ui.stabilize': 'Chống rung',
  'ui.trim': 'Cắt đầu/cuối rung', 'ui.text': 'Chữ', 'ui.stickers': 'Sticker', 'ui.frames': 'Khung', 'ui.face_stickers': 'Theo mặt',
  'ui.add_text': 'Thêm chữ', 'ui.text_ph': 'Nhập chữ', 'ui.install': 'Cài vào màn hình chính', 'ui.pick_files': 'Chọn từ máy',
  'ui.from_library': 'Từ thư viện', 'ui.all': 'Tất cả', 'ui.place': 'Địa điểm', 'ui.night_shot': 'Đêm', 'ui.score': 'Điểm bố cục',
  'ui.camera_denied': 'Không mở được camera. Hãy cho phép camera trong cài đặt trình duyệt, hoặc mở ảnh có sẵn.',
  'ui.https_needed': 'Camera cần HTTPS hoặc localhost.', 'ui.retry': 'Thử lại', 'ui.motion_perm': 'Bật cảm biến thăng bằng',
  'ui.video_long': 'Xuất lại video chạy theo thời gian thực, video dài sẽ lâu.', 'ui.export_video': 'Xuất video', 'ui.original': 'Gốc',
  'ui.no_models': 'Chưa tải được bộ nhận diện — dùng phân tích cơ bản.', 'ui.pose_off': 'Bỏ dáng', 'ui.delete_confirm': 'Xoá mục này?',
  'ui.storage_full': 'Bộ nhớ trình duyệt đầy — hãy tải ảnh về rồi xoá bớt.',
  // tông
  'tone.natural': 'Tự nhiên', 'tone.clear': 'Trong trẻo', 'tone.warm': 'Ấm', 'tone.film': 'Phim', 'tone.bw': 'Đen trắng',
  // làm đẹp
  'beauty.off': 'Tắt', 'beauty.natural': 'Tự nhiên', 'beauty.medium': 'Vừa', 'beauty.strong': 'Rõ',
  // nền
  'bg.none': 'Giữ nền', 'bg.bokeh': 'Mờ phông', 'bg.strong': 'Mờ mạnh', 'bg.bw': 'Nền đen trắng', 'bg.solid': 'Nền trơn',
  'bg.studio': 'Studio', 'bg.replace': 'Thay nền', 'bg.transparent': 'Xoá nền', 'bg.pick': 'Ảnh từ máy', 'bg.low_conf': 'Viền có thể chưa chuẩn',
  // ghi chú sau chỉnh
  'n.wb': 'cân trắng', 'n.exposure': 'chỉnh sáng', 'n.highlights': 'giữ vùng sáng', 'n.shadows': 'mở vùng tối', 'n.dehaze': 'khử mù',
  'n.vibrance': 'tăng màu', 'n.sharpen': 'làm nét', 'n.denoise': 'khử nhiễu', 'n.glare': 'giảm loá', 'n.skin_smooth': 'mịn da',
  'n.blemish': 'mờ {n} đốm thâm', 'n.skin_brighten': 'sáng da', 'n.skin_tone': 'cân tông da', 'n.eyes': 'sáng mắt', 'n.teeth': 'trắng răng',
  'n.shine': 'giảm bóng dầu', 'n.bg_blur': 'mờ phông', 'n.bg': 'đổi nền', 'n.crop': 'cắt lại khung', 'n.level': 'sửa nghiêng {d}°',
  'n.merged': 'gộp {n} khung', 'n.prefix': 'Đã tự ',
  // nhận xét
  'c.great': 'Bố cục rất đẹp', 'c.good': 'Bố cục khá ổn', 'c.ok': 'Tạm được', 'c.weak': 'Cần cải thiện',
  'c.why_good': 'Đạt: {r}.', 'c.why_bad': 'Chưa đạt: {r}.',
  'r.P': 'chủ thể ở điểm mạnh', 'r.H': 'khoảng trên đầu', 'r.L': 'khoảng trước mặt', 'r.C': 'đường cắt cơ thể', 'r.F': 'độ lấp khung',
  'r.T': 'thăng bằng', 'r.K': 'đường thẳng đứng', 'r.E': 'mép khung gọn', 'r.B': 'cân bằng thị giác', 'r.X': 'ánh sáng', 'r.G': 'xếp nhóm', 'r.A': 'góc chụp',
  // hướng dẫn lần đầu
  'ob.1t': 'Ngắm theo vòng tròn', 'ob.1b': 'App tự nhận cảnh, vẽ đúng một lưới đẹp nhất và chỉ một gợi ý mỗi lúc. Vòng xanh là đạt — máy tự chụp.',
  'ob.2t': 'Chụp xong là đẹp', 'ob.2b': 'Ảnh tự cắt lại theo bố cục và tự chỉnh màu, da, ánh sáng. Chạm thẻ Tông để đổi chất ảnh; giữ ảnh để so với gốc.',
  'ob.3t': 'Thêm nữa', 'ob.3b': 'Dáng mẫu nam/nữ, video có kịch bản, trang trí, xoá phông, chụp đêm và ghép ảnh — đều tự động.',
  'ob.next': 'Tiếp', 'ob.start': 'Bắt đầu',
  'fg.minimal': 'Tối giản', 'fg.trend': 'Xu hướng', 'fg.tet': 'Tết', 'fg.midautumn': 'Trung thu', 'fg.christmas': 'Giáng sinh', 'fg.birthday': 'Sinh nhật',
  'fg.love': 'Tình yêu', 'fg.travel': 'Du lịch', 'fg.vietnam': 'Việt Nam', 'fg.cute': 'Dễ thương',
  'pg.female': 'Nữ', 'pg.male': 'Nam', 'pg.couple': 'Cặp đôi', 'pg.group': 'Nhóm', 'pg.selfie': 'Selfie', 'pg.suggest': 'Hợp cảnh', 'pp.all': 'Tất cả', 'pp.stand': 'Đứng', 'pp.sit': 'Ngồi', 'pp.walk': 'Đi', 'pp.close': 'Cận mặt',
  // video
  'v.recording': 'Đang quay', 'v.countdown': 'Bắt đầu sau {n}', 'v.stab': 'Ổn định', 'v.saved': 'Đã lưu video',
  'v.unsupported': 'Trình duyệt này không quay được video.', 'v.merging': 'Đang ghép cảnh…',
  'ui.collage_need2': 'Cần ít nhất 2 ảnh.', 'ui.collage_fail': 'Không đọc được đủ ảnh để ghép.',
  'ui.about_text': 'Khung Vàng {v} — máy ảnh tự căn bố cục và tự chỉnh ảnh, chạy hoàn toàn trên máy, không gửi ảnh đi đâu. Ảnh lưu/chia sẻ không kèm vị trí hay thông tin máy. Nhận diện: MediaPipe (Apache-2.0).',
  'ui.shot': 'Kiểu khung', 'ui.portrait_look': 'Phong cách', 'ui.auto': 'Tự động', 'ui.portrait': 'Chân dung',
  'ui.zoom_manual': 'Máy không cho zoom {z}× — lùi xa thêm một chút.', 'ui.group_fixed': 'Đã thay {n} khuôn mặt nhắm mắt bằng khung khác (độ tin cậy {p}%).',
  'ui.one_hand': 'Chế độ một tay', 'ui.smile_shot': 'Cười để chụp', 'ui.voice_cmd': 'Lệnh giọng nói (chụp / quay / dừng)',
  // tối giản: dải chế độ + lưới Thêm + chip trạng thái + hàng nút sửa một chạm
  'mode.more': 'Thêm',
  'm.night': 'Chụp đêm', 'm.pose': 'Tạo dáng', 'm.script': 'Quay hướng dẫn', 'm.helper': 'Nhờ chụp hộ',
  'm.idphoto': 'Ảnh thẻ', 'm.product': 'Sản phẩm', 'm.collage': 'Ghép ảnh', 'm.edit': 'Sửa ảnh',
  'c.next': 'đổi', 'c.smile': 'Cười để chụp', 'c.auto': 'Tự chụp', 'ui.auto_done': 'Đã tự chụp · đổi dáng để chụp tấm tiếp', 'ui.gallery_fail': 'Chưa lưu được vào Thư viện máy · ảnh vẫn ở trong app',
  'ui.layout': 'Bố cục', 'ed.bg': 'Nền',
  'ui.erase': 'Xoá vật', 'ed.crop': 'Cắt', 'ed.level': 'Mức', 'ed.undo': 'Hoàn tác', 'ed.erasing': 'Đang xoá',
  'ed.erase_paint': 'Tô lên vật cần xoá.', 'ed.no_face': 'Không thấy khuôn mặt.', 'ed.next_bg': 'Nền khác',
  'ed.size': 'Cỡ', 'ed.print': 'Tờ in', 'ed.market': 'Sàn', 'ed.market_all': 'Mọi sàn',
  'ui.geo_sun': 'Dùng vị trí để báo giờ vàng',
  'ar.set': 'Ngắm khung rồi bấm nút chụp để lưu mẫu, sau đó đưa máy cho người chụp.',
  'sun.left': 'Mặt trời ở bên trái máy.', 'sun.right': 'Mặt trời ở bên phải máy.',
  'ui.share_sec': 'Khi lưu và chia sẻ', 'ui.keep_date': 'Giữ ngày chụp', 'ui.watermark': 'Chữ ký trên ảnh', 'ui.watermark_ph': 'Tên hoặc @tài khoản',
};

const EN = {
  app: 'Golden Frame',
  'mode.photo': 'Photo', 'mode.portrait': 'Portrait', 'mode.video': 'Video', 'mode.night': 'Night',
  'night.auto': 'Night: Auto', 'night.on': 'Night: On', 'night.off': 'Night: Off',
  'scene.portrait': 'Portrait', 'scene.group': 'Group', 'scene.selfie': 'Selfie', 'scene.landscape': 'Landscape', 'scene.object': 'Object',
  'scene.food': 'Food', 'scene.architecture': 'Architecture', 'scene.night': 'Night', 'scene.other': 'Free',
  'grid.thirds': 'Thirds', 'grid.phi': 'Phi', 'grid.spiral': 'Spiral', 'grid.triangle': 'Triangle', 'grid.center': 'Center', 'grid.horizon': 'Horizon',
  'g.back': 'Step back a little', 'g.closer': 'Move closer', 'g.left': 'Pan left', 'g.right': 'Pan right', 'g.up': 'Raise the phone', 'g.down': 'Lower the phone',
  'g.tiltL': 'Tilt left {d}°', 'g.tiltR': 'Tilt right {d}°', 'g.face_point': 'Put the face on the dot', 'g.subject_point': 'Put the subject on the dot',
  'g.center': 'Center the subject', 'g.lead': 'Leave room in front', 'g.lead_move': 'Leave room ahead', 'g.headroom_more': 'More space above the head',
  'g.headroom_less': 'Less space above the head', 'g.cut_head': "Don't cut off the head", 'g.cut_neck': "Don't crop at the neck",
  'g.cut_knee': "Don't crop at the knees", 'g.cut_ankle': "Don't crop at the ankles", 'g.cut_wrist': "Don't crop at the wrists",
  'g.cut_elbow': "Don't crop at the elbows", 'g.cut_feet': 'Include the feet', 'g.cut_person': "Don't cut people at the edge",
  'g.horizon_low': 'Horizon down to 1/3', 'g.horizon_high': 'Horizon up to 1/3', 'g.backlight': 'Backlit — change angle', 'g.dark': 'Too dark',
  'g.harsh': 'Harsh sun — find shade', 'g.face_dark': 'Face is dark — turn to the light', 'g.eyes': 'Eyes closed', 'g.shake': 'Shaky — hold still',
  'g.level': 'Hold the phone level', 'g.keystone': 'Hold the phone upright', 'g.edge': 'Clear the edges', 'g.group_tight': 'Stand closer together',
  'g.group_fit': 'Step back to fit everyone', 'g.selfie_high': 'Hold above eye level', 'g.selfie_far': 'Hold the phone farther',
  'g.food_angle': 'Shoot at 45° or top-down', 'g.great': 'Looks great!', 'g.hold': 'Hold still {n}s', 'g.brace': 'Rest the phone on something',
  'g.torch': 'Turn on the light', 'g.screenlight': 'Screen will light your face', 'g.pan_slow': 'Pan slower', 'g.too_close': 'Too close',
  'g.too_far': 'Too far', 'g.find_subject': 'Find a clear subject',
  'p.raise_l': 'Raise your left arm', 'p.raise_r': 'Raise your right arm', 'p.lower_l': 'Lower your left arm', 'p.lower_r': 'Lower your right arm',
  'p.bend_le': 'Bend your left elbow', 'p.bend_re': 'Bend your right elbow', 'p.open_le': 'Extend your left arm', 'p.open_re': 'Extend your right arm',
  'p.step_l': 'Step out with your left foot', 'p.step_r': 'Step out with your right foot', 'p.close_l': 'Bring your left foot in', 'p.close_r': 'Bring your right foot in',
  'p.bend_lk': 'Bend your left knee a bit', 'p.bend_rk': 'Bend your right knee a bit', 'p.straight_lk': 'Straighten your left leg', 'p.straight_rk': 'Straighten your right leg',
  'p.turn_cam': 'Turn shoulders to camera', 'p.turn_side': 'Turn sideways', 'p.lean_l': 'Lean to your left', 'p.lean_r': 'Lean to your right',
  'p.head_l': 'Tilt head left', 'p.head_r': 'Tilt head right', 'p.into_ghost': 'Step into the outline', 'p.match': 'Pose matched!',
  'p.closer_ghost': 'Step toward the camera', 'p.farther_ghost': 'Step back from the camera',
  'ui.shutter': 'Shutter', 'ui.record': 'Record', 'ui.stop': 'Stop', 'ui.flip': 'Switch camera', 'ui.gallery': 'Gallery', 'ui.settings': 'Settings',
  'ui.auto_shot': 'Auto shot', 'ui.timer': 'Timer', 'ui.timer_off': 'No timer', 'ui.pose': 'Pose', 'ui.deco': 'Decorate', 'ui.beauty': 'Beauty',
  'ui.tone': 'Tone', 'ui.bg': 'Background', 'ui.aspect': 'Frame', 'ui.aspect_full': 'Full', 'ui.torch': 'Light', 'ui.close': 'Close', 'ui.back': 'Back',
  'ui.save': 'Save', 'ui.saved': 'Saved', 'ui.share': 'Share', 'ui.delete': 'Delete', 'ui.edit': 'Edit', 'ui.done': 'Done', 'ui.cancel': 'Cancel',
  'ui.keep_original': 'Original frame', 'ui.auto_crop': 'Auto crop', 'ui.hold_compare': 'Hold to compare', 'ui.strength': 'Strength', 'ui.blur_amount': 'Blur',
  'ui.open_photo': 'Fix a photo', 'ui.open_video': 'Edit a video', 'ui.collage': 'Collage', 'ui.retake': 'Retake', 'ui.processing': 'Processing…',
  'ui.exporting': 'Exporting {p}%', 'ui.lang': 'Language', 'ui.about': 'About', 'ui.voice': 'Read tips aloud', 'ui.haptics': 'Vibrate when ready',
  'ui.grid_show': 'Show composition guide', 'ui.slim': 'Slim face', 'ui.suggest': 'Suggest', 'ui.none': 'None', 'ui.fix_edge': 'Fix edges',
  'ui.brush_add': 'Add', 'ui.brush_remove': 'Remove', 'ui.make_sticker': 'Make sticker', 'ui.empty_gallery': 'No photos yet',
  'ui.photos': 'Photos', 'ui.videos': 'Videos', 'ui.select': 'Select', 'ui.selected': '{n} selected', 'ui.make_collage': 'Combine {n}',
  'ui.change_layout': 'Change layout', 'ui.gap': 'Border', 'ui.gap_none': 'None', 'ui.gap_thin': 'Thin', 'ui.gap_thick': 'Thick',
  'ui.script': 'Script', 'ui.free': 'Free', 'ui.shot_n': 'Shot {i}/{n}', 'ui.next_shot': 'Next shot', 'ui.stabilize': 'Stabilize',
  'ui.trim': 'Trim shaky ends', 'ui.text': 'Text', 'ui.stickers': 'Stickers', 'ui.frames': 'Frames', 'ui.face_stickers': 'Face',
  'ui.add_text': 'Add text', 'ui.text_ph': 'Type text', 'ui.install': 'Install to home screen', 'ui.pick_files': 'From device',
  'ui.from_library': 'From gallery', 'ui.all': 'All', 'ui.place': 'Place', 'ui.night_shot': 'Night', 'ui.score': 'Composition score',
  'ui.camera_denied': 'Camera unavailable. Allow camera access in browser settings, or open an existing photo.',
  'ui.https_needed': 'Camera needs HTTPS or localhost.', 'ui.retry': 'Retry', 'ui.motion_perm': 'Enable level sensor',
  'ui.video_long': 'Video re-export runs in real time; long videos take a while.', 'ui.export_video': 'Export video', 'ui.original': 'Original',
  'ui.no_models': 'Detection models unavailable — using basic analysis.', 'ui.pose_off': 'No pose', 'ui.delete_confirm': 'Delete this item?',
  'ui.storage_full': 'Browser storage is full — download and delete some items.',
  'tone.natural': 'Natural', 'tone.clear': 'Clear', 'tone.warm': 'Warm', 'tone.film': 'Film', 'tone.bw': 'B&W',
  'beauty.off': 'Off', 'beauty.natural': 'Natural', 'beauty.medium': 'Medium', 'beauty.strong': 'Strong',
  'bg.none': 'Keep', 'bg.bokeh': 'Bokeh', 'bg.strong': 'Heavy blur', 'bg.bw': 'B&W background', 'bg.solid': 'Solid', 'bg.studio': 'Studio',
  'bg.replace': 'Replace', 'bg.transparent': 'Remove', 'bg.pick': 'From device', 'bg.low_conf': 'Edges may be rough',
  'n.wb': 'white balance', 'n.exposure': 'exposure', 'n.highlights': 'highlights', 'n.shadows': 'shadows', 'n.dehaze': 'dehaze', 'n.vibrance': 'vibrance',
  'n.sharpen': 'sharpening', 'n.denoise': 'denoise', 'n.glare': 'glare', 'n.skin_smooth': 'smooth skin', 'n.blemish': '{n} blemishes',
  'n.skin_brighten': 'brighter skin', 'n.skin_tone': 'skin tone', 'n.eyes': 'brighter eyes', 'n.teeth': 'whiter teeth', 'n.shine': 'less shine',
  'n.bg_blur': 'background blur', 'n.bg': 'new background', 'n.crop': 'recrop', 'n.level': 'straightened {d}°', 'n.merged': 'merged {n} frames', 'n.prefix': 'Auto: ',
  'c.great': 'Excellent composition', 'c.good': 'Good composition', 'c.ok': 'Okay', 'c.weak': 'Needs work', 'c.why_good': 'Nailed: {r}.', 'c.why_bad': 'Missed: {r}.',
  'r.P': 'subject on a power point', 'r.H': 'headroom', 'r.L': 'lead room', 'r.C': 'crop lines', 'r.F': 'frame fill', 'r.T': 'level', 'r.K': 'verticals',
  'r.E': 'clean edges', 'r.B': 'visual balance', 'r.X': 'lighting', 'r.G': 'group arrangement', 'r.A': 'camera angle',
  'ob.1t': 'Follow the ring', 'ob.1b': 'The app detects the scene, draws the single best guide and one tip at a time. Green ring = ready — it shoots for you.',
  'ob.2t': 'Great right away', 'ob.2b': 'Photos are auto-cropped and auto-corrected (color, skin, light). Tap a Tone card to change the look; hold the photo to compare.',
  'ob.3t': 'And more', 'ob.3b': 'Pose guides, scripted video, stickers & frames, background removal, night shots and collages — all automatic.',
  'ob.next': 'Next', 'ob.start': 'Start',
  'fg.minimal': 'Minimal', 'fg.trend': 'Trending', 'fg.tet': 'Lunar New Year', 'fg.midautumn': 'Mid-Autumn', 'fg.christmas': 'Christmas', 'fg.birthday': 'Birthday',
  'fg.love': 'Love', 'fg.travel': 'Travel', 'fg.vietnam': 'Vietnam', 'fg.cute': 'Cute',
  'pg.female': 'Women', 'pg.male': 'Men', 'pg.couple': 'Couples', 'pg.group': 'Groups', 'pg.selfie': 'Selfie', 'pg.suggest': 'For this scene', 'pp.all': 'All', 'pp.stand': 'Standing', 'pp.sit': 'Sitting', 'pp.walk': 'Walking', 'pp.close': 'Close-up',
  'v.recording': 'Recording', 'v.countdown': 'Starting in {n}', 'v.stab': 'Stability', 'v.saved': 'Video saved',
  'v.unsupported': 'This browser cannot record video.', 'v.merging': 'Joining shots…',
  'ui.collage_need2': 'Pick at least 2 photos.', 'ui.collage_fail': 'Could not read enough photos to combine.',
  'ui.about_text': 'Khung Vàng {v} — a camera that frames and edits for you, fully on-device; photos never leave your phone. Saved/shared photos carry no location or device data. Detection: MediaPipe (Apache-2.0).',
  'ui.shot': 'Framing', 'ui.portrait_look': 'Look', 'ui.auto': 'Auto', 'ui.portrait': 'Portrait',
  'ui.zoom_manual': 'Can’t zoom {z}× on this device — step back a little more.', 'ui.group_fixed': 'Swapped {n} closed-eye face(s) from another frame ({p}% confidence).',
  'ui.one_hand': 'One-handed mode', 'ui.smile_shot': 'Smile to shoot', 'ui.voice_cmd': 'Voice commands (cheese / record / stop)',
  'mode.more': 'More',
  'm.night': 'Night', 'm.pose': 'Poses', 'm.script': 'Guided video', 'm.helper': 'Shoot for me',
  'm.idphoto': 'ID photo', 'm.product': 'Product', 'm.collage': 'Collage', 'm.edit': 'Edit photo',
  'c.next': 'next', 'c.smile': 'Smile to shoot', 'c.auto': 'Auto shot', 'ui.auto_done': 'Auto shot taken · change pose for the next', 'ui.gallery_fail': 'Could not save to the phone gallery · photo is kept in the app',
  'ui.layout': 'Layout', 'ed.bg': 'Backdrop',
  'ui.erase': 'Erase', 'ed.crop': 'Crop', 'ed.level': 'Level', 'ed.undo': 'Undo', 'ed.erasing': 'Erasing',
  'ed.erase_paint': 'Paint over what to remove.', 'ed.no_face': 'No face found.', 'ed.next_bg': 'Another',
  'ed.size': 'Size', 'ed.print': 'Print', 'ed.market': 'Store', 'ed.market_all': 'All stores',
  'ui.geo_sun': 'Use location for golden hour',
  'ar.set': 'Frame the shot and press the shutter to save it, then hand the phone over.',
  'sun.left': 'The sun is to the left of the camera.', 'sun.right': 'The sun is to the right of the camera.',
  'ui.share_sec': 'Saving & sharing', 'ui.keep_date': 'Keep capture date', 'ui.watermark': 'Signature on photos', 'ui.watermark_ph': 'Name or @handle',
};

// chuỗi do các module riêng giữ (không ghi đè khoá đã có ở đây)
for (const src of [EDIT_PORTRAIT, PORTRAIT, EDIT_EXTRA, ASSIST, IDPHOTO, PRODUCT, SUN, LIBRARY, CHALLENGE]) {
  for (const k in src.vi) if (!(k in VI)) VI[k] = src.vi[k];
  for (const k in src.en) if (!(k in EN)) EN[k] = src.en[k];
}
const DICTS = { vi: VI, en: EN };
let lang = localStorage.getItem('kv.lang') === 'en' ? 'en' : 'vi';

export function getLang() { return lang; }
export function setLang(l) {
  lang = l === 'en' ? 'en' : 'vi';
  localStorage.setItem('kv.lang', lang);
  document.documentElement.lang = lang;
  applyI18n();
}

export function t(key, vars) {
  let s = (DICTS[lang] && DICTS[lang][key]) ?? VI[key] ?? key;
  if (vars) for (const k in vars) s = s.replace(`{${k}}`, vars[k]);
  return s;
}

/** Chuỗi theo một ngôn ngữ cụ thể (chữ hai thứ tiếng cùng lúc, vd Nhờ chụp hộ). */
export function tl(key, l) { return (DICTS[l] && DICTS[l][key]) ?? VI[key] ?? key; }

/** Chọn chuỗi theo ngôn ngữ từ object {vi, en}. */
export function tr(obj) {
  if (!obj) return '';
  if (typeof obj === 'string') return obj;
  return obj[lang] ?? obj.vi ?? obj.en ?? '';
}

/** Gán chữ cho phần tử có data-i18n / data-i18n-aria. */
export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((e) => { e.textContent = t(e.dataset.i18n); });
  root.querySelectorAll('[data-i18n-aria]').forEach((e) => {
    const s = t(e.dataset.i18nAria);
    e.setAttribute('aria-label', s);
    e.setAttribute('title', s);
  });
  root.querySelectorAll('[data-i18n-ph]').forEach((e) => { e.setAttribute('placeholder', t(e.dataset.i18nPh)); });
}

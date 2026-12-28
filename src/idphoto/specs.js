// Quy cách ảnh thẻ. Đơn vị mm. headMin/headMax = chiều cao đầu (cằm → đỉnh đầu, gồm tóc) / chiều cao ảnh.
// eyeLine = khoảng mắt tính từ MÉP TRÊN / chiều cao ảnh. bg = nền được chấp nhận (phần tử đầu là mặc định).
// verified = true khi có văn bản/quy định chính thức nêu số đo; false = theo thông lệ, cần đối chiếu nơi nộp.

export const ID_SPECS = [
  // Việt Nam: các văn bản (Luật Căn cước 2023, Luật Xuất cảnh nhập cảnh 2019, Thông tư hướng dẫn của Bộ Công an,
  // hồ sơ thi/tuyển dụng) chỉ quy định khổ 3×4 / 4×6 / 2×3 cm, mặt nhìn thẳng, đầu để trần, không đeo kính màu,
  // nền trắng (hộ chiếu) hoặc trắng/xanh (hồ sơ thường); KHÔNG nêu cỡ đầu → dùng thông lệ hiệu ảnh: đầu ~60–75 %.
  { id: 'vn_3x4', w_mm: 30, h_mm: 40, headMin: 0.6, headMax: 0.75, eyeLine: 0.4, bg: ['white', 'blue'], label: 'id.vn_3x4', verified: false,
    src: 'Thông lệ hồ sơ VN (sơ yếu lý lịch, thi cử); khổ 3×4 cm.' },
  { id: 'vn_4x6', w_mm: 40, h_mm: 60, headMin: 0.5, headMax: 0.65, eyeLine: 0.38, bg: ['white', 'blue'], label: 'id.vn_4x6', verified: false,
    src: 'Thông lệ hồ sơ VN; khổ 4×6 cm (thấy cả vai).' },
  { id: 'vn_2x3', w_mm: 20, h_mm: 30, headMin: 0.6, headMax: 0.75, eyeLine: 0.4, bg: ['white', 'blue'], label: 'id.vn_2x3', verified: false,
    src: 'Thông lệ hồ sơ VN (thẻ học sinh, thẻ dự thi); khổ 2×3 cm.' },
  { id: 'vn_passport', w_mm: 40, h_mm: 60, headMin: 0.5, headMax: 0.65, eyeLine: 0.38, bg: ['white'], label: 'id.vn_passport', verified: false,
    src: 'Cổng dịch vụ công Bộ Công an – cấp hộ chiếu phổ thông: ảnh 4×6 cm, nền trắng, mặt nhìn thẳng, đầu để trần, không đeo kính. Cỡ đầu không quy định.' },
  // Mỹ: travel.state.gov "Photo Requirements" — 2×2 in (51×51 mm), đầu (cằm → đỉnh) 1–1⅜ in (25–35 mm),
  // mắt cách mép DƯỚI 1⅛–1⅜ in (28–35 mm) → cách mép trên 16–23 mm (0,31–0,45). Nền trắng hoặc trắng ngà.
  { id: 'us_2x2', w_mm: 51, h_mm: 51, headMin: 0.5, headMax: 0.69, eyeLine: 0.38, bg: ['white'], label: 'id.us_2x2', verified: true,
    src: 'https://travel.state.gov/content/travel/en/passports/how-apply/photos.html' },
  // Schengen / ICAO 9303: 35×45 mm, đầu 32–36 mm (0,71–0,8), nền sáng trơn (trắng/xám nhạt).
  { id: 'schengen', w_mm: 35, h_mm: 45, headMin: 0.71, headMax: 0.8, eyeLine: 0.36, bg: ['white', 'lightgray'], label: 'id.schengen', verified: true,
    src: 'ICAO Doc 9303 Part 3; mẫu ảnh Schengen (Hội đồng EU, phụ lục Visa Code) — đầu 32–36 mm trên ảnh 35×45 mm.' },
  // Trung Quốc (visa): 33×48 mm, đầu cao 28–33 mm (0,58–0,69), rộng 15–22 mm, nền trắng.
  { id: 'cn_visa', w_mm: 33, h_mm: 48, headMin: 0.58, headMax: 0.69, eyeLine: 0.38, bg: ['white'], label: 'id.cn_visa', verified: true,
    src: 'Chinese Visa Application Service Center – Photo Requirements (33×48 mm, head 28–33 mm).' },
  // Hàn Quốc (visa/hộ chiếu): 35×45 mm, đầu 32–36 mm, nền trắng.
  { id: 'kr_visa', w_mm: 35, h_mm: 45, headMin: 0.71, headMax: 0.8, eyeLine: 0.36, bg: ['white'], label: 'id.kr_visa', verified: true,
    src: 'Bộ Ngoại giao Hàn Quốc – Passport photo guide (35×45 mm, đầu 3,2–3,6 cm); visa dùng cùng quy cách.' },
  // Nhật Bản (visa, nộp tại VN): ĐSQ Nhật tại Việt Nam yêu cầu ảnh 4,5×4,5 cm, nền trơn, chụp trong 6 tháng; không nêu cỡ đầu.
  { id: 'jp_visa', w_mm: 45, h_mm: 45, headMin: 0.55, headMax: 0.7, eyeLine: 0.4, bg: ['white'], label: 'id.jp_visa', verified: false,
    src: 'Đại sứ quán Nhật Bản tại Việt Nam – hồ sơ xin visa (ảnh 4,5×4,5 cm). Cỡ đầu theo thông lệ.' },
];
export const ID_SPEC_BY_ID = Object.fromEntries(ID_SPECS.map((s) => [s.id, s]));

export const BG_COLORS = { white: '#FFFFFF', blue: '#2F6FD6', lightgray: '#E9E9E9' };

/** Giấy in: mm (dọc × ngang theo chiều đặt NGANG). 10x15 = 4×6 in → 1800×1200 px ở 300 dpi. */
export const PAPERS = {
  '10x15': { w_mm: 152.4, h_mm: 101.6 },
  '13x18': { w_mm: 177.8, h_mm: 127 },
  a6: { w_mm: 148, h_mm: 105 },
  a4: { w_mm: 297, h_mm: 210 },
};

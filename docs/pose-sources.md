# Nguồn mẫu tạo dáng và cách dựng

File dữ liệu: `src/data/poses.js`. **Không có ảnh nào được sao chép hay nhúng.** Các bài viết dưới đây chỉ dùng để học *ý tưởng dáng* (dáng phổ biến, mẹo chỉnh tay/chân). Toạ độ khớp do mình tự dựng bằng động học thuận (forward kinematics) từ góc khớp, nên dữ liệu là của dự án.

## 1. Nguồn

| # | Nguồn | Học được gì | Giấy phép / lưu ý |
|---|---|---|---|
| 1 | MediaPipe Pose Landmarker – https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker | Chỉ số 33 điểm (0 mũi, 11/12 vai, 13/14 khuỷu, 15/16 cổ tay, 23/24 hông, 25/26 gối, 27/28 cổ chân), "left" là trái của người được chụp, toạ độ chuẩn hoá 0..1 | Tài liệu Google (CC BY 4.0), thư viện Apache-2.0. Chỉ dùng quy ước chỉ số |
| 2 | COCO keypoints format – https://cocodataset.org/#format-data | Cách lưu khớp `[x, y, v]`, khớp không thấy được đánh dấu (ta dùng `null`) | Chỉ tham khảo định dạng; không lấy annotation hay ảnh nào |
| 3 | Drillis & Contini (1966), tỉ lệ đoạn chi theo chiều cao H (tóm tắt ở Human Kinetics / Penn State OpenLab "Proportionality constants": https://www.openlab.psu.edu/?p=641) | Tỉ lệ: cánh tay trên ≈ 0.17–0.19H, cẳng tay ≈ 0.15H, đùi ≈ 0.245H, cẳng chân ≈ 0.246H, vai ≈ 0.818H, hông ≈ 0.53H, vai rộng ≈ 0.23H | Số liệu khoa học, không có bản quyền dữ liệu |
| 4 | Tuts+ – When to crop limbs: https://photography.tutsplus.com/tutorials/what-we-expect-to-see-when-to-crop-limbs-in-a-portrait--cms-22349 | Mẫu bán thân cắt ở giữa đùi, không cắt gối/cổ tay | Chỉ học nguyên tắc |
| 5 | SLR Lounge – Photo poses for men: https://www.slrlounge.com/photo-poses-for-men/ ; Shotkit – Male poses: https://shotkit.com/male-poses/ ; DPS – How to pose men: https://digital-photography-school.com/?p=34611 | Đút tay túi, khoanh tay, tựa tường co chân, ngồi xổm, chỉnh cổ tay áo, vắt áo khoác; tránh hai tay chụm trước bụng | Bài viết có bản quyền — chỉ học ý tưởng, không chép chữ/ảnh |
| 6 | CreativeLive (Lindsay Adler) – Male posing guides / Posing 101 | Dồn trọng tâm chân sau, tạo khoảng hở tay–thân, nghiêng vai | Như trên |
| 7 | VinWonders – Cách tạo dáng chụp ảnh: https://vinwonders.com/vi/wonderpedia/news/cach-tao-dang-chup-anh/ | Một chân trước một chân sau cho chân dài, xoay ¾ người, ngồi lệch 1/3 mặt ghế | Như trên |
| 8 | Thế Giới Di Động – Cách tạo dáng chụp ảnh áo dài: https://www.thegioididong.com/hoi-dap/cach-tao-dang-chup-anh-ao-dai-1589768 ; Didongviet – Tạo dáng áo dài kỷ yếu: https://didongviet.vn/dchannel/cach-tao-dang-chup-anh-ao-dai-ky-yeu/ ; Điện Máy Xanh – Tạo dáng áo dài dịp Tết | Áo dài: ôm nón lá, vén tóc, cúi nhẹ đầu, ngồi nghiêng chụm gối, khung đến gối hoặc toàn thân | Như trên |
| 9 | FPT Shop – Tạo dáng chụp ảnh cho nữ: https://fptshop.com.vn/tin-tuc/for-gamers/cach-tao-dang-chup-anh-cho-nu-208753 | Chống hông, bắt chéo chân, ôm gối, nhảy, chống cằm | Như trên |
| 10 | ExpertPhotography – 45 couple poses: https://expertphotography.com/photographers-guide-to-couple-poses ; Flytographer – How to pose couples: https://www.flytographer.com/blog/how-to-pose-couples/ ; SLR Lounge – Hugging poses: https://www.slrlounge.com/hugging-poses/ | Nắm tay đi về phía máy, ôm từ sau, chạm trán, cõng, xoay váy, tựa lưng nhau, hôn má | Như trên |
| 11 | CreativeLive – Posing a small group (3 people); ExpertPhotography – Great group photo: https://expertphotography.com/great-group-photo ; Adorama – Group photo poses: https://www.adorama.com/alc/group-photo-poses | Đầu xếp tam giác, so le, người cao ở giữa/sau, người ngoài xoay vào trong, hai ngồi một đứng | Như trên |
| 12 | AARP – Better selfies: https://www.aarp.org/home-family/personal-technology/info-2023/take-better-selfies-tips.html ; PopSci – Selfie lighting & angle | Máy cao hơn mắt, chúc xuống; quay mặt 15–45°; tay chống cằm; chữ V | Như trên |
| 13 | Viettablet – Tạo dáng áo dài nhóm: https://www.viettablet.com/cach-tao-dang-chup-anh-ao-dai-nhom | Nhóm giữ khoảng cách đều | Như trên |

Đã tìm bộ dữ liệu dáng có giấy phép mở (MIT/CC0) dạng JSON keypoints dành cho *tạo dáng chụp ảnh* nhưng không thấy bộ nào phù hợp: các bộ lớn (COCO, MPII, Human3.6M) là ảnh đời thường/phòng lab, ảnh có giấy phép riêng; một số bộ trên Hugging Face là CC BY-NC-ND (cấm phái sinh). Vì vậy **không nhập dữ liệu ngoài**, tự dựng toàn bộ.

## 2. Cách dựng

1. **Bộ xương 2D, đơn vị = chiều cao người H = 1** (hệ ảnh, y hướng xuống, gốc ở giữa hông):
   - Thân (giữa hông → giữa vai) 0.29, cổ (giữa vai → mũi) 0.08, rộng vai 0.23, rộng hông (2 khớp hông MediaPipe) 0.15.
   - Cánh tay trên 0.17, cẳng tay 0.15, đùi 0.245, cẳng chân 0.245.
   - Đứng thẳng: cổ chân 0.04, hông 0.53, vai 0.82, mũi 0.90, đỉnh đầu ≈ 0.995.
   - Mũi cao hơn vai **0.08H** (giải phẫu: mũi ≈ 0.90–0.91H, mỏm vai ≈ 0.82H), không phải 0.06H, để khớp cách MediaPipe đặt điểm vai.
2. **Tham số mỗi người:** `turn` (cos góc xoay thân, 1 = chính diện, 0.6 ≈ ¾, 0.3 ≈ nghiêng), `lean` (nghiêng thân, độ, dương = đầu ngả sang phải ảnh), `tilt` (vai bên trái-người/phải-ảnh nâng lên), `hipTilt`, `head` (lệch mũi do quay/nghiêng đầu), và góc từng đoạn chi.
3. **Góc chi là góc tuyệt đối trong mặt phẳng ảnh**: 0° = chỉ thẳng xuống, +90° = sang phải ảnh, −90° = sang trái ảnh, ±180° = lên trên. Mỗi đoạn có thể có hệ số co ngắn (`0.4` khi đùi hướng về máy lúc ngồi, `>1` khi tay cầm điện thoại selfie gần ống kính).
4. Người quay mặt về máy hoặc xoay ¾ (`|yaw| < 90°`): vai/hông **trái** luôn ở **x lớn hơn** — đúng quy ước MediaPipe. Không dựng dáng quay lưng.
5. **Đặt vào khung:** mỗi người có `at` = vị trí mũi trong khung và `h` = chiều cao người so với chiều cao khung. `x = at.x + (px − nose.x)·h / (W/H)`, `y = at.y + (py − nose.y)·h`. Vị trí chọn theo `composition-rules.md`:
   - Toàn thân 4:5: `h ≈ 0.84`, mũi y ≈ 0.14 → đỉnh đầu ≈ 0.06, cổ chân ≈ 0.86.
   - Bán thân 4:5: `h ≈ 1.5`, mũi y ≈ 0.23 → cắt khung ở giữa đùi.
   - Cận 4:5: `h ≈ 3`, mũi y ≈ 0.37 → mắt ≈ 0.34.
   - Nhìn sang một bên → mũi ở 1/3 phía sau (chừa lead room).
   - Người trong ảnh du lịch rộng (3:2, 16:9): `h ≈ 0.6`, đầu gần 1/3 trên.
6. **Ngoài khung:** khớp ngoài [0, 1] vẫn giữ (nghĩa là "ra ngoài khung"); khớp xa quá [−0.5, 1.5] hoặc bị che (tay sau lưng người khác, chân người đứng sau) → `null`, matcher bỏ qua.
7. Cặp đôi/nhóm: dựng từng người rồi kiểm tay chạm nhau (nắm tay, khoác vai, tay trên ngực) bằng tính tay vị trí cổ tay trong khung, sai lệch ≤ ~0.03.
8. Camera trước (selfie) thường lật gương: matcher nên lật x (`x → 1 − x`) và đổi cặp trái/phải trước khi so.

## 3. Gợi ý cho matcher
- Chuẩn hoá cả mẫu và pose thật: trừ tâm vai–hông, chia cho độ dài thân (giữa vai → giữa hông) hoặc rộng vai nếu không thấy hông; so trong không gian đã nhân `ar` để đẳng hướng.
- Trọng số khớp: thân (vai, hông) 1.0, khuỷu/gối 0.8, cổ tay/cổ chân 0.6, mũi 0.5. Bỏ khớp `null` hoặc visibility < 0.5.
- Có thể chấm thêm theo góc đoạn chi (ít phụ thuộc tỉ lệ người) thay cho khoảng cách điểm.

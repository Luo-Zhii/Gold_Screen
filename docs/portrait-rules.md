# Luật chụp chân dung chuyên nghiệp (mô-đun `src/portrait/`)

Tài liệu này ghi lại luật và ngưỡng mà mô-đun chân dung dùng, kèm nguồn. Mọi toạ độ đều chuẩn hoá theo khung đang nhìn thấy: x sang phải, y xuống dưới, khoảng 0..1. "Trái/phải" luôn tính theo **ảnh**, không theo người được chụp.

## 1. Nguồn

1. Wikipedia – Headroom (photographic framing): https://en.wikipedia.org/wiki/Headroom_(photographic_framing). Mắt đặt khoảng 1/3 từ trên. Cảnh càng chặt thì headroom càng ít; ở cận đặc tả được phép cắt đỉnh đầu.
2. Wikipedia – Lead room: https://en.wikipedia.org/wiki/Lead_room. Chừa khoảng trống (nose room / looking room) về phía mặt đang nhìn.
3. Tuts+ – When to crop limbs in a portrait: https://photography.tutsplus.com/tutorials/what-we-expect-to-see-when-to-crop-limbs-in-a-portrait--cms-22349. Không cắt ở cổ, khuỷu, cổ tay, eo, gối, cổ chân; không để thò ra một mẩu chi.
4. SLR Lounge – Portrait cropping guide: https://www.slrlounge.com/portrait-cropping-guide-bad-portrait-crops-how-to-fix-them/. Cắt giữa đùi thay vì ở gối; không cắt ngón tay; không để mép khung sát cằm.
5. Nikon – Video composition rules: https://www.nikonusa.com/learn-and-explore/c/tips-and-techniques/video-composition-rules-establishing-medium-and-close-up-shots. Cỡ cảnh cận/trung/toàn và headroom theo từng cỡ.
6. Wikipedia – Portrait photography, mục Lighting: https://en.wikipedia.org/wiki/Portrait_photography. Các kiểu đánh sáng split, loop, Rembrandt, butterfly, broad, short.
7. Wikipedia – Rembrandt lighting: https://en.wikipedia.org/wiki/Rembrandt_lighting. Tam giác sáng ở má phía tối, dưới mắt, cạnh mũi.
8. Wikipedia – Butterfly lighting: https://en.wikipedia.org/wiki/Butterfly_lighting. Sáng từ trên, ngay trước mặt; bóng hình cánh bướm dưới mũi.
9. Wikipedia – Catch light: https://en.wikipedia.org/wiki/Catch_light. Đốm sáng trong mắt làm mắt "có hồn".
10. Wikipedia – Perspective distortion: https://en.wikipedia.org/wiki/Perspective_distortion. Chụp gần làm mũi to và tai nhỏ đi; nên lùi xa rồi dùng tiêu cự dài hơn.
11. Ward B. và cộng sự, "Nasal Distortion in Short-Distance Photographs: The Selfie Effect", JAMA Facial Plastic Surgery 20(4), 2018, DOI 10.1001/jamafacial.2018.0009. Ở khoảng 30 cm, mũi trông rộng hơn khoảng 30% so với ở 1,5 m.
12. Wikipedia – Body proportions: https://en.wikipedia.org/wiki/Body_proportions. Người trưởng thành cao khoảng 7–7,5 "đầu"; hình mẫu nghệ thuật là 8 đầu.
13. Soukupová T., Čech J., "Real-Time Eye Blink Detection using Facial Landmarks", CVWW 2016. Đo độ mở mí bằng tỉ lệ EAR (cao mí chia rộng mắt).
14. MediaPipe Face Landmarker: https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker. 478 điểm, trong đó 468–477 là mống mắt; có blendshape `eyeBlink*` / `mouthSmile*` và ma trận biến đổi mặt.
15. MediaPipe Pose Landmarker: https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker. 33 điểm; z cùng thang với x, gốc ở giữa hông.
16. Umeyama S., "Least-squares estimation of transformation parameters between two point patterns", IEEE TPAMI 13(4), 1991, DOI 10.1109/34.88573. Biến đổi đồng dạng bình phương tối thiểu.
17. Agarwala A. và cộng sự, "Interactive Digital Photomontage", ACM SIGGRAPH 2004, DOI 10.1145/1015706.1015718. Ghép ảnh nhóm từ nhiều khung, lấy khung có từng người đẹp nhất.
18. Peter Hurley, video "It's All About the Jaw" (2012). Đẩy cằm ra trước, hơi xuống để hết nọng cằm, tạo đường hàm rõ.
19. Lời khuyên selfie: AARP https://www.aarp.org/home-family/personal-technology/info-2023/take-better-selfies-tips.html và PopSci https://www.popsci.com/story/diy/take-better-selfies/. Máy nên hơi cao hơn mắt và chúc xuống; mặt nhìn về phía nguồn sáng. Hai nguồn này đã có trong `composition-rules.md`.

## 2. Cỡ cảnh (`shots.js`)

Đơn vị dọc là "đơn vị đầu": đỉnh đầu = 0, cằm = 1. Các mốc theo tỉ lệ 7,5 đầu (nguồn 12):

| Mốc | Vị trí (đầu) |
|---|---|
| Vai | 1,4 |
| Ngực | 2,0 |
| Eo | 2,9 |
| Hông | 3,6 |
| Giữa đùi | 4,4 |
| Gối | 5,3 |
| Giữa ống chân | 6,2 |
| Cổ chân | 7,1 |
| Bàn chân | 7,5 |

Mốc nào thấy rõ trong pose (v ≥ 0,6) thì lấy theo pose, còn lại nội suy hoặc ngoại suy.

Đỉnh đầu (gồm tóc) không có trong lưới điểm mặt. Nó được ước lượng bằng điểm 10 (trán trên) trừ đi 0,35 × khoảng cách từ điểm 10 đến cằm (điểm 152).

| Cỡ | Mép dưới [min, đẹp, max] | Đường mắt (phần khung từ trên) | Headroom | Cắt tóc | Lệch tâm khi mặt nghiêng |
|---|---|---|---|---|---|
| headshot (CV/LinkedIn/thẻ mềm) | 1,7 / 1,95 / 2,35 (giữa ngực) | 0,30–0,42 | 0,02–0,10 | được, chỉ qua trán | 0,08 |
| half (bán thân) | 3,1 / 3,3 / 3,9 (dưới eo, quanh hông) | 0,24–0,36 | 0,04–0,12 | không | 0,12 |
| three_quarter | 4,15 / 4,6 / 5,0 (giữa đùi, trên gối) | 0,15–0,30 | 0,04–0,12 | không | 0,15 |
| full | 7,6 / 7,75 / 8,3 (dưới bàn chân) | — | 0,04–0,12 | không | 0,15 |
| environment | ≥ 7,6; người cao ≤ 60% khung | — | 0,06–0,60 | không | 0,17, hoặc đặt người lên đường 1/3 |

**Cắt ở khớp**

- Mép dưới không được rơi trong khoảng ±0,13 đầu quanh các mốc sau (nguồn 3, 4):

  | Mốc | Vị trí (đầu) |
  |---|---|
  | Cằm | 1,0 |
  | Cổ | 1,2 |
  | Eo | 2,9 |
  | Gối | 5,3 |
  | Cổ chân | 7,1 |

- Khuỷu và cổ tay lấy từ pose. Nếu chúng nằm trong dải đó cạnh mép dưới hoặc mép bên thì báo `pt.cut_elbow` / `pt.cut_wrist`.

**Bàn tay và bàn chân**

- `pt.hand_cut` khi xảy ra một trong hai trường hợp:
  - cổ tay nằm trong khung nhưng một đầu ngón (điểm 17–22) nằm ngoài;
  - khuỷu ở trong khung, còn cổ tay vừa ra ngoài (trong khoảng 8% khung).
- `pt.feet_cut` dùng cho cỡ full và environment, khi gót hoặc mũi chân chạm mép dưới.

**Chừa chỗ phía mặt nhìn (lead room)**

- Hướng mặt `turn` là độ lệch của mũi (điểm 1) so với trung điểm hai má (điểm 234 và 454), khoảng −1..1.
- Khi |turn| > 0,2, mặt được đặt lệch về phía ngược hướng nhìn. Mức lệch là cột "Lệch tâm khi mặt nghiêng" trong bảng trên.
- Trong tip, `dir` là hướng **người** cần dịch trong khung.

**Chấm điểm và tìm khung cắt**

- Điểm bắt đầu từ 100, mỗi vi phạm trừ một mức phạt; prio của tip ≈ 20 + 2 × mức phạt.
- `shotCrop` dò 29 chiều cao khung. Với mỗi chiều cao, nó thử 3 vị trí mép trên: neo theo headroom, theo mép dưới đẹp và theo đường mắt, mỗi vị trí ±3%. Khung lớn hơn được cộng một ít điểm để giữ độ phân giải.

## 3. Ánh sáng (`light.js`)

Đo luma trung bình trong đĩa nhỏ (bán kính 5% bề ngang mặt) quanh các nhóm điểm FaceMesh:

| Vùng | Điểm FaceMesh |
|---|---|
| Má trái ảnh | 50, 205, 187, 123 |
| Má phải ảnh | 280, 425, 411, 352 |
| Viền mặt hai bên | 234 / 454 … |
| Tam giác Rembrandt | 118, 119, 100 / 347, 348, 329 |
| Trán | 151, 108, 337, 9 |
| Chóp mũi | 1, 4 |
| Dưới mũi | 164, 167, 393 |
| Cằm | 199, 175 |
| Dưới mắt | 230, 229, 231 / 450, 449, 451 |

Không có lưới điểm thì lấy điểm theo tỉ lệ trên box mặt.

**Các đại lượng**

- **dir.x**: chênh hai má tính theo stop, chia 2; >0 nghĩa là sáng đến từ phải ảnh.
- **dir.y**: chênh giữa trán và vùng dưới mũi + cằm; <0 nghĩa là sáng từ trên.
- **contrast**: chênh hai bên mặt, đơn vị stop.

**Kiểu sáng** (nguồn 6–8)

- `backlit`: nền quanh đầu sáng hơn mặt hơn 0,18 và mặt < 75% nền.
- `flat` / `butterfly`: hai bên chênh < 0,3 stop. Là butterfly nếu sáng từ trên và chóp mũi sáng hơn vùng dưới mũi > 0,5 stop; còn lại là flat.
- `split`: chênh > 1,6 stop và tam giác ở phía tối không sáng lên.
- `rembrandt`: chênh > 0,7 stop và tam giác phía tối sáng hơn má ngoài > 0,5 stop.
- `loop`: các trường hợp còn lại.
- `broad` / `short`: khi mặt quay (|turn| > 0,2), xét phía được chiếu sáng:
  - phía gần máy được chiếu là broad;
  - phía xa máy được chiếu là short (làm mặt gọn hơn).

  Khi đó `loop` được gọi lại thành `broad` hoặc `short`. Ngoài ra trường `side` luôn được trả về.

**Đốm sáng trong mắt (catchlight)**

- Lấy vòng mống mắt quanh điểm 468 và 473 (bán kính = trung bình khoảng cách tới các điểm 469–472 và 474–477).
- Có catchlight nếu điểm sáng nhất > 0,55 và cao hơn trung bình mống mắt > 0,18.
- Bán kính mống mắt < 1,2 px trên khung luma thì trả `null` (không đủ phân giải). Nên đưa khung luma ≥ 256 px để đọc được.

**Nắng gắt (harsh)**: trán hoặc mũi > 0,72, trán sáng hơn vùng dưới mắt > 1 stop, chóp mũi sáng hơn vùng dưới mũi > 0,8 stop, và sáng đến từ trên.

**Một tip ưu tiên** (theo thứ tự):

1. Ngược sáng mà mặt tối: `pt.light_backlit`.
2. Nắng gắt: `pt.light_harsh` (vào bóng râm hoặc quay lưng về phía mặt trời).
3. Mặt tối (< 0,22): `pt.light_dim`.
4. Split quá gắt (> 2 stop): `pt.light_split`.
5. Không có catchlight: `pt.light_catch`.

## 4. Biểu cảm (`expression.js`)

- **Mắt nhắm** = 0,6 × blendshape `eyeBlink` + 0,4 × (1 − độ mở mí).
  - Độ mở mí = EAR, tức khoảng cách mí 159–145 (hoặc 386–374) chia bề rộng mắt 33–133 (hoặc 263–362), quy về 0..1 trong khoảng 0,12..0,28 (nguồn 13).
  - Chỉ có một trong hai nguồn thì dùng nguồn đó.
- **Trạng thái mắt** (theo mắt nhắm nhiều hơn):

  | Mức nhắm | Trạng thái |
  |---|---|
  | > 0,55 | đang chớp |
  | 0,35–0,55 | lim dim |
  | ≤ 0,35 | mở |

- `ready` = mắt mở và không đang chớp.
- **Cười** = blendshape `mouthSmile`. Nếu không có thì dùng độ rộng miệng (61–291) chia bề ngang mặt.
- **Hướng nhìn ngang** = vị trí tâm mống mắt giữa hai khoé mắt.
  - Mặt quay nghiêng mà vẫn nhìn máy thì mống mắt lệch ngược chiều quay. Đã bù 0,3 × turn (ước lượng thô).
  - Lệch > 0,12 thì báo `pt.look_lens`.

## 5. Tư thế, góc máy, khoảng cách (`guide.js`)

- **Cằm**:
  - `face.pitch` lấy từ ma trận FaceLandmarker bằng vector, không dùng góc Euler (`anglesFromMatrix` trong `src/analysis/vision-worker.js`). Hướng mũi f = R·(0,0,1), pitch = asin(f.y).
  - Hệ toạ độ theo MediaPipe Face Transform: phải tay, máy ở gốc và nhìn về −Z, nên Y hướng lên và mặt nhìn thẳng có R ≈ I. Từ đó: **pitch > 0 = ngửa cằm**, yaw > 0 = mặt quay về phía phải ảnh, roll > 0 = đỉnh đầu lệch sang phải ảnh.
  - Thứ tự lưu ma trận (theo cột hay theo hàng) được tự nhận dạng qua vị trí phần dời (tz). Không có ma trận thì tính từ landmark (z nhỏ = gần máy).
  - pitch > 12° thì báo `pt.chin_down`; pitch < −14° (cúi, dễ nọng) thì báo `pt.chin_forward` (nguồn 18).
- **Vai**: góc = atan2(|Δz|, |Δx|) giữa hai vai (pose 11, 12). Dưới 15° là đứng thẳng mặt máy, khi đó báo `pt.shoulders_45`. Không áp dụng cho ảnh thẻ (`purpose: 'id'`).
- **Xoay mặt 3/4 về phía sáng**: báo khi mặt nhìn thẳng (|turn| < 0,15) mà sáng lệch bên (|dir.x| > 0,15), hoặc khi mặt đang quay ngược phía nguồn sáng (broad).
- **Góc máy**:
  - `sensors.pitch` > 0 nghĩa là camera sau chếch lên trời. Với camera trước thì đảo dấu.
  - Camera sau: pitch < −12° là máy cao (`pt.cam_high`); > 10° là máy thấp (`pt.cam_low`).
  - Selfie: chúc xuống tới −35° vẫn đẹp (nguồn 19); chếch lên trên +5° thì báo máy thấp.
  - |roll| > 3° thì báo `pt.level`. Chỉ xét camera sau.
- **Khoảng cách** d = 0,15 m × f × zoom / (box.w × khổ ngang).
  - f là tiêu cự tương đương 26 mm.
  - Khổ ngang là 26 mm với khung dọc hoặc vuông, 34,6 mm với khung ngang (cảm biến 4:3 quy đổi 35 mm).
  - Camera sau với d < 0,7 m: nếu `zoom.max` ≥ 2 thì báo `pt.too_close_zoom` ("Lùi 1 bước rồi zoom 2x") kèm `zoomSuggest: 2`; nếu không thì báo `pt.too_close` (nguồn 10, 11).
  - Selfie với d < 0,3 m: `pt.selfie_close`.
- **Điểm tổng** = khung 45% + sáng 20% + biểu cảm 20% + tư thế 15%.
- **`ready`** khi đủ cả ba điều kiện: mắt sẵn sàng, điểm khung ≥ 55, và không có tip nào prio ≥ 70.

## 6. Ảnh nhóm (`group.js`)

- **`pickBestFrame`**:
  - Khung tham chiếu là khung có nhiều mặt nhất. Mặt ở các khung khác được ghép với nó theo IoU box > 0,3.
  - Điểm của khung = (tất cả mở mắt ? 1000 : 0) + 100 × số người mở mắt + 20 × độ mở trung bình + 10 × độ nét chuẩn hoá + 3 × độ cười.
  - Độ nét là phương sai Laplacian trên vùng mặt 64 px.
- **`compositeBestFaces`** (nguồn 16, 17):
  - Với từng người đang nhắm mắt ở khung gốc, lấy mặt mở mắt rõ nhất của họ ở khung khác.
  - Căn mặt bằng biến đổi đồng dạng Umeyama trên 43 điểm ổn định (viền mặt + sống mũi; không dùng mắt, miệng).
  - Chỉ dán khi đủ ba điều kiện:
    - sai số RMS / bề ngang mặt ≤ 0,035;
    - |tỉ lệ − 1| ≤ 0,25;
    - |góc| ≤ 15°.
  - Vùng dán là elip phủ mắt, mũi và miệng (rx = 0,44 bề ngang mặt), mép mềm từ 62% bán kính.
  - Cân màu nhẹ theo trung bình lõi elip, chặn ±12%.
  - `confidence` = trung bình (0,4 + 0,6 × (1 − sai số / ngưỡng)) × tỉ lệ người đã thay được.

## 7. Giới hạn

- Đỉnh đầu, tỉ lệ cơ thể và FOV đều là ước lượng. Người ngồi, cúi người, trẻ em hoặc ống góc siêu rộng sẽ làm lệch mốc dọc và khoảng cách.
- Ánh sáng đọc trên khung luma nhỏ nên chỉ phân biệt được kiểu sáng rõ rệt. Nền trắng hoặc da rất sáng có thể bị nhận nhầm là `flat`.
- Ghép mặt không xử lý tóc hay tay che mặt, cũng không xử lý người chỉ xuất hiện ở một khung. Sai số căn lớn thì không ghép (trả `replaced` = 0).

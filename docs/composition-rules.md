# Luật bố cục cho Khung Vàng

Tài liệu dùng để viết code, không phải bài giảng. Mọi toạ độ là **khung chuẩn hoá**: `x, y ∈ [0, 1]`, gốc ở góc trên trái, `y` hướng xuống, `W/H` là tỉ lệ khung (`ar`). Khoảng cách "theo khung" = đo trên toạ độ chuẩn hoá; khi cần khoảng cách đẳng hướng thì đổi về pixel (`dx·ar`, `dy`).

Mỗi luật có: **là gì**, **cảnh áp dụng**, **đo bằng số**, **một câu nhắc ngắn** (≤5 chữ, hiện trên màn hình), **nguồn**.

Ký hiệu cảnh: `portrait` (chân dung 1 người), `group` (nhóm 2+), `selfie`, `landscape` (phong cảnh), `object` (đồ vật/đồ ăn), `arch` (kiến trúc).

Ký hiệu điểm MediaPipe Pose (33 điểm, [21]): 0 mũi, 2/5 mắt, 7/8 tai, 9/10 miệng, 11/12 vai, 13/14 khuỷu, 15/16 cổ tay, 23/24 hông, 25/26 gối, 27/28 cổ chân. "Trái" là trái **của người được chụp**.

---

## 1. Nguồn tham khảo

1. Wikipedia – Headroom (photographic framing): https://en.wikipedia.org/wiki/Headroom_(photographic_framing) — mắt ở ~1/3 từ trên; ví dụ mắt ở 28% là "thiếu headroom"; cận càng gần càng ít headroom, cận đặc tả được cắt đỉnh đầu.
2. Wikipedia – Lead room: https://en.wikipedia.org/wiki/Lead_room — chừa khoảng trống phía mặt/hướng chuyển động; còn gọi nose room/looking room.
3. Wikipedia – Rule of thirds: https://en.wikipedia.org/wiki/Rule_of_thirds — 4 đường, 4 "power point".
4. Wikipedia – Golden triangle (composition): https://en.wikipedia.org/wiki/Golden_triangle_(composition) — đường chéo + 2 đường vuông góc từ 2 góc còn lại.
5. ExpertPhotography – Golden ratio: https://expertphotography.com/golden-ratio-photography — phi grid 1 : 0.618 : 1, golden spiral cho cảnh có đường cong.
6. B&H Explora – The Golden Ratio and Rule of Thirds: https://www.bhphotovideo.com/explora/node/130261 — so sánh thirds/phi.
7. Tuts+ – When to crop limbs in a portrait: https://photography.tutsplus.com/tutorials/what-we-expect-to-see-when-to-crop-limbs-in-a-portrait--cms-22349 — tránh cắt ở vai, khuỷu, cổ tay, gối, cổ chân; tránh "cắt hụt" (còn một mẩu chi).
8. SLR Lounge – Portrait cropping guide: https://www.slrlounge.com/portrait-cropping-guide-bad-portrait-crops-how-to-fix-them/ — cắt giữa đùi thay vì ở gối, cắt trên khuỷu.
9. Photography Life – Why leveling the horizon isn't easy: https://photographylife.com/why-leveling-the-horizon-isnt-easy — nghiêng nhẹ trông thiếu chuyên nghiệp.
10. Webiano – Horizon line: https://webiano.digital/knowledge-base/photography/composition/horizon-line/ — nghiêng 1–2° đã bị coi là lỗi.
11. Glass – Dutch angle: https://glass.photo/photography-terms/dutch-angle — nghiêng ~10–30° mới đọc là cố ý.
12. Nikon – Video composition rules (establishing/medium/close-up): https://www.nikonusa.com/learn-and-explore/c/tips-and-techniques/video-composition-rules-establishing-medium-and-close-up-shots — cỡ cảnh và headroom theo cỡ cảnh.
13. ExpertPhotography – Food photography angles: https://expertphotography.com/best-camera-angles-food-photography và DPS hero angle: https://digital-photography-school.com/?p=105219 — 90° cho món dẹt, 45° mặc định, 0° cho món cao; điện thoại góc rộng làm méo ở 45°.
14. Selfie: AARP https://www.aarp.org/home-family/personal-technology/info-2023/take-better-selfies-tips.html, PopSci https://www.popsci.com/story/diy/take-better-selfies/ — máy cao hơn mắt vài cm, chúc xuống; quay mặt 15–45°; nhìn về nguồn sáng.
15. Nhóm: CreativeLive (Lindsay Adler) "Posing a small group: 3 people" https://phoenix.creativelive.com/class/posing-101-couples-weddings-families-lindsay-adler/lessons/posing-a-small-group-3-people, ExpertPhotography https://expertphotography.com/great-group-photo — đầu xếp tam giác, so le, tránh "cột vật tổ".
16. GAIC – Zeng et al., "Grid Anchor based Image Cropping" (arXiv 1909.08989), code https://github.com/HuiZeng/Grid-Anchor-based-Image-Cropping-Pytorch — lưới 12×12, góc crop chỉ ở 4×4 ô góc, diện tích ≥ λ (0.5), tỉ lệ 0.5–2, ≤90 ứng viên.
17. CACNet – Hong et al., "Composing Photos Like a Photographer", CVPR 2021, code https://github.com/bo-zhang-cs/CACNet-Pytorch — nhánh phân loại bố cục dẫn nhánh crop.
18. KU-PCP – Lee, Kim, Lee, Kim, JVCIR 2018: https://mcl.korea.ac.kr/research/Submitted/jtlee_JVCIR2018/index.html — 9 lớp bố cục: thirds, center, horizontal, symmetric, diagonal, curved, vertical, triangle, pattern.
19. smartcrop.js (MIT) https://github.com/jwagner/smartcrop.js — điểm crop = skin + edge + saturation, hàm importance phạt chi tiết ở mép (`edgeRadius 0.4`, `edgeWeight −20`, `outsideImportance −0.5`, `ruleOfThirds` ×1.2, `boostWeight 100`).
20. Hou & Zhang, "Saliency Detection: A Spectral Residual Approach", CVPR 2007 (DOI 10.1109/CVPR.2007.383267), trang dự án https://bcmi.sjtu.edu.cn/~zhangliqing/Projects/SpectralResidualApproach/spectralresidual.htm — saliency không cần học, chạy trên ảnh nhỏ 64 px.
21. MediaPipe Pose Landmarker: https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker — 33 điểm, toạ độ chuẩn hoá + world.
22. Kích thước Instagram (Adobe Express https://www.adobe.com/express/discover/sizes/instagram, Buffer https://buffer.com/resources/instagram-image-size/) — feed dọc 4:5 (1080×1350), story/reels 9:16 (1080×1920), lưới hồ sơ 3:4.

---

## 2. Các luật

### 2.1 Điểm mạnh / đường mạnh (thirds & phi)
- **Là gì:** 4 đường chia khung; chủ thể đặt trên đường hoặc giao điểm.
- **Cảnh:** tất cả, trừ khi chọn bố cục giữa/đối xứng.
- **Đo:**
  - Thirds: `L = {1/3, 2/3}`; phi: `L = {0.382, 0.618}`. Dùng **dải** `[0.333, 0.382]` và `[0.618, 0.667]` làm vùng "đẹp" (gộp cả hai lưới).
  - Điểm chủ thể `p`: chân dung = trung điểm 2 mắt (hoặc mũi); đồ vật = tâm saliency; nhóm = tâm hộp bao các mặt.
  - `d = min over 4 power points of ‖(p − q)·(ar, 1)‖ / ‖(ar,1)‖` (đẳng hướng).
  - `S_place = 1` nếu `d ≤ 0.04`; tuyến tính về 0 tại `d = 0.15`.
  - **Vùng chết:** `0.42 < x < 0.47` hoặc `0.53 < x < 0.58` (không giữa, không 1/3) → trừ thêm 0.3.
- **Nhắc:** "Dời sang 1/3 trái" / "Dời sang 1/3 phải".
- **Nguồn:** [3][5][6].

### 2.2 Golden spiral — điểm hội tụ theo 4 hướng
- **Là gì:** đặt mắt/điểm nhấn ở tâm xoắn ốc vàng.
- **Đo:** với khung chuẩn hoá, tâm xoắn là `(u, v)` với `u, v ∈ {0.276, 0.724}` (`0.724 = φ²/(1+φ²)`, `0.276 = 1 − 0.724`). Bốn hướng: TL `(0.276, 0.276)`, TR `(0.724, 0.276)`, BL `(0.276, 0.724)`, BR `(0.724, 0.724)`. Với chân dung chỉ dùng TL/TR (mắt nằm nửa trên).
- **Chọn hướng:** hướng có tâm cùng phía với hướng nhìn ngược lại (mặt nhìn sang trái ảnh → tâm TR, đuôi xoắn mở về trái).
- `S_spiral = 1 − clamp(d/0.12)`; chỉ dùng như điểm thưởng thay cho `S_place` khi lớn hơn.
- **Nhắc:** "Mắt vào điểm vàng".
- **Nguồn:** [5][6].

### 2.3 Tam giác vàng (đường chéo)
- **Là gì:** 1 đường chéo + 2 đường vuông góc hạ từ 2 góc còn lại; cạnh/đường dẫn nằm dọc các đường này.
- **Đo:** chân đường vuông góc hạ từ góc (0,0) xuống đường chéo nối (0,1)–(1,0) (trong không gian pixel) có toạ độ chuẩn hoá `(H²/(W²+H²), W²/(W²+H²))`. Ví dụ 3:2 → `(0.308, 0.692)`; 4:5 → `(0.610, 0.390)`; điểm còn lại đối xứng tâm. Hai giao điểm này là "power point" của tam giác vàng.
- Đường nổi trội (Hough trên ảnh 160 px) có góc lệch so với đường chéo ≤ 5° và khoảng cách vuông góc ≤ 0.05 → `S_diag = 1`.
- **Cảnh:** landscape, arch, object (dao, đũa, bàn chéo).
- **Nhắc:** "Đặt đường theo chéo".
- **Nguồn:** [4] (lớp "diagonal"/"triangle" của [18]).

### 2.4 Giữa & đối xứng
- **Đo:** `|cx − 0.5| ≤ 0.02` → giữa chủ đích. `0.02–0.08` → lệch lưng chừng, nhắc. Đối xứng gương: ảnh 64×64 xám, `sym = 1 − mean|I − flip(I)| / mean|I − mean(I)|`; `sym ≥ 0.75` → bật chế độ đối xứng, đổi trọng số `S_place` sang `S_center = 1 − |cx − 0.5|/0.08`.
- **Cảnh:** arch (mặt tiền, hành lang), selfie, food 90°, chân dung chính diện.
- **Nhắc:** "Canh đúng giữa".
- **Nguồn:** [18] (lớp center/symmetric).

### 2.5 Headroom và đường mắt theo cỡ cảnh
Ước lượng **đỉnh đầu**: `top ≈ eyeY − 1.45·(mouthY − eyeY)` (eyeY = TB điểm 2,5; mouthY = TB 9,10). Dự phòng: `top ≈ noseY − 1.2·(shoulderMidY − noseY)`.
Cỡ cảnh theo điểm thấp nhất còn trong khung: thấy cổ chân 27/28 → `full`; thấy hông nhưng không thấy gối → `medium`; vai là điểm thấp nhất → `closeup`.

| Cỡ cảnh | headroom `top` | đường mắt `eyeY` | ghi chú |
|---|---|---|---|
| closeup (đầu-vai) | 0.02 – 0.14 (cận đặc tả cho phép < 0) | 0.28 – 0.42 | mắt gần 1/3 [1] |
| medium (eo/đùi trở lên) | 0.04 – 0.12 | 0.15 – 0.33 | |
| full (toàn thân) | 0.04 – 0.12 | 0.08 – 0.22 | chân: `1 − ankleY` ∈ 0.03 – 0.12 |
| môi trường (người < 0.6 chiều cao khung) | không áp | mắt/đầu gần 1/3 trên (0.25–0.40) | ưu tiên cảnh |

- `S_head = 1` trong khoảng; ra ngoài trừ tuyến tính, về 0 khi lệch 0.08.
- **Nhắc:** dư headroom → "Hạ máy xuống chút" hoặc "Tiến lại gần"; thiếu → "Chừa trên đầu chút"; mắt quá thấp → "Mắt lên 1/3 trên"; mất chân ở full → "Đừng cắt mất chân".
- **Nguồn:** [1][12].

### 2.6 Lead room / khoảng nhìn
- **Đo hướng nhìn (yaw proxy):** `yaw = (noseX − earMidX) / max(|ear7X − ear8X|, 0.25·shoulderW)`. `|yaw| < 0.15` → nhìn thẳng. `yaw > 0.15` → mặt hướng sang **phải ảnh**; `< −0.15` → trái ảnh. Có Face Landmarker thì dùng góc yaw thật, ngưỡng 15°.
- **Chuyển động:** hướng = vector hông trung bình qua 5 khung hình nếu |v| > 0.01/khung.
- `front` = khoảng từ mũi đến mép phía mặt nhìn, `back` = mép còn lại. `r = front / (front + back)`.
  - Mục tiêu `r ∈ [0.58, 0.72]` (mũi trên đường 1/3 phía sau). `r < 0.5` → lỗi (nhìn ra mép). `|yaw|` > 0.5 (gần nghiêng hẳn) → mục tiêu `[0.62, 0.75]`.
- **Nhắc:** "Chừa khoảng trước mặt".
- **Nguồn:** [2].

### 2.7 Đường chân trời: nghiêng và vị trí
- **Nghiêng:** đo bằng `DeviceOrientation` (roll) khi chụp + đường thẳng dài nhất gần ngang (Hough, |góc| < 20°).
  - `|θ| ≤ 0.7°` → đạt. `0.7–2°` → nhắc. `2–10°` → lỗi nặng. `≥ 10°` → coi là Dutch angle cố ý chỉ khi người dùng bật; nếu không vẫn nhắc.
  - `S_tilt = 1 − clamp((|θ| − 0.7)/3)`.
- **Vị trí:** `yH ∈ [0.30, 0.40]` (trời là điểm nhấn) hoặc `[0.60, 0.70]` (đất/nước là điểm nhấn). `0.45–0.55` chỉ được khi có phản chiếu đối xứng (`sym ≥ 0.75` theo trục ngang). Đường ngang cắt cổ/đầu người (`|yH − neckY| < 0.03`) → phạt.
- **Nhắc:** "Máy đang nghiêng", "Chân trời lên 1/3" / "Chân trời xuống 1/3", "Chân trời cắt ngang cổ".
- **Nguồn:** [9][10][11].

### 2.8 Keystone (kiến trúc)
- **Là gì:** máy chúc/ngửa làm cạnh đứng hội tụ.
- **Đo:** pitch từ cảm biến (beta − 90° khi cầm dọc) và góc các đoạn gần đứng (|góc so với trục y| < 20°) từ Hough.
  - `|pitch| ≤ 3°` và độ lệch trung bình cạnh đứng ≤ 1.5° → đạt.
  - `3–12°` → nhắc. `> 15°` (ngửa hẳn chụp nhà cao) → coi là cố ý, không phạt nhưng gợi ý bố cục đối xứng.
  - `S_key = 1 − clamp((dev − 1.5)/6)`; sửa số sau chụp được tới ~8° (mất ~10–15% diện tích).
- **Nhắc:** "Giữ máy thẳng đứng".
- **Nguồn:** [9] (cùng nguyên lý roll/pitch), [18] (lớp vertical).

### 2.9 Đường cắt cơ thể (khớp)
Tính cho **mỗi cạnh khung** (trên, dưới, trái, phải) cắt qua người. Với mỗi đoạn xương `A→B` mà cạnh khung cắt qua, `t` = vị trí tương đối của điểm cắt trên đoạn (0 tại A, 1 tại B). Độ dài tham chiếu `seg` = độ dài đoạn đó.

| Đoạn (MediaPipe) | Tránh (lỗi) | Được |
|---|---|---|
| cổ (0 → TB 11/12) | cắt sát cằm, `t ∈ [0.3, 0.7]` | — (không cắt cổ) |
| vai 11/12 | đường ngang qua vai ±0.25·(vai→khuỷu) | giữa ngực (ngang nách) |
| vai→khuỷu 11→13, 12→14 | `t > 0.85` (sát khuỷu) | `t ∈ [0.3, 0.7]` |
| khuỷu 13/14 | `t < 0.15` của đoạn khuỷu→cổ tay | — |
| khuỷu→cổ tay 13→15, 14→16 | `t > 0.85` (sát cổ tay), cắt bàn tay/ngón | `t ∈ [0.3, 0.6]` |
| hông 23/24 | ±0.15 đoạn hông→gối quanh hông (cắt háng) | eo: 0.25–0.4 đoạn vai→hông tính từ hông |
| hông→gối 23→25, 24→26 | `t > 0.8` | giữa đùi `t ∈ [0.35, 0.65]` |
| gối 25/26 | `t < 0.15` của gối→cổ chân | — |
| gối→cổ chân 25→27, 26→28 | `t > 0.8` (sát cổ chân, cụt bàn chân) | giữa cẳng `t ∈ [0.35, 0.6]` (chấp nhận) |
| cổ chân 27/28 | khung dưới cách cổ chân < 0.02 (cắt bàn chân) | cả bàn chân trong khung |

- Điểm khớp có `visibility < 0.5` thì bỏ qua.
- **Cắt hụt:** chi lòi vào khung < 0.04 chiều cao người → phạt như cắt khớp [7].
- `S_crop = 1 − 0.25·(số lỗi)`; cắt qua mặt (mũi/mắt ngoài khung) → `S_crop = 0` và crop bị loại.
- **Nhắc:** "Đừng cắt ngang gối", "Đừng cắt cổ tay", "Đừng cắt cổ chân", "Cắt ở giữa đùi", "Đừng cắt ngang khuỷu".
- **Nguồn:** [7][8].

### 2.10 Độ lấp khung của chủ thể

| Cảnh | Đo | Khoảng tốt |
|---|---|---|
| portrait full | chiều cao người / chiều cao khung | 0.70 – 0.90 |
| portrait medium | chiều cao mặt (đỉnh→cằm) / H | 0.12 – 0.22 |
| portrait closeup | chiều cao mặt / H | 0.25 – 0.45 |
| selfie | chiều rộng mặt / W | 0.30 – 0.55 (`> 0.6` → quá gần, méo mũi) |
| group | rộng hộp bao các vai / W | 0.60 – 0.90 |
| object/food | diện tích hộp saliency chính / khung | 0.25 – 0.65 |
| landscape có người | chiều cao người / H | 0.05 – 0.35 |
| arch | công trình chạm ≥ 2 cạnh hoặc chiếm 0.4–0.85 diện tích | |

- **Nhắc:** nhỏ quá → "Tiến lại gần"; to quá → "Lùi ra một chút".

### 2.11 Chạm mép (tangent) và rác ở mép
- **Tangent:** cạnh hộp chủ thể (đầu, vai, đĩa, mái nhà) cách mép khung `0 < gap < 0.015` mà không cắt → phạt 0.3 ("chạm mép" gây căng). Hoặc cắt rõ (vào ≥ 0.05) hoặc chừa ≥ 0.03.
- **Rác mép:** năng lượng biên (Sobel) + saliency trong dải mép 6% mỗi cạnh; `edgeRatio = mean(dải) / mean(vùng giữa 60%)`. `> 1.3` → phạt tỉ lệ; vật sáng/bão hoà chạm mép (V > 0.9, S > 0.5, diện tích > 0.5% khung) → nhắc.
- Ý tưởng giống smartcrop: điểm ở vùng mép bị nhân trọng số âm (`edgeRadius 0.4`, `edgeWeight −20`) [19].
- **Nhắc:** "Chừa mép một chút", "Mép khung bị rối".

### 2.12 Khoảng trống (negative space)
- **Đo:** tỉ lệ ô (lưới 16×16) có saliency < 0.15·max và phương sai màu thấp. `neg ∈ [0.35, 0.75]` cho minimal/landscape; `> 0.8` khi chủ thể nhỏ hơn mức ở 2.10 → "Tiến lại gần". Khoảng trống phải nằm **phía trước** hướng nhìn (2.6).
- **Nhắc:** "Thêm khoảng thở".

### 2.13 Cân bằng thị giác (saliency balance)
- **Đo:** saliency map `S` (spectral residual [20] trên ảnh 64 px + boost mặt/da như [19]). Tâm khối `c = Σ S·p / Σ S`.
  - Bố cục giữa: `|c − (0.5,0.5)| ≤ 0.08`.
  - Bố cục 1/3: chủ thể ở 1/3 và **khối phụ** ở nửa đối diện: `balance = 1 − |c.x − 0.5| / 0.25`; chấp nhận `|c.x − 0.5| ≤ 0.12`.
  - Moment ngang nặng một bên (`|c.x − 0.5| > 0.2`) mà chủ thể không ở mép đó → "Lệch một bên".
- **Nhắc:** "Khung đang lệch nặng".

### 2.14 Nhóm
- Mọi mặt (mũi + 2 mắt) cách mép trái/phải ≥ 0.06, trên ≥ 0.05.
- Không ai bị che mặt: hai hộp mặt giao nhau IoU > 0.15 → "Có người bị che".
- Đầu so le: với 3 người, đầu giữa cao hơn hai bên `Δy ∈ [0.02, 0.10]` → tam giác; tất cả cùng hàng `std(eyeY) < 0.01` và > 4 người → gợi ý so le. Không xếp đầu chồng thẳng đứng (|Δx| < 0.5·rộng mặt và Δy > 0) [15].
- Khoảng cách: khe giữa vai hai người kề nhau < 0.6·rộng vai TB, không có "lỗ" > 1 rộng vai.
- Góc rộng: mặt ở 15% mép ngoài bị kéo méo → đẩy vào giữa.
- Kích cỡ mặt cùng hàng: `max/min ≤ 1.3`.
- Đường mắt chung gần 1/3 trên: `mean(eyeY) ∈ [0.25, 0.40]`.
- **Nhắc:** "Đứng sát vào nhau", "Đầu so le nhau", "Người ngoài lùi vào", "Ai đó bị che".

### 2.15 Selfie
- Máy cao hơn mắt, chúc xuống 10–20°: `pitch ∈ [−20°, −8°]`; ngửa máy (`pitch > 0`) → "Đưa máy cao lên" [14].
- Mặt rộng 0.30–0.55 W; `> 0.6` → "Đưa máy ra xa" (méo mũi do ống góc rộng gần).
- Mắt ở `eyeY ∈ [0.33, 0.45]`; mặt không ở sát mép (`|noseX − 0.5| ≤ 0.2`).
- Quay mặt 15–45° (yaw proxy 0.15–0.5) cho mặt thon hơn — chỉ gợi ý, không phạt.
- Cánh tay cầm máy: chấp nhận cắt ra ngoài; nhưng khuỷu tay chiếm > 15% diện tích → "Thu tay vào chút".
- Camera trước thường **lật gương**: đổi trái/phải trước khi so dáng và lead room.

### 2.16 Đồ ăn / đồ vật
- Góc chụp (pitch thiết bị):
  - Món dẹt (pizza, bánh, bàn tiệc): từ trên xuống `|pitch + 90°| ≤ 5°` (điện thoại song song mặt bàn).
  - Mặc định: 30–50° so với mặt bàn.
  - Món cao/nhiều lớp (burger, ly nước): 0–20° [13].
  - Ở 45° với ống góc rộng điện thoại → méo, gợi ý 90° hoặc ngang [13].
- Chủ thể chính ở power point hoặc giữa (nếu 90° và đối xứng).
- Lấp 0.25–0.65; cắt mép đĩa được nếu cắt ≥ 10% đường kính (tránh tangent 2.11).
- Mép bàn/khăn theo đường chéo (2.3) hoặc song song cạnh khung (lệch ≤ 1°).
- **Nhắc:** "Chụp thẳng từ trên", "Hạ máy ngang món", "Món chính vào 1/3".

### 2.17 Ánh sáng
Đo trên luma `Y` (0..1, sRGB) của hộp mặt (từ landmarks) và toàn khung.

| Tình huống | Điều kiện | Nhắc |
|---|---|---|
| Mặt đủ sáng | `Y_face ∈ [0.42, 0.68]` | — |
| Mặt tối | `Y_face < 0.32` | "Mặt hơi tối" |
| Ngược sáng | `Y_bg_median − Y_face > 0.25` và `Y_face < 0.38` | "Ngược sáng, xoay người" |
| Cháy sáng mặt | `> 2%` pixel mặt có `Y > 0.97` | "Mặt bị cháy sáng" |
| Thiếu sáng | `Y_frame_mean < 0.15` hoặc thời gian phơi > 1/15 s | "Thiếu sáng, giữ chắc máy" |
| Nắng gắt trưa | `p95 − p5` trong mặt > 0.55 và vùng tối dưới mắt (hốc mắt) thấp hơn trán > 0.25 | "Nắng gắt, tìm bóng râm" |
| Ánh sáng lệch | chênh `Y` nửa trái/phải mặt > 0.3 | chỉ gợi ý ("Sáng một bên mặt") nếu không chủ đích |

Ưu tiên nhắc ánh sáng **sau** lỗi cắt mặt và nghiêng, **trước** các lỗi bố cục mềm.

### 2.18 Thứ tự ưu tiên câu nhắc
Mỗi lúc chỉ hiện **1 câu**, giữ ≥ 1.2 s (hysteresis 0.02 trên ngưỡng để không nhấp nháy):
1. Cắt mặt / mất người trong nhóm.
2. Nghiêng máy (horizon/keystone).
3. Ánh sáng nặng (ngược sáng, thiếu sáng).
4. Cắt khớp.
5. Lấp khung (gần/xa).
6. Headroom / đường mắt.
7. Lead room.
8. Vị trí 1/3, cân bằng, mép.

---

## 3. Tỉ lệ khung gợi ý

| Cảnh | Mục đích | Tỉ lệ ưu tiên | Ghi chú |
|---|---|---|---|
| Chân dung 1 người toàn thân | Feed Instagram/FB | 4:5 | 1080×1350 [22] |
| Chân dung toàn thân | Story/Reels/TikTok | 9:16 | chừa 14% trên + 20% dưới cho UI app |
| Chân dung bán thân / cận | Feed, ảnh hồ sơ | 4:5, 1:1 | 1:1 cho avatar |
| Selfie | Story / feed | 3:4 (mặc định camera), 9:16 | |
| Cặp đôi | Feed | 4:5; toàn thân rộng 3:2 | |
| Nhóm 3–4 | Feed/in ảnh | 3:2, 16:9 (đứng hàng), 4:5 (cụm chặt) | |
| Phong cảnh | Màn ngang, in | 3:2, 16:9 | 4:5 nếu có tiền cảnh dọc |
| Kiến trúc cao | Feed | 4:5, 3:4 | mặt tiền đối xứng: 1:1 |
| Đồ ăn 90° | Feed | 1:1, 4:5 | |
| Đồ ăn 45° / đồ vật | Bán hàng/feed | 4:5, 1:1 | sàn TMĐT: 1:1 |
| Du lịch (người + cảnh) | Feed | 4:5 hoặc 3:2 | người ≤ 0.35 H khi cảnh là chính |

---

## 4. Thuật toán chấm điểm đề xuất

### 4.1 Thành phần (mỗi cái 0..1)
`P` vị trí (max của thirds/phi/spiral/center tuỳ chế độ), `H` headroom + đường mắt, `L` lead room, `C` đường cắt cơ thể, `F` độ lấp, `T` nghiêng/chân trời, `K` keystone, `E` mép (tangent + rác), `B` cân bằng saliency + khoảng trống, `X` ánh sáng, `G` luật nhóm (2.14), `A` góc chụp đồ ăn (2.16).

### 4.2 Trọng số theo cảnh (tổng 100)

| | P | H | L | C | F | T | K | E | B | X | G | A |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| portrait | 15 | 18 | 10 | 20 | 10 | 5 | 0 | 7 | 5 | 10 | 0 | 0 |
| group | 8 | 10 | 0 | 15 | 10 | 5 | 0 | 7 | 5 | 10 | 30 | 0 |
| selfie | 10 | 20 | 5 | 10 | 20 | 5 | 0 | 5 | 0 | 25 | 0 | 0 |
| landscape | 20 | 0 | 5 | 0 | 5 | 25 | 0 | 10 | 20 | 15 | 0 | 0 |
| object/food | 20 | 0 | 0 | 0 | 20 | 5 | 0 | 15 | 10 | 15 | 0 | 15 |
| arch | 20 | 0 | 0 | 0 | 10 | 15 | 30 | 10 | 5 | 10 | 0 | 0 |

`score = Σ w_i · S_i`, làm tròn 0–100. Thành phần không đo được (vd không thấy tai) → bỏ, chia lại trọng số theo tỉ lệ. **Trần cứng:** cắt mặt → `score ≤ 40`; nghiêng > 3° (không cố ý) → `score ≤ 70`.

Phân loại cảnh: có người (pose) → portrait/group/selfie (camera trước = selfie; ≥ 2 mũi = group); không người: đường ngang dài + trời (vùng trên sáng, xanh) → landscape; nhiều cạnh đứng dài + pitch > 5° → arch; pitch gần −90° hoặc vật lớn ở giữa trên nền bàn → object. Cho người dùng chọn cảnh thủ công đè lên.

### 4.3 Tự động crop sau khi chụp
1. **Chuẩn bị** (ảnh thu nhỏ cạnh dài 256 px):
   - Xoay sửa nghiêng nếu `0.7° < |θ| ≤ 8°`, cắt vào hình chữ nhật lớn nhất nằm trong.
   - Saliency `S` = spectral residual (64 px, lọc trung bình 3×3 trên log-spectrum, làm mờ Gauss σ≈2.5 px trên map 64 px) [20], chuẩn hoá 0..1, cộng boost: hộp mặt ×3, hộp người ×1.5, da ×1.2 (như `boost`/`skinWeight` của [19]).
   - Bảng tổng tích phân (summed-area table) của `S` để tính tổng trong hình chữ nhật O(1).
   - Pose landmarks + hộp mặt chuyển sang toạ độ ảnh gốc.
2. **Sinh ứng viên** (gần GAIC [16]):
   - Tỉ lệ: tỉ lệ người dùng chọn; nếu "tự động" thì 2–3 tỉ lệ đầu của bảng mục 3 cho cảnh.
   - Thang: `s ∈ {1.00, 0.95, …, 0.60}` × hình chữ nhật lớn nhất có tỉ lệ đó; **loại** ứng viên có diện tích < 0.60 ảnh gốc (GAIC dùng λ = 0.5; ta chặt hơn vì người nghiệp dư không muốn mất nhiều).
   - Vị trí: lưới 12 bước trên khoảng trượt tự do mỗi trục (≤ 13×13).
   - Tổng ~ 3 × 9 × 169 ≈ 4.5k ứng viên; mỗi ứng viên O(1) với SAT + O(13) điểm pose → < 30 ms trên điện thoại.
3. **Lọc cứng:** loại nếu cắt mắt/mũi/tai bất kỳ ai, mất người trong nhóm (mũi ra ngoài), chủ thể chính (hộp saliency boost lớn nhất) mất > 15% diện tích.
4. **Điểm ứng viên:**
   ```
   comp    = score mục 4.2 tính trên khung ứng viên (bỏ X vì không đổi theo crop)
   keep    = ΣS(trong) / ΣS(toàn ảnh)                      // bảo toàn nội dung
   density = (ΣS(trong)/diện tích trong) / (ΣS/diện tích ảnh) // tập trung
   cover   = min(1, density / 1.6)
   area    = diện tích ứng viên / diện tích ảnh
   J = 0.50·comp/100 + 0.25·keep + 0.15·cover + 0.10·area
       − 0.15·(số đường cắt khớp xấu) − 0.10·(số tangent)
   ```
   `area` giữ ảnh rộng khi các ứng viên ngang điểm (người nghiệp dư ghét bị cắt mạnh).
5. **Tinh chỉnh:** lấy top 3, dò lân cận ±1/24 vị trí, ±0.02 thang. Nếu ứng viên tốt nhất hơn khung gốc < 0.03 điểm `J` → **giữ nguyên ảnh** (không crop cho có).
6. **Đầu ra:** hộp crop + góc xoay + 2 ứng viên khác tỉ lệ để người dùng vuốt chọn. Không bao giờ crop đè lên ảnh gốc (lưu cả hai).

Học sâu (GAIC/CACNet [16][17]) chính xác hơn nhưng nặng; giữ heuristics này làm nền, có thể thay hàm `comp` bằng model ONNX sau.

---

## 5. Giới hạn — khi nào phá luật

- **Cố ý giữa/đối xứng:** kiến trúc đối xứng, chân dung chính diện nhìn thẳng, đồ ăn 90° — tắt điểm 1/3 (mục 2.4).
- **Dutch angle:** nghiêng ≥ 10° có chủ đích (đường phố, năng động) — người dùng bật thì không phạt.
- **Lead room ngược:** chủ thể nhìn ra mép tạo cảm giác bị dồn/căng thẳng — chế độ "nghệ thuật" mới cho [2].
- **Cận đặc tả** cắt trán/cằm là chấp nhận được [1]; chỉ cấm cắt mắt.
- **Khoảng trống lớn** (minimal): chủ thể rất nhỏ là ý đồ; giảm trọng số `F`, tăng `B`.
- **Ảnh đời thường/khoảnh khắc:** người dùng bấm khi đang có nhắc đỏ → không chặn chụp, chỉ chấm điểm sau.
- **Nhóm lớn > 6 người:** luật tam giác không khả thi; chỉ giữ "không ai bị che" và "không ai ở mép".
- **Ánh sáng nghệ thuật:** silhouette ngược sáng có chủ đích (mặt rất tối, nền rất sáng, chủ thể chiếm < 30%) → đổi câu nhắc thành gợi ý "Thử bóng đen (silhouette)" thay vì báo lỗi.
- Ngưỡng ở đây là **điểm khởi đầu**, nên chỉnh theo ảnh thật người dùng giữ/xoá (ghi log ẩn danh trên máy, không gửi đi).

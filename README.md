# Khung Vàng

Máy ảnh trên web (PWA) cho người không rành chụp ảnh. App tự nhận cảnh, tự vẽ một lưới bố cục hợp nhất (1/3, tỉ lệ vàng, xoắn ốc, tam giác, đối xứng, đường chân trời), mỗi lúc chỉ đưa một gợi ý có mũi tên, và tự bấm khi khung đã đẹp. Chụp xong, ảnh được tự cắt lại theo bố cục và tự chỉnh màu, ánh sáng, da, mắt, nền. Người dùng chỉ chọn thẻ, không có thanh trượt kiểu Lightroom (tối đa một thanh "Mức").

Mọi xử lý chạy trên máy, không gửi ảnh đi đâu. Không cần npm, không cần build: mở là chạy.

## Tính năng

| Phần | Làm gì |
|---|---|
| Bố cục thời gian thực | Nhận cảnh (chân dung, nhóm, selfie, phong cảnh, kiến trúc, món ăn, sản phẩm, thú cưng, đêm…), điểm 0–100, một lưới tự chọn, một gợi ý có mũi tên, thước thăng bằng, rung + vòng xanh khi đạt, tự chụp (bật sẵn), hẹn giờ, giơ tay để chụp, gợi ý tỉ lệ khung |
| Chụp | `ImageCapture.takePhoto` độ phân giải tối đa, nếu không có thì chụp chùm 5 khung và giữ khung nét nhất (ưu tiên mắt mở), chạm để lấy nét, đèn pin |
| Chụp đêm | Chip Tự động/Bật/Tắt, chồng nhiều khung có căn chỉnh và loại bóng ma, nén tông + khử nhiễu, vòng "Giữ yên N giây", nhận biết chân máy, gợi ý đèn pin / màn hình làm đèn |
| Tự chỉnh | Cân trắng, phơi sáng, cứu vùng cháy, nâng bóng tối, khử mù, độ rực, làm nét, mịn da, mờ mụn, sáng/đều màu da, sáng mắt, trắng răng, giảm bóng dầu. 5 tông: Tự nhiên / Trong trẻo / Ấm / Phim / Đen trắng. Giữ ảnh để xem gốc |
| Tự cắt | Sửa nghiêng theo cảm biến hoặc đường chân trời, tự cắt theo bố cục, nút "Giữ gốc" |
| Dáng mẫu | 54 dáng nam/nữ/đôi/nhóm/selfie vẽ bằng điểm khớp (không dùng ảnh có bản quyền), hình bóng mờ trên khung, % khớp + một gợi ý, tự chụp khi khớp, đọc to, chữ to khi selfie/hẹn giờ |
| Chân dung chuyên nghiệp | Chế độ riêng: tự chọn kiểu khung (Headshot / Bán thân / 3/4 người / Toàn thân / Môi trường) theo khoảng cách, mỗi kiểu có luật mắt 1/3, khoảng trên đầu, điểm cắt an toàn, chừa chỗ theo hướng mặt. Hướng dẫn góc mặt/vai/cằm, tầm máy, cảnh báo méo ống kính khi quá gần (gợi ý zoom nếu máy cho), tay bị cắt. Đọc ánh sáng trên mặt (Rembrandt, loop, butterfly, split, broad/short, phẳng, ngược sáng, có catchlight không, nắng gắt). Chỉ tự chụp khi mắt mở. Nhóm: chụp chùm, chọn khung mọi người mở mắt hoặc ghép mặt đẹp nhất (có độ tin cậy). Hậu kỳ: relight ảo, đèn viền, catchlight, giảm bóng dưới mắt, màu da theo skin line, mịn da giữ lỗ chân lông, mắt/răng, vignette, mờ nền kiểu 85mm f/1.8; 6 preset: Tự nhiên, Studio, Ấm điện ảnh, Hàn Quốc trong trẻo, Đen trắng cổ điển, LinkedIn |
| Video | MediaRecorder (ưu tiên mp4, sau đó webm), khung 9:16 / 16:9 / 1:1, điểm ổn định, cảnh báo lia nhanh, 8 kịch bản cảnh quay có đếm ngược + mũi tên + lời đọc rồi tự ghép thành một clip, hậu kỳ tông/làm đẹp/xoá phông, tự cắt đầu đuôi rung, chống rung nhẹ |
| Làm đẹp trực tiếp | WebGL trên khung ngắm và khi quay: Tắt / Tự nhiên / Vừa / Rõ, "Thon mặt nhẹ", tự giảm chất lượng khi tụt khung hình |
| Trang trí | Sticker AR bám mặt, sticker kéo/chụm/xoay/giữ để xoá, sticker chữ, 26 khung ảnh vẽ bằng code (tự theo tỉ lệ, lấy màu từ ảnh), nút "Gợi ý", in vào ảnh và video |
| Xoá phông | Mờ kiểu bokeh, mờ mạnh, nền đen trắng, nền màu, studio, thay nền (ảnh trong máy hoặc 10 phông vẽ sẵn), PNG trong suốt + "Thành sticker", cọ "Sửa viền" |
| Ghép ảnh | 2–9 ảnh, 23 bố cục tự chọn, cắt thông minh giữ mặt, ảnh đẹp nhất vào ô lớn nhất, đồng bộ màu cả bộ, đổi chỗ / kéo trong ô, "Đổi bố cục", viền Không/Mảnh/Dày, màu nền tự động |
| Thư viện | Lưu trong IndexedDB, chia sẻ/tải về, "Sửa ảnh cũ", "Sửa video", chọn nhiều để xoá hoặc ghép |
| Học nhanh | Một câu nhận xét sau mỗi ảnh (vì sao đẹp, đã sửa gì), 3 thẻ hướng dẫn đầu, Tiếng Việt (mặc định) / English |

## Mở trên điện thoại

Camera trên web chỉ chạy ở **HTTPS** hoặc **localhost**.

**Cách nhanh nhất: đưa lên hosting tĩnh miễn phí**

- **GitHub Pages:** tạo repo, đẩy toàn bộ thư mục lên, vào Settings → Pages → Deploy from branch `main` / root. Mở `https://<tên>.github.io/<repo>/` trên điện thoại.
- **Cloudflare Pages:** Create project → Upload assets → kéo thả cả thư mục, không cần lệnh build. Lưu ý: Cloudflare Pages giới hạn 25MB mỗi tệp. `selfie_multiclass_256x256.tflite` 16MB vẫn lọt.
- Netlify Drop hoặc Vercel cũng được, cứ phục vụ tĩnh là chạy.

**Thử trong mạng nhà**

- `python3 -m http.server 8080` trong thư mục này rồi mở `http://localhost:8080` trên máy tính. Trên điện thoại thì cần HTTPS.
- Với Android: cắm cáp, bật USB debugging, trong `chrome://inspect` chọn Port forwarding `8080 → localhost:8080`, rồi mở `http://localhost:8080` trên Chrome điện thoại.
- Hoặc dùng tunnel HTTPS, ví dụ `cloudflared tunnel --url http://localhost:8080`.

**Cài như app:** Chrome Android → menu → "Cài đặt ứng dụng". Safari iOS → Chia sẻ → "Thêm vào MH chính". Sau lần mở đầu có mạng, app chạy offline nhờ service worker: mã + 44MB mô hình được lưu dần khi dùng.

## Cấu trúc

```
index.html              vỏ app, các màn, sprite icon SVG
css/app.css             giao diện mobile-first (320px trở lên), safe-area, chạm ≥44px
manifest.webmanifest    cài lên màn hình chính
sw.js                   offline: vỏ app tải trước, mã/mô hình lưu khi dùng
icons/                  icon sinh bằng tools/make-icons.py
src/app.js              điểm vào: nối các màn, cài đặt, hướng dẫn đầu
src/i18n.js             tiếng Việt / tiếng Anh
src/store.js            cài đặt (localStorage) + thư viện ảnh/video/sticker (IndexedDB)
src/util.js             canvas, giới hạn bộ nhớ iOS, chia sẻ, đọc to…
src/analysis/           vision-worker.js (MediaPipe trong Web Worker), frame.js (sáng/nét/nhiễu/độ nổi/đường thẳng),
                        scene.js (đoán cảnh), composition.js (chấm điểm, gợi ý, tự cắt)
src/camera/             camera.js (getUserMedia, takePhoto, chùm, lấy nét, đèn), sensors.js (thăng bằng, rung, lia), night.js (chồng khung)
src/edit/               chỉnh ảnh tự động (WebGL2, có đường CPU dự phòng), làm đẹp, xoá phông, renderer trực tiếp
src/pose/match.js       so dáng người với dáng mẫu
src/portrait/           chân dung: kiểu khung + điểm cắt, hướng dẫn góc mặt/thân, ánh sáng trên mặt, biểu cảm, ghép mặt nhóm
src/data/poses.js       54 dáng mẫu
src/deco/               sticker, khung ảnh, phông nền, bảng màu, gợi ý trang trí
src/collage/            bố cục + engine ghép ảnh
src/video/              ghi hình, kịch bản, chống rung, xuất lại, ghép clip
src/ui/                 các màn: camera, sửa ảnh, video, ghép ảnh, thư viện; sheet, thẻ chọn, lớp sticker
docs/                   composition-rules.md (luật bố cục + nguồn), portrait-rules.md, pose-sources.md, credits.md
vendor/                 MediaPipe Tasks Vision 1.5.0 + 4 mô hình (Apache-2.0), xem vendor/README
tools/                  fetch-vendor.sh (tải lại vendor), make-icons.py
```

## Giới hạn theo trình duyệt (nói thật)

**Safari iOS**
- Không có `ImageCapture`, nên ảnh chụp lấy từ khung video (tối đa ~3264×2448 nếu camera cho, thường là 1920×1440), không phải ảnh 12–48MP của app Camera gốc. App bù bằng chụp chùm, chọn khung nét, chồng khung khi tối.
- **Không chỉnh được phơi sáng / ISO / tốc độ màn trập thủ công.** Chế độ đêm trên iOS chỉ chồng nhiều khung video và khử nhiễu, không phơi sáng lâu được. Lấy nét bằng chạm và đèn pin cũng thường không có.
- Canvas tối đa ~16,7 triệu điểm ảnh và bộ nhớ thấp, nên ảnh xuất bị giới hạn ~12,6MP. Ghép 9 ảnh hay xuất video dài có thể bị Safari tải lại trang khi máy yếu.
- Chỉ ghi được video mp4 (H.264). Âm thanh khi xuất lại cần một lần chạm để mở khoá, app tự làm khi bấm Xuất.
- Cảm biến thăng bằng cần bấm cho phép (thẻ hướng dẫn đầu hoặc trong Cài đặt).
- Safari có thể xoá dữ liệu web không dùng sau ~7 ngày nếu app chưa được "Thêm vào MH chính". App đã xin lưu bền, nhưng nên chia sẻ/tải ảnh quan trọng ra Ảnh.
- `canvas.filter` chỉ có từ Safari 18. Các bước làm mờ dùng WebGL hoặc tự tính nên không phụ thuộc vào nó.

**Chrome Android**
- Có `takePhoto` độ phân giải cao, lấy nét chạm, đèn pin, bù phơi sáng (tuỳ máy). Một số máy trả ảnh xoay sai chiều; app đọc EXIF nhưng không đảm bảo mọi hãng.
- Máy cũ không có WebGL2 hoặc WebAssembly SIMD thì tự chuyển sang chế độ cơ bản: không có điểm mặt/dáng/tách nền, chỉ chấm theo độ nổi, đường chân trời, ánh sáng.

**Chân dung**
- Chất preset chân dung chỉ áp lên ảnh sau khi chụp; khung ngắm vẫn hiện làm đẹp/tông thường (renderer trực tiếp chưa có relight).
- Hướng sáng ước lượng từ độ sáng các vùng trên mặt nên dễ sai khi da/trang điểm không đều hoặc ánh sáng màu. Relight là giả lập từ điểm mặt + mask, không phải dựng 3D thật.
- Ghép mặt nhóm chỉ làm khi căn khớp tốt; người cử động mạnh giữa các khung thì giữ nguyên khung gốc. Chưa có tẩy tóc tơ bay lạc (mask quá thô).
- Gợi ý zoom chỉ hiện khi camera báo có zoom ≥2× (Chrome Android phần lớn có; iOS tuỳ bản).

**Video**
- **Xuất lại video có hiệu ứng chạy theo thời gian thực:** clip 30 giây mất khoảng 30 giây hoặc hơn, vì trình duyệt phải phát lại và ghi lại từng khung. Không có encode nhanh hơn thời gian thực khi không dùng WebCodecs (chưa làm).
- Chống rung chỉ bù dịch chuyển (không bù xoay/méo cuộn chụp), có phóng nhẹ để che mép.
- Ghép clip kịch bản cũng là phát lại rồi ghi lại.
- Chưa có ghép video kiểu collage, chưa có khử nhấp nháy đèn.

**Chung**
- Shader và các ngưỡng tự động mới được kiểm bằng đọc code, chưa chạy trên máy thật. Lần đầu dùng có thể cần chỉnh ngưỡng.
- Tải lần đầu ~44MB mô hình. Mô hình tách nền (16MB) chỉ tải khi cần.

## Kiếm tiền (gợi ý)

- **Miễn phí:** toàn bộ phần chụp có hướng dẫn, tự chỉnh, 5 tông, thư viện, một ít khung/sticker. Không quảng cáo trong lúc chụp, vì quảng cáo phá cảm giác "máy ảnh xịn".
- **Pro mua một lần** (khoảng 49–99 nghìn đồng, hoặc 2,99 USD) mở:
  - toàn bộ dáng mẫu và kịch bản video,
  - khung/sticker theo mùa,
  - ghép 9 ảnh,
  - xoá phông thay nền bằng ảnh riêng,
  - xuất video không giới hạn độ dài,
  - xuất ảnh full độ phân giải.

  Mua một lần hợp với app chạy offline, không tốn máy chủ.
- **Gói theo mùa** (Tết, cưới, tốt nghiệp): bộ khung + sticker + kịch bản video, giá nhỏ.
- **Thanh toán:** trên web dùng cổng như Lemon Squeezy, Paddle hoặc VNPay/MoMo, trả về mã kích hoạt lưu trong localStorage. Trên Play Store (TWA) phải dùng Google Play Billing qua Digital Goods API.

## Đóng gói lên Play Store (TWA)

1. Đưa app lên HTTPS cố định (GitHub/Cloudflare Pages, tên miền riêng càng tốt).
2. `npm i -g @bubblewrap/cli`, rồi `bubblewrap init --manifest https://<miền>/manifest.webmanifest`, rồi `bubblewrap build`. Bước này cần JDK + Android SDK; Bubblewrap tự tải.
3. Đặt `/.well-known/assetlinks.json` trên miền, khớp SHA-256 khoá ký. Nếu thiếu, app hiện thanh địa chỉ.
4. Quyền camera/micro được Chrome hỏi như trên web. Không cần khai báo thêm, trừ phần Data safety: ghi rõ ảnh chỉ xử lý trên máy.
5. Muốn bán Pro trong TWA thì phải dùng Play Billing (Digital Goods API + Payment Request).

iOS không có cơ chế tương đương TWA. Muốn lên App Store thì phải bọc bằng WKWebView (Capacitor), nhưng camera trong WKWebView còn nhiều giới hạn hơn Safari.

## Tải lại vendor / icon

```
bash tools/fetch-vendor.sh     # MediaPipe 1.5.0 + 4 mô hình
python3 tools/make-icons.py    # icons/*.png
```

## Giấy phép bên thứ ba

MediaPipe Tasks Vision và các mô hình: Apache-2.0 (vendor/README). Sticker, khung, phông nền đều vẽ bằng code trong repo này (docs/credits.md). Dáng mẫu là toạ độ khớp tự soạn từ mô tả tư thế phổ biến, không chép ảnh (docs/pose-sources.md).

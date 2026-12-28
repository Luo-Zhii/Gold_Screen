# Nguồn và giấy phép

## Thư viện bên thứ ba

| Thành phần | Vị trí | Giấy phép | Ghi chú |
|---|---|---|---|
| MediaPipe Tasks Vision `@mediapipe/tasks-vision` 1.5.0 (JS + WASM) | `vendor/mediapipe/` | Apache-2.0 (xem `vendor/mediapipe/LICENSE`) | © Google LLC |
| Model `pose_landmarker_lite.task`, `face_landmarker.task`, `selfie_multiclass_256x256.tflite`, `efficientdet_lite0.tflite` | `vendor/models/` | Apache-2.0 | Tải từ `storage.googleapis.com/mediapipe-models` (model MediaPipe chính thức của Google) |

Giữ nguyên file `LICENSE` của MediaPipe khi phân phối lại; ghi "Uses MediaPipe © Google LLC, Apache License 2.0" trong màn hình Giới thiệu của app.

## Sticker, khung ảnh, phông nền

Toàn bộ sticker (`src/deco/stickers.js`), khung ảnh (`src/deco/frames.js`), phông nền (`src/deco/backgrounds.js`) và hoạ tiết dùng chung (`src/deco/shapes.js`) là **hình gốc của dự án, vẽ bằng code** (Canvas 2D path, gradient). Không có file ảnh, không lấy hay phỏng theo bộ hình nào của bên thứ ba.

- Nhóm sticker **emoji** chỉ gọi `fillText` với font emoji có sẵn của hệ điều hành (Apple Color Emoji, Noto Color Emoji, Segoe UI Emoji); app không đóng gói hay phân phối font/ảnh emoji nào. Hình emoji hiển thị thuộc nhà cung cấp hệ điều hành và khác nhau giữa các máy.
- Chữ trên sticker/khung dùng font hệ thống (system-ui, Georgia, Times New Roman, font cursive của máy); không nhúng font.

## Dữ liệu tự dựng

- Mẫu tạo dáng `src/data/poses.js`: toạ độ tự dựng bằng động học thuận, chỉ học ý tưởng từ các bài viết — xem `docs/pose-sources.md`.
- Luật bố cục `docs/composition-rules.md`: tổng hợp có trích nguồn; không chép mã của GAIC/CACNet/smartcrop.js.

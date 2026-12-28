# Gold_Screen — Khung Vàng

App chụp ảnh Android tự hướng dẫn bố cục (một phần ba, tỉ lệ vàng, xoắn ốc…), gợi ý dáng, làm đẹp và tự chỉnh ảnh — cho người không biết chụp vẫn ra ảnh đẹp.

- `index.html`, `src/`, `css/`: giao diện (web thuần, không build), chạy trong WebView của app.
- `android/`: vỏ app Android — camera gốc CameraX, tách nền ML Kit, lưu Thư viện, tự cập nhật.
- Build: `cd android && ./gradlew assembleDebug` (JDK 17, Android SDK).
- Phát hành: `KV_REPO=Luo-Zhii/Gold_Screen GITHUB_TOKEN=… scripts/release.sh web|app "ghi chú"` — app đã cài tự cập nhật từ Releases.

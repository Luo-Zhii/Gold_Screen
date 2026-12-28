#!/usr/bin/env bash
# Phát hành bản mới cho máy đã cài app (tự cập nhật đọc latest.json trên GitHub Releases).
#
#   scripts/release.sh web "Ghi chú"   — chỉ giao diện (JS/CSS): máy người dùng tự tải, mở lại app là có, không phải cài
#   scripts/release.sh app "Ghi chú"   — cả APK (đổi code Android/vendor): app hỏi "Cập nhật", người dùng bấm Cài
#
# Cần: KV_REPO=chủ/tên-repo (repo CÔNG KHAI để app tải không cần đăng nhập; có ít nhất 1 commit, vd README)
#      GITHUB_TOKEN = token có quyền Contents: read & write cho repo đó
#      android/keystore/ (khungvang.jks + web-sign.pem) — mất là bản sau không cài đè / không ký được giao diện
# Không có GITHUB_TOKEN: chỉ build ra dist/v<số>/ để tự tải lên trang Releases.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
KIND=${1:?"web | app"}
NOTES=${2:-"Cải thiện và sửa lỗi"}
REPO=${KV_REPO:?"đặt KV_REPO=chủ/tên-repo"}
[[ "$KIND" == web || "$KIND" == app ]] || { echo "loại phải là web hoặc app"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Còn thay đổi chưa commit — commit trước để số bản khớp code."; exit 1; }

CODE=$(git rev-list --count HEAD)
MIN_NATIVE=$(grep -oP 'NATIVE_API = \K[0-9]+' android/app/src/main/java/vn/khungvang/app/Updater.java)
LATEST_URL="https://github.com/$REPO/releases/latest/download/latest.json"
BASE="https://github.com/$REPO/releases/download/v$CODE"
OUT="$ROOT/dist/v$CODE"
rm -rf "$OUT"; mkdir -p "$OUT"

# gói giao diện (vendor/, icons/ không đổi thì lấy trong APK) + chữ ký ECDSA
zip -qr "$OUT/web-$CODE.zip" index.html manifest.webmanifest css src
WEB_SIG=$(openssl dgst -sha256 -sign android/keystore/web-sign.pem "$OUT/web-$CODE.zip" | base64 -w0)

if [ "$KIND" = app ]; then
  (cd android && ./gradlew -q assembleRelease -PkvCode="$CODE" -PkvUpdateUrl="$LATEST_URL")
  cp android/app/build/outputs/apk/release/app-release.apk "$OUT/khung-vang-$CODE.apk"
  APK_CODE=$CODE
  APK_URL="$BASE/khung-vang-$CODE.apk"
  APK_SHA=$(sha256sum "$OUT/khung-vang-$CODE.apk" | cut -d' ' -f1)
  APK_NAME="1.0.$CODE"
else
  # giữ nguyên thông tin APK của bản đang phát hành
  PREV=$(curl -fsSL "$LATEST_URL" 2>/dev/null || echo '{}')
  APK_CODE=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1]).get("versionCode",0))' "$PREV")
  APK_URL=$(python3 -c 'import json,sys; print((json.loads(sys.argv[1]).get("apk") or {}).get("url",""))' "$PREV")
  APK_SHA=$(python3 -c 'import json,sys; print((json.loads(sys.argv[1]).get("apk") or {}).get("sha256",""))' "$PREV")
  APK_NAME=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1]).get("versionName",""))' "$PREV")
fi

python3 - "$OUT/latest.json" <<EOF
import json, sys
m = {"versionCode": int("$APK_CODE"), "versionName": "$APK_NAME", "notes": """$NOTES""",
     "web": {"version": $CODE, "url": "$BASE/web-$CODE.zip", "sig": "$WEB_SIG", "minNative": $MIN_NATIVE}}
if "$APK_URL": m["apk"] = {"url": "$APK_URL", "sha256": "$APK_SHA"}
json.dump(m, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)
EOF
echo "Đã build: $OUT"; ls -la "$OUT"

if [ -z "${GITHUB_TOKEN:-}" ]; then
  echo "Không có GITHUB_TOKEN: tạo release tag v$CODE trên https://github.com/$REPO/releases/new rồi tải các tệp trên lên."
  exit 0
fi

API="https://api.github.com/repos/$REPO"
AUTH=(-H "Authorization: Bearer $GITHUB_TOKEN" -H "Accept: application/vnd.github+json")
BODY=$(python3 -c 'import json,sys; print(json.dumps({"tag_name":"v"+sys.argv[1],"name":"Khung Vàng "+sys.argv[1]+" ("+sys.argv[2]+")","body":sys.argv[3]}))' "$CODE" "$KIND" "$NOTES")
REL_ID=$(curl -fsS "${AUTH[@]}" -X POST "$API/releases" -d "$BODY" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
for f in "$OUT"/*; do
  n=$(basename "$f")
  case "$n" in *.apk) ct=application/vnd.android.package-archive ;; *.zip) ct=application/zip ;; *) ct=application/json ;; esac
  curl -fsS "${AUTH[@]}" -H "Content-Type: $ct" --data-binary @"$f" \
    "https://uploads.github.com/repos/$REPO/releases/$REL_ID/assets?name=$n" >/dev/null
  echo "  đã tải lên $n"
done
echo "Xong: https://github.com/$REPO/releases/tag/v$CODE"

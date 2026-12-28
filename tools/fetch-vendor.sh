#!/usr/bin/env bash
# Tải lại thư viện MediaPipe Tasks Vision + 4 mô hình vào vendor/ (Apache-2.0).
# Dùng: bash tools/fetch-vendor.sh            (bỏ qua tệp đã có)
#       FORCE=1 bash tools/fetch-vendor.sh    (tải lại hết)
set -euo pipefail
cd "$(dirname "$0")/.."
VER="${MP_VERSION:-1.5.0}"
NPM="https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}"
GCS="https://storage.googleapis.com/mediapipe-models"

get() { # url đích
  local url="$1" out="$2"
  if [[ -s "$out" && -z "${FORCE:-}" ]]; then echo "có rồi  $out"; return; fi
  mkdir -p "$(dirname "$out")"
  echo "tải     $out"
  curl -fL --retry 3 -o "$out.part" "$url"
  mv "$out.part" "$out"
}

# .cjs lưu đuôi .js: importScripts chỉ nhận MIME JavaScript (máy chủ tĩnh trả .cjs là octet-stream / application/node)
get "$NPM/vision_bundle.cjs"                vendor/mediapipe/vision_bundle.cjs.js
get "$NPM/vision_bundle.mjs"                vendor/mediapipe/vision_bundle.mjs
get "$NPM/vision.d.ts"                      vendor/mediapipe/vision.d.ts
get "$NPM/package.json"                     vendor/mediapipe/package.json
get "$NPM/LICENSE"                          vendor/mediapipe/LICENSE
get "$NPM/wasm/vision_wasm_internal.js"     vendor/mediapipe/wasm/vision_wasm_internal.js
get "$NPM/wasm/vision_wasm_internal.wasm"   vendor/mediapipe/wasm/vision_wasm_internal.wasm

get "$GCS/face_landmarker/face_landmarker/float16/latest/face_landmarker.task"                     vendor/models/face_landmarker.task
get "$GCS/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task"           vendor/models/pose_landmarker_lite.task
get "$GCS/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite" vendor/models/selfie_multiclass_256x256.tflite
get "$GCS/object_detector/efficientdet_lite0/int8/latest/efficientdet_lite0.tflite"                vendor/models/efficientdet_lite0.tflite

du -sh vendor

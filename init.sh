#!/usr/bin/env bash
# 1 lệnh, không hỏi thêm: cài deps nếu thiếu, typecheck + jest + smoke export iOS.
set -euo pipefail
cd "$(dirname "$0")"
export CI=1 EXPO_NO_TELEMETRY=1

[ -d node_modules ] || npm install
echo "== typecheck =="; npx tsc --noEmit
echo "== jest ==";      npx jest
echo "== smoke: expo export ios (bundle app khởi động được) =="
OUT="$(mktemp -d)"; trap 'rm -rf "$OUT"' EXIT
npx expo export --platform ios --output-dir "$OUT"
ls "$OUT"/_expo/static/js/ios/*.hbc >/dev/null
echo "== init.sh OK =="

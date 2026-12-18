#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="${1:-dist/screenshot.png}"
mkdir -p "$(dirname "$OUT")"

ARGS=(. --no-sandbox "--screenshot=${OUT}")

if command -v xvfb-run >/dev/null 2>&1; then
  xvfb-run -a -s "-screen 0 1280x900x24" ./node_modules/.bin/electron "${ARGS[@]}"
else
  ./node_modules/.bin/electron "${ARGS[@]}"
fi

echo "Captura gravada em ${OUT}"
file "$OUT"

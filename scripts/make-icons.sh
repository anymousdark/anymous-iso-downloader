#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

command -v rsvg-convert >/dev/null 2>&1 || {
  echo "ERRO: rsvg-convert não está instalado (pacote librsvg2-bin)." >&2
  exit 1
}

mkdir -p assets renderer
rsvg-convert -w 512 -h 512 assets/icon.svg -o assets/icon.png
rsvg-convert -w 256 -h 256 assets/icon.svg -o assets/icon-256.png
python3 scripts/png-to-ico.py assets/icon-256.png assets/icon.ico
cp -f assets/icon.png renderer/icon.png
cp -f assets/icon.svg renderer/icon.svg

ls -lh assets/icon.png assets/icon.ico renderer/icon.png

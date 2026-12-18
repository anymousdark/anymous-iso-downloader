#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../dist"

shopt -s nullglob
files=(*.deb *.exe *.zip)
if (( ${#files[@]} == 0 )); then
  echo "Sem artefactos em dist/." >&2
  exit 1
fi

sha256sum "${files[@]}" | tee SHA256SUMS.txt

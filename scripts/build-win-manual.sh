#!/usr/bin/env bash
# Build Windows x64 sem @electron/packager (offline, com o ZIP oficial do Electron).
# Uso: ELECTRON_WIN_ZIP=/caminho/electron-v45.7.0-win32-x64.zip bash scripts/build-win-manual.sh
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="$(node -p "require('./package.json').version")"
EXE_NAME="AnymousISO"
ELECTRON_ZIP="${ELECTRON_WIN_ZIP:-$HOME/electron-dl/win/electron-v45.7.0-win32-x64.zip}"

[[ -f "${ELECTRON_ZIP}" ]] || {
  echo "ERRO: ZIP do Electron Windows não encontrado em ${ELECTRON_ZIP}" >&2
  echo "Define ELECTRON_WIN_ZIP=/caminho/do/zip." >&2
  exit 1
}

bash scripts/make-icons.sh

rm -rf dist/win
mkdir -p dist/win/app
unzip -q "${ELECTRON_ZIP}" -d dist/win/app
rm -f dist/win/app/resources/default_app.asar
mv -f dist/win/app/electron.exe "dist/win/app/${EXE_NAME}.exe"

mkdir -p dist/win/app/resources/app
cp -a main.js preload.js package.json src renderer dist/win/app/resources/app/
cp -f assets/icon.ico dist/win/app/icon.ico
cp -f packaging/LEIA-ME-WINDOWS.txt dist/win/app/LEIA-ME.txt

ZIP="dist/Anymous-ISO-Downloader-${VERSION}-win64.zip"
rm -f "${ZIP}"
(
  cd dist/win/app
  zip -q -r -9 "../../$(basename "${ZIP}")" .
)
echo "Portátil Windows: ${ZIP}"
ls -lh "${ZIP}"
sha256sum "${ZIP}"

MAKENSIS="${MAKENSIS:-}"
if [[ -z "${MAKENSIS}" ]]; then
  for candidate in \
    "$HOME/.local/nsis/usr/bin/makensis" \
    "/usr/bin/makensis" \
    "/usr/local/bin/makensis"; do
    if [[ -x "${candidate}" ]]; then
      MAKENSIS="${candidate}"
      break
    fi
  done
fi

[[ -n "${MAKENSIS}" ]] || {
  echo "ERRO: makensis não encontrado." >&2
  exit 1
}

NSIS_ROOT="$(dirname "$(dirname "${MAKENSIS}")")"
if [[ -d "${NSIS_ROOT}/share/nsis" ]]; then
  export NSISDIR="${NSIS_ROOT}/share/nsis"
fi

SETUP="dist/Anymous-ISO-Downloader-${VERSION}-Setup.exe"
rm -f "${SETUP}"
"${MAKENSIS}" -V2 \
  -DVERSION="${VERSION}" \
  -DSRCDIR="${PWD}/dist/win/app" \
  -DOUTFILE="${PWD}/${SETUP}" \
  -DICONFILE="${PWD}/assets/icon.ico" \
  packaging/installer.nsi

echo "Instalador Windows: ${SETUP}"
ls -lh "${SETUP}"
sha256sum "${SETUP}"

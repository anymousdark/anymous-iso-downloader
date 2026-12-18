#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="$(node -p "require('./package.json').version")"
APP_NAME="Anymous ISO Downloader"
EXE_NAME="AnymousISO"
PACKAGER="@electron/packager@20.3.1"
ELECTRON_VERSION="45.7.0"
IGNORE='^/(dist|deb|test|tools|scripts|assets|packaging|node_modules|\.git)(/|$)|^/README\.md$'

bash scripts/make-icons.sh

rm -rf dist/win
mkdir -p dist/win

echo "A empacotar a aplicação Windows x64 com Electron ${ELECTRON_VERSION}…"
if ! npx --yes "${PACKAGER}" . "${APP_NAME}" \
  --platform=win32 \
  --arch=x64 \
  --out=dist/win \
  --overwrite \
  --app-version="${VERSION}" \
  --executable-name="${EXE_NAME}" \
  --electron-version="${ELECTRON_VERSION}" \
  --icon=assets/icon.ico \
  --asar \
  --ignore="${IGNORE}"; then
  echo "Aviso: falhou a aplicação do ícone; a repetir sem ícone personalizado…" >&2
  rm -rf dist/win
  mkdir -p dist/win
  npx --yes "${PACKAGER}" . "${APP_NAME}" \
    --platform=win32 \
    --arch=x64 \
    --out=dist/win \
    --overwrite \
    --app-version="${VERSION}" \
    --executable-name="${EXE_NAME}" \
    --electron-version="${ELECTRON_VERSION}" \
    --asar \
    --ignore="${IGNORE}"
fi

APP_DIR="$(find dist/win -mindepth 1 -maxdepth 1 -type d | head -n 1)"
[[ -n "${APP_DIR}" ]] || {
  echo "ERRO: o pacote Windows não foi criado como esperado." >&2
  exit 1
}

# Caminho sem espaços para o NSIS e para o ZIP portátil.
rm -rf dist/win/app
mv "${APP_DIR}" dist/win/app
APP_DIR="dist/win/app"

if [[ ! -f "${APP_DIR}/${EXE_NAME}.exe" && -f "${APP_DIR}/electron.exe" ]]; then
  mv -f "${APP_DIR}/electron.exe" "${APP_DIR}/${EXE_NAME}.exe"
fi

[[ -f "${APP_DIR}/${EXE_NAME}.exe" ]] || {
  echo "ERRO: ${EXE_NAME}.exe não foi criado." >&2
  ls -la "${APP_DIR}" >&2
  exit 1
}

cp -f packaging/LEIA-ME-WINDOWS.txt "${APP_DIR}/LEIA-ME.txt"

ZIP="dist/Anymous-ISO-Downloader-${VERSION}-win64.zip"
rm -f "${ZIP}"
(
  cd "${APP_DIR}"
  zip -q -r -9 "../../Anymous-ISO-Downloader-${VERSION}-win64.zip" .
)

echo
echo "Portátil Windows criado: ${ZIP}"
ls -lh "${ZIP}"
sha256sum "${ZIP}"
file "${APP_DIR}/${EXE_NAME}.exe"

# Instalador NSIS num único .exe (não precisa de Wine; makensis é nativo).
MAKENSIS="${MAKENSIS:-}"
if [[ -z "${MAKENSIS}" ]]; then
  for candidate in \
    "/home/aycher/.local/nsis/usr/bin/makensis" \
    "/usr/bin/makensis" \
    "/usr/local/bin/makensis"; do
    if [[ -x "${candidate}" ]]; then
      MAKENSIS="${candidate}"
      break
    fi
  done
fi

if [[ -n "${MAKENSIS}" ]]; then
  NSIS_ROOT="$(dirname "$(dirname "${MAKENSIS}")")"
  if [[ -d "${NSIS_ROOT}/share/nsis" ]]; then
    export NSISDIR="${NSIS_ROOT}/share/nsis"
  fi

  SETUP="dist/Anymous-ISO-Downloader-${VERSION}-Setup.exe"
  rm -f "${SETUP}"

  echo
  echo "A criar o instalador Windows com ${MAKENSIS}…"
  "${MAKENSIS}" -V2 \
    -DVERSION="${VERSION}" \
    -DSRCDIR="${PWD}/${APP_DIR}" \
    -DOUTFILE="${PWD}/${SETUP}" \
    -DICONFILE="${PWD}/assets/icon.ico" \
    packaging/installer.nsi

  echo
  echo "Instalador Windows criado: ${SETUP}"
  ls -lh "${SETUP}"
  sha256sum "${SETUP}"
else
  echo "Aviso: makensis não encontrado; o instalador .exe não foi criado." >&2
  echo "O ZIP portátil continua disponível." >&2
fi

echo
echo "Conteúdo de ${APP_DIR}:"
ls -lh "${APP_DIR}" | sed -n '1,18p'

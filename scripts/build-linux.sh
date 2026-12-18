#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="$(node -p "require('./package.json').version")"
APP_NAME="Anymous ISO Downloader"
EXE_NAME="anymous-iso-downloader"
PACKAGER="@electron/packager@20.3.1"
ELECTRON_VERSION="45.7.0"
IGNORE='^/(dist|deb|test|tools|scripts|assets|packaging|node_modules|\.git)(/|$)|^/README\.md$'

bash scripts/make-icons.sh

rm -rf dist/linux deb
mkdir -p dist/linux

echo "A empacotar a aplicação Linux com Electron ${ELECTRON_VERSION}…"
npx --yes "${PACKAGER}" . "${APP_NAME}" \
  --platform=linux \
  --arch=x64 \
  --out=dist/linux \
  --overwrite \
  --app-version="${VERSION}" \
  --executable-name="${EXE_NAME}" \
  --electron-version="${ELECTRON_VERSION}" \
  --icon=assets/icon.png \
  --asar \
  --ignore="${IGNORE}"

APP_DIR="$(find dist/linux -mindepth 1 -maxdepth 1 -type d | head -n 1)"
[[ -n "${APP_DIR}" ]] || {
  echo "ERRO: o pacote Linux não foi criado como esperado." >&2
  exit 1
}

# O packager pode ignorar --executable-name no Linux e usar o nome da app.
# Normalizamos o binário para um nome sem espaços (usado pelo .desktop).
if [[ ! -x "${APP_DIR}/${EXE_NAME}" ]]; then
  BIN=""
  for candidate in "${APP_NAME}" electron; do
    if [[ -x "${APP_DIR}/${candidate}" ]]; then
      BIN="${APP_DIR}/${candidate}"
      break
    fi
  done
  if [[ -z "${BIN}" ]]; then
    BIN="$(find "${APP_DIR}" -maxdepth 1 -type f -size +10M -perm -u+x | head -n 1)"
  fi
  [[ -n "${BIN}" ]] || {
    echo "ERRO: não encontrei o executável do Electron em ${APP_DIR}." >&2
    ls -la "${APP_DIR}" >&2
    exit 1
  }
  mv -f "${BIN}" "${APP_DIR}/${EXE_NAME}"
fi

[[ -x "${APP_DIR}/${EXE_NAME}" ]] || {
  echo "ERRO: executável ${EXE_NAME} inválido." >&2
  exit 1
}

echo "A criar a árvore do .deb…"
mkdir -p \
  deb/DEBIAN \
  deb/opt/anymous-iso-downloader \
  deb/usr/bin \
  deb/usr/share/applications \
  deb/usr/share/icons/hicolor/512x512/apps

cp -a "${APP_DIR}/." deb/opt/anymous-iso-downloader/
chmod 0755 "deb/opt/anymous-iso-downloader/${EXE_NAME}"
if [[ -f deb/opt/anymous-iso-downloader/chrome-sandbox ]]; then
  chmod 4755 deb/opt/anymous-iso-downloader/chrome-sandbox
fi

ln -sf "/opt/anymous-iso-downloader/${EXE_NAME}" "deb/usr/bin/${EXE_NAME}"
cp -f packaging/anymous-iso-downloader.desktop packaging/anymous-iso-downloader-mini.desktop deb/usr/share/applications/
cp -f assets/icon.png deb/usr/share/icons/hicolor/512x512/apps/anymous-iso-downloader.png

INSTALLED_SIZE="$(du -sk deb/opt/anymous-iso-downloader | awk '{print $1}')"

cat > deb/DEBIAN/control <<EOF
Package: anymous-iso-downloader
Version: ${VERSION}
Section: utils
Priority: optional
Architecture: amd64
Installed-Size: ${INSTALLED_SIZE}
Maintainer: Anymous <anymous@localhost>
Homepage: https://github.com/anymousdark/anymous-os
Depends: libgtk-3-0t64 | libgtk-3-0, libnss3, libasound2t64 | libasound2, libxss1, libxtst6, libatk-bridge2.0-0t64 | libatk-bridge2.0-0, libatspi2.0-0t64 | libatspi2.0-0, libatk1.0-0t64 | libatk1.0-0, libdrm2, libgbm1, libxkbcommon0, libsecret-1-0, libcups2t64 | libcups2, libpango-1.0-0, libcairo2, libgdk-pixbuf-2.0-0, libnotify4, libuuid1, libx11-xcb1, libxcb1, libxcb-dri3-0, libxcomposite1, libxdamage1, libxfixes3, libxrandr2, libexpat1, libdbus-1-3, libglib2.0-0t64 | libglib2.0-0, xdg-utils
Recommends: file-roller
Description: Descarregador gráfico da ISO Anymous 18.1-r4
 Interface gráfica para transferir as duas partes oficiais do GitHub,
 juntar a ISO, verificar o SHA-256 e guardar o ficheiro final na pasta
 escolhida (incluindo uma pen Ventoy). A transferência é retomável e
 nunca usa dd nem altera partições.
EOF

cat > deb/DEBIAN/postinst <<'EOF'
#!/bin/sh
set -e
if [ -f /opt/anymous-iso-downloader/chrome-sandbox ]; then
    chown root:root /opt/anymous-iso-downloader/chrome-sandbox 2>/dev/null || true
    chmod 4755 /opt/anymous-iso-downloader/chrome-sandbox 2>/dev/null || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database -q /usr/share/applications 2>/dev/null || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor 2>/dev/null || true
fi
exit 0
EOF

cat > deb/DEBIAN/postrm <<'EOF'
#!/bin/sh
set -e
if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database -q /usr/share/applications 2>/dev/null || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor 2>/dev/null || true
fi
exit 0
EOF

chmod 0755 deb/DEBIAN/postinst deb/DEBIAN/postrm

DEB="dist/anymous-iso-downloader_${VERSION}_amd64.deb"
dpkg-deb --build --root-owner-group deb "${DEB}"

echo
echo "Pacote criado: ${DEB}"
ls -lh "${DEB}"
sha256sum "${DEB}"
echo
dpkg-deb -I "${DEB}" | sed -n '1,30p'

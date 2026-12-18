#!/usr/bin/env bash
# Build manual do .deb sem depender do @electron/packager (que requer Node >= 24).
# Usa o electron dist já extraído em node_modules/electron/dist.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="$(node -p "require('./package.json').version")"
APP_NAME="Anymous ISO Downloader"
EXE_NAME="anymous-iso-downloader"
ELECTRON_DIST="node_modules/electron/dist"

rm -rf dist/linux deb
mkdir -p dist/linux deb/opt/anymous-iso-downloader deb/usr/bin deb/usr/share/applications deb/usr/share/icons/hicolor/512x512/apps

echo "A copiar electron dist e ficheiros da app…"

# Copia o electron dist para a pasta da app
cp -a "$ELECTRON_DIST/." deb/opt/anymous-iso-downloader/

# Remove ficheiros desnecessários do electron (reduz tamanho)
rm -f deb/opt/anymous-iso-downloader/*.dll deb/opt/anymous-iso-downloader/*.exe 2>/dev/null || true

# Cria o ficheiro principal da app (app.asar simples ou diretório app)
mkdir -p deb/opt/anymous-iso-downloader/resources/app
cp -a main.js preload.js package.json src renderer assets deb/opt/anymous-iso-downloader/resources/app/
# node_modules só o necessário (electron já está fora de app)
mkdir -p deb/opt/anymous-iso-downloader/resources/app/node_modules
# Copia só o que o downloader precisa do node_modules (nada de especial, é tudo built-in)

# Cria o wrapper executável que lança o electron com a app
cat > deb/opt/anymous-iso-downloader/${EXE_NAME} <<EOF
#!/usr/bin/env sh
exec /opt/anymous-iso-downloader/electron /opt/anymous-iso-downloader/resources/app "\$@"
EOF
chmod 0755 "deb/opt/anymous-iso-downloader/${EXE_NAME}"

if [[ -f deb/opt/anymous-iso-downloader/chrome-sandbox ]]; then
  chmod 4755 deb/opt/anymous-iso-downloader/chrome-sandbox
fi

ln -sf "/opt/anymous-iso-downloader/${EXE_NAME}" "deb/usr/bin/${EXE_NAME}"
cp -f packaging/anymous-iso-downloader.desktop packaging/anymous-iso-downloader-mini.desktop deb/usr/share/applications/
cp -f assets/icon.png deb/usr/share/icons/hicolor/512x512/apps/anymous-iso-downloader.png

INSTALLED_SIZE="$(du -sk deb/opt/anymous-iso-downloader | awk '{print $1}')"

mkdir -p deb/DEBIAN
cat > deb/DEBIAN/control <<EOF
Package: anymous-iso-downloader
Version: ${VERSION}
Section: utils
Priority: optional
Architecture: amd64
Installed-Size: ${INSTALLED_SIZE}
Maintainer: Anymous <anymous@localhost>
Homepage: https://github.com/anymousdark/anymous-os
Depends: libgtk-3-0 | libgtk-3-0t64, libnss3, libasound2 | libasound2t64, libxss1, libxtst6, libatk-bridge2.0-0 | libatk-bridge2.0-0t64, libatspi2.0-0 | libatspi2.0-0t64, libatk1.0-0 | libatk1.0-0t64, libdrm2, libgbm1, libxkbcommon0, libsecret-1-0, libcups2 | libcups2t64, libpango-1.0-0, libcairo2, libgdk-pixbuf-2.0-0, libnotify4, libuuid1, libx11-xcb1, libxcb1, libxcb-dri3-0, libxcomposite1, libxdamage1, libxfixes3, libxrandr2, libexpat1, libdbus-1-3, libglib2.0-0 | libglib2.0-0t64, xdg-utils
Recommends: file-roller
Description: Descarregador gráfico da ISO Anymous 18.1-r4
 Interface gráfica para transferir as duas partes oficiais do GitHub,
 juntar a ISO, verificar o SHA-256 e guardar o ficheiro final na pasta
 escolhida (incluindo uma pen Ventoy). A transferência é retomável e
 nunca usa dd nem altera partições.
EOF

mkdir -p deb/DEBIAN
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
dpkg-deb -I "${DEB}" | sed -n '1,25p'

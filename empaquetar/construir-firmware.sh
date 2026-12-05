#!/bin/bash
# luci-theme-consola — firmware OpenWrt personalizado con el Image Builder oficial.
#
#   bash construir-firmware.sh <versión> <target/subtarget> <perfil> <salida> <tema.apk>
#   bash construir-firmware.sh 25.12.6 ramips/mt7621 linksys_ea7300-v1 ./salida luci-theme-consola-1.0.21-r1.apk
#
# Para otro router: busca su target y perfil en https://firmware-selector.openwrt.org
# (o en profiles.json de su carpeta en downloads.openwrt.org).
#
# El firmware sale sin configuración (como recién instalado): sin contraseña de root, WiFi
# apagado, LAN 192.168.1.1. En el primer arranque el tema queda activo y LuCI en español.
# Necesita Linux x86_64 (Debian/Ubuntu o WSL) con: build-essential libncurses-dev zlib1g-dev
# gawk git gettext libssl-dev xsltproc rsync wget unzip python3 python3-setuptools zstd file.
set -euo pipefail
# En WSL el PATH trae carpetas de Windows con espacios y el Image Builder falla («find -execdir»)
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

VER="$1"; TS="$2"; PROF="$3"; OUT="$(realpath -m "$4")"; THEME="$(realpath "$5")"
HERE="$(cd "$(dirname "$0")" && pwd)"
T="${TS%/*}"; S="${TS#*/}"
BASE="https://downloads.openwrt.org/releases/$VER/targets/$T/$S"
IB="openwrt-imagebuilder-$VER-$T-$S.Linux-x86_64"
WORK="${WORK:-$HOME/openwrt-build}"

mkdir -p "$WORK" "$OUT"
cd "$WORK"

# 1. Image Builder oficial, comprobado con la suma SHA-256 publicada
[ -f "$IB.tar.zst" ] || wget -q --show-progress "$BASE/$IB.tar.zst"
wget -q -O "sha256sums-$T-$S" "$BASE/sha256sums"
grep " \*$IB.tar.zst\$" "sha256sums-$T-$S" | sha256sum -c -
[ -d "$IB" ] || tar --zstd -xf "$IB.tar.zst"
cd "$IB"

# 2. el tema como paquete local
mkdir -p packages
rm -f packages/luci-theme-consola-*.apk
cp "$THEME" packages/

# 3. imagen
PKGS="$(grep -v '^\s*#' "$HERE/paquetes-firmware.txt" | xargs)"
make -s image PROFILE="$PROF" PACKAGES="$PKGS" EXTRA_IMAGE_NAME=consola BIN_DIR="$OUT"

# 4. lista de paquetes y sumas
cd "$OUT"
ls -1 *.bin *.img.gz 2>/dev/null | xargs -r sha256sum > sha256sums.txt || true
echo "Firmware en $OUT"

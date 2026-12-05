#!/bin/bash
# luci-theme-consola — descarga (una sola vez) el Image Builder oficial de OpenWrt y
# escribe en la salida la ruta de su programa «apk», que empaquetar.sh necesita.
#
#   APK="$(bash herramienta-apk.sh [versión] [target/subtarget])"
#   por defecto: 25.12.6 ramips/mt7621
#
# El paquete del tema es «noarch»: sirve el Image Builder de cualquier target.
# construir-firmware.sh usa la misma carpeta ($WORK), así que no se descarga dos veces.
set -euo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

VER="${1:-25.12.6}"; TS="${2:-ramips/mt7621}"
T="${TS%/*}"; S="${TS#*/}"
BASE="https://downloads.openwrt.org/releases/$VER/targets/$T/$S"
IB="openwrt-imagebuilder-$VER-$T-$S.Linux-x86_64"
WORK="${WORK:-$HOME/openwrt-build}"

mkdir -p "$WORK"
cd "$WORK"
if [ ! -x "$IB/staging_dir/host/bin/apk" ]; then
	[ -f "$IB.tar.zst" ] || wget -q "$BASE/$IB.tar.zst" >&2
	wget -q -O "sha256sums-$T-$S" "$BASE/sha256sums" >&2
	grep " \*$IB.tar.zst\$" "sha256sums-$T-$S" | sha256sum -c - >&2
	tar --zstd -xf "$IB.tar.zst" >&2
fi
echo "$WORK/$IB/staging_dir/host/bin/apk"

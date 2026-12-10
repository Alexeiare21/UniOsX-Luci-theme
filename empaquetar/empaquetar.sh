#!/bin/sh
# luci-theme-consola — genera los paquetes instalables del tema.
#
#   sh empaquetar.sh <ruta-a-apk> <carpeta-de-salida>
#
# <ruta-a-apk>: el programa apk del Image Builder o del SDK de OpenWrt 25.12
#               (staging_dir/host/bin/apk). Se usa solo para «apk mkpkg».
#
# Salida:
#   luci-theme-consola-<versión>-r1.apk   paquete de OpenWrt 25.12+ (apk add --allow-untrusted)
#   luci-theme-consola-<versión>.tar.gz   copia de archivos + instalar.sh (cualquier OpenWrt con LuCI ucode)
set -e

APK="$1"
OUT="$2"
[ -x "$APK" ] && [ -n "$OUT" ] || { echo "uso: sh empaquetar.sh <apk> <salida>"; exit 1; }
# ruta absoluta: más abajo se cambia de carpeta para crear el .tar.gz
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)"

HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$(cd "$HERE/.." && pwd)"
VER="$(cat "$SRC/usr/share/ucode/luci/template/themes/consola/version")"
PKG=luci-theme-consola
WORK="$(mktemp -d)"
ROOT="$WORK/root"
mkdir -p "$ROOT" "$OUT"

# 1. archivos del tema (lo mismo que deploy.sh copia al router)
( cd "$SRC" && tar -cf - usr www etc/init.d ) | ( cd "$ROOT" && tar -xf - )
cp -R "$HERE/files/." "$ROOT/"
mkdir -p "$ROOT/etc/config" "$ROOT/usr/share/licenses/$PKG"
: > "$ROOT/etc/config/consola"
cp "$SRC/LICENSE" "$SRC/NOTICE" "$ROOT/usr/share/licenses/$PKG/"
# permisos fijos: desde una unidad de Windows (WSL) todo llega como 0777
find "$ROOT" -type d -exec chmod 0755 {} +
find "$ROOT" -type f -exec chmod 0644 {} +
chmod 0755 "$ROOT/usr/share/consola/entrada.sh" "$ROOT"/etc/init.d/consola-* "$ROOT/etc/uci-defaults/90_luci-theme-consola"

# 2. listas que usan los scripts estándar de OpenWrt (default_postinst / default_prerm)
mkdir -p "$ROOT/lib/apk/packages"
( cd "$ROOT" && find . -type f ! -path './lib/apk/*' | sed 's#^\.##' | sort ) > "$ROOT/lib/apk/packages/$PKG.list"
echo /etc/config/consola > "$ROOT/lib/apk/packages/$PKG.conffiles"

# 3. scripts del paquete (mismo esquema que los paquetes LuCI oficiales)
cat > "$WORK/post-install" <<'EOF'
#!/bin/sh
[ "${IPKG_NO_SCRIPT}" = "1" ] && exit 0
[ -s ${IPKG_INSTROOT}/lib/functions.sh ] || exit 0
. ${IPKG_INSTROOT}/lib/functions.sh
export root="${IPKG_INSTROOT}"
export pkgname="luci-theme-consola"
default_postinst
[ -n "${IPKG_INSTROOT}" ] || {
	rm -f /tmp/luci-indexcache.*
	rm -rf /tmp/luci-modulecache/
	/etc/init.d/rpcd reload 2>/dev/null
	exit 0
}
EOF
cat > "$WORK/pre-deinstall" <<'EOF'
#!/bin/sh
[ -s ${IPKG_INSTROOT}/lib/functions.sh ] || exit 0
. ${IPKG_INSTROOT}/lib/functions.sh
export root="${IPKG_INSTROOT}"
export pkgname="luci-theme-consola"
default_prerm
[ -n "${IPKG_INSTROOT}" ] || [ "$PKG_UPGRADE" = 1 ] || {
	if [ "$(uci -q get luci.main.mediaurlbase)" = /luci-static/consola ]; then
		uci set luci.main.mediaurlbase=/luci-static/bootstrap
	fi
	uci -q delete luci.themes.Consola
	uci commit luci
	# límites de velocidad generados por el tema
	[ -f /etc/nftables.d/30-consola-velocidad.nft ] && rm -f /etc/nftables.d/30-consola-velocidad.nft && fw4 -q reload
}
exit 0
EOF

# 4. paquete apk (OpenWrt 25.12+)
"$APK" mkpkg \
	--info "name:$PKG" \
	--info "version:$VER-r1" \
	--info "description:Tema Consola para LuCI: panel, topología, clientes, zonas de seguridad y ayudas en español" \
	--info "arch:noarch" \
	--info "license:Apache-2.0" \
	--info "origin:$PKG" \
	--info "depends:luci-base rpcd rpcd-mod-ucode rpcd-mod-file ucode-mod-fs nftables-json" \
	--script "post-install:$WORK/post-install" \
	--script "pre-deinstall:$WORK/pre-deinstall" \
	--files "$ROOT" \
	--output "$OUT/$PKG-$VER-r1.apk"

# 5. alternativa universal: tar.gz + instalar.sh
TGZ="$WORK/$PKG-$VER"
mkdir -p "$TGZ"
cp -R "$ROOT" "$TGZ/root"
rm -rf "$TGZ/root/lib/apk"
cp "$HERE/instalar.sh" "$TGZ/instalar.sh"
cp "$SRC/LICENSE" "$SRC/NOTICE" "$TGZ/"
chmod 0644 "$TGZ/LICENSE" "$TGZ/NOTICE"
chmod 0755 "$TGZ/instalar.sh"
( cd "$WORK" && tar --owner=0 --group=0 -czf "$OUT/$PKG-$VER.tar.gz" "$PKG-$VER" )

rm -rf "$WORK"
echo "listo: $OUT/$PKG-$VER-r1.apk y $OUT/$PKG-$VER.tar.gz"

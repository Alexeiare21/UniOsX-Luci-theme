#!/bin/sh
# luci-theme-consola — instalación sin gestor de paquetes (OpenWrt con LuCI basado en ucode).
#
# En el router:
#   tar -xzf luci-theme-consola-<versión>.tar.gz -C /tmp
#   sh /tmp/luci-theme-consola-<versión>/instalar.sh
#
# Desinstalar:
#   sh instalar.sh --desinstalar
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"

[ -f /etc/openwrt_release ] || { echo "Esto no parece un router OpenWrt."; exit 1; }
[ -d /usr/share/ucode/luci/template ] || { echo "Hace falta LuCI con plantillas ucode (OpenWrt 23.05 o posterior)."; exit 1; }

if [ "$1" = "--desinstalar" ]; then
	/etc/init.d/consola-entrada stop 2>/dev/null || true
	/etc/init.d/consola-entrada disable 2>/dev/null || true
	/etc/init.d/consola-stats stop 2>/dev/null || true
	/etc/init.d/consola-stats disable 2>/dev/null || true
	( cd "$HERE/root" && find . -type f ! -path ./etc/config/consola ) | while read -r f; do rm -f "/${f#./}"; done
	rm -rf /usr/share/ucode/luci/template/themes/consola /www/luci-static/consola \
		/www/luci-static/resources/consola /www/luci-static/resources/view/consola /usr/share/consola
	[ "$(uci -q get luci.main.mediaurlbase)" = /luci-static/consola ] && uci set luci.main.mediaurlbase=/luci-static/bootstrap
	uci -q delete luci.themes.Consola || true
	uci commit luci
	if [ -f /etc/nftables.d/30-consola-velocidad.nft ]; then rm -f /etc/nftables.d/30-consola-velocidad.nft; fw4 -q reload || true; fi
	rm -f /tmp/luci-indexcache*; rm -rf /tmp/luci-modulecache
	/etc/init.d/rpcd reload
	echo "Tema Consola desinstalado (se conserva /etc/config/consola)."
	exit 0
fi

# Paquetes que usa el tema (si falta alguno, se avisa: no se descarga nada sin permiso)
for f in /usr/lib/rpcd/ucode.so /usr/lib/rpcd/file.so /usr/lib/ucode/fs.so; do
	[ -e "$f" ] || echo "Aviso: falta $f (paquetes rpcd-mod-ucode, rpcd-mod-file o ucode-mod-fs)."
done
nft -j list tables >/dev/null 2>&1 || echo "Aviso: nft sin JSON (paquete nftables-json): no habrá contadores en Reglas de tráfico."

KEEP=""
[ -f /etc/config/consola ] && KEEP=1
( cd "$HERE/root" && tar -cf - . ) | ( cd / && tar -xf - )
[ -n "$KEEP" ] || : > /etc/config/consola
chmod 0755 /etc/init.d/consola-* /usr/share/consola/entrada.sh

( cd /etc/uci-defaults && . ./90_luci-theme-consola ) && rm -f /etc/uci-defaults/90_luci-theme-consola
/etc/init.d/consola-entrada enable
/etc/init.d/consola-stats enable
/etc/init.d/consola-stats restart
/etc/init.d/rpcd reload
echo "Tema Consola $(cat /usr/share/ucode/luci/template/themes/consola/version) instalado. Vuelve a entrar en LuCI."

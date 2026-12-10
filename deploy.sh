#!/bin/sh
# Genera el CSS y copia el tema al router (no toca la configuración del usuario).
# Uso: sh deploy.sh [ip-del-router]   (o ROUTER=ip sh deploy.sh; por defecto 192.168.1.1)
# También instala el colector de clientes (consola-stats) y crea /etc/config/consola si falta.
cd "$(dirname "$0")" && node build.js && \
tar --owner=0 --group=0 -cf - usr www etc/init.d | ssh "root@${1:-${ROUTER:-192.168.1.1}}" '
	tar -xf - -C / && chmod +x /etc/init.d/consola-* /usr/share/consola/entrada.sh &&
	{ [ -f /etc/config/consola ] || touch /etc/config/consola; } &&
	/etc/init.d/consola-entrada enable && /etc/init.d/consola-stats enable && /etc/init.d/consola-stats restart && rm -f /tmp/luci-indexcache* && /etc/init.d/rpcd reload && echo copiado'

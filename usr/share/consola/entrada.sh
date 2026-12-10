#!/bin/sh
# luci-theme-consola: entrada de Internet automática (WiFi ⇄ cable en el puerto WAN).
#
# Para routers que extienden una red con relayd: un enlace WiFi cliente (STA) trae la red
# y el relé la reparte. Si se conecta un cable al puerto WAN, mira qué trae y elige:
#   vlan  la misma red, con la etiqueta VLAN de la red local → el relé pasa a usar el cable
#   red   la misma red, sin etiqueta                         → el relé pasa a usar el cable
#   otra  otra red con Internet (un módem, otro router)      → este router reparte las direcciones
# Al quitar el cable, o si deja de responder, vuelve al enlace WiFi.
#
# Nada de lo que cambia en la red queda guardado: tras un reinicio se empieza siempre por el
# WiFi. (El tipo «otra» sí guarda unas reglas del cortafuegos; se borran al salir o al arrancar.)
#
# Se activa con:  uci set consola.entrada=entrada; uci set consola.entrada.activo=1; uci commit consola
# Opciones: wifi (interfaz del enlace WiFi, si no se detecta sola), otra=0 (no usar otras redes).

DIR=/tmp/consola
IFC=entrada            # interfaz y dispositivo del cable mientras se usa
BASE=entrada_base      # mantiene encendido el puerto WAN mientras tanto

# udhcpc llama a este mismo archivo durante las pruebas de la red que trae el cable
case "$1" in
	bound) echo "${router%% *}" > $DIR/sonda; exit 0 ;;
	servicio) ;;
	*) exit 0 ;;
esac

. /lib/functions.sh

mkdir -p $DIR
MODO=wifi TIPO= SIG=0 FALLOS=0 N=0 OTRAS=0 PFX= IPU= STADEV= WIFI_MAL=0

di() { logger -t consola-entrada "$*"; }
ahora() { cut -d. -f1 /proc/uptime; }
ifst() { ubus -S call "network.interface.$1" status 2>/dev/null | jsonfilter -q -e "$2" 2>/dev/null | head -n1; }
enlace() { [ "$(cat "/sys/class/net/$1/carrier" 2>/dev/null)" = 1 ]; }
puerta() { ifst "$1" '@.route[@.target="0.0.0.0"].nexthop'; }
responde() { ping -c1 -W2 -I "$1" "$2" >/dev/null 2>&1; }
# sin ifup: además recarga toda la red y puede cortar el WiFi
sube() { ubus call "network.interface.$1" up 2>/dev/null; }
baja() { ubus call "network.interface.$1" down 2>/dev/null; }
internet() { responde "$1" 1.1.1.1 || responde "$1" 8.8.8.8; }
zona_de() { ZONA=; config_load firewall; config_foreach _zona zone "$1"; }
_zona() { local z l; config_get l "$1" network; config_get z "$1" name; case " $l " in *" $2 "*) ZONA=$z ;; esac; }

estado() {
	printf '{"modo":"%s","tipo":"%s","vlan":%s,"dev":"%s","red":"%s","local":"%s","desde":%s,"motivo":"%s"}\n' \
		"$MODO" "$TIPO" "${VID:-0}" "$D" "$U" "$L" "$(date +%s)" "$1" > $DIR/entrada.json.tmp
	chmod 644 $DIR/entrada.json.tmp; mv $DIR/entrada.json.tmp $DIR/entrada.json
	di "$1"
}

# ---- configuración: el primer relé activo que use un enlace WiFi cliente
_sta() {
	local modo off red radio roff
	config_get modo "$1" mode; config_get_bool off "$1" disabled 0
	config_get radio "$1" device; config_get_bool roff "$radio" disabled 0
	[ "$modo" = sta ] && [ "$off" = 0 ] && [ "$roff" = 0 ] || return
	config_get red "$1" network; STAS="$STAS $red"
	config_get STAMAC "$1" macaddr "$STAMAC"
}
_rele() {
	local proto auto nets n u= l=
	[ -n "$REL" ] && return
	config_get proto "$1" proto; config_get_bool auto "$1" auto 1
	[ "$proto" = relay ] && [ "$auto" = 1 ] || return
	config_get nets "$1" network
	for n in $nets; do case " $STAS " in *" $n "*) u=$n ;; *) l=$n ;; esac; done
	[ -n "$u" ] && [ -n "$l" ] && { REL=$1 U=$u L=$l; config_get G "$1" gateway; }
}
_wan() { local d; config_get d "$1" device; [ "$d" = "$WAN" ] && WANS="$WANS $1"; }
leer() {
	local w m
	REL= U= L= G= STAS= STAMAC= WANS=
	config_load consola; config_get w entrada wifi; config_get_bool OTRA entrada otra 1
	config_load wireless; config_foreach _sta wifi-iface
	[ -n "$w" ] && STAS=$w
	config_load network; config_foreach _rele interface
	config_get WAN wan device
	[ -n "$REL" ] && [ -n "$WAN" ] || return 1
	config_foreach _wan interface
	config_get LDEV "$L" device
	case "$LDEV" in *.*) VID=${LDEV##*.} ;; *) VID= ;; esac
	config_get DNS "$U" dns; config_get METRICA "$U" metric 0
	m=$(ifst "$U" '@.l3_device'); [ -n "$m" ] && STADEV=$m
	[ -n "$STAMAC" ] || STAMAC=$(cat "/sys/class/net/$STADEV/address" 2>/dev/null)
	m=$(ifst "$U" '@["ipv4-address"][0].mask'); [ -n "$m" ] && PFX=$m
	m=$(ifst "$U" '@["ipv4-address"][0].address'); [ -n "$m" ] && IPU=$m
	[ -n "$G" ] || G=$(puerta "$U")
	[ -n "$G" ]
}

# ---- qué trae el cable
sonda() { # puerta de enlace que ofrece el DHCP en ese dispositivo (sin tomar la dirección)
	rm -f $DIR/sonda
	udhcpc -i "$1" -f -n -q -t 4 -T 2 -s /usr/share/consola/entrada.sh >/dev/null 2>&1
	cat $DIR/sonda 2>/dev/null
}
trae_vlan() {
	local r
	[ -n "$VID" ] || return 1
	ip link add link "$WAN" name sonda0 type vlan id "$VID" 2>/dev/null || return 1
	ip link set sonda0 up; sleep 1
	r=$(sonda sonda0)
	ip link del sonda0
	[ "$r" = "$G" ]
}
detectar() {
	local i gw
	TIPO=
	trae_vlan && { TIPO=vlan; return 0; }
	for i in 1 2 3 4 5 6; do [ "$(ifst wan '@.up')" = true ] && break; sleep 2; done
	[ "$(ifst wan '@.up')" = true ] || return 1
	gw=$(puerta wan)
	[ "$gw" = "$G" ] && { TIPO=red; return 0; }
	[ "$OTRA" = 1 ] && internet "$(ifst wan '@.l3_device')" || return 1
	# dos veces seguidas: tras un corte de luz la red buena puede tardar más en aparecer
	OTRAS=$((OTRAS + 1)); [ $OTRAS -ge 2 ] || return 1
	TIPO=otra
}

# ---- el relé, por el cable
_ruta() { # las rutas propias del enlace WiFi, también por el cable
	local i t g m
	config_get i "$1" interface; [ "$i" = "$U" ] || return
	config_get t "$1" target; config_get g "$1" gateway; config_get m "$1" table
	[ -n "$t" ] && ip route replace "$t" ${g:+via "$g"} dev "$D" ${m:+table "$m"} 2>/dev/null
}
entrar_cable() {
	local i w dns=
	di "el cable trae la red del enlace WiFi ($TIPO): cambiando"
	zona_de "$U"; leer || return 1
	for i in $DNS; do dns="$dns${dns:+,}\"$i\""; done
	MODO=cable D=$IFC
	ubus call network add_dynamic "{\"name\":\"$BASE\",\"proto\":\"none\",\"device\":\"$WAN\"}"
	if [ "$TIPO" = vlan ]; then ip link add link "$WAN" name $IFC type vlan id "$VID"; else D=$WAN; fi
	baja "$U"
	for w in $WANS; do baja "$w"; done
	# la misma MAC que el enlace WiFi: conserva la dirección y la red de arriba no nota el cambio
	MACANT=$(cat "/sys/class/net/$D/address"); [ -n "$STAMAC" ] && ip link set "$D" address "$STAMAC"
	# no se enciende aquí: lo hace netifd, y si ya lo estuviera lo apagaría un instante
	ubus call network add_dynamic "{\"name\":\"$IFC\",\"proto\":\"dhcp\",\"device\":\"$D\",\"metric\":$METRICA,\"delegate\":false${dns:+,\"peerdns\":false,\"dns\":[$dns]}${ZONA:+,\"zone\":\"$ZONA\"}}"
	for w in 1 2; do
		i=0; while [ $i -lt 8 ]; do
			[ "$(ifst $IFC '@.up')" = true ] && [ "$(puerta $IFC)" = "$G" ] && break 2
			i=$((i + 1)); sleep 1
		done
		[ $w = 1 ] && { baja $IFC; sube $IFC; }
	done
	uci_set_state network "$REL" network "$L $IFC"
	/etc/init.d/relayd reload
	config_load network; config_foreach _ruta route
	for i in 1 2 3 4 5; do
		[ "$(puerta $IFC)" = "$G" ] && responde "$D" "$G" && { FALLOS=0; estado "Internet por el cable (${VID:+VLAN $VID, }$TIPO)"; return 0; }
		sleep 1
	done
	salir "el cable no respondió"; return 1
}

# ---- otra red: este router hace de puerta de enlace de los equipos
cortafuegos() { # sí | no
	local s
	for s in salida dhcp dns ping privada; do uci -q delete firewall.entrada_$s; done
	if [ "$1" = si ]; then
		zona_de wan; local zw=$ZONA; zona_de "$L"
		[ -n "$zw" ] && [ -n "$ZONA" ] || return 1
		uci batch <<-FIN
			set firewall.entrada_salida=forwarding
			set firewall.entrada_salida.src='$ZONA'
			set firewall.entrada_salida.dest='$zw'
			set firewall.entrada_dhcp=rule
			set firewall.entrada_dhcp.name='Entrada por cable: DHCP'
			set firewall.entrada_dhcp.src='$ZONA'
			set firewall.entrada_dhcp.proto='udp'
			set firewall.entrada_dhcp.dest_port='67'
			set firewall.entrada_dhcp.target='ACCEPT'
			set firewall.entrada_dns=rule
			set firewall.entrada_dns.name='Entrada por cable: DNS'
			set firewall.entrada_dns.src='$ZONA'
			set firewall.entrada_dns.proto='tcp udp'
			set firewall.entrada_dns.dest_port='53'
			set firewall.entrada_dns.target='ACCEPT'
			set firewall.entrada_ping=rule
			set firewall.entrada_ping.name='Entrada por cable: ping'
			set firewall.entrada_ping.src='$ZONA'
			set firewall.entrada_ping.proto='icmp'
			set firewall.entrada_ping.target='ACCEPT'
			set firewall.entrada_privada=rule
			set firewall.entrada_privada.name='Entrada por cable: solo Internet, no la red del otro router'
			set firewall.entrada_privada.src='$ZONA'
			set firewall.entrada_privada.dest='$zw'
			set firewall.entrada_privada.proto='all'
			add_list firewall.entrada_privada.dest_ip='10.0.0.0/8'
			add_list firewall.entrada_privada.dest_ip='172.16.0.0/12'
			add_list firewall.entrada_privada.dest_ip='192.168.0.0/16'
			set firewall.entrada_privada.target='REJECT'
		FIN
	fi
	[ -n "$(uci changes firewall | grep '^-\?firewall\.entrada_')" ] || return 0
	uci commit firewall; /etc/init.d/firewall reload >/dev/null 2>&1
}
entrar_router() {
	local c START END NETMASK
	di "el cable trae otra red con Internet: cambiando"
	leer || return 1
	MODO=router D=$WAN PFX=${PFX:-24}
	baja "$U"
	uci_set_state network "$REL" disabled 1
	/etc/init.d/relayd reload; sleep 2
	# si alguien más reparte direcciones en la red local, no se toca
	[ -z "$(sonda "$LDEV")" ] || { salir "ya hay otro reparto de direcciones en la red local"; return 1; }
	ip addr add "$G/$PFX" dev "$LDEV"
	[ -n "$IPU" ] && ip addr add "$IPU/32" dev "$LDEV"
	cortafuegos si || { salir "no encuentro las zonas del cortafuegos"; return 1; }
	eval "$(ipcalc.sh "$G/$PFX" 2 250 | grep -E '^(START|END|NETMASK)=')"
	for c in /tmp/dnsmasq.*.d; do [ -d "$c" ] && echo "dhcp-range=$START,$END,$NETMASK,1h" > "$c/consola-entrada.conf"; done
	/etc/init.d/dnsmasq restart >/dev/null 2>&1
	FALLOS=0
	estado "Internet por el cable (otra red): este router reparte las direcciones"
}

# ---- de vuelta al enlace WiFi
salir() {
	local w c m
	m=$MODO MODO=wifi
	uci_revert_state network "$REL"
	if [ "$m" = cable ]; then
		ubus call network.interface.$IFC remove 2>/dev/null
		if [ "$D" = $IFC ]; then ip link del $IFC 2>/dev/null
		elif [ -n "$MACANT" ]; then ip link set "$D" address "$MACANT"; fi
	elif [ "$m" = router ]; then
		c=0; for w in /tmp/dnsmasq.*.d/consola-entrada.conf; do [ -f "$w" ] && rm -f "$w" && c=1; done
		[ $c = 1 ] && /etc/init.d/dnsmasq restart >/dev/null 2>&1
		ip addr del "$G/$PFX" dev "$LDEV" 2>/dev/null
		[ -n "$IPU" ] && ip addr del "$IPU/32" dev "$LDEV" 2>/dev/null
		cortafuegos no
	fi
	[ -n "$STADEV" ] && ip link set "$STADEV" up 2>/dev/null
	sube "$U"
	for w in $WANS; do [ "$(ifst "$w" '@.autostart')" = true ] || sube "$w"; done
	ubus call network.interface.$BASE remove 2>/dev/null
	# el relé, en cuanto el enlace tenga dirección (procd también lo recarga con cada cambio)
	w=0; while [ $w -lt 30 ] && [ "$(ifst "$U" '@.up')" != true ]; do w=$((w + 1)); sleep 1; done
	/etc/init.d/relayd reload
	TIPO= D=
	estado "Internet por el WiFi: $1"
}

# ---- mientras se usa el cable, el enlace WiFi en espera
en_espera() {
	local w
	[ "$(ifst "$U" '@.autostart')" = false ] || { baja "$U"; di "enlace WiFi otra vez en espera"; }
	[ "$MODO" = cable ] && for w in $WANS; do [ "$(ifst "$w" '@.autostart')" = false ] || baja "$w"; done
	# si busca señal sin encontrarla, apaga el punto de acceso de su misma radio: mejor pararlo
	if [ -n "$STADEV" ] && [ -e "/sys/class/net/$STADEV" ] && ! enlace "$STADEV"; then
		WIFI_MAL=$((WIFI_MAL + 1)); [ $WIFI_MAL = 2 ] && ip link set "$STADEV" down
	else WIFI_MAL=0; fi
}

vuelta() {
	N=$((N + 1))
	case "$MODO" in
	wifi)
		enlace "$WAN" || { SIG=0 OTRAS=0; return; }
		[ "$(ahora)" -ge "$SIG" ] || return
		leer || return
		if detectar; then
			if [ "$TIPO" = otra ]; then entrar_router; else entrar_cable; fi && return
			SIG=$(($(ahora) + 120))
		else SIG=$(($(ahora) + 45)); fi ;;
	cable)
		enlace "$WAN" || { salir "se quitó el cable"; return; }
		[ $((N % 4)) = 0 ] || return
		[ "$(ifst $IFC '@.up')" = true ] || { SIG=$(($(ahora) + 20)); salir "el cable perdió la dirección"; return; }
		if responde "$D" "$G"; then FALLOS=0; else FALLOS=$((FALLOS + 1)); fi
		[ $FALLOS -lt 3 ] || { SIG=$(($(ahora) + 60)); salir "la red del cable no responde"; return; }
		en_espera ;;
	router)
		enlace "$WAN" || { salir "se quitó el cable"; return; }
		[ $((N % 8)) = 0 ] || return
		if [ "$(ifst wan '@.up')" = true ] && internet "$(ifst wan '@.l3_device')"; then FALLOS=0; else FALLOS=$((FALLOS + 1)); fi
		[ $FALLOS -lt 4 ] || { SIG=$(($(ahora) + 300)); OTRAS=0; salir "el cable no tiene Internet"; return; }
		en_espera
		[ $((N % 40)) = 0 ] && trae_vlan && salir "el cable ya trae la red del WiFi" ;;
	esac
}

while ! leer; do sleep 15; done
# restos de una ejecución anterior
uci_revert_state network "$REL"
cortafuegos no
[ -n "$(ifst $IFC '@.proto')" ] && { MODO=cable; D=$IFC; [ -e /sys/class/net/$IFC ] || D=$WAN; salir "arrancando"; }
leer
estado "Internet por el WiFi: vigilando el puerto $WAN"
trap '[ $MODO = wifi ] || salir "servicio detenido"; rm -f $DIR/entrada.json; exit 0' TERM INT
while :; do vuelta; sleep 3; done

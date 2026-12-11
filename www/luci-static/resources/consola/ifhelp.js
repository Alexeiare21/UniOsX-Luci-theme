'use strict';
'require baseclass';
'require consola.help as H';

/*
 * luci-theme-consola — ayudas en lenguaje sencillo para Redes → Interfaces y para WiFi.
 *
 * Se aplica a los diálogos de LuCI «Añadir nueva interfaz», «Editar» de una interfaz y
 * «Editar»/«Añadir» de una red WiFi, sin cambiar cómo funcionan:
 *   - un subtítulo bajo cada campo que explica para qué sirve (tablas SUB y SUBW);
 *   - un recuadro que describe la opción elegida y cuándo conviene, que cambia al elegir otra;
 *   - una guía desplegable con todas las opciones (Protocolo, Modo y Cifrado; pulsar una la selecciona);
 *   - en WiFi, una nota bajo cada bloque: ajustes de la radio (toda la banda) o de esta red;
 *   - una línea de explicación en cada opción de la lista de Dispositivo;
 *   - en Nombre, aviso de qué caracteres valen y una sugerencia válida;
 *   - en WireGuard, guía «¿servidor o cliente?», nota en la pestaña Pares y ayuda en el
 *     diálogo de cada par (las piezas comunes están en consola.help);
 *   - con #c-add=<protocolo>:<nombre> en la dirección abre «Añadir nueva interfaz» ya
 *     rellenado (lo usa el resumen de VPN); el usuario sigue pulsando «Crear interfaz».
 * Idea: explicar cada campo en lenguaje sencillo, como hacen las consolas de red comerciales.
 */

var PROTO = {
	'static': {
		name: _('Dirección estática'), tag: _('Para crear una red nueva'),
		what: _('Tú decides la dirección IP, la máscara y, si hace falta, la puerta de enlace de esta interfaz.'),
		when: _('Elígelo para crear una red que gestione este router (con su propio rango de IP y servidor DHCP para los equipos) o para dejar fija la IP de gestión del router.')
	},
	'dhcp': {
		name: _('Cliente DHCP'), tag: _('Recibe la IP de otro router'),
		what: _('La interfaz pide su dirección IP automáticamente a otro equipo de la red (un módem o router que ya reparte direcciones).'),
		when: _('Elígelo para conectarte a una red que ya existe y tiene su propio servidor DHCP, por ejemplo un módem de Internet o una VLAN de la red superior.')
	},
	'dhcpv6': {
		name: _('Cliente DHCPv6'), tag: _('Solo IPv6'),
		what: _('Igual que Cliente DHCP, pero pide una dirección IPv6.'),
		when: _('Elígelo solo si tu proveedor o la red superior ofrecen IPv6. Normalmente acompaña a una interfaz Cliente DHCP (como wan6 junto a wan).')
	},
	'none': {
		name: _('No administrado'), tag: _('Sin dirección IP'),
		what: _('La interfaz existe y pasa tráfico, pero el router no le pone ninguna dirección IP.'),
		when: _('Elígelo cuando otro equipo gestiona esa red y este router solo debe dejarla pasar (por ejemplo, una VLAN que solo se reparte por WiFi o por un puerto).')
	},
	'pppoe': {
		name: 'PPPoE', tag: _('Internet con usuario y contraseña'),
		what: _('Conexión a Internet que exige el usuario y la contraseña que te da el proveedor.'),
		when: _('Elígelo si el router va conectado directamente a la fibra o al ADSL y tu proveedor te dio usuario y contraseña de conexión.')
	},
	'ppp': {
		name: 'PPP', tag: _('Poco común'),
		what: _('Conexión punto a punto por módem (por ejemplo un módem 3G/4G USB o una línea telefónica).'),
		when: _('Elígelo solo si conectas un módem de ese tipo al router.')
	},
	'wireguard': {
		name: 'WireGuard (VPN)', tag: _('Servidor o cliente VPN'),
		what: _('Crea un túnel VPN cifrado, moderno y rápido. Sirve para que tus equipos entren a casa desde fuera (servidor) o para que este router salga a Internet a través de un proveedor VPN (cliente).'),
		when: _('Elígelo para cualquier VPN nueva. Tras crearla, en la pestaña «Pares» añades los equipos (como servidor) o el servidor VPN (como cliente).')
	},
	'6in4': { name: _('IPv6 sobre IPv4 (6in4)'), tag: _('Túnel IPv6'), what: _('Lleva IPv6 dentro de tu conexión IPv4 usando un proveedor de túneles.'), when: _('Solo si tu proveedor no da IPv6 y te registraste en un servicio de túneles.') },
	'6to4': { name: '6to4', tag: _('Obsoleto'), what: _('Túnel IPv6 automático que hoy casi no funciona.'), when: _('Evítalo.') },
	'6rd': { name: '6rd', tag: _('Lo indica el proveedor'), what: _('IPv6 que algunos proveedores dan sobre su red IPv4.'), when: _('Solo si tu proveedor te dice que uses 6rd y te da los datos.') },
	'dslite': { name: 'DS-Lite', tag: _('Lo indica el proveedor'), what: _('IPv4 que algunos proveedores dan sobre una red solo IPv6.'), when: _('Solo si tu proveedor lo indica.') },
	'464xlat': { name: '464XLAT', tag: _('Lo indica el proveedor'), what: _('Permite usar IPv4 en redes móviles solo IPv6.'), when: _('Solo si tu proveedor lo indica.') },
	'map': { name: 'MAP-E / MAP-T', tag: _('Lo indica el proveedor'), what: _('IPv4 compartida sobre una red IPv6 del proveedor.'), when: _('Solo si tu proveedor lo indica.') },
	'ipip6': { name: _('IPv4 sobre IPv6'), tag: _('Avanzado'), what: _('Túnel que lleva IPv4 dentro de IPv6.'), when: _('Solo para casos avanzados.') },
	'pppoa': { name: 'PPPoA', tag: _('ADSL antiguo'), what: _('Conexión ADSL con usuario y contraseña en módems con ATM.'), when: _('Solo con ese tipo de módem integrado.') },
	'relay': {
		name: _('Puente de relé'), tag: _('Extender una red por WiFi'),
		what: _('Une una red local de este router con una red que llega por un enlace WiFi cliente (relayd). Los equipos reciben su IP del router de arriba, como si estuvieran conectados a él.'),
		when: _('Elígelo para extender una red de otro router a través de WiFi.')
	}
};

/* tipo de dispositivo según el texto de LuCI: [patrón, título, explicación] */
var DEV = [
	[ /^Puente|^Bridge/i, _('Puente'), _('Une varios puertos y redes WiFi en una sola red, como un switch. Elígelo para una red local que incluya equipos por cable y por WiFi.') ],
	[ /^Software VLAN|^VLAN/i, 'VLAN', _('Una red separada que viaja por los mismos cables, identificada por su número. Elígela para usar una red aislada (invitados, IoT…).') ],
	[ /^Conmutador|^Ethernet Switch/i, _('Conmutador interno'), _('El chip que conecta todos los puertos por dentro. Normalmente no se elige directamente: usa un puerto, un puente o una VLAN.') ],
	[ /^Puerto del conmutador|^Switch port/i, _('Puerto físico'), _('Un puerto concreto de la parte trasera del router. Elígelo para dedicar ese puerto solo a esta interfaz.') ],
	[ /^Adaptador ethernet|^Ethernet Adapter/i, _('Puerto de Internet'), _('Un puerto físico propio, normalmente el de Internet (WAN). Elígelo para una conexión a Internet por cable.') ],
	[ /Master/, _('Red WiFi que emite'), _('Una red WiFi que emite este router. Elígela si esta interfaz debe dar servicio a los equipos conectados a ese WiFi.') ],
	[ /Client/, _('Enlace WiFi cliente'), _('La conexión con la que este router se engancha al WiFi de otro router. Elígela para recibir conexión desde esa red.') ],
	[ /^Alias de interfaz|^Alias Interface/i, 'Alias', _('Reutiliza otra interfaz que ya existe (por ejemplo, para añadir IPv6 a «wan»). Solo para casos avanzados.') ],
	[ /^Red Wi-Fi|^Wireless Network/i, _('Red WiFi'), _('Una red WiFi de este router.') ]
];

/*
 * Subtítulos del resto de campos del diálogo «Editar». Clave: nombre del campo en LuCI;
 * «proto:campo» cuando el mismo nombre significa otra cosa según el protocolo, y
 * «dhcp:campo» para los campos de la pestaña Servidor DHCP.
 */
var SUB = {
	'disabled': _('Apágala sin borrarla, por ejemplo para probar o cortar una red un tiempo.'),
	'auto': _('Si está marcado, la interfaz se activa sola al encender el router.'),
	'static:ipaddr': _('La IP del router en esta red y su máscara (ej. 192.168.1.1/24). Los equipos de la red la usan como puerta de enlace.'),
	'relay:ipaddr': _('IP de este router dentro de la red extendida. Debe ser de la misma subred que la red de arriba y no estar repetida.'),
	'static:gateway': _('Router por el que sale el tráfico a Internet. Déjalo vacío si esta red no es la salida a Internet.'),
	'relay:gateway': _('Usa como salida la puerta de enlace que anuncia el DHCP de la red de arriba.'),
	'static:broadcast': _('Dirección de difusión de la red. Déjala vacía: se calcula sola.'),
	'dhcp:broadcast': _('Pide que la respuesta DHCP llegue por difusión. Solo lo necesitan algunos proveedores.'),
	'ip6addr': _('Dirección IPv6 fija del router en esta red. Déjala vacía si no usas IPv6.'),
	'ip6gw': _('Router de salida para IPv6. Normalmente vacío.'),
	'ip6prefix': _('Bloque IPv6 público que reparte esta interfaz. Solo si tu proveedor te asignó uno.'),
	'hostname': _('Nombre con el que este router se presenta al pedir IP; así lo reconoces en la lista de clientes del otro router.'),
	'sendclientid': _('Cómo se identifica ante el servidor DHCP. Déjalo por defecto salvo que tu proveedor diga otra cosa.'),
	'clientid': _('Identificador que exigen algunos proveedores. Normalmente vacío.'),
	'vendorid': _('Texto que exigen algunos proveedores para dar IP. Normalmente vacío.'),
	'peerdns': _('Usa los servidores DNS que da la red de arriba. Desmárcalo para usar los tuyos.'),
	'force_link': _('Mantiene la IP y las rutas aunque el cable o el enlace estén caídos. Útil en redes que deben existir siempre.'),
	'defaultroute': _('Permite usar esta interfaz como salida a Internet. Desmárcalo en redes que no dan Internet.'),
	'dns': _('Servidores DNS propios (ej. 1.1.1.1). Sustituyen a los que da la red de arriba.'),
	'dns_metric': _('Prioridad de estos DNS frente a los de otras interfaces: el número más bajo se usa antes.'),
	'metric': _('Prioridad de esta salida si hay varias: el número más bajo es la preferida.'),
	'multipath': _('Reparte conexiones TCP entre varias salidas a Internet. Solo para configuraciones avanzadas.'),
	'ip4table': _('Guarda las rutas de esta interfaz en otra tabla. Solo para enrutamiento avanzado; déjalo vacío.'),
	'ip6table': _('Guarda las rutas IPv6 de esta interfaz en otra tabla. Solo avanzado; déjalo vacío.'),
	'delegate': _('Reparte a las redes internas los bloques IPv6 recibidos. Déjalo marcado si usas IPv6.'),
	'ip6assign': _('Tamaño del bloque IPv6 para esta red (64 es lo habitual). Vacío: esta red no recibe IPv6.'),
	'ip6hint': _('Qué parte del bloque IPv6 usar. Normalmente vacío.'),
	'ip6class': _('Limita de qué bloque IPv6 toma direcciones. Normalmente vacío.'),
	'ip6ifaceid': _('Final fijo de la dirección IPv6 del router (ej. ::1). Normalmente vacío.'),
	'ip6weight': _('Preferencia al repartir IPv6 entre redes. Normalmente vacío.'),
	'macaddr': _('Cambia la dirección física con la que se presenta la interfaz. Vacío: la propia del equipo.'),
	'mtu': _('Tamaño máximo de cada paquete. Déjalo vacío salvo que tu proveedor indique otro valor.'),
	'_zone': _('Reglas de seguridad para esta red. «lan»: red de confianza. «wan»: Internet, se bloquea lo que entra sin permiso.'),
	'network': _('Las dos redes que se unen: la red local de este router y el enlace WiFi con la red de arriba.'),
	'forward_bcast': _('Deja pasar la difusión entre las dos redes (descubrir impresoras, televisores…). Déjalo marcado.'),
	'forward_dhcp': _('Deja que los equipos pidan su IP al router de arriba a través de este. Déjalo marcado.'),
	'expiry': _('Segundos tras los que se olvida un equipo que no da señales. Normalmente el valor por defecto.'),
	'retry': _('Intentos para comprobar si un equipo sigue conectado. Normalmente el valor por defecto.'),
	'table': _('Tabla donde se guardan las rutas de los equipos aprendidos. Solo avanzado.'),
	'dhcp:ignore': _('Si está marcado, este router no reparte IP en esta red (lo hace otro equipo).'),
	'dhcp:dynamicdhcp': _('Da IP a cualquier equipo. Desmárcalo para darla solo a los que tengan una reserva.'),
	'dhcp:leasetime': _('Cuánto dura cada IP prestada antes de renovarse (ej. 12h).'),
	'dhcp:force': _('Reparte IP aunque haya otro servidor DHCP en la red. Úsalo con cuidado.'),
	'dhcp:dhcp_option': _('Datos extra para los equipos, por ejemplo otro DNS («6,1.1.1.1»).'),
	'dhcp:dhcp_option_force': _('Como «Opciones DHCP», pero se envían aunque el equipo no las pida.'),
	'dhcp:dhcpv4': _('Activa o apaga el reparto de direcciones IPv4 en esta red.'),
	'dhcp:start': _('Primer número del rango: con 100, la primera IP será x.x.x.100.'),
	'dhcp:limit': _('Cuántas IP se reparten como máximo a partir del inicio.'),
	'dhcp:netmask': _('Máscara que se da a los equipos. Vacía: la de la interfaz.'),
	'dhcp:master': _('Marca esta red como la principal del relé IPv6. Solo avanzado.'),
	'dhcp:ra': _('Anuncios de router IPv6: así los equipos se configuran IPv6 solos.'),
	'dhcp:dhcpv6': _('Reparto de direcciones IPv6 por DHCPv6.'),
	'dhcp:ndp': _('Extiende IPv6 entre redes haciendo de intermediario. Solo avanzado.'),

	/* WireGuard: la interfaz */
	'wireguard:private_key': _('Clave secreta de este router en el túnel. Pulsa «Generar nuevo par de claves» y no la compartas nunca.'),
	'wireguard:public_key': _('Sale de la clave privada. Es la que das al otro extremo para que reconozca a este router.'),
	'wireguard:listen_port': _('Puerto UDP en el que espera conexiones. Ponlo solo si este router es el servidor (ej. 51820) y, si este router está detrás de otro, ábrelo en ese router hacia la IP de este. Como cliente, déjalo vacío.'),
	'wireguard:addresses': _('IP de este router dentro del túnel, con máscara. Como servidor, una subred que no uses (ej. 10.8.0.1/24). Como cliente, la que te da el proveedor VPN.'),
	'wireguard:nohostroute': _('No crea la ruta especial hacia el servidor. Déjalo desmarcado salvo casos avanzados.'),
	'wireguard:_import': _('¿Tienes un archivo .conf (de tu proveedor VPN o de otro router)? Impórtalo y se rellenan solos las claves, las direcciones y el par.'),
	'wireguard:mtu': _('Tamaño máximo de paquete del túnel. Vacío: automático (1420). Bájalo (ej. 1380) si alguna web no carga por la VPN.'),
	'wireguard:fwmark': _('Marca para reglas de enrutamiento avanzadas. Déjalo vacío.'),
	/* WireGuard: diálogo de un par */
	'peer:disabled': _('Desactiva este par sin borrarlo; ese equipo deja de poder conectarse.'),
	'peer:description': _('Nombre para reconocerlo: el equipo («Móvil de Ana») o el servidor («Proveedor VPN Miami»).'),
	'peer:public_key': _('Clave pública del otro extremo. Como servidor: la del móvil o portátil. Como cliente: la del servidor VPN.'),
	'peer:private_key': _('Opcional. Solo para poder generar aquí el archivo o el código QR de ese equipo. Queda guardada en el router.'),
	'peer:preshared_key': _('Clave extra, igual en los dos extremos, que añade otra capa de cifrado. Opcional.'),
	'peer:allowed_ips': _('Qué direcciones pueden llegar por este par. Para un móvil o portátil: su IP del túnel (ej. 10.8.0.2/32). Para un servidor VPN: 0.0.0.0/0 (todo).'),
	'peer:route_allowed_ips': _('Crea rutas hacia esas direcciones. Ojo: con 0.0.0.0/0 TODO el tráfico del router saldría por la VPN. Para enviar solo algunos equipos o destinos, déjalo desmarcado y usa «Rutas por directiva».'),
	'peer:endpoint_host': _('Dirección del otro extremo (IP o nombre). Rellénalo cuando este router sea el cliente; como servidor, déjalo vacío.'),
	'peer:endpoint_port': _('Puerto del otro extremo (normalmente 51820).'),
	'peer:persistent_keepalive': _('Envía una señal cada X segundos para que la conexión no se cierre detrás de un router con NAT. 25 es lo habitual en clientes.'),
	'peer:_keyops': _('Genera el archivo de configuración y el código QR de este equipo: escanéalo con la app WireGuard del móvil.')
};

/* guía de WireGuard en el diálogo «Editar» */
var WG_STEPS = {
	cols: [
		[ _('Como servidor (entrar a casa desde fuera)'), [
			_('Genera el par de claves y pon un puerto de escucha (51820).'),
			_('En «Direcciones IP», una subred libre para el túnel (ej. 10.8.0.1/24).'),
			_('En «Pares», añade un par por cada móvil o portátil y genera su código QR.'),
			_('Si este router está detrás de otro, reenvía en ese router el puerto UDP 51820 hacia la IP de este. Si tu IP pública cambia, usa un nombre DDNS.')
		] ],
		[ _('Como cliente (salir por un proveedor VPN)'), [
			_('Pulsa «Importar configuración» y pega o carga el .conf del proveedor.'),
			_('Revisa en «Pares» la dirección del servidor y las IP permitidas (0.0.0.0/0).'),
			_('Decide qué va por la VPN: todo (marca «Rutas a las IP permitidas») o solo algunos equipos o destinos (Ajustes → Enrutamiento → Rutas por directiva).'),
			_('Asigna la interfaz a la zona «wan» del cortafuegos para que tenga salida.')
		] ]
	]
};

/* --- WiFi -------------------------------------------------------------------------------- */
var ENC_ENT = { tag: _('Con servidor RADIUS'), what: _('Cada persona entra con su propio usuario y contraseña, que comprueba un servidor RADIUS.'), when: _('Para empresas que ya tienen ese servidor. En casa no hace falta.') };
var ENC = {
	'sae-mixed': { name: _('WPA2/WPA3 mixto'), tag: _('Recomendado'), what: _('Los equipos nuevos se conectan con WPA3, el más seguro, y los antiguos siguen entrando con WPA2.'), when: _('La mejor opción para casi cualquier red de casa u oficina.') },
	'psk2': { name: 'WPA2', tag: _('Para IoT y equipos antiguos'), what: _('Seguridad fuerte y compatible con casi todo.'), when: _('Elígelo si algún equipo (enchufes, cámaras, impresoras…) no se conecta con el modo mixto.') },
	'sae': { name: 'WPA3', tag: _('Máxima seguridad'), what: _('Solo WPA3. Los equipos que no lo soportan no podrán conectarse.'), when: _('Elígelo si todos tus equipos son recientes (de 2019 en adelante).') },
	'sae-compat': { name: _('WPA2/WPA3 compatibilidad'), tag: _('Si falla el mixto'), what: _('Parecido al mixto, pero se anuncia de una forma que entienden mejor algunos equipos antiguos.'), when: _('Pruébalo solo si un equipo antiguo no se conecta con el modo mixto.') },
	'psk-mixed': { name: 'WPA/WPA2', tag: _('Seguridad media'), what: _('Admite el antiguo WPA, que tiene fallos de seguridad conocidos.'), when: _('Solo para equipos muy antiguos que no soportan WPA2.') },
	'psk': { name: 'WPA', tag: _('Débil'), what: _('Protocolo antiguo con fallos de seguridad conocidos.'), when: _('Evítalo.') },
	'owe': { name: 'OWE', tag: _('Abierta pero cifrada'), what: _('Red sin contraseña en la que cada conexión va cifrada, así nadie cerca puede leer lo que envías.'), when: _('Para una red de invitados abierta. Algunos equipos antiguos no la ven.') },
	'none': { name: _('Sin cifrado'), tag: _('Abierta'), what: _('Cualquiera puede conectarse y lo que se envía viaja sin proteger.'), when: _('Evítalo salvo para pruebas o con un portal de acceso.') },
	'wep-open': { name: 'WEP', tag: _('Inseguro'), what: _('Cifrado de los años 90 que se rompe en minutos.'), when: _('No lo uses.') },
	'wep-shared': { name: _('WEP compartido'), tag: _('Inseguro'), what: _('Cifrado de los años 90 que se rompe en minutos.'), when: _('No lo uses.') },
	'wpa3-mixed': Object.assign({ name: 'WPA2/WPA3 Enterprise' }, ENC_ENT),
	'wpa3': Object.assign({ name: 'WPA3 Enterprise' }, ENC_ENT),
	'wpa3-192': Object.assign({ name: _('WPA3 Enterprise 192 bits') }, ENC_ENT),
	'wpa2': Object.assign({ name: 'WPA2 Enterprise' }, ENC_ENT),
	'wpa': Object.assign({ name: 'WPA Enterprise' }, ENC_ENT)
};

var MODE = {
	'ap': { name: _('Punto de acceso'), tag: _('Emite una red'), what: _('Este router crea una red WiFi a la que se conectan móviles, portátiles y demás equipos.'), when: _('Lo normal para dar WiFi.') },
	'sta': { name: _('Cliente'), tag: _('Se conecta a otra red'), what: _('Este router se conecta como un equipo más al WiFi de otro router para recibir conexión.'), when: _('Para enlazar este router con otro por WiFi, como hace ahora con la red de arriba.') },
	'ap-wds': { name: _('Punto de acceso (WDS)'), tag: _('Enlace entre routers OpenWrt'), what: _('Como punto de acceso, pero deja que otro router en modo «Cliente (WDS)» se una formando un puente completo, como un cable.'), when: _('Para unir dos routers OpenWrt por WiFi.') },
	'sta-wds': { name: _('Cliente (WDS)'), tag: _('Enlace entre routers OpenWrt'), what: _('Cliente que forma un puente completo con un punto de acceso WDS.'), when: _('La otra parte debe ser un punto de acceso WDS; con routers de otras marcas no suele funcionar.') },
	'mesh': { name: 'Malla 802.11s', tag: _('Varios routers, una red'), what: _('Varios routers se conectan entre sí por WiFi y se reparten la cobertura.'), when: _('Para cubrir una casa grande con varios routers OpenWrt.') },
	'adhoc': { name: 'Ad hoc', tag: _('Obsoleto'), what: _('Conexión directa entre equipos, sin punto de acceso.'), when: _('Hoy casi no se usa.') },
	'ahdemo': { name: 'Pseudo ad hoc', tag: _('Obsoleto'), what: _('Variante antigua de ad hoc.'), when: _('Hoy casi no se usa.') },
	'monitor': { name: 'Monitor', tag: _('Solo análisis'), what: _('La radio escucha todo el tráfico WiFi sin conectarse ni dar servicio.'), when: _('Solo para diagnóstico con herramientas de captura.') }
};

/* subtítulos de WiFi; «sta:campo» cuando cambia en modo cliente */
var SUBW = {
	/* radio (toda la banda) */
	'_toggle': _('Apaga o enciende solo esta red WiFi; las demás de esta banda siguen funcionando.'),
	'_freq': _('Modo (N, AC…), canal y anchura. Más anchura da más velocidad pero recoge más interferencias. Si este router está enlazado como cliente en esta banda, manda el canal de la red de arriba.'),
	'legacy_rates': _('Deja entrar equipos 802.11b muy antiguos. Ralentiza la red para todos: mejor desactivado.'),
	'txpower': _('Fuerza de la señal. Más potencia llega más lejos pero interfiere más con los vecinos. Por defecto usa el máximo permitido.'),
	'country': _('Decide qué canales y potencias son legales. Pon tu país para evitar problemas de conexión.'),
	'cell_density': _('Exige una velocidad mínima para que los equipos lejanos se pasen a un punto de acceso más cercano. Útil con varios puntos de acceso.'),
	'distance': _('Distancia en metros al equipo más lejano. Solo para enlaces de más de 1 km; en casa déjalo vacío.'),
	'frag': _('Divide los paquetes grandes. Solo ayuda con mucha interferencia; déjalo vacío.'),
	'rts': _('Pide turno antes de enviar paquetes grandes. Puede ayudar si hay equipos que no se oyen entre sí; normalmente vacío.'),
	'noscan': _('Usa 40 MHz aunque haya redes vecinas. Más velocidad, pero molesta a los vecinos y no cumple el estándar.'),
	'beacon_int': _('Cada cuánto anuncia la red su presencia, en milisegundos. Lo normal es 100.'),
	'rxldpc': _('Corrección de errores que mejora el alcance. Déjalo activado.'),
	'ldpc': _('Corrección de errores al enviar. Déjalo activado.'),
	/* esta red */
	'mode': _('Si este router emite una red WiFi o se conecta a la de otro router.'),
	'mesh_id': _('Nombre común de la malla. Debe ser igual en todos los routers que la forman.'),
	'ssid': _('Nombre del WiFi que ven los equipos al buscar redes.'),
	'sta:ssid': _('Nombre del WiFi al que se conecta este router.'),
	'bssid': _('Dirección física del punto de acceso concreto al que conectarse. Vacío: cualquiera con ese nombre.'),
	'network': _('A qué red del router se unen los equipos de este WiFi (por ejemplo «lan» o «invitados»).'),
	'sta:network': _('Interfaz que recibe la conexión de la red de arriba (por ejemplo «wwan»).'),
	'hidden': _('No anuncia el nombre: hay que escribirlo a mano para conectarse. No añade seguridad real y algunos equipos dan problemas.'),
	'wmm': _('Prioriza voz y vídeo. Déjalo activado: sin él la velocidad queda limitada a modos antiguos.'),
	'encryption': _('Cómo se protege la red y qué equipos pueden conectarse.'),
	'cipher': _('Tipo de cifrado interno. «auto» elige el adecuado; cámbialo solo si un equipo no se conecta.'),
	'_qrops': _('Escanéalo con la cámara del móvil para conectarte sin escribir la contraseña.'),
	'ppsk': _('Una contraseña distinta para cada equipo, comprobada por un servidor RADIUS.'),
	'_wpa_key': _('Contraseña para conectarse a este WiFi. Mínimo 8 caracteres; mejor una frase larga.'),
	'sta:_wpa_key': _('Contraseña del WiFi al que se conecta este router.'),
	'auth_server': _('Servidor RADIUS que comprueba usuario y contraseña.'),
	'auth_port': _('Puerto de ese servidor (normalmente 1812).'),
	'auth_secret': _('Clave compartida entre este router y el servidor RADIUS.'),
	'acct_server': _('Servidor RADIUS que registra las conexiones. Opcional.'),
	'acct_port': _('Puerto de registro (normalmente 1813).'),
	'acct_secret': _('Clave compartida con el servidor de registro.'),
	'dynamic_vlan': _('El servidor RADIUS decide en qué VLAN entra cada usuario.'),
	'eap_type': _('Método de identificación de la red empresarial. Te lo indica quien administra esa red.'),
	'identity': _('Usuario para entrar en la red empresarial.'),
	'anonymous_identity': _('Nombre que se muestra antes de cifrar; normalmente vacío o «anonymous».'),
	'password': _('Contraseña de ese usuario.'),
	'ca_cert_usesystem': _('Comprueba el servidor con los certificados de confianza del sistema.'),
	'ca_cert': _('Certificado con el que se comprueba que el servidor es el auténtico.'),
	'domain_match': _('Solo acepta un servidor cuyo certificado sea de este dominio.'),
	'ieee80211w': _('Protege los mensajes de control del WiFi frente a desconexiones forzadas. «Opcional» es lo más compatible; «Requerido» puede dejar fuera equipos IoT.'),
	'ieee80211w_max_timeout': _('Ajuste fino de la protección 802.11w. Déjalo vacío.'),
	'ieee80211w_retry_timeout': _('Ajuste fino de la protección 802.11w. Déjalo vacío.'),
	'ocv': _('Comprueba que el canal anunciado es el real, contra ciertos ataques. Desactívalo si algún equipo se desconecta.'),
	'wpa_disable_eapol_key_retries': _('Defensa contra el ataque KRACK para equipos antiguos sin actualizar. Puede dar problemas con algunos.'),
	'gcmp256': _('Cifrado más fuerte para equipos WPA3 recientes. Desactívalo si algún equipo no se conecta.'),
	'sae_ext_key': _('Variante moderna de WPA3 que solo usan equipos muy recientes.'),
	'transition_disable': _('Impide que los equipos que ya usan WPA3 vuelvan a WPA2. Más seguro, menos compatible.'),
	'macfilter': _('Decide qué equipos pueden conectarse según su dirección física. «Permitir solo los enumerados» bloquea a todos los demás.'),
	'maclist': _('Direcciones físicas de los equipos a los que se aplica el filtro.'),
	'mesh_fwding': _('Reenvía el tráfico entre los routers de la malla. Déjalo activado.'),
	'mesh_rssi_threshold': _('Señal mínima para unirse a la malla. 0: sin límite.'),
	'multicast_to_unicast_all': _('Envía el tráfico multidifusión (vídeo, descubrimiento de equipos) a cada equipo por separado. Suele ser más fiable con pocos equipos.'),
	'isolate': _('Los equipos de este WiFi no se ven entre sí, solo salen a Internet. Ideal para invitados; impide imprimir o enviar a la tele.'),
	'bridge_isolate': _('Aísla este WiFi de otros puertos aislados del mismo puente. Solo avanzado.'),
	'ifname': _('Nombre interno de la interfaz en el sistema. Vacío: automático.'),
	'macaddr': _('Dirección física con la que se presenta este WiFi. «Aleatoria» cambia en cada arranque.'),
	'short_preamble': _('Cabecera más corta en cada paquete para ganar algo de velocidad. Déjalo activado.'),
	'dtim_period': _('Cada cuántos anuncios se despierta a los equipos dormidos. Más alto ahorra batería, pero valores raros causan desconexiones. Lo normal es 2.'),
	'wpa_group_rekey': _('Cada cuántos segundos cambia la clave común de grupo. Vacío: valor por defecto.'),
	'skip_inactivity_poll': _('No comprueba si un equipo sigue presente antes de desconectarlo por inactividad.'),
	'max_inactivity': _('Segundos sin actividad tras los que se desconecta un equipo.'),
	'max_listen_interval': _('Cuánto puede dormir un equipo sin perder la conexión. Normalmente el valor por defecto.'),
	'disassoc_low_ack': _('Desconecta a los equipos que dejan de responder, por ejemplo porque se alejaron. Déjalo activado.'),
	'ieee80211r': _('Los equipos pasan de un punto de acceso a otro con la misma red sin cortes. Algunos equipos antiguos no lo soportan.'),
	'nasid': _('Identificador de este punto de acceso para el cambio rápido. Vacío: automático.'),
	'mobility_domain': _('Código de 4 cifras hexadecimales, igual en todos los puntos de acceso de esta red.'),
	'reassociation_deadline': _('Tiempo máximo para completar el cambio de punto de acceso. Normalmente por defecto.'),
	'ft_over_ds': _('Cómo se negocia el cambio de punto de acceso. «Por aire» es lo más compatible.'),
	'ft_psk_generate_local': _('Cada punto de acceso calcula sus claves; lo más sencillo con contraseña compartida. Déjalo activado.'),
	'r0_key_lifetime': _('Ajuste avanzado del cambio rápido. Solo si no generas las claves localmente.'),
	'r1_key_holder': _('Ajuste avanzado del cambio rápido. Solo si no generas las claves localmente.'),
	'pmk_r1_push': _('Ajuste avanzado del cambio rápido. Solo si no generas las claves localmente.'),
	'r0kh': _('Ajuste avanzado del cambio rápido. Solo si no generas las claves localmente.'),
	'r1kh': _('Ajuste avanzado del cambio rápido. Solo si no generas las claves localmente.')
};

function devInfo(text) {
	for (var i = 0; i < DEV.length; i++) if (DEV[i][0].test(text)) return DEV[i];
	return null;
}

function usedBy(text) {
	var m = /\(([^)]+)\)\s*$/.exec(text || '');
	return m ? m[1] : null;
}

function suggestName(v) {
	var s = String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
		.replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').replace(/_+/g, '_');
	return s.slice(0, 15).replace(/_+$/, '');
}

return baseclass.extend({
	__init__: function() {
		var self = this;
		new MutationObserver(function() { self.prefill(); self.scan(); }).observe(document.body, { childList: true, subtree: true });
		this.prefill();
		this.scan();
	},

	scan: function() {
		var modal = document.querySelector('#modal_overlay .modal');
		if (!modal) return;
		if (modal.querySelector('[id^="cbi-wireless-"]')) return this.scanWifi(modal);
		if (!modal.querySelector('[id^="cbi-network-"]')) return;
		var isNew = !!modal.querySelector('#cbi-network-_new_-name');
		if (isNew && !modal.querySelector('.c-ifh-intro')) {
			var map = modal.querySelector('.cbi-map') || modal.querySelector('.cbi-section');
			if (map) map.insertBefore(E('div', { 'class': 'c-ifh-intro' }, [
				E('strong', {}, [ _('¿Qué es una interfaz?') ]),
				E('span', {}, [ _('Es una red con su propia configuración de IP. Le das un nombre, eliges cómo obtiene su dirección (protocolo) y por dónde funciona (dispositivo: un puerto, una VLAN, un puente o una red WiFi). Después podrás ajustar el resto.') ])
			]), map.firstChild);
		}
		this.nameField(modal.querySelector('#cbi-network-_new_-name'));
		modal.querySelectorAll('.cbi-value[data-name="proto"]').forEach(L.bind(this.protoField, this));
		modal.querySelectorAll('.cbi-value[data-name="device"], .cbi-value[data-name="_net_device"]').forEach(L.bind(this.deviceField, this));

		/* resto de campos: subtítulo según el campo y el protocolo */
		var psel = modal.querySelector('.cbi-value[data-name="proto"] select'), proto = psel ? psel.value : '';
		/* un par de WireGuard se edita en su propio bloque (en LuCI 25, dentro del
		   mismo modal que la interfaz, que queda oculta): se reconoce por la sección */
		function peerNode(row) {
			var node = row.closest('.cbi-section-node');
			return node && node.querySelector('.cbi-value[data-name="endpoint_host"]') ? node : null;
		}
		var self = this;
		modal.querySelectorAll('.cbi-value[data-name]').forEach(function(row) {
			if (row.querySelector('.c-ifh-sub')) return;
			var n = row.dataset.name, isDhcp = /^cbi-dhcp-/.test(row.id), pn = peerNode(row);
			var text = isDhcp ? SUB['dhcp:' + n] : pn ? SUB['peer:' + n] : (SUB[proto + ':' + n] || SUB[n]);
			if (text) self.subtitle(row, text);
			if (pn && !pn.querySelector('.c-ifh-peer')) {
				var first = pn.querySelector('.cbi-value');
				first.parentNode.insertBefore(H.intro('c-ifh-peer', _('Un par es el otro extremo del túnel'), [
					_('Como servidor: un móvil, portátil o router que se conecta a casa; pon su clave pública y su IP del túnel, y genera su QR. Como cliente: el servidor VPN; pon su dirección, su puerto y su clave pública.')
				]), first);
			}
		});

		if (proto === 'wireguard' && !isNew) this.wireguard(modal);
	},

	/* guía y nota de pares en el diálogo «Editar» de una interfaz WireGuard */
	wireguard: function(modal) {
		var gen = modal.querySelector('div[data-tab="general"]');
		if (gen && !gen.querySelector('.c-ifh-wg')) {
			gen.insertBefore(H.intro('c-ifh-wg', _('¿Servidor o cliente?'), [
				_('El mismo tipo de interfaz sirve para las dos cosas; cambia lo que rellenas.'),
				WG_STEPS
			]), gen.firstChild);
		}
		var peers = modal.querySelector('div[data-tab="peers"]');
		if (peers && !peers.querySelector('.c-ifh-wgp')) {
			peers.insertBefore(H.intro('c-ifh-wgp', _('Pares'), [
				_('Cada par es un equipo con el que habla el túnel. Como servidor, añade uno por cada móvil o portátil y usa «Generar configuración» para su código QR. Como cliente solo hay uno, el servidor VPN, y lo crea «Importar configuración».')
			]), peers.firstChild);
		}
	},

	/* #c-add=<protocolo>:<nombre> → abre «Añadir nueva interfaz» ya rellenado */
	prefill: function() {
		var m = /^#c-add=([a-z0-9]+)(?::([A-Za-z0-9_]+))?/.exec(location.hash || '');
		if (!m) return;
		var modal = document.querySelector('#modal_overlay .modal');
		if (!modal || !document.body.classList.contains('modal-overlay-active')) {
			if (this.prefillClicked) return;
			var add = document.querySelector('.cbi-section-create .cbi-button-add');
			if (!add) return;
			this.prefillClicked = true;
			add.click();
			return;
		}
		var name = modal.querySelector('#cbi-network-_new_-name input');
		var psel = modal.querySelector('.cbi-value[data-name="proto"] select');
		if (!name || !psel) return;
		history.replaceState(null, '', location.pathname + location.search);
		if (m[2] && !name.value) {
			name.value = m[2];
			[ 'input', 'keyup', 'blur' ].forEach(function(t) { name.dispatchEvent(new Event(t, { bubbles: true })); });
		}
		if (Array.prototype.some.call(psel.options, function(o) { return o.value === m[1]; })) {
			psel.value = m[1];
			psel.dispatchEvent(new Event('change', { bubbles: true }));
		}
		else {
			/* el paquete está instalado pero netifd aún no ha cargado su protocolo */
			var row = psel.closest('.cbi-value'), field = row && row.querySelector('.cbi-value-field');
			if (field && !field.querySelector('.c-ifh-noproto')) field.insertBefore(E('p', { 'class': 'c-ifh-box c-ifh-warn c-ifh-noproto' }, [
				_('«%s» todavía no aparece en la lista: el paquete está instalado, pero el router solo carga los protocolos nuevos al reiniciarse (Sistema → Copias y firmware → Reiniciar). Hazlo en un momento tranquilo: la red se corta un par de minutos.').format((PROTO[m[1]] || {}).name || m[1])
			]), field.firstChild);
		}
	},

	/* --- diálogo de una red WiFi ---------------------------------------------------------- */
	scanWifi: function(modal) {
		var self = this;
		/* nota bajo cada bloque: la radio afecta a toda la banda, la interfaz solo a esta red */
		var notes = {
			'dev': _('Ajustes de la radio: afectan a todas las redes WiFi de esta banda, también al enlace con la red de arriba.'),
			'if': _('Ajustes de esta red WiFi en concreto: nombre, contraseña, seguridad y a qué red del router se une.')
		};
		modal.querySelectorAll('.cbi-section > h3, .cbi-section > legend').forEach(function(h) {
			var sec = h.parentNode, k = sec.querySelector('[id^="cbi-wireless-"][data-name="mode"]') ? 'if'
				: sec.querySelector('[data-name="_freq"], [data-name="txpower"], [data-name="country"]') ? 'dev' : null;
			if (!k || modal.querySelector('.c-ifh-secnote[data-k="' + k + '"]')) return;
			h.insertAdjacentElement('afterend', E('p', { 'class': 'c-ifh-secnote', 'data-k': k }, [ notes[k] ]));
		});

		modal.querySelectorAll('.cbi-value[data-name="mode"]').forEach(function(row) {
			self.choiceField(row, MODE, SUBW.mode);
		});
		modal.querySelectorAll('.cbi-value[data-name="encryption"]').forEach(function(row) {
			self.choiceField(row, ENC, SUBW.encryption);
		});

		var msel = modal.querySelector('.cbi-value[data-name="mode"] select'), mode = msel ? msel.value : '';
		var sta = mode === 'sta' || mode === 'sta-wds';
		modal.querySelectorAll('[id^="cbi-wireless-"].cbi-value[data-name]').forEach(function(row) {
			if (row.querySelector('.c-ifh-sub')) return;
			var n = row.dataset.name, text = (sta && SUBW['sta:' + n]) || SUBW[n];
			if (text) self.subtitle(row, text);
		});
	},

	/* interfaz que se está editando (null en «Añadir») */
	sidOf: function(row) {
		var n = row.dataset.name, id = row.id || '';
		return id.indexOf('cbi-network-') === 0 ? id.slice(12, -(n.length + 1)) : null;
	},

	subtitle: function(row, text) { H.subtitle(row, text); },

	/* --- Nombre ------------------------------------------------------------------------ */
	nameField: function(row) {
		if (!row || row.dataset.cIfh) return;
		row.dataset.cIfh = '1';
		this.subtitle(row, _('Para reconocerla en las listas. Solo letras sin tilde, números y «_», sin espacios.'));
		var input = row.querySelector('input');
		var field = row.querySelector('.cbi-value-field');
		if (!input || !field) return;
		var tip = E('div', { 'class': 'c-ifh-name', 'hidden': '' });
		field.appendChild(tip);
		var check = function() {
			var v = input.value, ok = !v || /^[A-Za-z0-9_]+$/.test(v), sug = suggestName(v);
			tip.hidden = ok && v.length <= 15;
			if (tip.hidden) return;
			var use = E('button', { 'type': 'button', 'class': 'btn cbi-button c-ifh-use' }, [ _('Usar «%s»').format(sug) ]);
			use.addEventListener('click', function() {
				input.value = sug;
				input.dispatchEvent(new Event('input', { bubbles: true }));
				input.dispatchEvent(new Event('change', { bubbles: true }));
				input.focus();
			});
			tip.innerHTML = '';
			tip.appendChild(E('span', {}, [ !ok ? _('Este nombre no vale: tiene espacios, tildes u otros signos.') : _('Mejor un nombre de 15 caracteres como máximo.') ]));
			if (sug && sug !== v) tip.appendChild(use);
		};
		input.addEventListener('input', check);
		check();
	},

	/* --- Protocolo --------------------------------------------------------------------- */
	protoField: function(row) {
		this.choiceField(row, PROTO, _('Cómo obtiene esta interfaz su dirección IP.'));
	},

	/* selector con recuadro de la opción elegida y guía de todas las opciones (consola.help) */
	choiceField: function(row, MAP, sub) { H.choiceField(row, MAP, sub); },

	/* --- Dispositivo ------------------------------------------------------------------- */
	deviceField: function(row) {
		var dd = row.querySelector('.cbi-dropdown');
		var field = row.querySelector('.cbi-value-field');
		if (!dd || !field) return;
		var me = this.sidOf(row);
		if (me === '_new_') me = null;
		if (!row.dataset.cIfh) {
			row.dataset.cIfh = '1';
			this.subtitle(row, _('Por dónde funciona la interfaz: un puerto, una VLAN, un puente o una red WiFi.'));
			var box = E('div', { 'class': 'c-ifh-box c-ifh-dev' });
			field.appendChild(box);
			var paint = function() {
				var li = dd.querySelector('li[selected]:not([placeholder])');
				box.innerHTML = '';
				if (!li) {
					box.appendChild(E('p', { 'class': 'c-ifh-when' }, [ _('Abre la lista y elige uno. Debajo de cada opción verás para qué sirve.') ]));
					return;
				}
				var text = (li.querySelector('.hide-close') || li).textContent.trim(), info = devInfo(text), used = usedBy(text);
				box.appendChild(E('div', { 'class': 'c-ifh-box-head' }, [ E('strong', {}, [ li.dataset.value ]), info ? E('span', { 'class': 'c-ifh-tag' }, [ info[1] ]) : '' ]));
				if (info) box.appendChild(E('p', {}, [ info[2] ]));
				if (used && used === me) box.appendChild(E('p', { 'class': 'c-ifh-when' }, [ _('Es el dispositivo que usa ahora esta interfaz.') ]));
				else if (used) box.appendChild(E('p', { 'class': 'c-ifh-warn' }, [ _('Ya lo usa «%s». Si lo eliges, las dos interfaces compartirán este dispositivo; para una red independiente suele ser mejor una VLAN nueva.').format(used) ]));
			};
			dd.addEventListener('cbi-dropdown-change', paint);
			new MutationObserver(paint).observe(dd, { attributes: true, subtree: true, attributeFilter: [ 'selected' ] });
			paint();
		}
		/* explicación en cada opción (visible solo con la lista abierta) */
		dd.querySelectorAll('li[data-value]').forEach(function(li) {
			if (li.querySelector('.c-dd-hint')) return;
			var text = (li.querySelector('.hide-close') || li).textContent.trim(), info = devInfo(text), used = usedBy(text);
			if (!info && !used) return;
			li.appendChild(E('span', { 'class': 'hide-close c-dd-hint' }, [ (info ? info[2].split('. ')[0] + '.' : '') + (used ? (used === me ? (' ' + _('Es el que usa ahora.')) : (' ' + _('En uso por «%s».').format(used))) : '') ]));
		});
	}
});

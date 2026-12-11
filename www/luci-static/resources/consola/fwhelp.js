'use strict';
'require baseclass';
'require uci';
'require rpc';
'require poll';
'require network';
'require consola.help as H';
'require consola.ui as cui';

/*
 * luci-theme-consola — ayudas en las pestañas del cortafuegos (admin/network/firewall/*)
 *
 * Reenvío de puertos, NAT, Conjuntos IP y Zonas (avanzado): recuadro de explicación arriba,
 * subtítulos y guías en sus ventanas (tabla PAGES), resumen en una frase en reenvíos y NAT,
 * botones de equipos conocidos y aviso si Internet no entra por el puerto wan de este router.
 *
 * Reglas de tráfico (admin/network/firewall/rules):
 *
 * Lista:
 *   - barra con filtros (Todas / Permitir / Bloquear / Integradas / Personalizadas / Desactivadas);
 *   - en cada regla: origen → destino con nombres de zona, candado en las que trae OpenWrt,
 *     una frase de qué hace y la acción en color;
 *   - columna «Coincidencias»: paquetes que ha tocado cada regla (contadores de nftables,
 *     servicio rpcd consola.fw). Se refresca cada 10 s.
 *
 * Ventana de una regla:
 *   - resumen en una frase que cambia mientras se edita;
 *   - apartados Origen / Destino / Acción, subtítulos en cada campo y guía de Aceptar,
 *     Descartar y Rechazar;
 *   - botones con los equipos conocidos (por nombre) para direcciones IP y MAC;
 *   - Horario: hora del router, aviso si su zona horaria es UTC y horarios rápidos.
 *
 * «Crear regla para este cruce» desde Seguridad → Zonas:
 *   #c-add=<origen>:<destino>[:mac=<MAC>] abre «Añadir» con las zonas (y la MAC de origen) ya puestas (origen vacío = el propio
 *   router; destino vacío = el router). La regla solo existe en el navegador hasta «Guardar».
 */

var callCounters = rpc.declare({ object: 'consola.fw', method: 'counters', expect: { '': {} } });

/* reglas que trae OpenWrt por defecto, con lo que hacen en lenguaje sencillo */
var BUILTIN = {
	'Allow-DHCP-Renew': _('Deja que tu proveedor de Internet renueve la dirección de este router.'),
	'Allow-Ping': _('Este router responde al ping que llega desde Internet.'),
	'Allow-IGMP': _('Deja entrar la multidifusión IPv4 (por ejemplo, IPTV del proveedor).'),
	'Allow-DHCPv6': _('Deja que tu proveedor asigne direcciones IPv6 a este router.'),
	'Allow-MLD': _('Multidifusión IPv6: necesaria para que IPv6 funcione bien.'),
	'Allow-ICMPv6-Input': _('Mensajes de control IPv6 hacia este router. Si los bloqueas, IPv6 falla.'),
	'Allow-ICMPv6-Forward': _('Mensajes de control IPv6 hacia tus equipos. Si los bloqueas, IPv6 falla.'),
	'Allow-IPSec-ESP': _('Deja pasar VPN IPsec iniciadas desde Internet hacia la red lan.'),
	'Allow-ISAKMP': _('Negociación de VPN IPsec desde Internet hacia la red lan.'),
	'Support-UDP-Traceroute': _('Este router responde a traceroute desde Internet.')
};

var ACRO = { lan: 'LAN', iot: 'IoT', vpn: 'VPN', dmz: 'DMZ', wg: 'WireGuard' };
function nice(n) {
	return String(n || '').split('_').map(function(p, i) {
		return ACRO[p] || (i ? p : p.charAt(0).toUpperCase() + p.slice(1));
	}).join(' ');
}
function arr(v) { return v == null || v === '' ? [] : Array.isArray(v) ? v : String(v).split(/\s+/).filter(Boolean); }

function zoneLabel(name) {
	if (name == null || name === '') return _('Este router');
	if (name === '*') return _('Cualquier zona');
	var z = (uci.sections('firewall', 'zone') || []).filter(function(s) { return s.name === name; })[0];
	if (!z) return name;
	var nets = arr(z.network);
	if (nets.indexOf('wan') >= 0 || name === 'wan') return 'Internet';
	var main = nets.filter(function(n) { return !/^wwan/.test(n); })[0] || name;
	return nice(main);
}

function fmtNum(n) {
	if (n < 1000) return String(n);
	if (n < 1e6) return _('%s mil').format((n / 1e3).toFixed(n < 1e4 ? 1 : 0).replace('.', window.C_EN ? '.' : ','));
	if (n < 1e9) return (n / 1e6).toFixed(n < 1e7 ? 1 : 0).replace('.', window.C_EN ? '.' : ',') + ' M';
	return _('%s mil M').format((n / 1e9).toFixed(1).replace('.', window.C_EN ? '.' : ','));
}
function fmtBytes(b) { return '%1024.1mB'.format(b).replace('.', window.C_EN ? '.' : ','); }
function fmtAgo(sec) {
	sec = Math.round(sec);
	if (sec < 60) return _('hace %s s').format(sec);
	if (sec < 3600) return _('hace %s min').format(Math.round(sec / 60));
	if (sec < 86400) return _('hace %s h %s min').format(Math.floor(sec / 3600), Math.round((sec % 3600) / 60));
	return _('hace %s d').format(Math.floor(sec / 86400));
}

var ACT = {
	ACCEPT: [ 'ok', _('Permitir') ], DROP: [ 'no', _('Descartar') ], REJECT: [ 're', _('Rechazar') ],
	NOTRACK: [ 'mk', _('Sin seguimiento') ], HELPER: [ 'mk', _('Ayudante') ], MARK_SET: [ 'mk', _('Marcar') ],
	MARK_XOR: [ 'mk', _('Marcar') ], DSCP: [ 'mk', _('Prioridad DSCP') ]
};

var FILTERS = [
	[ 'all', _('Todas') ], [ 'allow', _('Permitir') ], [ 'block', _('Bloquear') ],
	[ 'builtin', _('Integradas') ], [ 'custom', _('Personalizadas') ], [ 'off', _('Desactivadas') ]
];

/* --- ventana de la regla ------------------------------------------------------------------ */

var SUB = {
	name: _('Para reconocerla en la lista. También aparece en el registro si activas «registro».'),
	proto: _('Qué tipo de tráfico. TCP y UDP cubren casi todo (web, juegos, llamadas). «Cualquiera» incluye también ping (ICMP).'),
	src: _('De dónde sale el tráfico. «Este router» es para tráfico que genera el propio router.'),
	src_ip: _('Solo los equipos o redes de esta lista. Vacío = todos los de la zona de origen.'),
	src_port: _('Puerto desde el que sale. Casi siempre se deja vacío: los programas eligen uno al azar.'),
	dest: _('Adónde va. «Este router» (dispositivo) es para el tráfico dirigido al propio router: su página, DNS, SSH…'),
	dest_ip: _('Solo hacia estas direcciones. Vacío = cualquier equipo de la zona de destino.'),
	dest_port: _('El servicio al que se conecta: 443 = web segura, 53 = DNS, 22 = SSH. Puedes poner varios separados por espacios o un rango 1000-2000.'),
	target: _('Qué hacer con el tráfico que cumpla todo lo anterior.'),
	direction: _('Avanzado: limitar la regla a una interfaz concreta de entrada o salida. Normalmente basta con las zonas.'),
	device: _('Nombre de la interfaz física (por ejemplo br-lan.20).'),
	family: _('IPv4, IPv6 o las dos. Si pones direcciones IP, se deduce sola.'),
	icmp_type: _('Solo ciertos mensajes ICMP, por ejemplo echo-request (ping).'),
	ipset: _('Usar un conjunto de direcciones definido en «Conjuntos IP» en lugar de una lista fija.'),
	src_mac: _('Identifica al equipo por su dirección física, aunque cambie de IP. Solo funciona con equipos de la misma red.'),
	helper: _('Solo tráfico que use un ayudante de conexión concreto (FTP, SIP…). Casi nunca hace falta.'),
	mark: _('Solo paquetes con una marca puesta por otra regla. Uso avanzado.'),
	dscp: _('Solo paquetes con esta etiqueta de prioridad.'),
	limit: _('Aplica la regla como mucho tantas veces por segundo/minuto. Útil para el ping o para frenar intentos repetidos.'),
	limit_burst: _('Cuántas veces seguidas se permite antes de empezar a limitar.'),
	log: _('Anota en el registro del sistema cada vez que la regla actúa. Útil para comprobar si funciona; desactívalo después.'),
	log_limit: _('Máximo de anotaciones en el registro, para no llenarlo.'),
	weekdays: _('La regla solo actúa estos días. Vacío = todos los días.'),
	monthdays: _('Solo estos días del mes (1-31). Casi nunca hace falta.'),
	start_time: _('Desde qué hora actúa. Puede ser mayor que la de fin (por ejemplo 22:00 a 07:00): cruza la medianoche.'),
	stop_time: _('Hasta qué hora actúa.'),
	start_date: _('A partir de qué fecha. Vacío = desde ya.'),
	stop_date: _('Hasta qué fecha. Vacío = sin final.'),
	utc_time: _('Interpretar las horas en UTC en lugar de la hora del router.')
};

var TARGET = {
	ACCEPT: { name: _('Aceptar'), tag: _('Permitir'), what: _('Deja pasar el tráfico.'), when: _('Para abrir algo que la zona bloquea por defecto (un puerto hacia el router, un equipo concreto…).') },
	DROP: { name: _('Descartar'), tag: _('Bloquear sin avisar'), what: _('Tira el paquete sin responder. Quien lo envía espera hasta que se cansa.'), when: _('Para tráfico desde Internet: no da pistas a quien explora tu red.') },
	REJECT: { name: _('Rechazar'), tag: _('Bloquear avisando'), what: _('Bloquea y responde «no disponible». El programa se entera al momento y no se queda esperando.'), when: _('Dentro de casa: los equipos bloqueados fallan rápido en vez de quedarse colgados.') },
	NOTRACK: { name: _('No seguir'), tag: _('Avanzado'), what: _('El cortafuegos no sigue estas conexiones. Ahorra memoria con mucho tráfico, pero las respuestas ya no pasan solas.') },
	HELPER: { name: _('Asignar ayudante'), tag: _('Avanzado'), what: _('Asigna un ayudante de conexión (FTP, SIP…) a este tráfico.') },
	MARK_SET: { name: _('Marcar'), tag: _('Avanzado'), what: _('Pone una marca a los paquetes para que otra regla o una ruta la use.') },
	MARK_XOR: { name: _('Marca XOR'), tag: _('Avanzado'), what: _('Cambia bits de la marca de los paquetes.') },
	DSCP: { name: _('Prioridad DSCP'), tag: _('Avanzado'), what: _('Pone una etiqueta de prioridad a los paquetes (calidad de servicio).') }
};

var DAYS = { Mon: 'L', Tue: 'M', Wed: 'X', Thu: 'J', Fri: 'V', Sat: 'S', Sun: 'D' };
var PRESETS = [
	{ label: _('Noches (22:00 a 07:00)'), days: [], start: '22:00:00', stop: '07:00:00' },
	{ label: _('Horario escolar (L-V, 08:00 a 15:00)'), days: [ 'Mon', 'Tue', 'Wed', 'Thu', 'Fri' ], start: '08:00:00', stop: '15:00:00' },
	{ label: _('Fines de semana'), days: [ 'Sat', 'Sun' ], start: '', stop: '' },
	{ label: _('Quitar horario'), days: [], start: '', stop: '', clear: true }
];

/* --- Reenvío de puertos, NAT, Conjuntos IP y Zonas (avanzado) ----------------------------- */

var SUB_FWD = {
	name: _('Para reconocerlo en la lista, por ejemplo «Cámara» o «Servidor de juegos».'),
	family: _('Casi siempre «automático». Los reenvíos de puertos son de IPv4: en IPv6 cada equipo tiene su propia dirección pública y basta con una regla de tráfico.'),
	proto: _('El tipo de tráfico del servicio. Si no lo sabes, TCP y UDP.'),
	src: _('De dónde llegan las conexiones. Normalmente Internet (wan).'),
	src_dport: _('El puerto que se abre hacia fuera. Es el que escribirá quien se conecte desde Internet. Puede ser un rango: 27015-27030.'),
	dest: _('La zona donde está el equipo que recibe las conexiones.'),
	dest_ip: _('El equipo de tu red que recibe las conexiones. Debe tener siempre la misma dirección (reserva de DHCP en el router que reparte las direcciones).'),
	dest_port: _('El puerto en ese equipo. Vacío = el mismo que el externo. Sirve para, por ejemplo, abrir el 8080 hacia fuera y llevarlo al 80 del equipo.'),
	ipset: _('Solo para las direcciones de origen de un conjunto de «Conjuntos IP».'),
	src_mac: _('Solo desde esta dirección física. Desde Internet no se ven las MAC, así que casi nunca sirve aquí.'),
	src_ip: _('Solo desde estas direcciones de Internet (tu trabajo, un amigo…). Muy recomendable: así el puerto no queda abierto a todo el mundo.'),
	src_port: _('Puerto de origen de quien se conecta. Casi siempre vacío.'),
	src_dip: _('Si el router tiene varias direcciones públicas, solo las conexiones a esta.'),
	reflection: _('Permite usar la dirección pública también desde dentro de casa (bucle de retorno). Útil si te conectas a tu servidor por su nombre de Internet estando en casa.'),
	reflection_src: _('Qué dirección ve el equipo interno en esas conexiones de bucle. La interna funciona casi siempre.'),
	reflection_zone: _('Desde qué zonas funciona el bucle de retorno. Vacío = desde la zona de destino.'),
	helper: _('Solo tráfico de un ayudante de conexión (FTP, SIP…). Casi nunca hace falta.'),
	mark: _('Solo paquetes con una marca puesta por otra regla. Uso avanzado.'),
	limit: _('Acepta como mucho tantas conexiones por segundo/minuto. Frena intentos repetidos de acceso.'),
	limit_burst: _('Cuántas seguidas antes de empezar a limitar.'),
	log: _('Anota en el registro cada conexión reenviada. Útil para comprobar que funciona.'),
	log_limit: _('Máximo de anotaciones en el registro.')
};

var SUB_NAT = {
	name: _('Para reconocerla en la lista.'),
	family: _('IPv4, IPv6 o las dos. Si pones direcciones, se deduce sola.'),
	proto: _('Qué tipo de tráfico. «Cualquiera» si no importa.'),
	src: _('La zona por la que SALE el tráfico (por ejemplo Internet). OpenWrt la llama «origen», pero es la de salida.'),
	src_ip: _('Solo el tráfico de estos equipos o redes. Vacío = todos.'),
	src_port: _('Solo desde este puerto de origen. Casi siempre vacío.'),
	dest_ip: _('Solo el tráfico que va a estas direcciones. Vacío = cualquier destino.'),
	dest_port: _('Solo hacia este puerto.'),
	target: _('Con qué dirección sale el tráfico.'),
	snat_ip: _('La dirección con la que saldrá el tráfico. Tiene que ser una de este router en esa zona.'),
	snat_port: _('Puerto de origen con el que saldrá. Normalmente vacío.'),
	device: _('Solo el tráfico que sale por esta interfaz física.'),
	mark: _('Solo paquetes con una marca puesta por otra regla.'),
	limit: _('Aplica la regla como mucho tantas veces por segundo/minuto.'),
	limit_burst: _('Cuántas veces seguidas antes de limitar.'),
	log: _('Anota en el registro cada vez que la regla actúa.')
};

var NAT_TARGET = {
	MASQUERADE: { name: _('Enmascarar'), tag: _('Lo habitual'), what: _('Sale con la dirección que tenga el router en esa zona, aunque cambie (DHCP).'), when: _('Para dar salida a una red que la zona no enmascara, por ejemplo una VPN.') },
	SNAT: { name: 'SNAT', tag: _('Dirección fija'), what: _('Sale siempre con la dirección que pongas en «Reescribir dirección IP».'), when: _('Si el router tiene varias direcciones fijas y quieres elegir cuál usa cada equipo.') },
	ACCEPT: { name: _('Sin NAT'), tag: _('Excepción'), what: _('Sale con su dirección original, aunque la zona enmascare.'), when: _('Para tráfico hacia otra red tuya (por ejemplo, por una VPN entre sedes) que debe ver la dirección real.') }
};

var SUB_SET = {
	name: _('Nombre corto, sin espacios. Es el que eliges luego en «Usar ipset» de una regla.'),
	comment: _('Nota para ti: qué contiene y para qué lo usas.'),
	family: _('IPv4 o IPv6. Un conjunto solo puede tener una de las dos.'),
	match: _('Qué se compara con la lista: la dirección de origen, la de destino, la red, la MAC o el puerto. Por ejemplo «dirección de origen» para una lista de equipos.'),
	entry: _('Las direcciones, redes (192.168.1.0/24) o MAC de la lista, una por línea.'),
	maxelem: _('Tamaño máximo de la lista. Vacío = el predeterminado.'),
	loadfile: _('Archivo del router con más entradas, una por línea. Útil para listas largas (por ejemplo, de bloqueo).'),
	timeout: _('Segundos que dura cada entrada añadida automáticamente. 0 = para siempre.'),
	counters: _('Cuenta cuántas veces coincide cada entrada.')
};

var SUB_ZONE = {
	name: _('Nombre interno, corto y sin espacios. Las reglas lo usan, así que cambiarlo después da trabajo.'),
	input: _('Tráfico de esta zona hacia el propio router: su página, DNS, DHCP, SSH.'),
	output: _('Tráfico que el router inicia hacia esta zona. Casi siempre «aceptar».'),
	forward: _('Tráfico entre redes o equipos de esta misma zona que pasa por el router.'),
	masq: _('Oculta las direcciones internas tras la del router. Se activa en la zona de Internet; en las demás, no.'),
	mtu_fix: _('Ajusta el tamaño de los paquetes para evitar webs que no cargan con PPPoE o túneles. Se activa en la zona de Internet.'),
	network: _('Las redes que pertenecen a esta zona. Cada red solo puede estar en una zona.'),
	out: _('Zonas en las que esta puede abrir conexiones (las respuestas vuelven solas).'),
	'in': _('Zonas que pueden abrir conexiones hacia esta.'),
	device: _('Interfaces físicas que no son una red de OpenWrt (avanzado). Normalmente vacío.'),
	subnet: _('Incluir tráfico por dirección en lugar de por red (avanzado). Normalmente vacío.'),
	masq6: _('Enmascarar también IPv6. Normalmente no hace falta: en IPv6 cada equipo tiene dirección pública.'),
	family: _('Aplicar la zona solo a IPv4 o a IPv6.'),
	masq_src: _('Enmascarar solo el tráfico de estas subredes.'),
	masq_dest: _('Enmascarar solo el tráfico hacia estas subredes.'),
	log: _('Anota en el registro lo que la zona rechaza o descarta.'),
	log_limit: _('Máximo de anotaciones en el registro.'),
	masq_allow_invalid: _('Deja pasar paquetes que el cortafuegos no reconoce. Solo para casos raros; resta seguridad.'),
	auto_helper: _('Activa solos los ayudantes de conexión (FTP, SIP…) en esta zona.'),
	helper: _('Ayudantes de conexión concretos para esta zona.')
};

var SUB_DEF = {
	synflood_protect: _('Frena avalanchas de intentos de conexión (ataque SYN flood). Gasta poco: puedes dejarlo activado.'),
	drop_invalid: _('Tira los paquetes que no pertenecen a ninguna conexión. Más estricto; casi nunca hace falta.'),
	input: _('Tráfico hacia el router que no es de ninguna zona.'),
	output: _('Tráfico que inicia el router y no va a ninguna zona.'),
	forward: _('Qué pasa entre dos zonas sin permiso entre ellas. «Rechazar» es lo seguro: cada permiso se da en Seguridad → Zonas.'),
	offloading_type: _('Acelera el tráfico que el router enruta o enmascara, saltándose parte del cortafuegos para las conexiones ya aceptadas.')
};

function zpol(kind) {
	var M = {
		input: {
			ACCEPT: { name: _('Aceptar'), tag: _('Abierto'), what: _('Los equipos de esta zona pueden usar todo el router: su página, DNS, DHCP y SSH.'), when: _('Para tus redes de confianza.') },
			REJECT: { name: _('Rechazar'), tag: _('Cerrado, avisando'), what: _('Bloquea las conexiones al router y responde «no disponible». Abre lo necesario (DHCP y DNS) con reglas.'), when: _('Para invitados o IoT.') },
			DROP: { name: _('Descartar'), tag: _('Cerrado, en silencio'), what: _('Bloquea sin responder.'), when: _('Para Internet (wan).') }
		},
		output: {
			ACCEPT: { name: _('Aceptar'), tag: _('Lo normal'), what: _('El router puede conectarse a los equipos de esta zona (DNS, hora, avisos…).') },
			REJECT: { name: _('Rechazar'), tag: _('Raro'), what: _('El router no puede iniciar conexiones hacia esta zona. Puede romper servicios del propio router.') },
			DROP: { name: _('Descartar'), tag: _('Raro'), what: _('Igual que rechazar, pero sin avisar.') }
		},
		forward: {
			ACCEPT: { name: _('Aceptar'), tag: _('Se ven entre sí'), what: _('Las redes y equipos de esta zona pueden conectarse entre ellos a través del router.'), when: _('Lo normal. Imprescindible en las zonas en relé.') },
			REJECT: { name: _('Rechazar'), tag: _('Aislados, avisando'), what: _('Cada red de la zona queda separada de las demás de la misma zona.') },
			DROP: { name: _('Descartar'), tag: _('Aislados, en silencio'), what: _('Igual que rechazar, sin avisar. Es lo habitual en la zona de Internet.') }
		}
	};
	return function(v) { return M[kind][v]; };
}

var OFFLOAD = {
	none: { name: _('Ninguna'), tag: _('Predeterminado'), what: _('Todo el tráfico pasa por el cortafuegos completo.'), when: _('Lo más compatible. Si este router no recibe Internet directamente (está detrás de otro), apenas notarás diferencia con las otras opciones.') },
	software: { name: 'Software', tag: _('Más rápido'), what: _('Las conexiones aceptadas siguen un atajo dentro del sistema. Menos uso de procesador.'), when: _('Si enrutas o enmascaras mucho tráfico por este router.') },
	hardware: { name: 'Hardware', tag: _('El más rápido'), what: _('El chip de red mueve directamente las conexiones aceptadas. Los contadores y el control de tráfico dejan de verlas.'), when: _('Para velocidades altas a través de este router. Puede dar problemas con algunas VPN.') }
};

/* página por página: subtítulos, guías, apartados, resumen y equipos */
var PAGES = {
	rules: {
		is: function(m) { return m.querySelector('div[data-tab="general"] .cbi-value[data-name="target"]') && m.querySelector('.cbi-value[data-name="src"]') && !m.querySelector('.cbi-value[data-name="snat_ip"]'); },
		sub: SUB, choice: { target: function(v) { return TARGET[v]; } },
		groups: [ [ 'src', _('Origen'), _('de dónde sale') ], [ 'dest', _('Destino'), _('adónde va') ], [ 'target', _('Acción'), _('qué se hace') ] ],
		summary: 'summary', devs: { src_ip: 'ip', dest_ip: 'ip', src_mac: 'mac' }, timed: true
	},
	forwards: {
		is: function(m) { return m.querySelector('.cbi-value[data-name="src_dport"]'); },
		sub: SUB_FWD,
		groups: [ [ 'src', _('Desde fuera'), _('quién se conecta y a qué puerto') ], [ 'dest', _('Hacia tu red'), _('qué equipo lo recibe') ] ],
		summary: 'summaryFwd', devs: { dest_ip: 'ip' }
	},
	snats: {
		is: function(m) { return m.querySelector('.cbi-value[data-name="snat_ip"]'); },
		sub: SUB_NAT, choice: { target: function(v) { return NAT_TARGET[v]; } },
		groups: [ [ 'src', _('Tráfico'), _('qué tráfico y por dónde sale') ], [ 'target', _('Acción'), _('con qué dirección sale') ] ],
		summary: 'summaryNat', devs: { src_ip: 'ip' }, timed: true
	},
	ipsets: {
		is: function(m) { return m.querySelector('.cbi-value[data-name="entry"]') && m.querySelector('.cbi-value[data-name="match"]'); },
		sub: SUB_SET, devs: { entry: 'ip' }
	},
	zones: {
		is: function(m) { return m.querySelector('.cbi-value[data-name="masq"]') && m.querySelector('.cbi-value[data-name="network"]'); },
		sub: SUB_ZONE, choice: { input: zpol('input'), output: zpol('output'), forward: zpol('forward') }
	}
};


function inst(row) {
	var el = row && row.querySelector('[data-idref]');
	return el ? L.dom.findClassInstance(el) : null;
}
function val(modal, name) {
	var row = modal.querySelector('.cbi-value[data-name="' + name + '"]');
	var w = inst(row);
	try { return w ? w.getValue() : null; } catch (e) { return null; }
}
function setVal(modal, name, v) {
	var row = modal.querySelector('.cbi-value[data-name="' + name + '"]');
	if (!row) return;
	var input = row.querySelector('input[type="text"]');
	var dd = row.querySelector('.cbi-dropdown');
	if (input && !dd) {
		input.value = v;
		[ 'input', 'keyup', 'change', 'blur' ].forEach(function(t) { input.dispatchEvent(new Event(t, { bubbles: true })); });
	}
	else if (dd) {
		var w = L.dom.findClassInstance(dd);
		if (!w) return;
		w.setValue(v);
		dd.dispatchEvent(new CustomEvent('cbi-dropdown-change', { bubbles: true, detail: { instance: w, element: dd, value: v } }));
	}
}

/* pone un valor en un campo de LuCI, sea lista dinámica, desplegable o texto */
function fillValue(row, v) {
	var dl = row.querySelector('.cbi-dynlist'), dd = !dl && row.querySelector('.cbi-dropdown');
	var input = !dl && !dd && row.querySelector('input[type="text"]');
	if (dl) {
		var w = L.dom.findClassInstance(dl);
		if (!w || (w.getValue() || []).indexOf(v) >= 0) return;
		w.addItem(w.node, v, null, true);
		dl.dispatchEvent(new CustomEvent('cbi-dynlist-change', { bubbles: true, detail: { instance: w, element: dl, value: v, add: true } }));
	}
	else if (dd) {
		var d = L.dom.findClassInstance(dd);
		if (!d) return;
		var cur = d.getValue(), multi = Array.isArray(cur);
		if (multi && cur.indexOf(v) >= 0) return;
		if (dd.querySelector('ul.dropdown li[data-value="' + v + '"]') == null && d.createItems) d.createItems(dd, v);
		d.setValue(multi ? cur.concat([ v ]) : v);
		dd.dispatchEvent(new CustomEvent('cbi-dropdown-change', { bubbles: true, detail: { instance: d, element: dd, value: v } }));
	}
	else if (input) {
		input.value = v;
		[ 'input', 'keyup', 'change', 'blur' ].forEach(function(t) { input.dispatchEvent(new Event(t, { bubbles: true })); });
	}
}

function setZone(modal, opt, value) {
	var el = modal.querySelector('.cbi-value[data-name="' + opt + '"] .cbi-dropdown');
	var w = el && L.dom.findClassInstance(el);
	if (!w) return false;
	w.setValue(value);
	el.dispatchEvent(new CustomEvent('cbi-dropdown-change', { bubbles: true, detail: { instance: w, element: el, value: value } }));
	return true;
}

return baseclass.extend({
	__init__: function() {
		var self = this;
		var m = /\/admin\/network\/firewall\/([a-z]+)/.exec(location.pathname);
		this.page = m ? m[1] : null;
		if (!PAGES[this.page]) return;
		this.filter = 'all';
		this.hits = null;
		this.prev = {};
		this.seen = {};
		this.devs = [];
		cui.hostHints().then(function(h) {
			var list = [];
			Object.keys(h || {}).forEach(function(mac) {
				var e = h[mac] || {}, ip = (e.ipaddrs || e.ipv4 || [])[0];
				if (!/^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/i.test(mac)) return;
				list.push({ mac: mac.toUpperCase(), ip: ip, name: e.name || null });
			});
			list.sort(function(a, b) { return !a.name - !b.name || String(a.name || a.ip || a.mac).localeCompare(String(b.name || b.ip || b.mac)); });
			self.devs = list;
		}).catch(function() {});
		if (this.page === 'forwards') this.loadWan();
		new MutationObserver(function() { self.scan(); }).observe(document.body, { childList: true, subtree: true });
		if (this.page === 'rules') {
			window.addEventListener('hashchange', function() { self.clicked = false; self.scan(); });
			poll.add(function() { return self.refresh(); }, 10);
			this.refresh();
		}
		this.scan();
	},

	scan: function() {
		if (this.busy) return;
		this.busy = true;
		try {
			this.pageHelp();
			if (this.page === 'rules') { this.prefill(); this.list(); }
			this.modal();
		} finally { this.busy = false; }
	},

	/* ¿llega Internet por el puerto wan de este router? (para avisar en Reenvío de puertos) */
	loadWan: function() {
		var self = this;
		L.resolveDefault(network.getWANNetworks(), []).then(function(nets) {
			var names = (nets || []).map(function(n) { return n.getName(); });
			var via = (nets || [])[0];
			self.wan = {
				direct: names.indexOf('wan') >= 0 || names.indexOf('wan6') >= 0,
				via: via ? via.getName() : null,
				gw: via ? via.getGatewayAddr() : null
			};
			var box = document.querySelector('.c-fwpage-warn');
			if (box) box.remove();
			self.scan();
		});
	},

	/* recuadro de explicación arriba de cada página */
	pageHelp: function() {
		var map = document.querySelector('#view .cbi-map, #maincontent .cbi-map');
		if (!map) return;
		var first = map.querySelector(':scope > .cbi-section, :scope > div > .cbi-section');
		if (!first) return;
		var self = this, P = this.page;

		if (!map.querySelector('.c-fwpage')) {
			var box = null;
			if (P === 'forwards') box = H.intro('c-fwpage', _('Qué es un reenvío de puertos'), [
				_('Hace que un equipo de tu red sea accesible desde Internet en un puerto concreto: un servidor de juegos, una cámara, un NAS.'),
				{ steps: [ [ _('Puerto externo'), _('el que se abre hacia Internet.') ], [ _('Equipo y puerto interno'), _('adónde se envían esas conexiones.') ] ] },
				{ warn: _('Cada puerto abierto es una puerta: abre solo lo necesario y, si puedes, limítalo a direcciones de origen concretas (pestaña «Configuración avanzada»).') }
			]);
			else if (P === 'snats') box = H.intro('c-fwpage', _('Qué es NAT de origen'), [
				_('Cambia la dirección con la que sale el tráfico. Para salir a Internet ya lo hace la opción «Enmascaramiento» de la zona wan, así que normalmente esta lista está vacía.'),
				{ steps: [ [ _('Enmascarar'), _('sale con la dirección del router en esa zona.') ], [ 'SNAT', _('sale con una dirección fija que eliges.') ], [ _('Sin NAT'), _('excepción: sale con su dirección real.') ] ] },
				{ note: _('Úsalo para casos especiales: dar salida a una VPN, o elegir con qué dirección sale cada equipo si tienes varias.') }
			]);
			else if (P === 'ipsets') box = H.intro('c-fwpage', _('Qué es un conjunto de IP'), [
				_('Una lista con nombre de direcciones, redes o MAC. Una sola regla puede usar la lista entera en lugar de repetirse para cada dirección.'),
				{ steps: [ [ _('Crea el conjunto'), _('aquí, con sus direcciones.') ], [ _('Úsalo en una regla'), _('Reglas de tráfico → Editar → Configuración avanzada → «Usar ipset».') ] ] },
				{ note: _('Los conjuntos por dominio (por ejemplo, todo lo de un servicio web) necesitan el paquete dnsmasq-full, que no está instalado.') }
			]);
			else if (P === 'zones') box = H.intro('c-fwpage', _('Vista avanzada de las zonas'), [
				E('span', {}, [ _('La misma configuración que') + ' ', E('a', { 'href': L.url('admin/network/firewall/consola') }, [ _('Seguridad → Zonas') ]), _(', en la tabla original de OpenWrt. Allí es más fácil de ver y cambiar.') ]),
				{ steps: [
					[ _('Zona ⇒ Reenvíos'), _('a qué zonas puede abrir conexiones.') ],
					[ _('Entrada'), _('tráfico hacia el propio router.') ],
					[ _('Salida'), _('tráfico que inicia el router.') ],
					[ _('Reenvío dentro de la zona'), _('entre redes de la misma zona.') ],
					[ _('Enmascaramiento'), _('oculta las direcciones internas tras la del router (solo en la zona de Internet).') ]
				] }
			]);
			if (box) map.insertBefore(box, first);
		}

		/* aviso: Internet no entra por el puerto wan de este router */
		if (P === 'forwards' && this.wan && !this.wan.direct && !map.querySelector('.c-fwpage-warn')) {
			var t = _('El puerto WAN de este router no da Internet ahora mismo: llega por la red %s%s. Las conexiones desde Internet llegan primero a ese router, así que un reenvío aquí no recibirá nada. Abre el puerto en el router principal.').format(this.wan.via || 'lan', this.wan.gw ? (' ' + _('desde el router principal (%s)').format(this.wan.gw)) : '');
			var w = E('p', { 'class': 'c-ifh-box c-ifh-warn c-fwpage-warn' }, [ t ]);
			var intro = map.querySelector('.c-fwpage');
			map.insertBefore(w, intro ? intro.nextSibling : first);
		}

		/* Zonas (avanzado): configuración general */
		if (P === 'zones') {
			var def = document.getElementById('cbi-firewall-defaults');
			if (def) def.parentNode.querySelectorAll('#cbi-firewall-defaults .cbi-value[data-name]').forEach(function(row) {
				var n = row.dataset.name;
				if (n === 'offloading_type') {
					/* LuCI lo muestra como desplegable con su propia descripción por opción (0/1/2) */
					H.subtitle(row, SUB_DEF[n]);
					var fld = row.querySelector('.cbi-value-field');
					if (fld && !fld.querySelector('.c-fwoff')) fld.appendChild(E('p', { 'class': 'c-ifh-when c-fwoff' }, [ OFFLOAD.none.when ]));
				}
				else if (n === 'input' || n === 'output' || n === 'forward') H.choiceField(row, n === 'forward'
					? function(v) { return { ACCEPT: { name: _('Aceptar'), tag: _('Inseguro'), what: _('Todas las zonas pueden conectarse entre sí aunque no tengan permiso. Anula la matriz de zonas.') },
						REJECT: { name: _('Rechazar'), tag: _('Recomendado'), what: _('Entre zonas sin permiso no pasa nada; se avisa al que lo intenta.') },
						DROP: { name: _('Descartar'), tag: _('Seguro'), what: _('Igual que rechazar, sin avisar.') } }[v]; }
					: zpol(n), SUB_DEF[n]);
				else if (SUB_DEF[n]) H.subtitle(row, SUB_DEF[n]);
			});
		}
	},

	/* --- contadores ----------------------------------------------------------------------- */
	refresh: function() {
		var self = this;
		return callCounters().then(function(r) {
			if (!r || !r.rules) throw new Error('sin datos');
			var now = Date.now();
			Object.keys(r.rules).forEach(function(k) {
				var p = r.rules[k].packets;
				if (self.prev[k] != null && p > self.prev[k]) self.seen[k] = now;
				self.prev[k] = p;
			});
			self.hits = r;
			self.hitsErr = null;
			self.paintHits();
		}).catch(function(e) {
			self.hitsErr = /denied|permission|access/i.test(String(e && e.message || e)) ? 'acl' : 'err';
			self.paintHits();
		});
	},

	/* nombre con el que fw4 etiqueta la regla en nftables */
	fwName: function(sid) {
		var s = uci.get('firewall', sid);
		if (!s) return null;
		if (s.name) return s.name;
		if (!s['.anonymous']) return sid;
		var i = (uci.sections('firewall', 'rule') || []).map(function(x) { return x['.name']; }).indexOf(sid);
		return i >= 0 ? '@rule[' + i + ']' : null;
	},

	info: function(sid) {
		var s = uci.get('firewall', sid) || {};
		var name = s.name || '';
		var zonas = /^(Permitir|Allow) (DHCP|DNS) \(/.test(name);
		return {
			s: s,
			builtin: !!BUILTIN[name],
			zonas: zonas,
			off: s.enabled === '0',
			allow: s.target === 'ACCEPT',
			block: !s.target || s.target === 'DROP' || s.target === 'REJECT'
		};
	},

	/* --- lista ---------------------------------------------------------------------------- */
	list: function() {
		var sec = document.getElementById('cbi-firewall-rule');
		if (!sec) return;
		var table = sec.querySelector('table.cbi-section-table, .table.cbi-section-table');
		if (!table) return;
		var self = this;

		if (!sec.querySelector('.c-fwbar')) {
			var bar = E('div', { 'class': 'c-fwbar' }, [
				E('div', { 'class': 'c-fwf-row' }, FILTERS.map(function(f) {
					var b = E('button', { 'type': 'button', 'class': 'c-fwf' + (f[0] === self.filter ? ' sel' : ''), 'data-f': f[0] }, [
						E('span', {}, [ f[1] ]), E('span', { 'class': 'c-fwf-n' }, [ '' ])
					]);
					b.addEventListener('click', function() { self.filter = f[0]; self.applyFilter(); });
					return b;
				})),
				E('div', { 'class': 'c-fwbar-note' }, [ '' ])
			]);
			var intro = H.intro('c-fw-intro', _('Cómo funcionan las reglas'), [
				_('Las zonas deciden lo general (Seguridad → Zonas). Las reglas son excepciones: abren o cierran algo concreto.'),
				{ steps: [
					[ _('Orden'), _('se comprueban de arriba abajo y la primera que coincide decide. Arrastra ☰ para moverlas.') ],
					[ _('Candado'), _('reglas que trae OpenWrt. Puedes desactivarlas, pero casi todas son necesarias para Internet e IPv6.') ],
					[ _('Coincidencias'), _('paquetes que ha tocado cada regla desde que se cargó el cortafuegos. Una regla siempre en 0 puede que no reciba ese tráfico.') ]
				] }
			]);
			var anchor = table.parentNode === sec ? table : table.closest('.cbi-section-node') || table;
			anchor.parentNode.insertBefore(intro, anchor);
			anchor.parentNode.insertBefore(bar, anchor);
		}

		/* columna «Coincidencias» */
		var titles = table.querySelector('tr.cbi-section-table-titles');
		if (titles && !titles.querySelector('.c-fwhits-h')) {
			var en = titles.children[titles.children.length - 2];
			titles.insertBefore(E('th', { 'class': 'th cbi-section-table-cell c-fwhits-h' }, [ _('Coincidencias') ]), en);
		}
		var descr = table.querySelector('tr.cbi-section-table-descr');
		if (descr && !descr.querySelector('.c-fwhits-h')) {
			descr.insertBefore(E('th', { 'class': 'th cbi-section-table-cell c-fwhits-h' }), descr.children[descr.children.length - 2]);
		}

		table.querySelectorAll('tr.cbi-section-table-row[data-sid]').forEach(function(tr) {
			var sid = tr.dataset.sid, inf = self.info(sid), s = inf.s;
			var sig = [ s.name, s.src, s.dest, s.target, s.enabled ].join('|');
			if (tr.dataset.cFw === sig && tr.querySelector('.c-fwhits')) return;
			tr.dataset.cFw = sig;

			var nameTd = tr.querySelector('td.cbi-section-table-titles') || tr.children[0];
			nameTd.querySelectorAll('.c-fwmeta').forEach(function(n) { n.remove(); });
			var tags = [];
			if (inf.builtin) tags.push(E('span', { 'class': 'c-fwtag lock', 'title': _('Regla que trae OpenWrt') }, [ _('Integrada') ]));
			if (inf.zonas) tags.push(E('span', { 'class': 'c-fwtag zon', 'title': _('Creada por Seguridad → Zonas') }, [ _('Zonas') ]));
			if (inf.off) tags.push(E('span', { 'class': 'c-fwtag off' }, [ _('Desactivada') ]));
			var desc = BUILTIN[s.name] || (inf.zonas ? _('Mantiene %s de esa zona cuando no puede usar el router.').format(/DHCP/.test(s.name) ? _('las direcciones automáticas (DHCP)') : _('los nombres (DNS)')) : null);
			nameTd.appendChild(E('div', { 'class': 'c-fwmeta' }, [
				E('div', { 'class': 'c-fwflow' }, [
					E('span', { 'class': 'c-fwz' }, [ zoneLabel(s.src) ]),
					E('span', { 'class': 'c-fwarr' }, [ '→' ]),
					E('span', { 'class': 'c-fwz' }, [ zoneLabel(s.dest) ])
				].concat(tags)),
				desc ? E('div', { 'class': 'c-fwdesc' }, [ desc ]) : ''
			]));

			var act = ACT[s.target || 'DROP'] || [ 'mk', s.target ];
			var tgt = tr.querySelector('td[data-name="_target"]');
			if (tgt) { tgt.classList.remove('ok', 'no', 're', 'mk'); tgt.classList.add('c-fwact', act[0]); }

			tr.classList.toggle('c-fw-off', inf.off);

			if (!tr.querySelector('.c-fwhits')) {
				var enTd = tr.querySelector('td[data-name="enabled"]');
				tr.insertBefore(E('td', { 'class': 'td cbi-value-field c-fwhits', 'data-title': _('Coincidencias') }), enTd || tr.lastElementChild);
			}
		});

		this.counts();
		this.applyFilter(true);
		this.paintHits();
	},

	match: function(inf, f) {
		switch (f) {
		case 'allow': return inf.allow;
		case 'block': return inf.block;
		case 'builtin': return inf.builtin;
		case 'custom': return !inf.builtin;
		case 'off': return inf.off;
		default: return true;
		}
	},

	counts: function() {
		var self = this, rows = document.querySelectorAll('#cbi-firewall-rule tr.cbi-section-table-row[data-sid]');
		document.querySelectorAll('#cbi-firewall-rule .c-fwf').forEach(function(b) {
			var n = 0;
			rows.forEach(function(tr) { if (self.match(self.info(tr.dataset.sid), b.dataset.f)) n++; });
			var el = b.querySelector('.c-fwf-n');
			if (el.textContent !== String(n)) el.textContent = String(n);
		});
	},

	applyFilter: function(quiet) {
		var self = this;
		document.querySelectorAll('#cbi-firewall-rule .c-fwf').forEach(function(b) {
			var on = b.dataset.f === self.filter;
			if (b.classList.contains('sel') !== on) b.classList.toggle('sel', on);
		});
		document.querySelectorAll('#cbi-firewall-rule tr.cbi-section-table-row[data-sid]').forEach(function(tr) {
			var hide = !self.match(self.info(tr.dataset.sid), self.filter);
			if (tr.classList.contains('c-fw-hide') !== hide) tr.classList.toggle('c-fw-hide', hide);
		});
	},

	paintHits: function() {
		var self = this, r = this.hits;
		var note = document.querySelector('#cbi-firewall-rule .c-fwbar-note');
		if (note) {
			var t = this.hitsErr === 'acl' ? _('Para ver las coincidencias, cierra sesión y vuelve a entrar (el permiso es nuevo).')
				: this.hitsErr ? _('No se pudieron leer los contadores del cortafuegos.')
				: r ? _('Coincidencias en directo · se actualiza cada 10 s') : _('Leyendo contadores…');
			if (note.textContent !== t) note.textContent = t;
		}
		document.querySelectorAll('#cbi-firewall-rule td.c-fwhits').forEach(function(td) {
			var tr = td.parentNode, sid = tr.dataset.sid, s = uci.get('firewall', sid) || {};
			var key = self.fwName(sid), c = r && r.rules ? r.rules[key] : null;
			var out, cls;
			if (s.enabled === '0') { out = [ E('span', { 'class': 'c-fwh-off' }, [ _('Desactivada') ]) ]; cls = 'off'; }
			else if (!r) { out = [ '—' ]; cls = 'na'; }
			else if (!c) { out = [ E('span', { 'class': 'c-fwh-off', 'title': _('Aún no está en el cortafuegos: guarda y aplica los cambios.') }, [ _('Sin aplicar') ]) ]; cls = 'na'; }
			else if (!c.packets) { out = [ E('span', { 'class': 'c-fwh-zero' }, [ '0' ]), E('small', {}, [ _('sin tráfico') ]) ]; cls = 'zero'; }
			else {
				var last = self.seen[key];
				out = [
					E('span', { 'class': 'c-fwh-n' }, [ fmtNum(c.packets) ]),
					E('small', {}, [ _('paquetes · %s').format(fmtBytes(c.bytes)) ]),
					last ? E('small', { 'class': 'c-fwh-live' }, [ _('última %s').format(fmtAgo((Date.now() - last) / 1000)) ]) : ''
				];
				cls = 'hit';
			}
			var sig = cls + '|' + (c ? c.packets : '') + '|' + (self.seen[key] ? Math.round((Date.now() - self.seen[key]) / 10000) : '');
			if (td.dataset.sig === sig) return;
			td.dataset.sig = sig;
			td.className = 'td cbi-value-field c-fwhits ' + cls;
			td.innerHTML = '';
			out.forEach(function(n) { if (n) td.appendChild(typeof n === 'string' ? document.createTextNode(n) : n); });
		});
	},

	/* --- ventanas de edición -------------------------------------------------------------- */
	modal: function() {
		var modal = document.querySelector('#modal_overlay .modal');
		if (!modal || !document.body.classList.contains('modal-overlay-active')) return;
		var cfg = PAGES[this.page];
		if (!cfg || !cfg.is(modal)) return;
		var gen = modal.querySelector('div[data-tab="general"]') || modal.querySelector('.cbi-section-node') || modal;
		var self = this;

		modal.classList.add('c-fwmodal');

		modal.querySelectorAll('.cbi-value[data-name]').forEach(function(row) {
			var n = row.dataset.name;
			var sub = cfg.sub[n] || (cfg.timed ? SUB[n] : null);
			if (cfg.choice && cfg.choice[n] && row.querySelector('select')) H.choiceField(row, cfg.choice[n], sub);
			else if (sub) H.subtitle(row, sub);
			if (cfg.devs && cfg.devs[n] && !row.dataset.cFwDev) self.devPicker(row, cfg.devs[n]);
		});

		(cfg.groups || []).forEach(function(g) {
			var row = gen.querySelector('.cbi-value[data-name="' + g[0] + '"]');
			if (!row || (row.previousElementSibling && row.previousElementSibling.classList.contains('c-fwgrp'))) return;
			row.parentNode.insertBefore(E('div', { 'class': 'c-fwgrp' }, [ E('strong', {}, [ g[1] ]), E('span', {}, [ g[2] ]) ]), row);
		});

		if (this.page === 'zones' && !gen.querySelector('.c-fwzlink')) {
			gen.insertBefore(E('p', { 'class': 'c-ifh-when c-fwzlink' }, [
				_('Más fácil en') + ' ', E('a', { 'href': L.url('admin/network/firewall/consola') }, [ _('Seguridad → Zonas') ]), _(': mapa, matriz de permisos y asistente.')
			]), gen.firstChild);
		}

		if (cfg.summary && !gen.querySelector('.c-fwsum')) {
			var label = { forwards: _('Este reenvío'), snats: _('Esta regla de NAT') }[this.page] || _('Esta regla');
			var sum = E('div', { 'class': 'c-fwsum' }, [ E('span', { 'class': 'c-fwsum-t' }, [ label ]), E('p', {}, [ '' ]) ]);
			gen.insertBefore(sum, gen.firstChild);
			var upd = function() { self[cfg.summary](modal, sum.querySelector('p')); };
			[ 'change', 'input', 'cbi-dropdown-change', 'cbi-dynlist-change' ].forEach(function(t) { modal.addEventListener(t, function() { setTimeout(upd, 0); }); });
			upd();
		}

		var timed = cfg.timed && modal.querySelector('div[data-tab="timed"]');
		if (timed && !timed.querySelector('.c-fwtime')) this.timeHelp(modal, timed);
	},

	summary: function(modal, p) {
		var target = val(modal, 'target') || 'DROP';
		var proto = arr(val(modal, 'proto'));
		var src = val(modal, 'src'), dest = val(modal, 'dest');
		var sip = arr(val(modal, 'src_ip')), dip = arr(val(modal, 'dest_ip')), mac = arr(val(modal, 'src_mac'));
		var dport = arr(val(modal, 'dest_port')), sport = arr(val(modal, 'src_port'));
		var names = {};
		this.devs.forEach(function(d) { if (d.name) { names[d.mac] = d.name; if (d.ip) names[d.ip] = d.name; } });
		var who = function(list) { return list.map(function(x) { return names[String(x).toUpperCase()] || names[x] ? (names[String(x).toUpperCase()] || names[x]) + ' (' + x + ')' : x; }).join(', '); };

		var verb = { ACCEPT: _('Permite'), DROP: _('Bloquea sin avisar'), REJECT: _('Bloquea avisando') }[target] || (_('Aplica «%s» a').format((TARGET[target] || {}).name || target));
		var what = !proto.length || proto.indexOf('all') >= 0 || proto.indexOf('any') >= 0 ? _('todo el tráfico')
			: _('el tráfico %s').format(proto.map(function(x) { return x === 'icmp' ? 'ICMP (ping)' : x.toUpperCase(); }).join(' ' + _('y') + ' '));
		var from = src == null || src === '' ? _('el propio router') : (src === '*' ? _('cualquier zona') : _('la zona %s').format(zoneLabel(src)));
		if (sip.length || mac.length) from += _(', solo %s').format(who(sip.concat(mac)));
		if (sport.length) from += _(', puerto de origen %s').format(sport.join(', '));
		var to = dest == null || dest === '' ? _('este router') : (dest === '*' ? _('cualquier zona') : _('la zona %s').format(zoneLabel(dest)));
		if (dip.length) to += _(', solo %s').format(who(dip));
		if (dport.length) to += _(', puerto %s').format(dport.join(', '));

		var txt = _('%s %s que sale de %s hacia %s.').format(verb, what, from, to);
		var days = arr(val(modal, 'weekdays')), st = val(modal, 'start_time'), et = val(modal, 'stop_time');
		if (days.length || st || et) {
			var d = days.length ? days.map(function(x) { return DAYS[x] || x; }).join(' ') : _('todos los días');
			var h = st || et ? ', ' + (st ? _('de %s').format(String(st).slice(0, 5)) : _('desde las 00:00')) + ' ' + _('a') + ' ' + (et ? String(et).slice(0, 5) : '23:59') : '';
			txt += ' ' + _('Solo %s%s (hora del router).').format(d, h);
		}
		if (src === dest && src && src !== '*') txt += ' ' + _('Es tráfico dentro de la misma zona.');
		if (p.textContent !== txt) p.textContent = txt;
	},

	names: function() {
		var names = {};
		this.devs.forEach(function(d) { if (d.name) { names[d.mac] = d.name; if (d.ip) names[d.ip] = d.name; } });
		return function(list) {
			return list.map(function(x) { var n = names[String(x).toUpperCase()] || names[x]; return n ? n + ' (' + x + ')' : x; }).join(', ');
		};
	},

	protoText: function(proto) {
		return !proto.length || proto.indexOf('all') >= 0 || proto.indexOf('any') >= 0 ? null
			: proto.map(function(x) { return x === 'icmp' ? 'ICMP' : x.toUpperCase(); }).join(' ' + _('y') + ' ');
	},

	summaryFwd: function(modal, p) {
		var who = this.names();
		var src = val(modal, 'src'), dest = val(modal, 'dest');
		var ext = arr(val(modal, 'src_dport')), dip = arr(val(modal, 'dest_ip')), dport = arr(val(modal, 'dest_port'));
		var sip = arr(val(modal, 'src_ip')), pr = this.protoText(arr(val(modal, 'proto')));
		var txt;
		if (!ext.length) txt = _('Falta el puerto externo: el número que se abrirá hacia fuera.');
		else {
			txt = _('Las conexiones %sque llegan desde %s al puerto %s%s se envían a').format(pr ? pr + ' ' : '', src ? _('la zona %s').format(zoneLabel(src)) : 'fuera', ext.join(', '), sip.length ? (' ' + _('(solo desde %s)').format(sip.join(', '))) : '') + ' ';
			txt += dip.length ? who(dip) + (dest ? _(', en la zona %s').format(zoneLabel(dest)) : '') : _('este mismo router');
			txt += _(', puerto %s.').format(dport.length ? dport.join(', ') : ext.join(', '));
			if (!dip.length) txt += ' ' + _('Sin equipo interno solo redirige un puerto del propio router.');
			if (!sip.length) txt += ' ' + _('Cualquiera en Internet podrá intentar conectarse.');
		}
		if (p.textContent !== txt) p.textContent = txt;
	},

	summaryNat: function(modal, p) {
		var who = this.names();
		var target = val(modal, 'target') || 'MASQUERADE', src = val(modal, 'src');
		var sip = arr(val(modal, 'src_ip')), dip = arr(val(modal, 'dest_ip')), ip = val(modal, 'snat_ip'), port = val(modal, 'snat_port');
		var pr = this.protoText(arr(val(modal, 'proto')));
		var txt = _('El tráfico %s%s que sale por la zona %s%s').format(pr ? pr + ' ' : '', sip.length ? _('de %s').format(who(sip)) : _('de cualquier equipo'), src ? zoneLabel(src) : _('(sin elegir)'), dip.length ? (' ' + _('hacia %s').format(who(dip))) : '');
		if (target === 'MASQUERADE') txt += ' ' + _('sale con la dirección del router en esa zona (enmascarado).');
		else if (target === 'SNAT') txt += ip ? (' ' + _('sale con la dirección %s%s.').format(ip, port ? _(', puerto %s').format(port) : '')) : _(': falta «Reescribir dirección IP».');
		else if (target === 'ACCEPT') txt += ' ' + _('sale con su dirección real, sin NAT.');
		else txt += _(': acción «%s».').format(target);
		if (p.textContent !== txt) p.textContent = txt;
	},

	/* botones con los equipos conocidos; kind 'ip' o 'mac' */
	devPicker: function(row, kind) {
		var field = row.querySelector('.cbi-value-field');
		var dl = row.querySelector('.cbi-dynlist');
		var dd = !dl && row.querySelector('.cbi-dropdown');
		var input = !dl && !dd && row.querySelector('input[type="text"]');
		var devs = this.devs.filter(function(d) { return d.name && (kind === 'mac' || d.ip); });
		if (!field || !(dl || dd || input) || !devs.length) return;
		row.dataset.cFwDev = '1';
		var items = devs.map(function(d) {
			var v = kind === 'mac' ? d.mac : d.ip;
			return { label: d.name, value: v, hint: d.name + ' · ' + v };
		});
		var pick = function(v) { fillValue(row, v); };
		var box = H.chips(dl ? _('Añadir equipo:') : _('Elegir equipo:'), items.slice(0, 8), pick);
		if (items.length > 8) {
			var more = E('button', { 'type': 'button', 'class': 'c-ifh-chip c-ifh-chip-more' }, [ _('+%s más').format(items.length - 8) ]);
			more.addEventListener('click', function() {
				more.remove();
				items.slice(8).forEach(function(it) {
					var b = E('button', { 'type': 'button', 'class': 'c-ifh-chip', 'title': it.hint }, [ it.label ]);
					b.addEventListener('click', function() { pick(it.value); });
					box.appendChild(b);
				});
			});
			box.appendChild(more);
		}
		field.appendChild(box);
	},

	timeHelp: function(modal, timed) {
		var self = this;
		var box = E('div', { 'class': 'c-fwtime' });
		timed.insertBefore(box, timed.firstChild);
		Promise.all([ L.resolveDefault(rpc.declare({ object: 'system', method: 'info' })(), {}), L.resolveDefault(uci.load('system'), null) ]).then(function(r) {
			var info = r[0];
			var tz = uci.get_first('system', 'system', 'zonename') || uci.get_first('system', 'system', 'timezone');
			var parts = [ _('La regla solo actúa en estos días y horas. Fuera de ellos es como si no existiera.') ];
			if (info && info.localtime) {
				var d = new Date(info.localtime * 1000);
				var hh = ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2);
				parts.push(E('p', { 'class': 'c-ifh-when' }, [ _('Hora del router ahora:') + ' ', E('strong', {}, [ hh ]), tz ? ' (' + tz + ')' : '' ]));
			}
			if (!tz || /^(UTC|GMT0?)$/.test(tz)) parts.push({ warn: _('La zona horaria del router es UTC, así que las horas de aquí son UTC y no tu hora local. Cámbiala en Sistema → Sistema → Zona horaria.') });
			box.appendChild(H.intro('', _('Horario'), parts));
			box.appendChild(H.chips(_('Rápido:'), PRESETS.map(function(p, i) { return { label: p.label, value: i }; }), function(i) {
				var p = PRESETS[i];
				setVal(modal, 'weekdays', p.days);
				setVal(modal, 'start_time', p.start);
				setVal(modal, 'stop_time', p.stop);
				if (p.clear) { setVal(modal, 'start_date', ''); setVal(modal, 'stop_date', ''); setVal(modal, 'monthdays', []); }
				var s = modal.querySelector('.c-fwsum p');
				if (s) self.summary(modal, s);
			}));
		});
	},

	/* --- «Crear regla para este cruce» ---------------------------------------------------- */
	prefill: function() {
		var m = /^#c-add=([A-Za-z0-9_]*):([A-Za-z0-9_]*)(?::mac=([0-9A-Fa-f:]{17}))?$/.exec(location.hash || '');
		if (!m || !/\/admin\/network\/firewall\/rules/.test(location.pathname)) return;
		var open = document.body.classList.contains('modal-overlay-active');
		var modal = document.querySelector('#modal_overlay .modal');
		if (!open) {
			if (this.clicked) return;
			var add = document.querySelector('.cbi-section-create .cbi-button-add');
			if (!add) return;
			this.clicked = true;
			add.click();
			return;
		}
		if (!modal.querySelector('.cbi-value[data-name="src"] .cbi-dropdown') || !modal.querySelector('.cbi-value[data-name="dest"] .cbi-dropdown')) return;
		history.replaceState(null, '', location.pathname + location.search);
		setZone(modal, 'src', m[1]);
		setZone(modal, 'dest', m[2]);
		/* desde el panel de un equipo (Topología): la regla queda ya limitada a su MAC */
		var mac = m[3] && m[3].toUpperCase(), dev = mac && (this.devs || []).filter(function(d) { return String(d.mac).toUpperCase() === mac; })[0];
		var macRow = mac && modal.querySelector('.cbi-value[data-name="src_mac"]');
		if (macRow) fillValue(macRow, mac);
		var name = modal.querySelector('.cbi-value[data-name="name"] input');
		if (name && !name.value) {
			name.value = mac ? _('Regla para %s').format(dev && dev.name || mac) : _('Regla %s → %s').format(zoneLabel(m[1]), zoneLabel(m[2]));
			[ 'input', 'keyup', 'blur' ].forEach(function(t) { name.dispatchEvent(new Event(t, { bubbles: true })); });
			name.select();
		}
	}
});

'use strict';
'require baseclass';
'require uci';
'require rpc';
'require network';
'require consola.help as H';
'require consola.ui as cui';

/*
 * luci-theme-consola — ayudas en lenguaje sencillo para las páginas de VPN y rutas:
 *   admin/services/pbr               Rutas por directiva (pbr)
 *   admin/vpn/openvpn[/…]            OpenVPN (página Lua de luci-app-openvpn)
 * Como consola.ifhelp: no cambia cómo funcionan las páginas, solo añade una introducción,
 * un subtítulo bajo cada campo y recuadros que explican la opción elegida. En el diálogo de
 * una política añade además un selector de fuentes (redes y equipos conocidos) y una guía
 * del tipo de destino (todo el tráfico, dominio, IP o región).
 */

/* aviso para las redes extendidas con relayd (proto relay); solo se muestra si las hay */
function relayWarn(names) {
	var q = names.map(function(n) { return _('«%s»').format(n); });
	var list = q.length > 1 ? q.slice(0, -1).join(', ') + ' ' + _('y') + ' ' + q[q.length - 1] : q[0];
	return _('%s en modo relé: el tráfico de sus equipos atraviesa este router, pero el relé le aplica sus propias reglas de enrutamiento antes que las de estas políticas, así que sigue saliendo por el router de arriba. Las políticas sí afectan al propio router y a las redes que este router enrute con subred propia. Para enviar por VPN a esos equipos, hazlo en el router de arriba o crea aquí una red propia para ellos.').format(q.length > 1 ? _('Las redes %s se extienden').format(list) : _('La red %s se extiende').format(list));
}

/* --- pbr: campos ---------------------------------------------------------------------------- */
var PBR_SUB = {
	'name': _('Para reconocerla en la lista (ej. «Móviles por VPN»).'),
	'enabled': _('Activa o pausa esta política sin borrarla.'),
	'interface': _('Por dónde sale el tráfico que cumple la política: una VPN o la conexión normal.'),
	'src_addr': _('Fuente: qué equipos usan la política. Una IP, una subred, una MAC o varios separados por espacios. Vacío: todos los equipos.'),
	'src_port': _('Puertos de origen en esos equipos. Casi siempre vacío.'),
	'dest_addr': _('Destino: hacia dónde va el tráfico. Vacío: todo el tráfico. Si no, dominios, IP o subredes separados por espacios.'),
	'dest_port': _('Puertos de destino (ej. 443 para webs seguras). Vacío: todos.'),
	'proto': _('Tipo de tráfico. «Todos» vale para casi todo.'),
	'chain': _('De quién es el tráfico: de los equipos de la red o del propio router.'),
	'dns:src_addr': _('Equipos a los que se obliga a usar otro servidor DNS.'),
	'dns:dest_dns': _('Servidor DNS que usarán (ej. 1.1.1.1 o el DNS que da tu VPN).'),
	'dns:dest_dns_port': _('Puerto de ese DNS. Vacío: 53.'),
	'path': _('Archivo con reglas ya preparadas (Netflix, AWS…). Actívalo solo si sabes para qué sirve.'),
	/* ajustes del servicio */
	'verbosity': _('Cuánto escribe el servicio en el registro del sistema.'),
	'strict_enforcement': _('Alternativa: qué pasa con el tráfico de una política si su VPN se cae.'),
	'resolver_set': _('Cómo se convierten en IP los dominios de las políticas. Hace falta para las reglas por nombre de dominio.'),
	'ipv6_enabled': _('Aplica también las políticas a IPv6. Déjalo apagado si no usas IPv6.'),
	'supported_interface': _('Interfaces extra que el servicio debe tratar como salidas posibles. Normalmente vacío.'),
	'ignored_interface': _('Interfaces que el servicio no debe usar como salida (ej. un servidor VPN propio).'),
	'rule_create_option': _('Cómo se añaden las reglas internas. Déjalo por defecto.'),
	'icmp_interface': _('Por dónde salen los ping del router. Déjalo por defecto.'),
	'uplink_mark': _('Marca interna de la conexión principal. No la cambies.'),
	'fw_mask': _('Máscara interna de marcas. No la cambies.'),
	'uplink_ip_rules_priority': _('Prioridad interna de las reglas. No la cambies.'),
	'webui_show_ignore_target': _('Muestra «ignorar» como salida posible en las políticas: sirve para hacer excepciones.'),
	'webui_supported_protocol': _('Tipos de tráfico que se ofrecen en la lista «Protocolo».')
};

var STRICT = {
	'0': { name: _('Dejar salir por la conexión normal'), tag: _('Sin interruptor'), what: _('Si la VPN se cae, el tráfico de la política sale por Internet sin VPN.'), when: _('Si prefieres no quedarte sin conexión aunque ese rato se pierda la privacidad.') },
	'1': { name: _('Bloquear (interruptor de seguridad)'), tag: _('Recomendado con VPN'), what: _('Si la VPN se cae, ese tráfico se bloquea en vez de salir sin VPN.'), when: _('Para que nada se escape por tu conexión real mientras la VPN no funciona.') }
};

var PROTO = {
	'all': { name: _('Todos'), tag: _('Lo normal'), what: _('Cualquier tipo de tráfico.') },
	'': { name: _('Todos'), tag: _('Lo normal'), what: _('Cualquier tipo de tráfico.') },
	'tcp': { name: 'TCP', what: _('Webs, correo, descargas: tráfico que necesita llegar completo.') },
	'udp': { name: 'UDP', what: _('Vídeo en directo, juegos, llamadas y DNS.') },
	'tcp udp': { name: _('TCP y UDP'), what: _('Los dos anteriores; útil cuando indicas puertos.') },
	'icmp': { name: 'ICMP', what: _('Solo ping y mensajes de diagnóstico.') }
};

var CHAIN = {
	'prerouting': { name: _('Equipos de la red'), tag: _('Lo normal'), what: _('Tráfico que llega de los equipos conectados y que el router reenvía.'), when: _('Elígelo casi siempre.') },
	'forward': { name: _('Tráfico reenviado'), tag: _('Avanzado'), what: _('Tráfico que atraviesa el router entre dos redes.'), when: _('Solo para casos concretos.') },
	'output': { name: _('El propio router'), tag: 'Router', what: _('Conexiones que abre el router (actualizaciones, DNS propio…).'), when: _('Para que el propio router use la VPN.') },
	'input': { name: _('Hacia el router'), tag: _('Avanzado'), what: _('Tráfico dirigido al propio router.'), when: _('Raro: solo casos avanzados.') },
	'postrouting': { name: _('Al salir'), tag: _('Avanzado'), what: _('Tráfico justo antes de salir del router.'), when: _('Solo casos avanzados.') }
};

/* tipos de destino de una política */
var DEST = [
	{ k: 'all', name: _('Todo el tráfico'), what: _('Todo lo que envíen los equipos de la fuente sale por la interfaz elegida. Deja el campo vacío.') },
	{ k: 'domain', name: _('Nombre de dominio'), what: _('Escribe dominios separados por espacios (ej. netflix.com youtube.com). Incluye sus subdominios.'), example: 'ejemplo.com' },
	{ k: 'ip', name: _('Dirección IP'), what: _('Escribe IP o subredes separadas por espacios (ej. 8.8.8.8 o 203.0.113.0/24). Para un puerto concreto, rellena «Puertos remotos».'), example: '203.0.113.0/24' },
	{ k: 'region', name: _('Región'), what: _('Enviar el tráfico hacia un país no está disponible en este servicio. Para bloquear o permitir países existe el paquete banIP (Seguridad), que no está instalado.') }
];

/* --- OpenVPN ---------------------------------------------------------------------------------- */
var OVPN_TPL = {
	'client_tun': { name: _('Cliente de una VPN con varios usuarios'), tag: _('Proveedor VPN o empresa'), what: _('El caso típico: conectarte a un proveedor VPN o a la VPN de tu empresa.') },
	'client_tun_ptp': { name: _('Cliente sencillo punto a punto'), tag: _('Dos routers'), what: _('Une este router con otro usando una clave estática compartida.') },
	'client_tap_bridge': { name: _('Cliente en modo puente'), tag: _('Poco habitual'), what: _('Une las dos redes como si fueran una sola (capa 2).') },
	'server_tun': { name: _('Servidor para varios usuarios'), tag: _('Entrar a casa'), what: _('Cada cliente recibe una IP de una subred VPN propia. La opción habitual para un servidor OpenVPN.') },
	'server_tun_ptp': { name: _('Servidor sencillo punto a punto'), tag: _('Un solo cliente'), what: _('Para un único cliente con clave estática compartida.') },
	'server_tap_bridge': { name: _('Servidor en modo puente'), tag: _('Poco habitual'), what: _('Mete a los clientes dentro de la red local (capa 2). Más complejo; normalmente no hace falta.') }
};

var OVPN_SUB = {
	'enabled': _('Si está marcado, esta instancia arranca con el router.'),
	'verb': _('Cuánto detalle escribe en el registro (3 es lo normal).'),
	'nice': _('Prioridad del proceso. Déjalo en 0.'),
	'port': _('Puerto en el que escucha (servidor) o al que se conecta (cliente). 1194 por defecto.'),
	'proto': _('udp es más rápido y lo recomendado; tcp atraviesa redes que bloquean udp.'),
	'dev_type': _('tun: VPN enrutada con su propia subred (lo habitual). tap: une redes como un puente.'),
	'dev': _('Nombre del dispositivo del túnel (tun0…). Normalmente automático.'),
	'ifconfig': _('IP local y remota del túnel en una conexión punto a punto.'),
	'server': _('Subred que se reparte a los clientes de la VPN (ej. 10.8.0.0 255.255.255.0).'),
	'server_bridge': _('Rango de la red local que se da a los clientes en modo puente.'),
	'nobind': _('No escucha en un puerto fijo. Lo normal en clientes.'),
	'comp_lzo': _('Compresión. Déjala en «no»: comprimir debilita la seguridad.'),
	'keepalive': _('Cada cuántos segundos se comprueba que la conexión sigue viva y cuándo se da por caída (ej. 10 60).'),
	'client': _('Marca que esta instancia es un cliente que se conecta a un servidor.'),
	'client_to_client': _('Deja que los clientes de la VPN se vean entre sí.'),
	'remote': _('Dirección del servidor VPN al que conectarse.'),
	'secret': _('Clave estática compartida (modo sencillo, sin certificados).'),
	'key_direction': _('Sentido de la clave extra: 0 en el servidor, 1 en el cliente.'),
	'pkcs12': _('Archivo que contiene juntos el certificado y la clave.'),
	'ca': _('Certificado de la autoridad que firma los del servidor y los clientes.'),
	'dh': _('Parámetros Diffie-Hellman del servidor.'),
	'cert': _('Certificado de este equipo.'),
	'key': _('Clave privada de este equipo. No la compartas.'),
	'tls_auth': _('Clave extra que protege la negociación frente a escaneos y ataques.'),
	'tls_crypt': _('Clave extra que además oculta la negociación. Debe coincidir con el otro lado.'),
	'auth_user_pass': _('Archivo con usuario y contraseña, si el proveedor los pide.'),
	'cipher': _('Cifrado de los datos. Debe coincidir con el servidor.'),
	'data_ciphers': _('Cifrados de datos aceptados. Debe incluir alguno que use el servidor.'),
	'route': _('Redes que se envían por la VPN.'),
	'push': _('Ajustes que el servidor envía a los clientes (rutas, DNS…).'),
	'redirect_gateway': _('Envía todo el tráfico del cliente por la VPN.'),
	'persist_key': _('No vuelve a leer las claves al reconectar.'),
	'persist_tun': _('Mantiene el túnel al reconectar, para no cortar rutas.'),
	'user': _('Usuario del sistema con el que corre tras arrancar. Normalmente «nobody».'),
	'group': _('Grupo del sistema con el que corre tras arrancar. Normalmente «nogroup».'),
	'status': _('Archivo donde escribe su estado.'),
	'log': _('Archivo donde escribe su registro.'),
	'mute_replay_warnings': _('Oculta avisos de paquetes repetidos, comunes en WiFi.'),
	'resolv_retry': _('Cuánto tiempo sigue intentando resolver el nombre del servidor.'),
	'float': _('Acepta que el otro extremo cambie de IP.'),
	'max_clients': _('Número máximo de clientes conectados a la vez.')
};

/* lo que el propio servicio pbr dice que soporta este router (ACL de luci-app-pbr) */
var callPbrSupport = rpc.declare({ object: 'luci.pbr', method: 'getPlatformSupport', params: [ 'name' ], expect: { pbr: {} } });

function pathNow() { return (L.env.requestpath || []).join('/'); }

return baseclass.extend({
	__init__: function() {
		var self = this, p = pathNow();
		this.page = /^admin\/services\/pbr/.test(p) ? 'pbr'
			: /^admin\/vpn\/openvpn/.test(p) ? 'ovpn' : null;
		if (!this.page) return;
		this.sources = [];
		var prep = this.page === 'pbr' ? this.loadPbr() : Promise.resolve();
		prep.then(function() {
			new MutationObserver(function() { self.scan(); }).observe(document.body, { childList: true, subtree: true });
			self.scan();
		});
	},

	/* datos para las ayudas de pbr: protocolo de cada interfaz, redes y equipos conocidos */
	loadPbr: function() {
		var self = this;
		return Promise.all([
			L.resolveDefault(uci.load('network'), null),
			L.resolveDefault(uci.load('pbr'), null),
			L.resolveDefault(network.getNetworks(), []),
			L.resolveDefault(cui.clientNames(), {}),
			L.resolveDefault(callPbrSupport('pbr'), {})
		]).then(function(r) {
			var sup = r[4] || {};
			self.nftset = !!sup.dnsmasq_nftset_support;
			self.pbrOn = uci.get('pbr', 'config', 'enabled') === '1';
			var src = [];
			/* solo redes que enruta este router: dirección fija propia, sin puerta de enlace y fuera de un relé */
			var relayed = [];
			uci.sections('network', 'interface').forEach(function(s) { if (s.proto === 'relay') relayed = relayed.concat(s.network || []); });
			self.relayed = relayed;
			(r[2] || []).forEach(function(n) {
				var a = n.getIPAddrs()[0], nm = n.getName();
				if (!a || nm === 'loopback' || n.getProtocol() !== 'static' || uci.get('network', nm, 'gateway') || relayed.indexOf(nm) >= 0) return;
				var ip = a.split('/')[0], len = +a.split('/')[1];
				if (!len) return;
				var m = (0xffffffff << (32 - len)) >>> 0, x = (cui.ip2n(ip) & m) >>> 0;
				var net = [ x >>> 24, (x >> 16) & 255, (x >> 8) & 255, x & 255 ].join('.') + '/' + len;
				src.push({ label: _('Red %s (%s)').format(n.getName(), net), value: net, hint: _('Todos los equipos de la red %s').format(n.getName()) });
			});
			var names = r[3] || {};
			Object.keys(names).sort(function(a, b) { return String(names[a]).localeCompare(String(names[b])); }).forEach(function(mac) {
				src.push({ label: names[mac], value: mac, hint: _('Equipo %s (%s)').format(names[mac], mac) });
			});
			self.sources = src;
		});
	},

	scan: function() {
		if (this.busy) return;
		this.busy = true;
		try {
			if (this.page === 'pbr') this.scanPbr();
			else if (this.page === 'ovpn') this.scanOvpn();
		} finally { this.busy = false; }
	},

	/* --- Rutas por directiva -------------------------------------------------------------- */
	scanPbr: function() {
		var view = document.getElementById('view'), self = this;
		var cfgMap = view && view.querySelector('.cbi-map');
		if (cfgMap && !view.querySelector('.c-vh-pbr')) {
			var parts = [
				_('Sirve para que solo ciertos equipos, o solo cierto tráfico, salgan por una VPN u otra salida, mientras el resto sigue por la conexión normal. Cada política responde a cuatro preguntas:'),
				{ steps: [
					[ _('Fuente'), _('qué equipos (una IP, una subred o una MAC). Vacío: todos.') ],
					[ _('Destino'), _('todo el tráfico o solo hacia ciertos dominios, IP o puertos.') ],
					[ _('Interfaz'), _('por dónde sale: un túnel VPN o «wan» (Internet sin VPN).') ],
					[ _('Alternativa'), _('«Aplicación estricta» decide si, cuando la VPN se cae, ese tráfico se bloquea o sale sin VPN.') ]
				] }
			];
			if (this.relayed && this.relayed.length) parts.push({ warn: relayWarn(this.relayed) });
			if (!this.pbrOn) parts.push({ note: _('El servicio está apagado. Cuando tengas las políticas listas, pulsa «Activar» y después «Iniciar» en Control de servicio.') });
			if (!this.nftset) parts.push({ note: _('Las políticas por nombre de dominio necesitan el paquete dnsmasq-full, que aún no está instalado (ahora hay dnsmasq básico). Las de IP, subred y MAC funcionan ya.') });
			var top = view.firstElementChild || cfgMap;
			top.insertBefore(H.intro('c-vh-pbr', _('Rutas por directiva: elige por dónde sale cada tráfico'), parts), top.firstChild);
		}

		/* ajustes del servicio (en la página) */
		document.querySelectorAll('#view .cbi-value[id^="cbi-pbr-config-"]').forEach(function(row) {
			var n = row.dataset.name;
			if (n === 'strict_enforcement') H.choiceField(row, STRICT, PBR_SUB[n]);
			else if (/_dscp$/.test(n)) H.subtitle(row, _('Etiqueta de prioridad (DSCP, de 1 a 63) para el tráfico que sale por «%s». Normalmente vacío.').format(n.replace(/_dscp$/, '')));
			else H.subtitle(row, PBR_SUB[n]);
		});

		/* diálogo de una política, una política DNS o un archivo incluido */
		var modal = document.querySelector('#modal_overlay .modal');
		if (!modal || !modal.querySelector('[id^="cbi-pbr-"]')) return;
		var isDns = !!modal.querySelector('.cbi-value[data-name="dest_dns"]');
		if (!isDns && modal.querySelector('.cbi-value[data-name="interface"]') && !modal.querySelector('.c-vh-pol')) {
			var first = modal.querySelector('.cbi-section .cbi-value');
			if (first) first.parentNode.insertBefore(H.intro('c-vh-pol', _('Cómo rellenar esta política'), [
				_('Rellena el nombre, elige la interfaz de salida y al menos una fuente o un destino. Lo que dejes vacío significa «cualquiera».')
			]), first);
		}
		modal.querySelectorAll('.cbi-value[data-name]').forEach(function(row) {
			var n = row.dataset.name;
			if (n === 'interface') return self.ifaceField(row);
			if (n === 'proto') return H.choiceField(row, PROTO, PBR_SUB.proto);
			if (n === 'chain') {
				row.querySelectorAll('select option').forEach(function(o) {
					var c = CHAIN[o.value || 'prerouting'];
					if (c && !o.dataset.cVh) { o.dataset.cVh = '1'; o.text = c.name + ' (' + (o.value || 'prerouting') + ')'; }
				});
				return H.choiceField(row, function(v) { return CHAIN[v || 'prerouting']; }, PBR_SUB.chain);
			}
			H.subtitle(row, (isDns && PBR_SUB['dns:' + n]) || PBR_SUB[n]);
			if (n === 'src_addr') self.sourcePicker(row);
			if (n === 'dest_addr') self.destGuide(row);
		});
	},

	/* Interfaz: explica cada salida según su protocolo */
	ifaceField: function(row) {
		var self = this;
		H.choiceField(row, function(v, opt) {
			if (v === 'ignore') return { name: _('Ignorar'), tag: _('Excepción'), what: _('El tráfico sigue las rutas normales sin que esta política lo cambie.'), when: _('Para hacer excepciones antes de otras políticas (por ejemplo, la red local).') };
			if (v === 'wan' || v === 'wan6') return { name: 'Internet (' + v + ')', tag: _('Sin VPN'), what: _('Sale por la conexión normal de este router.'), when: _('Para sacar algo de la VPN cuando el resto va por ella.') };
			var proto = v ? uci.get('network', v, 'proto') : null;
			if (proto === 'wireguard') return { name: v, tag: _('Túnel WireGuard'), what: _('Envía este tráfico por el túnel VPN «%s».').format(v), when: _('Elígelo para que la fuente o el destino salgan por esa VPN.') };
			if (/^(tun|tap|ovpn)/.test(v) || proto === 'openvpn') return { name: v, tag: _('Túnel OpenVPN'), what: _('Envía este tráfico por la VPN OpenVPN «%s».').format(v), when: _('Elígelo para que la fuente o el destino salgan por esa VPN.') };
			if (!v) return null;
			return { name: (opt && opt.text) || v, tag: _('Salida'), what: _('Otra salida de este router.') };
		}, PBR_SUB.interface);
		/* sin túneles todavía: explicarlo */
		var sel = row.querySelector('select'), field = row.querySelector('.cbi-value-field');
		if (sel && field && !field.querySelector('.c-vh-notun')) {
			var hasTun = Array.prototype.some.call(sel.options, function(o) {
				var pr = uci.get('network', o.value, 'proto');
				return pr === 'wireguard' || pr === 'openvpn' || /^(tun|tap)/.test(o.value);
			});
			if (!hasTun) field.appendChild(E('p', { 'class': 'c-ifh-when c-vh-notun' }, [ _('Aún no hay ningún túnel VPN. Crea uno en Ajustes → VPN y aparecerá en esta lista.') ]));
		}
	},

	/* Fuente: botones para añadir redes y equipos conocidos */
	sourcePicker: function(row) {
		var field = row.querySelector('.cbi-value-field'), input = row.querySelector('input');
		if (!field || !input || field.dataset.cVhSrc) return;
		field.dataset.cVhSrc = '1';
		var nets = this.sources.filter(function(s) { return /\//.test(s.value); });
		var devs = this.sources.filter(function(s) { return !/\//.test(s.value); });
		var pick = function(v) { H.appendToken(input, v); };
		if (!nets.length) field.appendChild(E('p', { 'class': 'c-ifh-box c-ifh-warn' }, [
			_('Ahora mismo ninguna red de este router tiene subred propia que él mismo enrute (las redes salen por otro router o van por un relé), así que una fuente por equipo o red no tendrá efecto. Deja la fuente vacía y elige «El propio router» en Cadena, o crea aquí una red propia.')
		]));
		if (nets.length) field.appendChild(H.chips(_('Añadir red:'), nets, pick));
		if (devs.length) {
			var box = H.chips(_('Añadir equipo:'), devs.slice(0, 8), pick);
			if (devs.length > 8) {
				var more = E('button', { 'type': 'button', 'class': 'c-ifh-chip c-ifh-chip-more' }, [ _('+%s más').format(devs.length - 8) ]);
				more.addEventListener('click', function() {
					more.remove();
					devs.slice(8).forEach(function(d) {
						var b = E('button', { 'type': 'button', 'class': 'c-ifh-chip', 'title': d.hint }, [ d.label ]);
						b.addEventListener('click', function() { pick(d.value); });
						box.appendChild(b);
					});
				});
				box.appendChild(more);
			}
			field.appendChild(box);
		}
	},

	/* Destino: tipo (todo / dominio / IP / región) con la explicación de cada uno */
	destGuide: function(row) {
		var field = row.querySelector('.cbi-value-field'), input = row.querySelector('input'), self = this;
		if (!field || !input || field.querySelector('.c-vh-dest')) return;
		var seg = E('div', { 'class': 'c-vh-seg', 'role': 'tablist' });
		var box = E('div', { 'class': 'c-ifh-box c-vh-dest' });
		var current = function() {
			var v = input.value.trim();
			if (!v) return 'all';
			return v.split(/\s+/).every(function(t) { return /^[0-9.:\/a-f]+$/i.test(t) && /[0-9]/.test(t) && !/[g-z]/i.test(t); }) ? 'ip' : 'domain';
		};
		var chosen = null;
		var paint = function() {
			var k = chosen || current(), d = DEST.filter(function(x) { return x.k === k; })[0];
			seg.querySelectorAll('button').forEach(function(b) { b.classList.toggle('active', b.dataset.k === k); b.setAttribute('aria-selected', b.dataset.k === k); });
			box.innerHTML = '';
			box.appendChild(E('p', {}, [ d.what ]));
			if (k === 'domain' && !self.nftset) box.appendChild(E('p', { 'class': 'c-ifh-warn' }, [ _('Este router aún no puede aplicar reglas por dominio: falta el paquete dnsmasq-full. Usa IP o subredes, o instala ese paquete.') ]));
		};
		DEST.forEach(function(d) {
			var b = E('button', { 'type': 'button', 'class': 'c-vh-seg-opt', 'data-k': d.k, 'role': 'tab' }, [ d.name ]);
			b.addEventListener('click', function() {
				chosen = d.k;
				if (d.k === 'all' && input.value) { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); }
				if (d.k === 'domain' || d.k === 'ip') { input.placeholder = d.example; input.focus(); }
				paint();
			});
			seg.appendChild(b);
		});
		input.addEventListener('input', function() { chosen = null; paint(); });
		field.insertBefore(seg, field.firstChild);
		field.appendChild(box);
		paint();
	},

	/* --- OpenVPN (páginas Lua) ------------------------------------------------------------- */
	scanOvpn: function() {
		var p = pathNow(), self = this;
		var map = document.getElementById('cbi-openvpn');
		if (p === 'admin/vpn/openvpn' && map && !document.querySelector('.c-vh-ovpn')) {
			map.parentNode.insertBefore(H.intro('c-vh-ovpn', _('OpenVPN: cliente o servidor'), [
				{ cols: [
					[ _('Conectarte a un proveedor VPN (cliente)'), [
						_('En «Carga del archivo de configuración OVPN», escribe un nombre sin espacios y elige el archivo .ovpn del proveedor.'),
						_('Pulsa «Cargar»: aparece en la lista de instancias.'),
						_('Si el proveedor pide usuario y contraseña, edita la instancia y añádelos.'),
						_('Márcala como activada e iníciala. Para que solo algunos equipos o destinos vayan por ella, usa Enrutamiento → Rutas por directiva.')
					] ],
					[ _('Entrar a casa desde fuera (servidor)'), [
						_('WireGuard es más sencillo y rápido: úsalo si puedes (Ajustes → VPN → Resumen).'),
						_('Si necesitas OpenVPN, elige la plantilla «Servidor para varios usuarios», ponle nombre y añádela.'),
						_('Hacen falta certificados (autoridad, servidor y uno por cliente), que se crean aparte con easy-rsa.'),
						_('Si este router está detrás de otro, reenvía en ese router el puerto 1194/udp hacia la IP de este.')
					] ]
				] },
				{ note: _('sample_server, sample_client y custom_config son ejemplos que trae el paquete: están desactivados y no hacen nada. Puedes borrarlos o usarlos como base.') }
			]), map);
		}
		var sel = document.getElementById('instance_template');
		if (sel && !sel.dataset.cVh) {
			sel.dataset.cVh = '1';
			var box = E('div', { 'class': 'c-ifh-box c-vh-tpl' });
			var paint = function() {
				var t = OVPN_TPL[sel.value];
				box.innerHTML = '';
				box.hidden = !t;
				if (!t) return;
				box.appendChild(E('div', { 'class': 'c-ifh-box-head' }, [ E('strong', {}, [ t.name ]), E('span', { 'class': 'c-ifh-tag' }, [ t.tag ]) ]));
				box.appendChild(E('p', {}, [ t.what ]));
			};
			sel.addEventListener('change', paint);
			var div = document.getElementById('div_add');
			(div || sel.parentNode).appendChild(box);
			Array.prototype.forEach.call(sel.options, function(o) { if (OVPN_TPL[o.value]) o.text = OVPN_TPL[o.value].name; });
			paint();
		}
		var up = document.getElementById('div_upload');
		if (up && !up.querySelector('.c-vh-up')) up.appendChild(E('p', { 'class': 'c-ifh-when c-vh-up' }, [ _('El nombre de la instancia solo admite letras, números y «_». El archivo .ovpn lo da tu proveedor VPN.') ]));

		/* editor de una instancia (básico / avanzado) */
		var names = Object.keys(OVPN_SUB);
		document.querySelectorAll('.cbi-value[id^="cbi-openvpn-"]').forEach(function(row) {
			var n = H.rowName(row, names);
			if (n) H.subtitle(row, OVPN_SUB[n]);
		});
		if (/^admin\/vpn\/openvpn\/(basic|advanced)\//.test(p) && !document.querySelector('.c-vh-ovpn-ed')) {
			var sec = document.querySelector('.cbi-map');
			if (sec) sec.parentNode.insertBefore(H.intro('c-vh-ovpn-ed', _('Editar instancia OpenVPN'), [
				_('Cada campo vacío usa el valor por defecto. En un cliente importa sobre todo el servidor (remote), el puerto, el protocolo y los certificados; en un servidor, la subred VPN (server) y los certificados.')
			]), sec);
		}
	}
});

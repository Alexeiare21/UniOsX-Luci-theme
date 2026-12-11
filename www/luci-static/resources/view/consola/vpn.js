'use strict';
'require view';
'require rpc';
'require poll';
'require uci';
'require network';
'require consola.ui as cui';
'require consola.help as H';

/*
 * luci-theme-consola — Ajustes → VPN → Resumen
 *
 * Punto de partida de todo lo de VPN, ordenado como lo plantea una consola de red moderna:
 *   - Servidor VPN: WireGuard (recomendado) y OpenVPN, con lo que hay configurado;
 *   - Cliente VPN: túneles con los que este router sale a otra red o a un proveedor VPN;
 *   - Sitio a sitio: WireGuard u OpenVPN entre dos routers;
 *   - Aplicar una VPN a equipos o destinos: Rutas por directiva (pbr).
 * No cambia nada por sí misma: los botones llevan a la página donde se crea cada cosa
 * (WireGuard abre «Añadir nueva interfaz» ya rellenado, vía consola.ifhelp).
 * Solo WireGuard y OpenVPN: L2TP e IPsec (strongSwan) se desinstalaron a petición del usuario.
 */

var callSvc = rpc.declare({ object: 'service', method: 'list', params: [ 'name' ], expect: { '': {} } });
var callProtos = rpc.declare({ object: 'network', method: 'get_proto_handlers', expect: { '': {} } });

var SAMPLES = /^(sample_server|sample_client|custom_config)$/;

function hasPeerEndpoint(iface) {
	return uci.sections('network', 'wireguard_' + iface).some(function(p) { return !!p.endpoint_host && p.disabled !== '1'; });
}

function peers(iface) {
	return uci.sections('network', 'wireguard_' + iface).filter(function(p) { return p.disabled !== '1'; });
}

return view.extend({
	load: function() {
		return Promise.all([
			uci.load('network'),
			L.resolveDefault(uci.load('openvpn'), null),
			L.resolveDefault(uci.load('pbr'), null),
			L.resolveDefault(callProtos(), null)
		]);
	},

	/* túneles configurados, clasificados en servidores y clientes */
	collect: function() {
		var servers = [], clients = [];
		uci.sections('network', 'interface').forEach(function(s) {
			var n = s['.name'], pr = s.proto;
			if (pr === 'wireguard') {
				var ps = peers(n);
				/* recién creada y sin rellenar: aún no se sabe si será servidor o cliente */
				var pending = !s.listen_port && !ps.length;
				if (pending)
					(/serv/i.test(n) ? servers : clients).push({ name: n, type: 'WireGuard', port: '', addr: _('Sin terminar de configurar'), server: '', users: 0, iface: n, disabled: s.disabled === '1' });
				else if (s.listen_port && !hasPeerEndpoint(n))
					servers.push({ name: n, type: 'WireGuard', port: s.listen_port + '/udp', addr: [].concat(s.addresses || []).join(', '), users: ps.length, iface: n, disabled: s.disabled === '1' });
				else
					clients.push({ name: n, type: 'WireGuard', addr: [].concat(s.addresses || []).join(', '), server: ps[0] ? ps[0].endpoint_host : '', port: ps[0] ? ps[0].endpoint_port || '51820' : '', iface: n, disabled: s.disabled === '1' });
			}
		});
		(uci.sections('openvpn', 'openvpn') || []).forEach(function(s) {
			var n = s['.name'], on = s.enabled === '1';
			if (SAMPLES.test(n) && !on) return;
			var isServer = !!(s.server || s.server_bridge) && s.client !== '1';
			var o = { name: n, type: 'OpenVPN', port: (s.port || '1194') + '/' + (s.proto || 'udp'), addr: s.server || s.ifconfig || '', server: [].concat(s.remote || [])[0] || (s.config ? _('archivo .ovpn') : ''), ovpn: n, disabled: !on };
			(isServer ? servers : clients).push(o);
		});
		return { servers: servers, clients: clients };
	},

	render: function(loaded) {
		var data = this.collect(), self = this;
		this.data = data;
		var protos = loaded && loaded[3];
		var missing = protos ? [ [ 'wireguard', 'WireGuard' ] ].filter(function(p) { return !protos[p[0]]; }).map(function(p) { return p[1]; }) : [];
		/* redes extendidas con relayd y la IP de este router, para los avisos de «Antes de empezar» */
		var relayed = [];
		uci.sections('network', 'interface').forEach(function(s) { if (s.proto === 'relay') relayed = relayed.concat(s.network || []); });
		var rq = relayed.map(function(n) { return _('«%s»').format(n); });
		var rlist = rq.length > 1 ? rq.slice(0, -1).join(', ') + ' ' + _('y') + ' ' + rq[rq.length - 1] : rq[0];
		var lanIP = String([].concat(uci.get('network', 'lan', 'ipaddr') || [])[0] || '').split('/')[0];
		var before = [];
		if (rq.length) before.push({ warn: _('%s en modo relé: el tráfico de sus equipos atraviesa este router, pero el relé lo envía siempre al router de arriba con reglas propias. Una VPN de cliente creada aquí afecta al propio router y a las redes que este router enrute con subred propia, no a los equipos de %s (para ellos, configúrala en el router de arriba o crea aquí una red propia).').format(rq.length > 1 ? _('Las redes %s se extienden').format(rlist) : _('La red %s se extiende').format(rlist), rlist) });
		before.push({ note: _('Para un servidor: si este router no recibe Internet directamente (está detrás de otro router), en ese router hay que reenviar el puerto de la VPN hacia la IP de este%s. Si tu IP pública cambia, conviene un nombre DDNS.').format(lanIP ? ' (' + lanIP + ')' : '') });

		var wgServers = data.servers.filter(function(s) { return s.type === 'WireGuard'; }).length;
		var ovServers = data.servers.filter(function(s) { return s.type === 'OpenVPN'; }).length;
		/* nombre libre: si «wg_servidor» ya existe, propone «wg_servidor2», etc. */
		var taken = uci.sections('network').map(function(s) { return s['.name']; });
		var addUrl = function(proto, name) {
			for (var i = 2, n = name; taken.indexOf(n) >= 0; i++) n = name + i;
			return L.url('admin/network/network') + '#c-add=' + proto + ':' + n;
		};
		var btn = function(label, href, primary) {
			return E('a', { 'class': 'btn cbi-button ' + (primary ? 'cbi-button-action' : 'cbi-button-neutral'), 'href': href }, [ label ]);
		};
		var state = function(n, one, many) {
			return E('span', { 'class': 'c-pill' + (n ? ' ok' : '') }, [ n ? n + ' ' + (n === 1 ? one : many) : _('Ninguno') ]);
		};
		var typeCard = function(o) {
			return E('div', { 'class': 'c-vpn-type' + (o.rec ? ' rec' : '') }, [
				E('div', { 'class': 'c-vpn-type-head' }, [ E('strong', {}, [ o.name ]), o.tag ? E('span', { 'class': 'c-ifh-tag' }, [ o.tag ]) : '' ]),
				E('p', {}, [ o.what ]),
				E('p', { 'class': 'c-ifh-when' }, [ o.when ]),
				E('div', { 'class': 'c-vpn-type-foot' }, [ o.state || '', E('span', { 'class': 'c-vpn-actions' }, o.actions) ])
			]);
		};
		var sec = function(title, descr, nodes) {
			return E('section', { 'class': 'c-vpn-sec' }, [ E('h3', {}, [ title ]), descr ? E('p', { 'class': 'c-vpn-descr' }, [ descr ]) : '' ].concat(nodes));
		};

		this.srvBody = E('tbody');
		this.cliBody = E('tbody');

		var pbrOn = uci.get('pbr', 'config', 'enabled') === '1';
		var pols = (uci.sections('pbr', 'policy') || []).filter(function(p) { return p.enabled !== '0'; });
		var tunNames = data.clients.map(function(c) { return c.iface || c.ovpn; });
		var vpnPols = pols.filter(function(p) { return tunNames.indexOf(p.interface) >= 0; });

		var root = E('div', { 'class': 'c-vpn' }, [
			E('h2', { 'name': 'content' }, [ 'VPN' ]),
			E('p', { 'class': 'cbi-map-descr' }, [ _('Un túnel cifrado entre este router y otro equipo. Como servidor deja entrar a tus equipos desde fuera; como cliente hace que el tráfico salga por otra red o por un proveedor VPN.') ]),
			H.intro('c-vpn-relay', _('Antes de empezar'), before.concat(missing.length ? [ { warn: _('Falta un paso: %s%s, pero el router solo carga los protocolos nuevos al reiniciarse. Hasta entonces no aparecen en «Añadir nueva interfaz». Reinicia en un momento tranquilo (Sistema → Copias y firmware → Reiniciar): la red se corta un par de minutos.').format(missing.join(' ' + _('y') + ' '), missing.length > 1 ? (' ' + _('están instalados')) : (' ' + _('está instalado'))) } ] : [])),

			sec(_('Servidor VPN'), _('Deja que móviles, portátiles u otros routers se conecten a tu red desde Internet.'), [
				E('div', { 'class': 'c-vpn-types' }, [
					typeCard({ name: 'WireGuard', tag: _('Recomendado'), rec: true,
						what: _('Rápido, moderno y fácil: cada equipo recibe su propio código QR para la app WireGuard.'),
						when: _('La mejor opción para casi todo: móviles, portátiles y otros routers.'),
						state: state(wgServers, 'servidor', 'servidores'),
						actions: [ btn(_('Crear servidor WireGuard'), addUrl('wireguard', 'wg_servidor'), true) ] }),
					typeCard({ name: 'OpenVPN', tag: _('Muy compatible'),
						what: _('Funciona en casi cualquier sistema, pero necesita certificados y es más lento en este router.'),
						when: _('Si un equipo o una red no admiten WireGuard.'),
						state: state(ovServers, 'servidor', 'servidores'),
						actions: [ btn(_('Abrir OpenVPN'), L.url('admin/vpn/openvpn')) ] })
				]),
				E('div', { 'class': 'c-ctable-wrap' }, [ E('table', { 'class': 'c-ctable c-ctable-static' }, [
					E('thead', {}, [ E('tr', {}, [ _('Nombre'), _('Tipo'), _('Puerto'), _('Subred del túnel'), _('Clientes'), _('Estado'), '' ].map(function(c) { return E('th', {}, [ c ]); })) ]),
					this.srvBody
				]) ])
			]),

			sec(_('Cliente VPN'), _('Conecta este router a un proveedor VPN o a la VPN de otra red.'), [
				E('div', { 'class': 'c-vpn-bar' }, [
					btn(_('Crear cliente WireGuard'), addUrl('wireguard', 'vpn_cliente'), true),
					btn(_('Cargar archivo .ovpn'), L.url('admin/vpn/openvpn'))
				]),
				E('p', { 'class': 'c-ifh-when' }, [ _('WireGuard: crea la interfaz y pulsa «Importar configuración» para pegar el .conf del proveedor. OpenVPN: sube el .ovpn que te da el proveedor en su página.') ]),
				E('div', { 'class': 'c-ctable-wrap' }, [ E('table', { 'class': 'c-ctable c-ctable-static' }, [
					E('thead', {}, [ E('tr', {}, [ _('Nombre'), _('Tipo'), _('IP del túnel'), _('Servidor'), _('Puerto'), '↓ / ↑', _('Activa desde hace'), _('Estado'), '' ].map(function(c) { return E('th', {}, [ c ]); })) ]),
					this.cliBody
				]) ])
			]),

			sec(_('Sitio a sitio'), _('Une de forma permanente esta red con la de otra casa u oficina, como si fueran una sola.'), [
				E('div', { 'class': 'c-vpn-types' }, [
					typeCard({ name: _('WireGuard entre routers'), tag: _('Sencillo'),
						what: _('Un router hace de servidor y el otro de cliente; en «IP permitidas» de cada par pones la red del otro lado.'),
						when: _('Si los dos extremos son OpenWrt u otro equipo con WireGuard.'),
						actions: [ btn(_('Crear túnel WireGuard'), addUrl('wireguard', 'wg_sitio'), true) ] }),
					typeCard({ name: _('OpenVPN entre routers'), tag: _('Compatible'),
						what: _('Un router usa la plantilla «Servidor sencillo punto a punto» y el otro «Cliente sencillo punto a punto»; los dos comparten una clave estática.'),
						when: _('Si el otro extremo no tiene WireGuard pero sí OpenVPN.'),
						actions: [ btn(_('Abrir OpenVPN'), L.url('admin/vpn/openvpn')) ] })
				])
			]),

			sec(_('Enviar equipos o destinos por una VPN'), _('Decide qué tráfico usa cada VPN: todo, solo algunos equipos o solo ciertos destinos (dominios o IP). Si la VPN se cae, puedes bloquear ese tráfico para que no salga sin protección.'), [
				E('div', { 'class': 'c-vpn-pbr' }, [
					E('div', {}, [
						E('span', { 'class': 'c-pill' + (pbrOn ? ' ok' : '') }, [ pbrOn ? _('Servicio activo') : _('Servicio apagado') ]),
						' ',
						E('span', { 'class': 'c-vpn-muted' }, [ pols.length + (pols.length === 1 ? (' ' + _('política activa')) : (' ' + _('políticas activas'))) + (vpnPols.length ? _(', %s hacia una VPN').format(vpnPols.length) : '') ])
					]),
					btn(_('Abrir Rutas por directiva'), L.url('admin/services/pbr'), true)
				])
			])
		]);

		this.paintTables();
		this.refresh();
		poll.add(L.bind(this.refresh, this), cui.interval());
		return root;
	},

	row: function(cells, tun) {
		return E('tr', { 'data-tun': tun || '' }, cells.map(function(c) { return E('td', {}, [ c == null || c === '' ? '–' : c ]); }));
	},

	paintTables: function() {
		var d = this.data, self = this;
		var edit = function(o) {
			return E('a', { 'class': 'c-link', 'href': o.ovpn ? L.url('admin/vpn/openvpn/basic', o.ovpn) : L.url('admin/network/network') }, [ o.ovpn ? _('Editar') : _('Editar en Interfaces') ]);
		};
		this.srvBody.innerHTML = '';
		if (!d.servers.length) this.srvBody.appendChild(E('tr', { 'class': 'c-empty' }, [ E('td', { 'colspan': 7 }, [ _('Aún no hay ningún servidor VPN. Crea uno con los botones de arriba.') ]) ]));
		d.servers.forEach(function(s) {
			self.srvBody.appendChild(self.row([ E('strong', {}, [ s.name ]), s.type, s.port, s.addr, s.users != null ? String(s.users) : '', E('span', { 'class': 'c-pill', 'data-st': s.iface || s.ovpn }, [ s.disabled ? _('Desactivado') : '…' ]), edit(s) ], s.iface || s.ovpn));
		});
		this.cliBody.innerHTML = '';
		if (!d.clients.length) this.cliBody.appendChild(E('tr', { 'class': 'c-empty' }, [ E('td', { 'colspan': 9 }, [ _('Aún no hay ningún cliente VPN. Crea uno con los botones de arriba.') ]) ]));
		d.clients.forEach(function(c) {
			self.cliBody.appendChild(self.row([ E('strong', {}, [ c.name ]), c.type, c.addr, c.server, c.port, E('span', { 'data-rx': c.iface || c.ovpn }, [ '–' ]), E('span', { 'data-up': c.iface || c.ovpn }, [ '–' ]), E('span', { 'class': 'c-pill', 'data-st': c.iface || c.ovpn }, [ c.disabled ? _('Desactivado') : '…' ]), edit(c) ], c.iface || c.ovpn));
		});
	},

	/* estado de cada túnel: interfaces WireGuard e instancias OpenVPN */
	refresh: function() {
		var self = this;
		return Promise.all([
			L.resolveDefault(network.getNetworks(), []),
			L.resolveDefault(callSvc('openvpn'), {})
		]).then(function(r) {
			var nets = {}, ovpn = ((r[1] || {}).openvpn || {}).instances || {};
			(r[0] || []).forEach(function(n) { nets[n.getName()] = n; });
			var all = self.data.servers.concat(self.data.clients);
			all.forEach(function(t) {
				var key = t.iface || t.ovpn, st = document.querySelector('[data-st="' + key + '"]');
				if (!st || t.disabled) return;
				var up = false, uptime = null, rx = null, tx = null;
				if (t.iface && nets[key]) {
					var n = nets[key], dev = n.getL3Device();
					up = n.isUp();
					uptime = up ? n.getUptime() : null;
					if (dev) { rx = dev.getRXBytes(); tx = dev.getTXBytes(); }
				}
				else if (t.ovpn) up = !!(ovpn[key] && ovpn[key].running);
				st.className = 'c-pill' + (up ? ' ok' : ' err');
				st.textContent = up ? _('Conectado') : _('Sin conexión');
				var rxEl = document.querySelector('[data-rx="' + key + '"]'), upEl = document.querySelector('[data-up="' + key + '"]');
				if (rxEl) rxEl.textContent = rx != null ? cui.fmtBytes(rx) + ' / ' + cui.fmtBytes(tx) : '–';
				if (upEl) upEl.textContent = uptime ? cui.fmtDur(uptime) : '–';
			});
		});
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});

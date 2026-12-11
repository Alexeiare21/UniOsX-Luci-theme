'use strict';
'require view';
'require rpc';
'require poll';
'require uci';
'require fs';
'require consola.ui as cui';

/*
 * luci-theme-consola — Ajustes → Red → Internet
 *
 * Por dónde sale cada red a Internet:
 *   - la conexión propia del router (la interfaz con la ruta por defecto);
 *   - los enlaces WiFi cliente que relayd usa para extender una red (proto 'relay');
 *   - el puerto WAN, aunque no tenga cable.
 * Con una prueba de conexión (ping y DNS) desde el propio router.
 */

var callIfDump  = rpc.declare({ object: 'network.interface', method: 'dump', expect: { 'interface': [] } });
var callWifi    = rpc.declare({ object: 'luci-rpc', method: 'getWirelessDevices', expect: { '': {} } });
var callNetDevs = rpc.declare({ object: 'luci-rpc', method: 'getNetworkDevices', expect: { '': {} } });
var callAssoc   = rpc.declare({ object: 'iwinfo', method: 'assoclist', params: [ 'device' ], expect: { results: [] } });

var COLS = [ _('Conexión'), _('Estado'), _('Tipo'), _('Uso'), _('Dirección IP'), _('Puerta de enlace'), 'DNS', _('Latencia'), _('Activa desde hace') ];

var TEST_HOST = '1.1.1.1', TEST_NAME = 'openwrt.org';

function ping(host) {
	return fs.exec('/bin/ping', [ '-c', '3', '-W', '2', '-w', '4', '-q', host ]).then(function(r) {
		var out = (r && r.stdout) || '';
		var rx = /(\d+) packets received/.exec(out), avg = /= [\d.]+\/([\d.]+)\//.exec(out);
		return { ok: !!(rx && +rx[1] > 0), ms: avg ? +avg[1] : null, loss: /(\d+)% packet loss/.test(out) ? +/(\d+)% packet loss/.exec(out)[1] : null };
	}).catch(function(e) { return { ok: false, err: e.message }; });
}

function lookup(name) {
	var t0 = Date.now();
	return fs.exec('/usr/bin/nslookup', [ name ]).then(function(r) {
		var out = (r && r.stdout) || '';
		var addrs = (out.split(/Name:/)[1] || '').match(/Address(?: \d+)?:\s*([0-9a-f.:]+)/gi) || [];
		return { ok: addrs.length > 0, ms: Date.now() - t0, addr: addrs.length ? addrs[0].replace(/^Address(?: \d+)?:\s*/i, '') : null };
	}).catch(function(e) { return { ok: false, err: e.message }; });
}

function addr(i) {
	var a = (i['ipv4-address'] || [])[0];
	return a ? a.address + '/' + a.mask : null;
}

function defRoute(i) {
	var r = (i.route || []).concat((i.inactive || {}).route || []).filter(function(r) { return r.target === '0.0.0.0' && r.mask === 0; })[0];
	return r ? r.nexthop : null;
}

function msTxt(t) {
	if (!t) return null;
	if (t.running) return _('Probando…');
	if (!t.ok) return _('Sin respuesta');
	return t.ms != null ? (t.ms < 10 ? t.ms.toFixed(1) : Math.round(t.ms)) + ' ms' : _('Responde');
}

return view.extend({
	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	rows: [],
	selected: null,
	tests: {},          /* host -> resultado de ping */
	dns: null,
	testing: false,

	load: function() {
		return uci.load('network').catch(function() {});
	},

	refresh: function() {
		return Promise.all([
			L.resolveDefault(callIfDump(), []),
			L.resolveDefault(callWifi(), {}),
			L.resolveDefault(callNetDevs(), {}),
			cui.entrada()
		]).then(L.bind(function(r) {
			var ifaces = r[0] || [], wifi = r[1] || {}, devs = r[2] || {};
			var ent = r[3];
			var byName = {};
			ifaces.forEach(function(i) { byName[i.interface] = i; });

			/* enlaces WiFi cliente */
			var stas = {};
			Object.keys(wifi).forEach(function(radio) {
				(wifi[radio].interfaces || []).forEach(function(w) {
					if (w.config && w.config.mode === 'sta' && w.ifname)
						L.toArray(w.config.network).forEach(function(n) { stas[n] = { ifname: w.ifname, ssid: w.config.ssid, iw: w.iwinfo || {}, disabled: w.config.disabled === '1' }; });
				});
			});

			return Promise.all(Object.keys(stas).map(function(n) {
				return L.resolveDefault(callAssoc(stas[n].ifname), []).then(function(a) { stas[n].ap = (a || [])[0] || null; });
			})).then(L.bind(function() {
				this.rows = this.model(byName, stas, devs, ent);
				this.paint();
			}, this));
		}, this));
	},

	model: function(byName, stas, devs, ent) {
		var rows = [], used = {};

		/* relés: red local <- enlace WiFi */
		var relays = {};
		(uci.sections('network', 'interface') || []).forEach(function(s) {
			if (s.proto !== 'relay') return;
			var nets = L.toArray(s.network);
			nets.forEach(function(n) { if (stas[n]) relays[n] = { local: nets.filter(function(x) { return x !== n; }), gateway: s.gateway, name: s['.name'] }; });
		});

		/* 1. conexión propia del router: la interfaz con la ruta por defecto de menor métrica */
		var main = function(i) { return (i.route || []).filter(function(r) { return r.target === '0.0.0.0' && r.mask === 0 && !r.table; })[0]; };
		Object.keys(byName).filter(function(n) { return n !== 'loopback' && byName[n].up && main(byName[n]); }).sort(function(a, b) {
			return (byName[a].metric || 0) - (byName[b].metric || 0);
		}).slice(0, 1).forEach(function(n) {
			var i = byName[n], gw = main(i);
			used[n] = true;
			var dev = devs[i.l3_device || i.device] || {}, cab = ent && n === (ent.modo === 'cable' ? 'entrada' : 'wan');
			rows.push({
				id: n, kind: 'router', name: _('Conexión del router'), iface: n,
				up: true, state: _('Conectado'),
				type: cab ? cui.entradaTxt(ent) : stas[n] ? 'WiFi' : (n === 'wan' ? _('Puerto WAN') : _('Red local (%s)').format(n)),
				use: cab ? _('Salida del router y de la red %s%s').format(ent.local, ent.modo === 'cable' ? (' ' + _('(relé)')) : '') : _('Ruta por defecto del router: actualizaciones, hora, DNS'),
				cable: cab ? ent : null,
				ip: addr(i), gw: gw.nexthop, dns: (i['dns-server'] || []).join(', '),
				proto: i.proto, uptime: i.uptime, dev: i.l3_device || i.device, mac: dev.mac,
				test: gw.nexthop
			});
		});

		/* 2. enlaces WiFi cliente (con relayd, si lo hay) */
		Object.keys(stas).forEach(function(n) {
			if (used[n]) return;
			var s = stas[n], i = byName[n] || {}, rl = relays[n];
			if (ent && ent.red === n) return;   /* en espera mientras se usa el cable */
			var gw = (rl && rl.gateway) || defRoute(i);
			var ap = s.ap;
			used[n] = true;
			rows.push({
				id: n, kind: 'wifi', name: 'WiFi · ' + s.ssid, iface: n,
				up: !!(i.up && ap), state: s.disabled ? _('Desactivado') : (ap ? (i.up ? _('Conectado') : _('Asociado, sin IP')) : _('Sin conexión')),
				type: 'WiFi ' + (s.iw.channel ? cui.band(s.iw.channel) : ''),
				use: rl ? _('Extiende la red %s (relé)').format(rl.local.join(', ')) : _('Enlace WiFi cliente'),
				ip: addr(i), gw: gw, dns: (i['dns-server'] || (i.inactive || {})['dns-server'] || []).join(', '),
				proto: i.proto, uptime: ap ? ap.connected_time : i.uptime, dev: s.ifname,
				ssid: s.ssid, ap: ap, iw: s.iw, relay: rl,
				test: gw
			});
		});

		/* 3. puerto WAN, si existe y no ha salido ya */
		[ 'wan', 'wan6' ].forEach(function(n) {
			if (used[n] || !byName[n] || used.wan || (ent && ent.modo === 'cable')) return;
			var i = byName[n], dev = devs[i.device || 'wan'] || {}, l = dev.link || {};
			used.wan = used[n] = true;
			rows.push({
				id: n, kind: 'wan', name: _('Puerto WAN'), iface: n,
				up: !!i.up, state: i.up ? _('Conectado') : (l.carrier ? _('Esperando dirección') : _('Sin cable')),
				type: _('Cable%s').format(l.carrier && l.speed > 0 ? ' · ' + (l.speed >= 1000 ? (l.speed / 1000) + ' Gbps' : l.speed + ' Mbps') : ''),
				use: i.up ? _('Salida por cable') : _('No se usa: este router sale a Internet por otra conexión'),
				ip: addr(i), gw: defRoute(i), dns: (i['dns-server'] || []).join(', '),
				proto: i.proto, uptime: i.up ? i.uptime : null, dev: i.device, mac: dev.mac, carrier: !!l.carrier,
				test: i.up ? defRoute(i) : null
			});
		});

		return rows;
	},

	runTests: function() {
		if (this.testing) return;
		var self = this, hosts = {};
		this.rows.forEach(function(r) { if (r.test) hosts[r.test] = true; });
		hosts[TEST_HOST] = true;
		this.testing = true;
		Object.keys(hosts).forEach(function(h) { self.tests[h] = { running: true }; });
		this.dns = { running: true };
		this.paint();

		/* LuCI agrupa en una sola petición las llamadas hechas a la vez y el router las
		   ejecuta en serie: la consulta DNS va primero y sola (para medirla bien) y cada
		   ping sale en su propia petición, separadas unos milisegundos, para que corran a la vez. */
		var stagger = function(i) { return new Promise(function(res) { window.setTimeout(res, i * 80); }); };
		return lookup(TEST_NAME).then(function(res) {
			self.dns = res;
			self.paint();
			return Promise.all(Object.keys(hosts).map(function(h, i) {
				return stagger(i).then(function() { return ping(h); }).then(function(res) { self.tests[h] = res; self.paint(); });
			}));
		}).then(function() {
			self.testing = false;
			self.testedAt = new Date();
			self.paint();
		});
	},

	summary: function() {
		var inet = this.tests[TEST_HOST], dns = this.dns, router = this.rows.filter(function(r) { return r.kind === 'router'; })[0];
		var state, cls;
		if (!inet || inet.running) { state = _('Comprobando…'); cls = ''; }
		else if (inet.ok && dns && dns.ok) { state = _('Conectado'); cls = 'ok'; }
		else if (inet.ok) { state = _('Conectado, sin DNS'); cls = 'warn'; }
		else { state = _('Sin conexión'); cls = 'err'; }

		var stat = function(v, label, c) {
			return E('div', { 'class': 'c-stat' }, [ E('strong', { 'class': c || '' }, [ v ]), E('span', {}, [ label ]) ]);
		};
		var btn = E('button', { 'class': 'btn cbi-button', 'type': 'button', 'disabled': this.testing ? '' : null }, [ this.testing ? _('Probando…') : _('Volver a probar') ]);
		btn.addEventListener('click', L.bind(this.runTests, this));

		return [
			E('div', { 'class': 'c-inet-state' }, [
				E('span', { 'class': 'c-inet-dot ' + cls }),
				E('div', {}, [
					E('strong', {}, [ _('Internet: %s').format(state) ]),
					E('span', {}, [ router ? _('El router sale por %s hacia %s').format(router.type.replace(/^Cable · puerto/, _('el cable del puerto')).replace(/^Puerto/, _('el puerto')).replace(/^Red local/, _('la red local')), router.gw) : _('El router no tiene ruta por defecto') ])
				])
			]),
			E('div', { 'class': 'c-front-stats' }, [
				stat(msTxt(inet) || '–', _('Latencia a %s').format(TEST_HOST)),
				stat(dns ? (dns.running ? '…' : dns.ok ? dns.ms + ' ms' : _('Falla')) : '–', 'DNS (' + TEST_NAME + ')', dns && !dns.running && !dns.ok ? 'c-state-off' : ''),
				stat(router && router.dns ? router.dns.split(', ')[0] : '–', _('Servidor DNS'))
			]),
			E('div', { 'class': 'c-inet-actions' }, [
				btn,
				this.testedAt ? E('span', { 'class': 'c-muted' }, [ _('Última prueba: %s').format(this.testedAt.toLocaleTimeString()) ]) : ''
			])
		];
	},

	paint: function() {
		var self = this;
		this.sumEl.innerHTML = '';
		this.summary().forEach(function(n) { self.sumEl.appendChild(n); });

		var body = this.bodyEl;
		body.innerHTML = '';
		if (!this.rows.length)
			body.appendChild(E('tr', { 'class': 'c-empty' }, [ E('td', { 'colspan': COLS.length }, [ _('No se encontró ninguna conexión.') ]) ]));

		this.rows.forEach(function(r) {
			var t = r.test ? self.tests[r.test] : null;
			var icon = r.kind === 'wifi' ? cui.ICON.link : r.kind === 'wan' ? cui.ICON.port : cui.ICON.gw;
			var cells = [
				E('div', { 'class': 'c-cname' }, [ E('span', { 'class': 'c-dot' + (r.up ? '' : ' idle') }), cui.svg(icon), E('span', { 'class': 'c-cname-txt' }, [ r.name ]) ]),
				E('span', { 'class': r.up ? 'c-state-ok' : 'c-muted' }, [ r.state ]),
				r.type,
				E('span', { 'class': 'c-muted' }, [ r.use ]),
				r.ip || '–',
				r.gw || '–',
				r.dns || '–',
				t ? E('span', { 'class': t.running ? 'c-muted' : (t.ok ? '' : 'c-state-off') }, [ msTxt(t) ]) : '–',
				r.uptime != null ? cui.fmtDur(r.uptime) : '–'
			];
			var tr = E('tr', { 'class': 'c-crow' + (self.selected === r.id ? ' selected' : '') }, cells.map(function(c, i) {
				return E('td', { 'data-title': COLS[i], 'class': i === 4 || i === 5 || i === 7 ? 'c-num' : '' }, [ c ]);
			}));
			tr.addEventListener('click', function() { self.select(r.id); });
			body.appendChild(tr);
		});

		this.paintPanel();
	},

	select: function(id) {
		this.selected = this.selected === id ? null : id;
		this.paint();
	},

	paintPanel: function() {
		var self = this, r = null, k = cui.kv.bind(cui), s = cui.sect.bind(cui);
		for (var i = 0; i < this.rows.length; i++) if (this.rows[i].id === this.selected) r = this.rows[i];
		if (!r) return cui.fillPanel(this.panelEl, null);
		var t = r.test ? this.tests[r.test] : null;
		var ap = r.ap || {};

		var note = r.kind === 'wifi' && r.relay
			? _('Los equipos de la red %s reciben su dirección del router superior a través de este enlace (relayd). Si se cae, esa red se queda sin Internet.').format(r.relay.local.join(', '))
			: r.kind === 'wan' && !r.up
				? (r.carrier ? _('Hay cable, pero el puerto no ha recibido dirección por %s.').format((r.proto || 'DHCP').toUpperCase()) : _('Conecta aquí el módem u otro router si quieres que este equipo salga a Internet por cable.'))
				: r.cable ? _('El cable del puerto WAN %s. Si lo quitas o deja de responder, el router vuelve solo al WiFi.').format(r.cable.modo === 'cable' ? _('trae la misma red que el enlace WiFi') : _('trae otra red con Internet, y este router da las direcciones a los equipos'))
				: r.kind === 'router' ? _('Es la conexión que usa el propio router. Los equipos de las redes extendidas por WiFi salen por su propio enlace.') : null;

		cui.fillPanel(this.panelEl, [
			cui.panelHead(r.kind === 'wifi' ? 'link' : r.kind === 'wan' ? 'port' : 'gw', r.name, r.state, function() { self.select(null); }),
			s(_('Conexión'), [
				k(_('Interfaz'), r.iface + (r.dev ? ' (' + r.dev + ')' : '')),
				k(_('Protocolo'), r.proto ? ({ dhcp: 'DHCP', 'static': _('Estática'), pppoe: 'PPPoE', dhcpv6: 'DHCPv6', none: _('Ninguno') }[r.proto] || r.proto) : null),
				k(_('Dirección IP'), r.ip),
				k(_('Puerta de enlace'), r.gw),
				k('DNS', r.dns || null),
				k(_('Dirección MAC'), r.mac ? String(r.mac).toUpperCase() : null),
				k(_('Activa desde hace'), r.uptime != null ? cui.fmtDur(r.uptime) : null),
				note ? E('p', { 'class': 'c-muted c-note' }, [ note ]) : null
			]),
			r.kind === 'wifi' && r.ap ? s('Radio', [
				k(_('Red (SSID)'), r.ssid),
				k(_('Punto de acceso'), String(ap.mac || '').toUpperCase()),
				k(_('Señal'), ap.signal ? ap.signal + ' dBm' : null),
				k(_('Canal'), r.iw.channel ? r.iw.channel + ' · ' + cui.band(r.iw.channel) : null),
				k(_('Tasa de enlace ↑'), ap.tx && ap.tx.rate ? cui.fmtRate(ap.tx.rate * 1000) : null)
			]) : null,
			r.test ? s(_('Prueba'), [
				k(_('Ping a %s').format(r.test), msTxt(t) || _('Sin probar')),
				t && t.loss != null ? k(_('Paquetes perdidos'), t.loss + ' %') : null
			]) : null,
			s('', [
				E('a', { 'class': 'c-link', 'href': L.url(r.kind === 'wifi' ? 'admin/network/consola-wifi' : 'admin/network/network') }, [ r.kind === 'wifi' ? _('Configurar el enlace en Ajustes → WiFi') : _('Configurar la interfaz en Ajustes → Redes') ])
			])
		]);
	},

	render: function() {
		var self = this;
		this.sumEl = E('div', { 'class': 'c-front c-inet' });
		this.bodyEl = E('tbody', {}, [ E('tr', { 'class': 'c-empty' }, [ E('td', { 'colspan': COLS.length }, [ E('span', { 'class': 'spinning' }, [ _('Cargando conexiones…') ]) ]) ]) ]);
		this.panelEl = E('aside', { 'class': 'c-panel' });

		var root = E('div', { 'class': 'c-internet' }, [
			E('h2', { 'name': 'content' }, [ 'Internet' ]),
			E('p', { 'class': 'cbi-map-descr' }, [ _('Por dónde sale a Internet el router y cada red que extiende. La prueba se hace desde el propio router.') ]),
			this.sumEl,
			E('div', { 'class': 'c-ctable-wrap' }, [
				E('table', { 'class': 'c-ctable c-ctable-static' }, [
					E('thead', {}, [ E('tr', {}, COLS.map(function(c) { return E('th', {}, [ c ]); })) ]),
					this.bodyEl
				])
			]),
			this.panelEl
		]);

		document.addEventListener('keydown', function(ev) { if (ev.key === 'Escape' && self.selected) self.select(null); });

		this.refresh().then(function() { self.runTests(); });
		poll.add(L.bind(this.refresh, this), cui.interval());
		return root;
	}
});

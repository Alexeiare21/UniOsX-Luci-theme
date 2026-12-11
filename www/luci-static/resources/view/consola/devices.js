'use strict';
'require view';
'require rpc';
'require poll';
'require uci';
'require consola.ui as cui';

/*
 * luci-theme-consola — vista Dispositivos
 *
 * La equivalente de la lista de equipos de una consola de red, para un único router:
 *   - este router (modelo, IP, enlaces, canales, clientes, tráfico, actividad);
 *   - cada enlace inalámbrico cliente (STA) hacia un punto de acceso superior, con su señal;
 *   - la(s) puerta(s) de enlace que el router ve.
 * El panel lateral muestra el detalle: puertos, radios, enlace, etc.
 */

var callBoard   = rpc.declare({ object: 'system', method: 'board', expect: { '': {} } });
var callInfo    = rpc.declare({ object: 'system', method: 'info', expect: { '': {} } });
var callWifi    = rpc.declare({ object: 'luci-rpc', method: 'getWirelessDevices', expect: { '': {} } });
var callNetDevs = rpc.declare({ object: 'luci-rpc', method: 'getNetworkDevices', expect: { '': {} } });
var callHints   = rpc.declare({ object: 'luci-rpc', method: 'getHostHints', expect: { '': {} } });
var callIfDump  = rpc.declare({ object: 'network.interface', method: 'dump', expect: { 'interface': [] } });
var callAssoc   = rpc.declare({ object: 'iwinfo', method: 'assoclist', params: [ 'device' ], expect: { results: [] } });

var PORTS = [ 'wan', 'lan1', 'lan2', 'lan3', 'lan4' ];

var COLS = [
	{ key: 'name',   title: _('Nombre') },
	{ key: 'model',  title: _('Modelo') },
	{ key: 'state',  title: _('Estado') },
	{ key: 'ip',     title: _('Dirección IP') },
	{ key: 'uplink', title: _('Enlace ascendente') },
	{ key: 'parent', title: _('Dispositivo principal') },
	{ key: 'ch2',    title: _('Ch. 2,4 GHz') },
	{ key: 'ch5',    title: _('Ch. 5 GHz') },
	{ key: 'clients', title: _('Conectado') },
	{ key: 'exp',    title: _('Experiencia') },
	{ key: 'traffic', title: _('Tráfico') },
	{ key: 'uptime', title: _('Actividad') }
];

var TYPE = { router: 'Router', link: _('Enlace inalámbrico'), gw: _('Puerta de enlace') };

function width(htmode) {
	var m = /(\d+)/.exec(htmode || '');
	return m ? m[1] + ' MHz' : '';
}

function chText(ch, htmode) {
	if (!ch) return '–';
	var w = width(htmode);
	return ch + (w ? ' (' + w + ')' : '');
}

function tech(e) {
	var r = e.rx || {}, t = e.tx || {};
	var gen = (t.eht || r.eht) ? 'WiFi 7' : (t.he || r.he) ? 'WiFi 6' : (t.vht || r.vht) ? 'WiFi 5' : (t.ht || r.ht) ? 'WiFi 4' : '';
	var nss = t.nss || r.nss;
	return [ nss ? nss + 'x' + nss : '', gen ].filter(Boolean).join(', ') || '–';
}

return view.extend({
	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	prev: {},
	rows: [],
	filter: 'all',
	query: '',
	selected: null,

	load: function() {
		return Promise.all([ uci.load('network').catch(function() {}), L.resolveDefault(callBoard(), {}) ]);
	},

	netLabels: function() {
		var map = {};
		(uci.sections('network', 'interface') || []).forEach(function(s) {
			if (s.proto !== 'relay') return;
			var nets = L.toArray(s.network);
			for (var i = 1; i < nets.length; i++) map[nets[i]] = nets[0];
		});
		return map;
	},

	rate: function(key, bytes, t) {
		var p = this.prev[key], v = null;
		if (bytes == null) return null;
		if (p && t > p.t && bytes >= p.b) v = (bytes - p.b) * 8 / (t - p.t);
		this.prev[key] = { b: bytes, t: t };
		return v;
	},

	fetch: function() {
		return Promise.all([
			L.resolveDefault(callInfo(), {}),
			L.resolveDefault(callWifi(), {}),
			L.resolveDefault(callNetDevs(), {}),
			cui.hostHints(),
			L.resolveDefault(callIfDump(), [])
		]).then(function(r) {
			var wifi = r[1], ifs = [];
			Object.keys(wifi).forEach(function(radio) {
				(wifi[radio].interfaces || []).forEach(function(i) {
					if (i.ifname && i.config) ifs.push({ radio: radio, ifname: i.ifname, mode: i.config.mode, ssid: i.config.ssid, network: L.toArray(i.config.network)[0], iw: i.iwinfo || {}, htmode: (wifi[radio].config || {}).htmode });
				});
			});
			return Promise.all(ifs.map(function(i) {
				return L.resolveDefault(callAssoc(i.ifname), []).then(function(st) { i.stations = st || []; return i; });
			})).then(function(ifs) {
				return { info: r[0], wifi: wifi, devs: r[2] || {}, hints: r[3] || {}, ifaces: r[4] || [], wifs: ifs, t: Date.now() / 1000 };
			});
		});
	},

	model: function(d, board) {
		var self = this, labels = this.netLabels(), rows = [];
		var devs = d.devs, t = d.t;

		/* puerta de enlace por defecto y direcciones de los gateways */
		var gws = {}, defGw = null;
		(uci.sections('network', 'interface') || []).forEach(function(s) { if (s.gateway) gws[s.gateway] = true; });
		d.ifaces.forEach(function(i) {
			(i.route || []).forEach(function(rt) {
				if (rt.nexthop && rt.nexthop !== '0.0.0.0') gws[rt.nexthop] = true;
				if (rt.target === '0.0.0.0' && rt.mask === 0 && !defGw) defGw = rt.nexthop;
			});
		});

		var lan = d.ifaces.filter(function(i) { return i.interface === 'lan'; })[0] || d.ifaces.filter(function(i) { return (i['ipv4-address'] || []).length; })[0];
		var lanIp = lan && (lan['ipv4-address'] || [])[0];

		/* radios */
		var radios = Object.keys(d.wifi).map(function(name) {
			var rd = d.wifi[name], cfg = rd.config || {};
			var first = (rd.interfaces || []).filter(function(i) { return i.iwinfo && i.iwinfo.channel; })[0];
			var ch = first ? first.iwinfo.channel : (+cfg.channel || null);
			var aps = d.wifs.filter(function(i) { return i.radio === name && i.mode === 'ap'; });
			var clients = aps.reduce(function(n, i) { return n + i.stations.length; }, 0);
			return {
				name: name, ch: ch, htmode: cfg.htmode, band: ch ? cui.band(ch) : (cfg.band === '5g' ? '5 GHz' : _('2,4 GHz')),
				txpower: first && first.iwinfo.txpower, noise: first && first.iwinfo.noise,
				hw: first && first.iwinfo.hardware && first.iwinfo.hardware.name,
				ssids: aps.map(function(i) { return i.ssid; }), clients: clients, up: !!rd.up
			};
		});
		var r2 = radios.filter(function(r) { return r.band === _('2,4 GHz'); })[0];
		var r5 = radios.filter(function(r) { return r.band === '5 GHz'; })[0];

		/* clientes y experiencia media */
		var sigs = [], nclients = 0;
		d.wifs.forEach(function(i) {
			if (i.mode !== 'ap') return;
			nclients += i.stations.length;
			i.stations.forEach(function(s) { if (s.signal) sigs.push(s.signal); });
		});
		var avg = sigs.length ? sigs.reduce(function(a, b) { return a + b; }, 0) / sigs.length : null;

		/* puertos físicos */
		var ports = PORTS.filter(function(p) { return devs[p]; }).map(function(p) {
			var l = devs[p].link || {};
			return { name: p, up: !!l.carrier, speed: l.speed, duplex: l.duplex, rx: (devs[p].stats || {}).rx_bytes, tx: (devs[p].stats || {}).tx_bytes };
		});
		var upPorts = ports.filter(function(p) { return p.up; });
		var stas = d.wifs.filter(function(i) { return i.mode === 'sta'; });

		/* tráfico total: puerto del switch + todas las interfaces WiFi */
		var bytes = 0;
		[ 'eth0' ].concat(d.wifs.map(function(i) { return i.ifname; })).forEach(function(n) {
			var s = devs[n] && devs[n].stats;
			if (s) bytes += (s.rx_bytes || 0) + (s.tx_bytes || 0);
		});

		var mac = (devs['br-lan'] || devs.eth0 || {}).mac;
		var uplinkTxt = upPorts.map(function(p) { return p.speed >= 1000 ? 'GbE' : (p.speed ? p.speed + ' Mbps' : 'Cable'); })[0] || '';
		if (stas.length) uplinkTxt = [ uplinkTxt, stas.length + ' WiFi' ].filter(Boolean).join(' + ');

		rows.push({
			id: 'router', type: 'router',
			name: board.hostname || 'OpenWrt', model: board.model || '–',
			state: _('En línea'), ok: true,
			ip: lanIp ? lanIp.address : '–',
			uplink: uplinkTxt || '–',
			parent: defGw || '–',
			ch2: r2 ? chText(r2.ch, r2.htmode) : '–',
			ch5: r5 ? chText(r5.ch, r5.htmode) : '–',
			clients: nclients,
			exp: avg != null ? cui.experience(avg) : null,
			expTxt: nclients ? null : _('Sin clientes'),
			traffic: bytes, rateNow: self.rate('router', bytes, t),
			uptime: d.info.uptime,
			mac: mac, board: board, info: d.info, radios: radios, ports: ports
		});

		/* enlaces inalámbricos cliente */
		stas.forEach(function(i) {
			var ap = i.stations[0], dv = devs[i.ifname] || {}, st = dv.stats || {};
			var ip = (dv.ipaddrs || [])[0];
			var b = (st.rx_bytes || 0) + (st.tx_bytes || 0);
			var ifc = d.ifaces.filter(function(x) { return x.l3_device === i.ifname || x.device === i.ifname; })[0];
			var net = ifc ? ifc.interface : i.network;
			rows.push({
				id: 'sta-' + i.ifname, type: 'link',
				name: _('Enlace · %s').format(i.ssid), model: i.iw.hardware && i.iw.hardware.name || '–',
				state: ap ? _('Conectado') : _('Sin conexión'), ok: !!ap,
				ip: ip ? ip.address : '–',
				uplink: i.iw.channel ? 'WiFi ' + cui.band(i.iw.channel) : 'WiFi',
				parent: ap ? String(ap.mac).toUpperCase() : '–',
				ch2: i.iw.channel && i.iw.channel <= 14 ? chText(i.iw.channel, i.iw.htmode || i.htmode) : '–',
				ch5: i.iw.channel && i.iw.channel > 14 ? chText(i.iw.channel, i.iw.htmode || i.htmode) : '–',
				clients: '–',
				exp: ap ? cui.experience(ap.signal) : null,
				traffic: b, rateNow: self.rate(i.ifname, b, t),
				uptime: ap ? ap.connected_time : null,
				sta: i, ap: ap, net: net, local: labels[net] || null, mac: dv.mac
			});
		});

		/* puertas de enlace */
		Object.keys(d.hints).forEach(function(k) {
			var h = d.hints[k], ips = (h.ipaddrs || []).filter(function(ip) { return gws[ip]; });
			if (!ips.length) return;
			rows.push({
				id: 'gw-' + k, type: 'gw',
				name: h.name || _('Puerta de enlace'), model: '–',
				state: _('Accesible'), ok: true,
				ip: ips[0], ips: h.ipaddrs, uplink: '–', parent: '–', ch2: '–', ch5: '–',
				clients: '–', exp: null, traffic: null, uptime: null, mac: k.toUpperCase()
			});
		});

		return rows;
	},

	refresh: function() {
		return this.fetch().then(L.bind(function(d) {
			this.rows = this.model(d, this.board || {});
			this.paint();
		}, this));
	},

	paint: function() {
		var self = this, q = this.query, f = this.filter;
		var rows = this.rows.filter(function(r) {
			if (f !== 'all' && r.type !== f) return false;
			return !q || [ r.name, r.model, r.ip, r.mac, r.parent ].join(' ').toLowerCase().indexOf(q) >= 0;
		});

		var count = { all: this.rows.length, router: 0, link: 0, gw: 0 };
		this.rows.forEach(function(r) { count[r.type]++; });
		this.segEl.querySelectorAll('[data-f]').forEach(function(a) {
			a.lastChild.textContent = '(' + count[a.dataset.f] + ')';
			a.classList.toggle('active', a.dataset.f === self.filter);
		});

		var body = this.bodyEl;
		body.innerHTML = '';
		if (!rows.length)
			body.appendChild(E('tr', { 'class': 'c-empty' }, [ E('td', { 'colspan': COLS.length }, [ _('Ningún dispositivo coincide con el filtro.') ]) ]));

		rows.forEach(function(r) {
			var name = E('div', { 'class': 'c-cname' }, [
				E('span', { 'class': 'c-dot' + (r.ok ? '' : ' off') }),
				cui.svg(cui.ICON[r.type]),
				E('span', { 'class': 'c-cname-txt' }, [ r.name ])
			]);
			var parent = r.parent;
			if (r.type === 'link' && r.ap) parent = E('a', { 'href': '#', 'class': 'c-link', 'click': function(ev) { ev.preventDefault(); ev.stopPropagation(); self.select(r.id); } }, [ r.parent ]);
			var tr = E('tr', { 'class': 'c-crow' + (self.selected === r.id ? ' selected' : '') }, [
				E('td', { 'data-title': _('Nombre') }, [ name ]),
				E('td', { 'data-title': _('Modelo') }, [ r.model ]),
				E('td', { 'data-title': _('Estado') }, [ E('span', { 'class': r.ok ? 'c-state-ok' : 'c-state-off' }, [ r.state ]) ]),
				E('td', { 'data-title': _('Dirección IP'), 'class': 'c-mono' }, [ r.ip ]),
				E('td', { 'data-title': _('Enlace ascendente') }, [ r.uplink ]),
				E('td', { 'data-title': _('Dispositivo principal'), 'class': 'c-mono' }, [ parent ]),
				E('td', { 'data-title': _('Ch. 2,4 GHz') }, [ r.ch2 ]),
				E('td', { 'data-title': _('Ch. 5 GHz') }, [ r.ch5 ]),
				E('td', { 'data-title': _('Conectado'), 'class': 'c-num' }, [ String(r.clients) ]),
				E('td', { 'data-title': _('Experiencia') }, [ r.exp ? cui.expEl(r.exp) : E('span', { 'class': 'c-muted' }, [ r.expTxt || '–' ]) ]),
				E('td', { 'data-title': _('Tráfico'), 'class': 'c-num' }, [ r.traffic != null ? cui.fmtBytes(r.traffic) : '–' ]),
				E('td', { 'data-title': _('Actividad'), 'class': 'c-num' }, [ cui.fmtDur(r.uptime) ])
			]);
			tr.addEventListener('click', function() { self.select(r.id); });
			body.appendChild(tr);
		});

		this.paintPanel();
	},

	select: function(id) {
		this.selected = this.selected === id ? null : id;
		this.paint();
	},

	portGrid: function(ports) {
		return E('div', { 'class': 'c-ports' }, ports.map(function(p) {
			var sp = p.speed >= 1000 ? '1 G' : (p.speed ? p.speed + ' M' : '');
			return E('div', { 'class': 'c-port' + (p.up ? ' up' : ''), 'title': p.name + (p.up ? ' · ' + (p.speed || '?') + ' Mbps ' + (p.duplex || '') : (' ' + _('· sin enlace'))) }, [
				E('span', { 'class': 'c-port-box' }, [ p.name === 'wan' ? 'W' : p.name.replace('lan', '') ]),
				E('span', { 'class': 'c-port-sp' }, [ p.up ? sp : '–' ])
			]);
		}));
	},

	paintPanel: function() {
		var self = this, r = null, k = cui.kv.bind(cui), s = cui.sect.bind(cui);
		for (var i = 0; i < this.rows.length; i++) if (this.rows[i].id === this.selected) r = this.rows[i];
		if (!r) return cui.fillPanel(this.panelEl, null);
		var close = function() { self.select(null); };

		if (r.type === 'router') {
			var mem = r.info.memory || {}, used = mem.total ? Math.round((mem.total - (mem.available || mem.free)) / mem.total * 100) : null;
			cui.fillPanel(this.panelEl, [
				cui.panelHead('router', r.name, r.model, close),
				s(_('Resumen'), [
					k(_('Modelo'), r.model),
					k('Firmware', r.board.release && r.board.release.description),
					k('Kernel', r.board.kernel),
					k(_('Dirección IP'), r.ip),
					k(_('Dirección MAC'), r.mac),
					k(_('Tiempo de actividad'), cui.fmtDur(r.uptime)),
					k(_('Carga'), r.info.load ? (r.info.load[0] / 65536).toFixed(2) : null),
					k(_('Memoria'), used != null ? _('%s %% en uso').format(used) : null),
					k(_('Tráfico ahora'), cui.fmtRate(r.rateNow)),
					k(_('Tráfico desde el arranque'), cui.fmtBytes(r.traffic))
				]),
				r.ports.length ? s(_('Puertos'), [ this.portGrid(r.ports) ]) : null,
				s('Radios', r.radios.map(function(rd) {
					return E('div', { 'class': 'c-radio' }, [
						E('div', { 'class': 'c-radio-head' }, [ E('strong', {}, [ rd.band ]), E('span', {}, [ chText(rd.ch, rd.htmode) ]) ]),
						k(_('Clientes'), String(rd.clients)),
						k(_('Redes'), rd.ssids.join(', ') || '–'),
						k(_('Potencia'), rd.txpower != null ? rd.txpower + ' dBm' : null),
						k(_('Ruido'), rd.noise ? rd.noise + ' dBm' : null),
						k('Chip', rd.hw)
					]);
				}))
			]);
		}
		else if (r.type === 'link') {
			var ap = r.ap || {}, rx = ap.rx || {}, tx = ap.tx || {};
			cui.fillPanel(this.panelEl, [
				cui.panelHead('link', r.name, r.state + (r.local ? (' ' + _('· extiende la red %s').format(r.local)) : ''), close),
				s(_('Enlace'), [
					k(_('Red (SSID)'), r.sta.ssid),
					k(_('Punto de acceso superior'), r.ap ? r.parent : null),
					k(_('Interfaz'), r.sta.ifname + (r.net ? ' (' + r.net + ')' : '')),
					k(_('Dirección IP'), r.ip),
					k(_('Dirección MAC propia'), r.mac)
				]),
				r.ap ? s('Radio', [
					k(_('Experiencia'), r.exp ? r.exp[0] : null),
					k(_('Señal'), ap.signal ? ap.signal + ' dBm' + (ap.signal > -20 ? (' ' + _('(muy alta: los equipos están muy cerca)')) : '') : null),
					k(_('Ruido'), ap.noise ? ap.noise + ' dBm' : (r.sta.iw.noise ? r.sta.iw.noise + ' dBm' : null)),
					k(_('Canal'), chText(r.sta.iw.channel, r.sta.iw.htmode || r.sta.htmode) + (r.sta.iw.channel ? ' · ' + cui.band(r.sta.iw.channel) : '')),
					k(_('Tecnología'), tech(ap)),
					k(_('Tasa de enlace ↓'), rx.rate ? cui.fmtRate(rx.rate * 1000) : null),
					k(_('Tasa de enlace ↑'), tx.rate ? cui.fmtRate(tx.rate * 1000) : null)
				]) : s('', [ E('p', { 'class': 'c-muted' }, [ _('Este enlace no está asociado a ningún punto de acceso. Mientras esté caído, las redes de esta radio pueden no emitir.') ]) ]),
				s(_('Tráfico'), [
					k(_('Ahora'), cui.fmtRate(r.rateNow)),
					k(_('Desde el arranque'), cui.fmtBytes(r.traffic)),
					k(_('Conectado desde hace'), cui.fmtDur(r.uptime))
				])
			]);
		}
		else {
			cui.fillPanel(this.panelEl, [
				cui.panelHead('gw', r.name, TYPE.gw, close),
				s(_('Resumen'), [
					k(_('Direcciones IP'), (r.ips || [ r.ip ]).join(', ')),
					k(_('Dirección MAC'), r.mac),
					k(_('Función'), _('Puerta de enlace de %s').format((r.ips || []).length > 1 ? _('varias redes') : _('la red')))
				])
			]);
		}
	},

	render: function(data) {
		var self = this;
		this.board = data[1] || {};

		this.segEl = E('div', { 'class': 'c-seg' });
		[ [ 'all', _('Todos') ], [ 'router', 'Router' ], [ 'link', _('Enlaces') ], [ 'gw', _('Puerta de enlace') ] ].forEach(function(f) {
			var a = E('a', { 'class': 'c-seg-opt', 'href': '#', 'data-f': f[0] }, [ f[1], E('span', { 'class': 'c-count' }, [ '' ]) ]);
			a.addEventListener('click', function(ev) { ev.preventDefault(); self.filter = f[0]; self.paint(); });
			self.segEl.appendChild(a);
		});

		this.bodyEl = E('tbody', {}, [ E('tr', { 'class': 'c-empty' }, [ E('td', { 'colspan': COLS.length }, [ E('span', { 'class': 'spinning' }, [ _('Cargando dispositivos…') ]) ]) ]) ]);
		this.panelEl = E('aside', { 'class': 'c-panel' });

		var root = E('div', { 'class': 'c-devices' }, [
			E('div', { 'class': 'c-toolbar' }, [
				cui.searchBox(function(q) { self.query = q; self.paint(); }),
				this.segEl
			]),
			E('div', { 'class': 'c-ctable-wrap' }, [
				E('table', { 'class': 'c-ctable c-ctable-static' }, [
					E('thead', {}, [ E('tr', {}, COLS.map(function(c) { return E('th', {}, [ c.title ]); })) ]),
					this.bodyEl
				])
			]),
			this.panelEl
		]);

		document.addEventListener('keydown', function(ev) { if (ev.key === 'Escape' && self.selected) self.select(null); });

		this.refresh();
		poll.add(L.bind(this.refresh, this), cui.interval());
		return root;
	}
});

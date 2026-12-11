'use strict';
'require view';
'require rpc';
'require poll';
'require uci';
'require consola.ui as cui';

/*
 * luci-theme-consola — vista Puertos
 *
 * Los puertos físicos del router (WAN y LAN), como en la página de puertos de una consola de red:
 *   - frontal con cada puerto coloreado según la velocidad negociada;
 *   - una tarjeta por puerto con velocidad, equipos, perfil (acceso / troncal), VLAN, tasa actual y contadores;
 *   - panel lateral con el detalle de un puerto.
 * Las VLAN salen de las secciones bridge-vlan de /etc/config/network.
 */

var callNetDevs = rpc.declare({ object: 'luci-rpc', method: 'getNetworkDevices', expect: { '': {} } });
var callIfDump  = rpc.declare({ object: 'network.interface', method: 'dump', expect: { 'interface': [] } });
var callHints   = rpc.declare({ object: 'luci-rpc', method: 'getHostHints', expect: { '': {} } });

function label(name) {
	if (name === 'wan') return 'WAN';
	var m = /^lan(\d+)$/.exec(name);
	return m ? 'LAN ' + m[1] : name;
}

function short(name) {
	return name === 'wan' ? 'W' : name.replace(/^lan/, '');
}

function speedTxt(p) {
	if (!p.up) return _('Sin enlace');
	if (!(p.speed > 0)) return _('Conectado');
	return p.speed >= 1000 ? (p.speed / 1000) + ' Gbps' : p.speed + ' Mbps';
}

/* [texto, clase] de la etiqueta de estado */
function pillOf(p) {
	if (!p.up) return [ _('Sin enlace'), '' ];
	var half = p.duplex === 'half';
	return [ speedTxt(p) + (half ? (' ' + _('(semidúplex)')) : ''), half || (p.speed > 0 && p.speed < 1000) ? 'warn' : 'ok' ];
}

function speedCls(p) {
	if (!p.up) return '';
	if (!(p.speed > 0) || p.speed >= 1000) return ' g1';
	return ' slow';
}

/* 'lan1:u*' -> { port: 'lan1', tagged: false, pvid: true } */
function parseMember(m) {
	var x = /^([^:]+)(?::([ut]?)(\*?))?$/.exec(m) || [];
	return { port: x[1] || m, tagged: x[2] === 't', pvid: x[3] === '*' };
}

return view.extend({
	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	prev: {},
	ports: [],
	filter: 'all',
	selected: null,

	load: function() {
		return uci.load('network').catch(function() {});
	},

	rate: function(key, bytes, t) {
		var p = this.prev[key], v = null;
		if (bytes == null) return null;
		if (p && t > p.t && bytes >= p.b) v = (bytes - p.b) * 8 / (t - p.t);
		this.prev[key] = { b: bytes, t: t };
		return v;
	},

	/* redes (interfaces lógicas) por dispositivo de red: { 'br-lan.20': ['casa'], wan: ['wan','wan6'] } */
	netsByDevice: function(ifaces) {
		var map = {};
		(uci.sections('network', 'interface') || []).forEach(function(s) {
			if (!s.device || s['.name'] === 'loopback') return;
			(map[s.device] = map[s.device] || []).push(s['.name']);
		});
		var addr = {};
		ifaces.forEach(function(i) {
			var a = (i['ipv4-address'] || [])[0];
			if (a) addr[i.interface] = a.address + '/' + a.mask;
		});
		return { map: map, addr: addr };
	},

	/* VLAN de cada puerto según las secciones bridge-vlan */
	vlans: function(portName, bridge) {
		var res = { native: null, tagged: [] };
		if (!bridge) return res;
		(uci.sections('network', 'bridge-vlan') || []).forEach(function(s) {
			if (s.device !== bridge) return;
			L.toArray(s.ports).map(parseMember).forEach(function(m) {
				if (m.port !== portName) return;
				var v = { vid: +s.vlan, dev: bridge + '.' + s.vlan };
				if (m.tagged) res.tagged.push(v);
				else if (!res.native || m.pvid) res.native = v;
			});
		});
		res.tagged.sort(function(a, b) { return a.vid - b.vid; });
		return res;
	},

	refresh: function() {
		return Promise.all([
			L.resolveDefault(callNetDevs(), {}),
			L.resolveDefault(callIfDump(), []),
			cui.hostHints()
		]).then(function(r) {
			return cui.learned(r[0] || {}).then(function(where) { r.push(where); return r; });
		}).then(L.bind(function(r) {
			var self = this, devs = r[0] || {}, t = Date.now() / 1000;
			var hints = {}, where = r[3] || {}, gwIp = null, own = {};
			Object.keys(r[2] || {}).forEach(function(m) { hints[m.toUpperCase()] = r[2][m]; });
			Object.keys(devs).forEach(function(k) { if (devs[k].mac) own[devs[k].mac.toUpperCase()] = true; });
			(r[1] || []).forEach(function(i) { (i.route || []).forEach(function(rt) { if (!gwIp && rt.target === '0.0.0.0' && rt.mask === 0) gwIp = rt.nexthop; }); });
			var hostsOf = function(port) {
				return Object.keys(where).filter(function(m) { return where[m] === port && !own[m]; }).map(function(m) {
					var h = hints[m] || {}, ips = h.ipaddrs || [];
					return { mac: m, name: h.name || null, ip: ips[0] || null, gw: !!(gwIp && ips.indexOf(gwIp) >= 0) };
				}).sort(function(a, b) { return (b.gw - a.gw) || ((a.name || a.ip || 'zz').localeCompare(b.name || b.ip || 'zz')); });
			};
			var nets = this.netsByDevice(r[1] || []);
			var netName = function(dev) { return (nets.map[dev] || []).join(', '); };

			this.ports = Object.keys(devs).filter(function(n) { return /^(wan|lan\d+)$/.test(n); }).sort(function(a, b) {
				if (a === 'wan') return -1;
				if (b === 'wan') return 1;
				return (+a.slice(3)) - (+b.slice(3));
			}).map(function(n) {
				var d = devs[n], l = d.link || {}, st = d.stats || {};
				var bridge = d.master || null;
				var vl = self.vlans(n, bridge);
				var native = null;
				if (vl.native) native = { vid: vl.native.vid, net: netName(vl.native.dev) };
				else if (bridge) native = { vid: null, net: netName(bridge) };
				else native = { vid: null, net: netName(n) };
				var tagged = vl.tagged.map(function(v) { return { vid: v.vid, net: netName(v.dev) }; });
				var firstNet = native && native.net.split(', ')[0];
				return {
					name: n, label: label(n),
					up: !!l.carrier, speed: l.speed, duplex: l.duplex,
					downs: l.down_count, ups: l.up_count,
					mac: d.mac, bridge: bridge, parent: d.parent,
					native: native, tagged: tagged, addr: firstNet ? nets.addr[firstNet] : null,
					profile: n === 'wan' ? 'Internet' : (tagged.length ? _('Troncal') : _('Acceso')),
					st: st,
					rx: st.rx_bytes, tx: st.tx_bytes,
					rxNow: self.rate(n + ':rx', st.rx_bytes, t),
					txNow: self.rate(n + ':tx', st.tx_bytes, t),
					errors: (st.rx_errors || 0) + (st.tx_errors || 0),
					hosts: hostsOf(n)
				};
			});
			this.paint();
		}, this));
	},

	/* resumen de la columna «Equipos» */
	hostsTxt: function(p) {
		var h = p.hosts || [];
		if (!h.length) return E('span', { 'class': 'c-muted' }, [ '–' ]);
		var who = function(x) { return x.name || x.ip || x.mac; };
		if (h[0].gw) return E('span', { 'class': 'c-hosts', 'title': h.map(who).join(', ') }, [ E('span', { 'class': 'c-tag c-tag-up' }, [ _('Red superior') ]), ' ' + _('%s equipo%s').format(h.length, h.length === 1 ? '' : 's') ]);
		if (h.length === 1) return E('span', { 'class': 'c-hosts', 'title': h[0].mac }, [ who(h[0]) ]);
		return E('span', { 'class': 'c-hosts', 'title': h.map(who).join(', ') }, [ _('%s equipos').format(h.length) ]);
	},

	vlanTxt: function(v) {
		if (!v) return '–';
		return (v.vid != null ? 'VLAN ' + v.vid : _('Sin VLAN')) + (v.net ? ' · ' + v.net : '');
	},

	tags: function(list) {
		if (!list.length) return E('span', { 'class': 'c-muted' }, [ '–' ]);
		return E('span', { 'class': 'c-tags' }, list.map(function(v) {
			return E('span', { 'class': 'c-tag', 'title': v.net ? _('Red %s').format(v.net) : '' }, [ String(v.vid) + (v.net ? ' · ' + v.net : '') ]);
		}));
	},

	paint: function() {
		var self = this, f = this.filter;
		var ports = this.ports.filter(function(p) { return f === 'all' || (f === 'up' ? p.up : !p.up); });

		/* filtros */
		var count = { all: this.ports.length, up: 0, down: 0 };
		this.ports.forEach(function(p) { count[p.up ? 'up' : 'down']++; });
		this.segEl.querySelectorAll('[data-f]').forEach(function(a) {
			a.lastChild.textContent = '(' + count[a.dataset.f] + ')';
			a.classList.toggle('active', a.dataset.f === self.filter);
		});

		/* frontal */
		var wan = this.ports.filter(function(p) { return p.name === 'wan'; });
		var lans = this.ports.filter(function(p) { return p.name !== 'wan'; });
		var group = function(title, list) {
			return list.length ? E('div', { 'class': 'c-front-group' }, [
				E('span', { 'class': 'c-front-label' }, [ title ]),
				E('div', { 'class': 'c-front-ports' }, list.map(function(p) { return self.frontPort(p); }))
			]) : null;
		};
		var rxAll = 0, txAll = 0, haveRate = false;
		this.ports.forEach(function(p) {
			if (p.rxNow != null) { rxAll += p.rxNow; haveRate = true; }
			if (p.txNow != null) txAll += p.txNow;
		});
		this.frontEl.innerHTML = '';
		[ group('Internet', wan), group('LAN', lans),
		  E('div', { 'class': 'c-front-stats' }, [
			E('div', { 'class': 'c-stat' }, [ E('strong', {}, [ count.up + ' / ' + count.all ]), E('span', {}, [ _('Puertos con enlace') ]) ]),
			E('div', { 'class': 'c-stat' }, [ E('strong', { 'class': 'c-down' }, [ haveRate ? cui.fmtRate(rxAll) : '–' ]), E('span', {}, [ _('↓ Recibido ahora') ]) ]),
			E('div', { 'class': 'c-stat' }, [ E('strong', { 'class': 'c-up' }, [ haveRate ? cui.fmtRate(txAll) : '–' ]), E('span', {}, [ _('↑ Enviado ahora') ]) ])
		  ]),
		  E('div', { 'class': 'c-legend' }, [
			E('span', {}, [ E('i', { 'class': 'g1' }), '1 GbE' ]),
			E('span', {}, [ E('i', { 'class': 'slow' }), '10/100 Mbps' ]),
			E('span', {}, [ E('i'), _('Sin enlace') ])
		  ])
		].forEach(function(n) { if (n) self.frontEl.appendChild(n); });

		/* tarjetas: primero los puertos con enlace; los demás, en una sola línea */
		var tiles = function(list) {
			return list.length ? E('div', { 'class': 'c-tiles' }, list.map(function(p) { return self.portTile(p); })) : null;
		};
		cui.fillTiles(this.bodyEl, ports.length ? [
			tiles(ports.filter(function(p) { return p.up; })),
			tiles(ports.filter(function(p) { return !p.up; }))
		] : [ E('p', { 'class': 'c-tiles-empty' }, [ this.ports.length ? _('Ningún puerto coincide con el filtro.') : _('No se encontraron puertos físicos.') ]) ]);

		this.paintPanel();
	},

	portTile: function(p) {
		var self = this, net = p.native ? p.native.net : '';
		return cui.tile({
			key: p.name, icon: cui.ICON.port, name: p.label, on: p.up, flat: !p.up, selected: this.selected === p.name,
			pill: pillOf(p),
			sum: p.up ? [
				p.hosts.length ? this.hostsTxt(p) : null,
				p.profile,
				p.native && p.native.vid != null ? 'VLAN ' + p.native.vid + (net ? ' (' + net + ')' : '') : net,
				p.tagged.length ? E('span', {}, [ _('Etiquetadas:') + ' ', this.tags(p.tagged) ]) : null
			] : [ p.profile, p.native && p.native.vid != null ? 'VLAN ' + p.native.vid : net ],
			met: p.up ? [
				[ _('↓ Ahora'), E('span', { 'class': 'c-down' }, [ cui.fmtRate(p.rxNow) ]), true ],
				[ _('↑ Ahora'), E('span', { 'class': 'c-up' }, [ cui.fmtRate(p.txNow) ]), true ],
				[ _('Recibido'), cui.fmtBytes(p.rx) ],
				[ _('Enviado'), cui.fmtBytes(p.tx) ],
				[ _('Errores'), E('span', { 'class': p.errors ? 'c-state-off' : '' }, [ String(p.errors) ]) ],
				[ _('Caídas'), p.downs != null ? String(p.downs) : null ]
			] : [],
			onClick: function() { self.select(p.name); }
		});
	},

	frontPort: function(p) {
		var self = this;
		var box = E('span', { 'class': 'c-fport-box' });
		box.appendChild(cui.svg(cui.ICON.port));
		var el = E('div', {
			'class': 'c-fport' + speedCls(p) + (this.selected === p.name ? ' selected' : ''),
			'role': 'button', 'tabindex': '0',
			'title': p.label + ' · ' + speedTxt(p) + (p.hosts && p.hosts.length ? (' ' + _('· %s equipo%s').format(p.hosts.length, p.hosts.length === 1 ? '' : 's')) : '')
		}, [
			box,
			E('span', { 'class': 'c-fport-n' }, [ short(p.name) ]),
			E('span', { 'class': 'c-fport-sp' }, [ p.up ? (p.speed >= 1000 ? (p.speed / 1000) + ' G' : (p.speed > 0 ? p.speed + ' M' : '•')) : '–' ])
		]);
		el.addEventListener('click', function() { self.select(p.name); });
		el.addEventListener('keydown', function(ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); self.select(p.name); } });
		return el;
	},

	select: function(name) {
		this.selected = this.selected === name ? null : name;
		this.paint();
	},

	paintPanel: function() {
		var self = this, p = null, k = cui.kv.bind(cui), s = cui.sect.bind(cui);
		for (var i = 0; i < this.ports.length; i++) if (this.ports[i].name === this.selected) p = this.ports[i];
		if (!p) return cui.fillPanel(this.panelEl, null);
		var st = p.st;
		var sub = p.up ? speedTxt(p) + (p.duplex && p.duplex !== 'unknown' ? ' · ' + (p.duplex === 'full' ? _('dúplex completo') : _('semidúplex')) : '') : _('Sin enlace');

		var profileNote = p.profile === _('Troncal')
			? _('Lleva varias VLAN etiquetadas: úsalo hacia un switch o punto de acceso que las entienda.')
			: p.profile === 'Internet'
				? (p.up ? _('Puerto de Internet del router.') : _('Sin cable: este router no usa el puerto WAN para salir a Internet.'))
				: _('Puerto de acceso: el equipo conectado queda en la red nativa sin necesidad de etiquetar.');

		cui.fillPanel(this.panelEl, [
			cui.panelHead('port', p.label, sub, function() { self.select(null); }),
			s(_('Enlace'), [
				k(_('Estado'), p.up ? _('Conectado') : _('Desconectado')),
				k(_('Velocidad'), p.up && p.speed > 0 ? speedTxt(p) : null),
				k(_('Dúplex'), p.up && p.duplex && p.duplex !== 'unknown' ? (p.duplex === 'full' ? _('Completo') : _('Semidúplex')) : null),
				k(_('Conexiones / caídas'), p.ups != null ? p.ups + ' / ' + (p.downs || 0) : null),
				k(_('Dispositivo'), p.name + (p.parent ? (' ' + _('(vía %s)').format(p.parent)) : '')),
				k(_('Puente'), p.bridge),
				k(_('Dirección MAC'), p.mac ? String(p.mac).toUpperCase() : null)
			]),
			p.hosts.length ? s(_('Equipos detrás de este puerto (%s)').format(p.hosts.length), p.hosts.slice(0, 40).map(function(h) {
				return k(h.name || h.mac, (h.gw ? (_('Puerta de enlace ·') + ' ') : '') + (h.ip || (h.name ? h.mac : _('Sin IP conocida'))));
			}).concat([ E('p', { 'class': 'c-muted c-note' }, [ p.hosts[0].gw
				? _('Por este puerto se llega a la puerta de enlace: es la conexión con la red superior, así que aquí aparecen también sus switches y puntos de acceso.')
				: _('Equipos que el router ha visto enviar tráfico por este puerto. Uno que lleve tiempo callado puede no aparecer.') ]) ])) : null,
			s(_('Perfil y VLAN'), [
				k(_('Perfil'), p.profile),
				k(_('Red nativa'), this.vlanTxt(p.native)),
				k(_('Dirección del router'), p.addr),
				k(_('VLAN etiquetadas'), p.tagged.length ? p.tagged.map(function(v) { return v.vid + (v.net ? ' (' + v.net + ')' : ''); }).join(', ') : _('Ninguna')),
				E('p', { 'class': 'c-muted c-note' }, [ profileNote ])
			]),
			s(_('Tráfico'), [
				k(_('↓ Recibido ahora'), cui.fmtRate(p.rxNow)),
				k(_('↑ Enviado ahora'), cui.fmtRate(p.txNow)),
				k(_('Recibido desde el arranque'), _('%s · %s paq.').format(cui.fmtBytes(p.rx), (st.rx_packets || 0).toLocaleString())),
				k(_('Enviado desde el arranque'), _('%s · %s paq.').format(cui.fmtBytes(p.tx), (st.tx_packets || 0).toLocaleString())),
				k(_('Errores (rx / tx)'), (st.rx_errors || 0) + ' / ' + (st.tx_errors || 0)),
				k(_('Descartados (rx / tx)'), (st.rx_dropped || 0) + ' / ' + (st.tx_dropped || 0))
			]),
			s('', [
				E('a', { 'class': 'c-link', 'href': L.url('admin/network/network') }, [ _('Configurar puentes y VLAN en Redes → Interfaces → Dispositivos') ])
			])
		]);
	},

	render: function() {
		var self = this;

		this.segEl = E('div', { 'class': 'c-seg' });
		[ [ 'all', _('Todos') ], [ 'up', _('Con enlace') ], [ 'down', _('Sin enlace') ] ].forEach(function(f) {
			var a = E('a', { 'class': 'c-seg-opt', 'href': '#', 'data-f': f[0] }, [ f[1], E('span', { 'class': 'c-count' }, [ '' ]) ]);
			a.addEventListener('click', function(ev) { ev.preventDefault(); self.filter = f[0]; self.paint(); });
			self.segEl.appendChild(a);
		});

		this.frontEl = E('div', { 'class': 'c-front' }, [ E('span', { 'class': 'spinning' }, [ _('Cargando puertos…') ]) ]);
		this.bodyEl = E('div', { 'class': 'c-tilebox' });
		this.panelEl = E('aside', { 'class': 'c-panel' });

		var root = E('div', { 'class': 'c-ports-view' }, [
			this.frontEl,
			E('div', { 'class': 'c-toolbar' }, [ this.segEl, E('span', { 'class': 'c-toolbar-spacer' }), E('span', { 'class': 'c-toolbar-note' }, [ _('Recibido/enviado desde el punto de vista del router') ]) ]),
			this.bodyEl,
			this.panelEl
		]);

		document.addEventListener('keydown', function(ev) { if (ev.key === 'Escape' && self.selected) self.select(null); });

		this.refresh();
		poll.add(L.bind(this.refresh, this), cui.interval());
		return root;
	}
});

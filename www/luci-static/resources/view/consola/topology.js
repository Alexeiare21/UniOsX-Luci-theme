'use strict';
'require view';
'require rpc';
'require poll';
'require uci';
'require consola.ui as cui';

/*
 * luci-theme-consola — vista Topología
 *
 * Mapa en columnas, de izquierda (Internet) a derecha (equipos):
 *   Internet → puerta de enlace → red cableada superior / punto de acceso superior
 *   → este router → equipos por puerto y redes WiFi → clientes WiFi.
 * Qué hay detrás de cada puerto sale de la tabla de direcciones aprendidas del puente
 * (/sys/class/net/<br>/brforward); los enlaces WiFi cliente, de iwinfo.
 * Las líneas continuas son cable; las discontinuas, WiFi.
 */

var callIfDump  = rpc.declare({ object: 'network.interface', method: 'dump', expect: { 'interface': [] } });
var callWifi    = rpc.declare({ object: 'luci-rpc', method: 'getWirelessDevices', expect: { '': {} } });
var callNetDevs = rpc.declare({ object: 'luci-rpc', method: 'getNetworkDevices', expect: { '': {} } });
var callHints   = rpc.declare({ object: 'luci-rpc', method: 'getHostHints', expect: { '': {} } });
var callBoard   = rpc.declare({ object: 'system', method: 'board', expect: { '': {} } });
var callAssoc   = rpc.declare({ object: 'iwinfo', method: 'assoclist', params: [ 'device' ], expect: { results: [] } });

var MAX_KIDS = 10;      /* equipos por nodo antes de agruparlos en «+N más» */

var ICON_EXTRA = {
	cloud:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18h10.5a4 4 0 00.6-7.95A6 6 0 006.4 9.1 4.5 4.5 0 007 18z"/></svg>',
	sw:     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="7" width="19" height="10" rx="2"/><path d="M6 12h.01M9 12h.01M12 12h.01M15 12h.01M18 12h.01"/></svg>',
	ap:     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/></svg>',
	host:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="12" rx="1.5"/><path d="M8.5 20h7M12 16.5V20"/></svg>',
	more:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 12h.01M12 12h.01M18 12h.01"/></svg>'
};

function icon(name) {
	return cui.svg(ICON_EXTRA[name] || cui.ICON[name] || ICON_EXTRA.host);
}

function macBytes(m) { return String(m || '').toLowerCase().split(':'); }

/* dos BSSID del mismo equipo suelen diferir en un solo octeto */
function sameRadio(a, b) {
	var x = macBytes(a), y = macBytes(b), d = 0;
	if (x.length !== 6 || y.length !== 6) return false;
	for (var i = 0; i < 6; i++) if (x[i] !== y[i]) d++;
	return d <= 1;
}

function speedTxt(l) {
	if (!l || !l.carrier) return '';
	return l.speed >= 1000 ? (l.speed / 1000) + ' Gbps' : (l.speed > 0 ? l.speed + ' Mbps' : '');
}

function portLabel(p) {
	return p === 'wan' ? 'WAN' : String(p).replace(/^lan(\d+)$/, 'LAN $1');
}

return view.extend({
	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	prev: {},
	selected: null,
	graph: null,

	load: function() {
		return Promise.all([ uci.load('network').catch(function() {}), L.resolveDefault(callBoard(), {}) ]);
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
			L.resolveDefault(callIfDump(), []),
			L.resolveDefault(callWifi(), {}),
			L.resolveDefault(callNetDevs(), {}),
			cui.hostHints()
		]).then(function(r) {
			var devs = r[2] || {}, wifi = r[1] || {}, wifs = [];
			Object.keys(wifi).forEach(function(radio) {
				(wifi[radio].interfaces || []).forEach(function(i) {
					if (i.ifname && i.config) wifs.push({ radio: radio, ifname: i.ifname, mode: i.config.mode, ssid: i.config.ssid, network: L.toArray(i.config.network)[0], iw: i.iwinfo || {} });
				});
			});
			return Promise.all([
				Promise.all(wifs.map(function(i) { return L.resolveDefault(callAssoc(i.ifname), []).then(function(s) { i.stations = s || []; }); })),
				cui.learned(devs)
			]).then(function(x) {
				var where = x[1];
				return { ifaces: r[0] || [], wifs: wifs, devs: devs, hints: r[3] || {}, where: where, t: Date.now() / 1000 };
			});
		});
	},

	/* -------------------------------------------------------------- modelo */
	model: function(d) {
		var self = this, board = this.board || {}, devs = d.devs, t = d.t;
		var nodes = {}, edges = [], cols = [ [], [], [], [], [], [] ];
		var add = function(col, n) { nodes[n.id] = n; n.col = col; cols[col].push(n.id); return n; };
		var link = function(from, to, o) { edges.push(Object.assign({ from: from, to: to }, o || {})); };
		var hint = function(mac) { return d.hints[mac] || d.hints[mac.toLowerCase()] || {}; };
		var own = {};
		Object.keys(devs).forEach(function(k) { if (devs[k].mac) own[devs[k].mac.toUpperCase()] = true; });

		/* puerta de enlace por defecto */
		var gwIp = null, gwIface = null;
		d.ifaces.forEach(function(i) {
			(i.route || []).forEach(function(r) { if (!gwIp && r.target === '0.0.0.0' && r.mask === 0) { gwIp = r.nexthop; gwIface = i; } });
		});
		var gwMac = null, gwIps = [];
		Object.keys(d.hints).forEach(function(m) {
			if ((d.hints[m].ipaddrs || []).indexOf(gwIp) >= 0) { gwMac = m.toUpperCase(); gwIps = d.hints[m].ipaddrs; }
		});
		var uplinkPort = gwMac ? d.where[gwMac] : null;

		add(0, { id: 'inet', kind: 'inet', title: 'Internet', sub: gwIp ? 'Ruta por ' + gwIp : 'Sin ruta por defecto', ok: !!gwIp, icon: 'cloud' });

		var gw = null;
		if (gwIp) {
			gw = add(1, { id: 'gw', kind: 'gw', title: (gwMac && hint(gwMac).name) || 'Puerta de enlace', sub: gwIps.length > 1 ? gwIps.join(' · ') : gwIp, ok: true, icon: 'gw', mac: gwMac, ips: gwIps.length ? gwIps : [ gwIp ] });
			link('inet', 'gw', { kind: 'wan' });
		}

		/* equipos aprendidos por puerto (sin los propios ni la puerta de enlace) */
		var byPort = {};
		Object.keys(d.where).forEach(function(mac) {
			if (own[mac] || mac === gwMac) return;
			(byPort[d.where[mac]] = byPort[d.where[mac]] || []).push(mac);
		});

		/* red cableada superior */
		var upNode = null;
		if (gw && gwIface && !/^(wwan|phy)/.test(gwIface.l3_device || '')) {
			var upHosts = uplinkPort ? (byPort[uplinkPort] || []) : [];
			var pl = uplinkPort ? (devs[uplinkPort] || {}).link : null;
			upNode = add(2, {
				id: 'upnet', kind: 'upnet', icon: 'sw',
				title: 'Red cableada superior',
				sub: upHosts.length ? upHosts.length + ' equipo' + (upHosts.length === 1 ? '' : 's') + ' más' : ('Por cable · ' + gwIface.interface),
				ok: true, hosts: upHosts, port: uplinkPort, iface: gwIface.interface
			});
			link('gw', 'upnet', { kind: 'net' });
		}

		/* puntos de acceso superiores (enlaces WiFi cliente) */
		var stas = d.wifs.filter(function(i) { return i.mode === 'sta'; });
		var upAps = [];
		stas.forEach(function(s) {
			var ap = (s.stations || [])[0];
			var bssid = ap ? String(ap.mac).toUpperCase() : null;
			var g = bssid ? upAps.filter(function(a) { return a.bssids.some(function(b) { return sameRadio(b, bssid); }); })[0] : null;
			if (!g) { g = { id: 'upap' + upAps.length, bssids: [], links: [] }; upAps.push(g); }
			if (bssid) g.bssids.push(bssid);
			g.links.push({ sta: s, ap: ap });
		});
		upAps.forEach(function(g) {
			var ok = g.links.some(function(l) { return l.ap; });
			add(2, {
				id: g.id, kind: 'upap', icon: 'ap', ok: ok,
				title: 'Punto de acceso superior',
				sub: g.links.map(function(l) { return l.sta.ssid; }).join(' · '),
				links: g.links
			});
			if (gw) link('gw', g.id, { kind: 'net' });
		});

		/* este router */
		var router = add(3, { id: 'router', kind: 'router', icon: 'router', title: board.hostname || 'OpenWrt', sub: board.model || '', ok: true, self: true });
		if (upNode) {
			var ul = uplinkPort ? (devs[uplinkPort] || {}) : {};
			var ust = ul.stats || {};
			link('upnet', 'router', {
				kind: 'wired',
				label: (uplinkPort ? portLabel(uplinkPort) : 'Cable') + (speedTxt(ul.link) ? ' · ' + speedTxt(ul.link) : ''),
				rate: uplinkPort ? self.rate('e:' + uplinkPort, (ust.rx_bytes || 0) + (ust.tx_bytes || 0), t) : null
			});
		}
		if (gw && !upNode && !upAps.length) link('gw', 'router', { kind: 'wired' });
		upAps.forEach(function(g) {
			g.links.forEach(function(l, i) {
				var st = (devs[l.sta.ifname] || {}).stats || {};
				link(g.id, 'router', {
					kind: 'wifi', off: i - (g.links.length - 1) / 2, down: !l.ap,
					label: l.sta.ssid + (l.ap ? ' · ' + (l.ap.signal ? l.ap.signal + ' dBm' : cui.band(l.sta.iw.channel)) : ' · sin conexión'),
					rate: self.rate('e:' + l.sta.ifname, (st.rx_bytes || 0) + (st.tx_bytes || 0), t)
				});
			});
		});

		/* aguas abajo: puertos con equipos (menos el de subida) */
		var hostNode = function(col, mac, extra) {
			var h = hint(mac), ip = (h.ipaddrs || [])[0];
			return add(col, Object.assign({ id: 'h:' + mac, kind: 'host', icon: 'host', title: h.name || (cui.privateMac(mac) ? 'Equipo (MAC privada)' : mac), sub: ip || mac, ok: true, mac: mac, ips: h.ipaddrs || [] }, extra || {}));
		};
		var kidsOf = function(parentId, col, macs, extraFn) {
			macs.slice(0, MAX_KIDS).forEach(function(mac) {
				var e = extraFn(mac);
				hostNode(col, mac, e.node);
				link(parentId, 'h:' + mac, e.edge);
			});
			if (macs.length > MAX_KIDS) {
				add(col, { id: 'more:' + parentId, kind: 'more', icon: 'more', title: '+' + (macs.length - MAX_KIDS) + ' equipos más', sub: 'Ver la lista en Clientes', ok: true, href: L.url('admin/consola-clients') });
				link(parentId, 'more:' + parentId, { kind: 'wired' });
			}
		};

		Object.keys(byPort).sort().forEach(function(p) {
			if (p === uplinkPort || /^phy\d+-ap/.test(p)) return;
			var macs = byPort[p], dv = devs[p] || {}, label = portLabel(p) + (speedTxt(dv.link) ? ' · ' + speedTxt(dv.link) : '');
			if (macs.length === 1) {
				hostNode(4, macs[0], { port: p });
				link('router', 'h:' + macs[0], { kind: 'wired', label: label });
			}
			else {
				add(4, { id: 'sw:' + p, kind: 'sw', icon: 'sw', title: 'Switch en ' + portLabel(p), sub: macs.length + ' equipos', ok: true, port: p, hosts: macs });
				link('router', 'sw:' + p, { kind: 'wired', label: label });
				kidsOf('sw:' + p, 5, macs, function() { return { node: { port: p }, edge: { kind: 'wired' } }; });
			}
		});

		/* redes WiFi de este router (una por SSID, juntando bandas) y sus clientes */
		var ssids = {};
		d.wifs.filter(function(i) { return i.mode === 'ap'; }).forEach(function(i) {
			var s = ssids[i.ssid] = ssids[i.ssid] || { ssid: i.ssid, network: i.network, bands: [], stations: [] };
			if (i.iw.channel) s.bands.push(cui.band(i.iw.channel));
			(i.stations || []).forEach(function(st) { s.stations.push({ st: st, ap: i }); });
		});
		Object.keys(ssids).forEach(function(k, idx) {
			var s = ssids[k], id = 'ssid:' + idx;
			add(4, { id: id, kind: 'ssid', icon: 'wifi', title: s.ssid, sub: (s.bands.join(' + ') || 'WiFi') + ' · ' + s.stations.length + ' cliente' + (s.stations.length === 1 ? '' : 's'), ok: true, network: s.network, bands: s.bands, stations: s.stations });
			link('router', id, { kind: 'wifi' });
			var byMac = {};
			s.stations.forEach(function(x) { byMac[String(x.st.mac).toUpperCase()] = x; });
			kidsOf(id, 5, Object.keys(byMac), function(mac) {
				var x = byMac[mac];
				return { node: { wifi: true, st: x.st, ssid: s.ssid, band: x.ap.iw.channel ? cui.band(x.ap.iw.channel) : '', exp: cui.experience(x.st.signal) }, edge: { kind: 'wifi', label: x.st.signal ? x.st.signal + ' dBm' : '' } };
			});
		});

		/* columnas vacías fuera */
		return { nodes: nodes, edges: edges, cols: cols.filter(function(c) { return c.length; }) };
	},

	refresh: function() {
		return this.fetch().then(L.bind(function(d) {
			var hc = this.hintCache = {};
			Object.keys(d.hints).forEach(function(m) { hc[m.toUpperCase()] = d.hints[m]; });
			this.graph = this.model(d);
			this.paint();
		}, this));
	},

	/* -------------------------------------------------------------- dibujo */
	paint: function() {
		var self = this, g = this.graph;
		if (!g) return;
		var colsEl = this.colsEl;
		colsEl.innerHTML = '';

		g.cols.forEach(function(ids) {
			colsEl.appendChild(E('div', { 'class': 'c-topo-col' }, ids.map(function(id) {
				var n = g.nodes[id];
				var card = E('div', {
					'class': 'c-tnode c-tnode-' + n.kind + (n.self ? ' self' : '') + (self.selected === id ? ' selected' : '') + (n.ok ? '' : ' down'),
					'data-id': id, 'role': 'button', 'tabindex': '0', 'title': n.title
				}, [
					E('span', { 'class': 'c-tnode-ico' }, [ icon(n.icon) ]),
					E('span', { 'class': 'c-tnode-txt' }, [
						E('strong', {}, [ n.title ]),
						E('span', {}, [ n.sub || '' ])
					]),
					n.exp ? E('span', { 'class': 'c-tnode-exp c-exp-' + n.exp[1], 'title': 'Experiencia: ' + n.exp[0] }) : ''
				]);
				var go = function() { if (n.href) location.href = n.href; else self.select(id); };
				card.addEventListener('click', go);
				card.addEventListener('keydown', function(ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(); } });
				card.addEventListener('mouseenter', function() { self.hover(id, true); });
				card.addEventListener('mouseleave', function() { self.hover(id, false); });
				return card;
			})));
		});

		this.drawEdges();
		this.paintPanel();
	},

	/* encoge el mapa (hasta el 70 %) para que quepa a lo ancho; por debajo, desplaza */
	fit: function() {
		var cols = this.colsEl, stage = this.stageEl;
		cols.style.zoom = '';
		var need = cols.offsetWidth, have = stage.clientWidth - 2;
		var k = need > have ? Math.max(0.7, have / need) : 1;
		if (k < 1) cols.style.zoom = k.toFixed(3);
	},

	drawEdges: function() {
		var g = this.graph, wrap = this.stageEl, svgEl = this.svgEl, labels = this.labelsEl;
		if (!g) return;
		svgEl.setAttribute('width', 0);
		svgEl.setAttribute('height', 0);
		labels.innerHTML = '';
		this.fit();
		var box = wrap.getBoundingClientRect();
		var W = wrap.scrollWidth, H = wrap.scrollHeight;
		svgEl.setAttribute('width', W);
		svgEl.setAttribute('height', H);
		svgEl.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
		while (svgEl.firstChild) svgEl.removeChild(svgEl.firstChild);
		labels.innerHTML = '';

		var pos = function(id) {
			var el = wrap.querySelector('[data-id="' + CSS.escape(id) + '"]');
			if (!el) return null;
			var r = el.getBoundingClientRect();
			return { l: r.left - box.left + wrap.scrollLeft, r: r.right - box.left + wrap.scrollLeft, y: r.top - box.top + r.height / 2 + wrap.scrollTop };
		};

		var NS = 'http://www.w3.org/2000/svg';
		g.edges.forEach(function(e) {
			var a = pos(e.from), b = pos(e.to);
			if (!a || !b) return;
			var dy = (e.off || 0) * 8;
			var x1 = a.r, y1 = a.y + dy, x2 = b.l, y2 = b.y + dy, mx = (x1 + x2) / 2;
			var p = document.createElementNS(NS, 'path');
			p.setAttribute('d', 'M' + x1 + ',' + y1 + ' C' + mx + ',' + y1 + ' ' + mx + ',' + y2 + ' ' + x2 + ',' + y2);
			p.setAttribute('class', 'c-tedge c-tedge-' + e.kind + (e.down ? ' down' : '') + (e.rate > 1e6 ? ' busy' : ''));
			p.setAttribute('data-from', e.from);
			p.setAttribute('data-to', e.to);
			svgEl.appendChild(p);

			if (e.label || e.rate > 8000) {
				labels.appendChild(E('span', {
					'class': 'c-tlabel' + (e.down ? ' down' : ''), 'data-from': e.from, 'data-to': e.to,
					'style': 'left:' + mx + 'px;top:' + ((y1 + y2) / 2 + (e.off || 0) * 22) + 'px'
				}, [
					e.label ? E('span', {}, [ e.label ]) : '',
					e.rate > 8000 ? E('span', { 'class': 'c-tlabel-rate' }, [ cui.fmtRate(e.rate) ]) : ''
				]));
			}
		});
	},

	hover: function(id, on) {
		this.wrapEl.classList.toggle('c-topo-hl', on);
		this.wrapEl.querySelectorAll('[data-from],[data-to]').forEach(function(el) {
			var hit = on && (el.getAttribute('data-from') === id || el.getAttribute('data-to') === id);
			el.classList.toggle('hl', hit);
		});
	},

	select: function(id) {
		this.selected = this.selected === id ? null : id;
		this.wrapEl.querySelectorAll('.c-tnode').forEach(L.bind(function(el) { el.classList.toggle('selected', el.getAttribute('data-id') === this.selected); }, this));
		this.paintPanel();
		window.requestAnimationFrame(L.bind(this.drawEdges, this));
	},

	paintPanel: function() {
		var self = this, g = this.graph, n = g && this.selected ? g.nodes[this.selected] : null;
		var k = cui.kv.bind(cui), s = cui.sect.bind(cui);
		if (!n) return cui.fillPanel(this.panelEl, null);
		var close = function() { self.select(null); };
		var hostList = function(macs) {
			return macs.slice(0, 40).map(function(m) {
				var h = self.hintCache[m] || {};
				return h.name ? k(h.name, (h.ipaddrs || [])[0] || m) : k(m, (h.ipaddrs || [])[0] || 'Sin IP conocida');
			});
		};
		var goto = function(txt, path) { return s('', [ E('a', { 'class': 'c-link', 'href': L.url(path) }, [ txt ]) ]); };
		var ico = { inet: 'gw', gw: 'gw', upnet: 'wired', upap: 'link', router: 'router', ssid: 'wifi', sw: 'wired', host: n.wifi ? 'wifi' : 'wired' }[n.kind];
		var body = [];

		if (n.kind === 'inet')
			body = [ s('Salida', [ k('Estado', n.ok ? 'Con ruta por defecto' : 'Sin ruta por defecto'), k('Siguiente salto', n.sub.replace(/^Ruta por /, '')) ]), goto('Probar la conexión en Ajustes → Internet', 'admin/network/internet') ];
		else if (n.kind === 'gw')
			body = [ s('Puerta de enlace', [ k('Direcciones IP', n.ips.join(', ')), k('Dirección MAC', n.mac) ]) ];
		else if (n.kind === 'upnet')
			body = [
				s('Enlace', [ k('Puerto de este router', n.port ? portLabel(n.port) : 'Desconocido'), k('Interfaz', n.iface) ]),
				n.hosts.length ? s('Equipos vistos detrás de ' + (n.port ? portLabel(n.port) : 'este enlace') + ' (' + n.hosts.length + ')', hostList(n.hosts)) : null,
				s('', [ E('p', { 'class': 'c-muted c-note' }, [ 'Son los equipos cuyo tráfico ha pasado por este puerto hacia el router: switches, puntos de acceso y equipos de la red superior.' ]) ])
			];
		else if (n.kind === 'upap')
			body = n.links.map(function(l) {
				return s(l.sta.ssid, [
					k('Estado', l.ap ? 'Conectado' : 'Sin conexión'),
					k('BSSID', l.ap ? String(l.ap.mac).toUpperCase() : null),
					k('Señal', l.ap && l.ap.signal ? l.ap.signal + ' dBm' : null),
					k('Canal', l.sta.iw.channel ? l.sta.iw.channel + ' · ' + cui.band(l.sta.iw.channel) : null),
					k('Interfaz', l.sta.ifname + (l.sta.network ? ' (' + l.sta.network + ')' : ''))
				]);
			}).concat([ goto('Ver los enlaces en Dispositivos', 'admin/consola-devices') ]);
		else if (n.kind === 'router')
			body = [ s('Este router', [ k('Modelo', n.sub), k('Firmware', (this.board.release || {}).description) ]), goto('Ver detalle en Dispositivos', 'admin/consola-devices'), goto('Ver los puertos', 'admin/consola-ports') ];
		else if (n.kind === 'ssid')
			body = [ s('Red WiFi', [ k('SSID', n.title), k('Bandas', n.bands.join(' + ') || null), k('Red', n.network), k('Clientes', String(n.stations.length)) ]), goto('Ver los clientes', 'admin/consola-clients') ];
		else if (n.kind === 'sw')
			body = [ s('Equipos detrás de ' + portLabel(n.port) + ' (' + n.hosts.length + ')', hostList(n.hosts)), goto('Ver el puerto', 'admin/consola-ports') ];
		else if (n.kind === 'host') {
			var st = n.st || {};
			body = [ s('Equipo', [
				k('Dirección IP', n.ips.join(', ') || null),
				k('Dirección MAC', n.mac),
				k('Conexión', n.wifi ? 'WiFi · ' + n.ssid + (n.band ? ' (' + n.band + ')' : '') : (n.port ? 'Cable · ' + portLabel(n.port) : 'Cable')),
				n.wifi ? k('Señal', st.signal ? st.signal + ' dBm' : null) : null,
				n.wifi ? k('Experiencia', n.exp ? n.exp[0] : null) : null,
				n.wifi ? k('Conectado desde hace', cui.fmtDur(st.connected_time)) : null,
				cui.privateMac(n.mac) ? E('p', { 'class': 'c-muted c-note' }, [ 'Usa una dirección MAC privada (aleatoria): puede cambiar con el tiempo.' ]) : null
			]), goto('Ver en Clientes', 'admin/consola-clients') ];
		}

		cui.fillPanel(this.panelEl, [ cui.panelHead(ico, n.title, n.sub, close) ].concat(body));
	},

	render: function(data) {
		var self = this;
		this.board = data[1] || {};
		this.hintCache = {};

		this.svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		this.svgEl.setAttribute('class', 'c-topo-svg');
		this.labelsEl = E('div', { 'class': 'c-topo-labels' });
		this.colsEl = E('div', { 'class': 'c-topo-cols' }, [ E('span', { 'class': 'spinning' }, [ 'Dibujando la red…' ]) ]);
		this.panelEl = E('aside', { 'class': 'c-panel' });

		var stage = this.stageEl = E('div', { 'class': 'c-topo-stage' }, [ this.svgEl, this.labelsEl, this.colsEl ]);
		this.wrapEl = E('div', { 'class': 'c-topo' }, [
			E('div', { 'class': 'c-toolbar' }, [
				E('span', { 'class': 'c-legend' }, [
					E('span', {}, [ E('i', { 'class': 'c-leg-wired' }), 'Cable' ]),
					E('span', {}, [ E('i', { 'class': 'c-leg-wifi' }), 'WiFi' ]),
					E('span', {}, [ E('i', { 'class': 'c-leg-net' }), 'A través de la red' ])
				]),
				E('span', { 'class': 'c-toolbar-spacer' }),
				E('span', { 'class': 'c-toolbar-note' }, [ 'Pulsa un equipo para ver su detalle' ])
			]),
			stage,
			this.panelEl
		]);

		var redraw = function() { window.requestAnimationFrame(L.bind(self.drawEdges, self)); };
		window.addEventListener('resize', redraw);
		if (window.ResizeObserver) new ResizeObserver(redraw).observe(stage);
		document.addEventListener('keydown', function(ev) { if (ev.key === 'Escape' && self.selected) self.select(null); });

		this.refresh();
		poll.add(L.bind(this.refresh, this), Math.max(cui.interval(), 5));
		return this.wrapEl;
	}
});

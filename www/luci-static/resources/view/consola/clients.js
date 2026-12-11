'use strict';
'require view';
'require rpc';
'require poll';
'require uci';
'require ui';
'require consola.ui as cui';

/*
 * luci-theme-consola — vista Clientes
 *
 * Tabla de todos los equipos que ve el router, con columnas configurables, filtros y
 * un panel lateral con tres pestañas (resumen, estadísticas y ajustes).
 *
 * Fuentes:
 *   - en vivo: estaciones de cada punto de acceso (iwinfo), puertos (luci-rpc), interfaces;
 *   - historial: /tmp/consola/clients.json, que escribe el servicio consola-stats cada 30 s
 *     (presencia, uso por horas de 24 h, conexiones, nombre por DNS inverso, equipos sin conexión);
 *   - nombres y notas propios: /etc/config/consola, secciones 'client' (mac, name, note, blocked).
 *     El bloqueo lo aplica consola-stats con la lista de bloqueos de hostapd.
 */

var callHints   = rpc.declare({ object: 'luci-rpc', method: 'getHostHints', expect: { '': {} } });
var callWifi    = rpc.declare({ object: 'luci-rpc', method: 'getWirelessDevices', expect: { '': {} } });
var callNetDevs = rpc.declare({ object: 'luci-rpc', method: 'getNetworkDevices', expect: { '': {} } });
var callIfDump  = rpc.declare({ object: 'network.interface', method: 'dump', expect: { 'interface': [] } });
var callAssoc   = rpc.declare({ object: 'iwinfo', method: 'assoclist', params: [ 'device' ], expect: { results: [] } });
var callRead    = rpc.declare({ object: 'file', method: 'read', params: [ 'path' ], expect: { data: '' } });
var callUciAdd  = rpc.declare({ object: 'uci', method: 'add', params: [ 'config', 'type', 'name', 'values' ] });
var callUciSet  = rpc.declare({ object: 'uci', method: 'set', params: [ 'config', 'section', 'values' ] });
var callUciDel  = rpc.declare({ object: 'uci', method: 'delete', params: [ 'config', 'section', 'options' ] });
var callUciDelS = rpc.declare({ object: 'uci', method: 'delete', params: [ 'config', 'section' ] });
var callCommit  = rpc.declare({ object: 'uci', method: 'commit', params: [ 'config' ] });

var ICON = cui.ICON;
var svg = L.bind(cui.svg, cui), ip2n = L.bind(cui.ip2n, cui), inNet = L.bind(cui.inNet, cui);
var fmtRate = cui.fmtRate, fmtBytes = cui.fmtBytes, fmtDur = cui.fmtDur;

var S = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">';
var IC = {
	sliders: S + '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>',
	plus:    S + '<path d="M12 5v14M5 12h14"/></svg>',
	eye:     S + '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
	bars:    S + '<path d="M5 20V10M12 20V4M19 20v-7"/></svg>',
	gear:    S + '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1A1.7 1.7 0 009 19.4a1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1A1.7 1.7 0 004.6 9a1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/></svg>'
};

/* columnas: clave, título, visible por defecto, alineación numérica */
var COLS = [
	[ 'name',     _('Nombre'),              true ],
	[ 'exp',      _('Experiencia'),         true ],
	[ 'vendor',   _('Proveedor'),           true ],
	[ 'conn',     _('Conexión'),            true ],
	[ 'network',  _('Red'),                 true ],
	[ 'ssid',     'WiFi',                true ],
	[ 'tech',     _('Tecnología'),          true ],
	[ 'channel',  _('Canal'),               true ],
	[ 'ip',       _('Dirección IP'),        true ],
	[ 'mac',      _('Dirección MAC'),       false ],
	[ 'signal',   _('Señal'),               false ],
	[ 'activity', _('Actividad'),           true,  true ],
	[ 'down',     _('Bajada'),              true,  true ],
	[ 'up',       _('Subida'),              true,  true ],
	[ 'usage',    _('Uso de 24 h'),         true,  true ],
	[ 'uptime',   _('Tiempo de conexión'),  true,  true ],
	[ 'last',     _('Última vez'),          false, true ],
	[ 'first',    _('Visto por primera vez'), false, true ],
	[ 'hostname', _('Nombre de host'),      false ],
	[ 'note',     _('Nota'),                false ]
];

var EXP_KEYS = [ [ _('Excelente'), _('Excelente') ], [ _('Buena'), _('Buena') ], [ _('Regular'), _('Regular') ], [ _('Deficiente'), _('Deficiente') ], [ 'cable', _('Cableado') ], [ 'none', _('Sin datos') ] ];
var NAME_KEYS = [ [ 'alias', _('Con nombre propio') ], [ 'auto', _('Con nombre automático') ], [ 'none', _('Solo con la MAC') ], [ 'blocked', _('Bloqueados') ], [ 'noted', _('Con nota') ] ];

var PREF_KEY = 'consola-clients';
var DEFAULT_PREFS = { scope: 'online', type: 'all', showUp: true, cols: {}, nets: {}, bands: {}, exp: {}, names: {}, sort: 'type', dir: 1 };

function techOf(st) {
	var r = st.rx || {}, t = st.tx || {};
	var gen = (t.eht || r.eht) ? 'WiFi 7' : (t.he || r.he) ? 'WiFi 6' : (t.vht || r.vht) ? 'WiFi 5' : (t.ht || r.ht) ? 'WiFi 4' : _('WiFi heredado');
	var nss = t.nss || r.nss;
	return (nss ? nss + 'x' + nss + ', ' : '') + gen;
}

function speedTxt(s) {
	if (!(s > 0)) return '–';
	return s >= 10000 ? '10 GbE' : s >= 2500 ? '2.5 GbE' : s >= 1000 ? 'GbE' : s >= 100 ? 'FE' : s + ' Mbps';
}

function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

function sumH(h) {
	var d = 0, u = 0;
	Object.keys(h || {}).forEach(function(k) { d += h[k][0]; u += h[k][1]; });
	return [ d, u ];
}

function ago(t) {
	if (!t) return '–';
	var s = Date.now() / 1000 - t;
	return s < 60 ? _('Ahora') : _('Hace %s').format(fmtDur(s));
}

function when(t) {
	if (!t) return '–';
	var d = new Date(t * 1000), now = new Date();
	var hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	return d.toDateString() === now.toDateString() ? _('Hoy, %s').format(hm) : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ', ' + hm;
}

function sid(mac) { return 'c_' + mac.replace(/:/g, '').toLowerCase(); }

function validMac(m) { return /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(m); }

/* fabricante: tabla OUI opcional en /luci-static/consola/oui.json ({ "AABBCC": "Nombre" }) */
var OUI = null;
function loadOui() {
	if (OUI) return Promise.resolve(OUI);
	return fetch(L.env.media ? L.env.media.replace(/\/[^/]*$/, '/consola/oui.json') : '/luci-static/consola/oui.json')
		.then(function(r) { return r.ok ? r.json() : {}; })
		.catch(function() { return {}; })
		.then(function(j) { OUI = j || {}; return OUI; });
}
function vendorOf(mac) {
	if (cui.privateMac(mac)) return _('MAC aleatoria');
	return (OUI && OUI[mac.replace(/:/g, '').slice(0, 6).toUpperCase()]) || '–';
}

return view.extend({
	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	prev: {},
	rows: [],
	query: '',
	panel: null,          /* { type: 'client', mac, tab } | { type: 'opts', tab } */
	hist: { clients: {} },

	load: function() {
		return Promise.all([
			uci.load('network').catch(function() {}),
			uci.load('uniwrt').catch(function() {}),
			uci.load('consola').catch(function() {}),
			loadOui()
		]);
	},

	/* ------------------------------------------------------------ preferencias */
	loadPrefs: function() {
		var p = {};
		try { p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch (e) {}
		this.prefs = Object.assign(JSON.parse(JSON.stringify(DEFAULT_PREFS)), p);
	},
	savePrefs: function() { try { localStorage.setItem(PREF_KEY, JSON.stringify(this.prefs)); } catch (e) {} },
	colOn: function(c) { var v = this.prefs.cols[c[0]]; return c[0] === 'name' || (v == null ? c[2] : v); },

	/* ------------------------------------------------------------ datos */
	netLabels: function() {
		var map = {};
		(uci.sections('network', 'interface') || []).forEach(function(s) {
			if (s.proto !== 'relay') return;
			var nets = L.toArray(s.network);
			for (var i = 1; i < nets.length; i++) map[nets[i]] = nets[0];
		});
		return map;
	},

	aliases: function() {
		var o = {};
		(uci.sections('consola', 'client') || []).forEach(function(s) {
			if (s.mac) o[s.mac.toUpperCase()] = { name: s.name || null, note: s.note || null, blocked: s.blocked === '1', sid: s['.name'] };
		});
		return o;
	},

	uniwrtNames: function() {
		var o = {};
		try { (uci.sections('uniwrt', 'host') || []).forEach(function(s) { if (s.mac && s.name) o[s.mac.toUpperCase()] = s.name; }); } catch (e) {}
		return o;
	},

	fetch: function() {
		return Promise.all([
			L.resolveDefault(callWifi(), {}),
			L.resolveDefault(callHints(), {}),
			L.resolveDefault(callNetDevs(), {}),
			L.resolveDefault(callIfDump(), []),
			L.resolveDefault(callRead('/tmp/consola/clients.json'), '')
		]).then(function(r) {
			var wifi = r[0], aps = [];
			Object.keys(wifi).forEach(function(radio) {
				var rc = (wifi[radio].config || {});
				(wifi[radio].interfaces || []).forEach(function(i) {
					if (!i.ifname || !i.config || i.config.mode !== 'ap') return;
					aps.push({
						ifname: i.ifname, ssid: i.config.ssid, radio: radio,
						network: L.toArray(i.config.network)[0],
						channel: (i.iwinfo && i.iwinfo.channel) || +rc.channel || null,
						htmode: (i.iwinfo && i.iwinfo.htmode) || rc.htmode
					});
				});
			});
			var hist = null;
			try { hist = r[4] ? JSON.parse(r[4]) : null; } catch (e) {}
			return Promise.all(aps.map(function(ap) {
				return L.resolveDefault(callAssoc(ap.ifname), []).then(function(st) { ap.stations = st || []; return ap; });
			})).then(function(aps) {
				return { aps: aps, hints: cui.tidyHints(r[1] || {}), devs: r[2] || {}, ifaces: r[3] || [], hist: hist, t: Date.now() / 1000 };
			});
		});
	},

	rate: function(key, bytes, t) {
		var p = this.prev[key], v = null;
		if (bytes == null) return null;
		if (p && t > p.t && bytes >= p.b) v = (bytes - p.b) * 8 / (t - p.t);
		this.prev[key] = { b: bytes, t: t };
		return v;
	},

	model: function(d) {
		var self = this, labels = this.netLabels(), alias = this.aliases(), uw = this.uniwrtNames();
		var hist = (d.hist && d.hist.clients) || {}, own = {}, rows = [], byMac = {}, nets = [];
		var label = function(n) { return n ? cap(labels[n] || n) : '–'; };
		if (d.hist) this.hist = d.hist;

		Object.keys(d.devs).forEach(function(k) { if (d.devs[k].mac) own[d.devs[k].mac.toUpperCase()] = true; });
		d.ifaces.forEach(function(i) {
			if (!i.up || i.interface === 'loopback') return;
			(i['ipv4-address'] || []).forEach(function(a) { nets.push({ name: i.interface, addr: a.address, mask: a.mask }); });
		});
		var netOf = function(ip) {
			if (!ip) return null;
			for (var j = 0; j < nets.length; j++) if (inNet(ip, nets[j].addr, nets[j].mask)) return label(nets[j].name);
			return null;
		};
		var hintFor = function(mac) { return d.hints[mac] || d.hints[mac.toLowerCase()] || {}; };

		var base = function(mac) {
			var h = hintFor(mac), hc = hist[mac] || {}, a = alias[mac] || {};
			var auto = hc.rdns || h.name || uw[mac] || null;
			var r = {
				mac: mac, alias: a.name || null, auto: auto, note: a.note || null, blocked: !!a.blocked,
				name: a.name || auto || null, hostname: hc.rdns || h.name || null,
				vendor: vendorOf(mac), ip: (h.ipaddrs || [])[0] || hc.ip || null, ips: h.ipaddrs || (hc.ip ? [ hc.ip ] : []),
				first: hc.first || null, last: hc.last || null, since: hc.since || null,
				usage: hc.h ? sumH(hc.h) : null, tot: hc.tot || null, hist: hc, online: false
			};
			byMac[mac] = r;
			rows.push(r);
			return r;
		};

		/* 1. WiFi de este router (en vivo) */
		d.aps.forEach(function(ap) {
			ap.stations.forEach(function(st) {
				var mac = String(st.mac).toUpperCase(), rx = st.rx || {}, tx = st.tx || {};
				var r = base(mac), b = ap.channel ? cui.band(ap.channel) : '';
				Object.assign(r, {
					kind: 'wifi', online: true, ssid: ap.ssid, ap: ap.ifname,
					network: label(ap.network) || netOf(r.ip),
					conn: ap.ssid + (b ? ' · ' + b : ''), band: ap.channel > 14 ? '5' : '2.4',
					channel: ap.channel ? ap.channel + ' (' + b + (rx.mhz || tx.mhz ? ', ' + (tx.mhz || rx.mhz) + ' MHz' : '') + ')' : '–',
					signal: st.signal, noise: st.noise, exp: cui.experience(st.signal), tech: techOf(st),
					down: self.rate(mac + ':tx', tx.bytes, d.t), up: self.rate(mac + ':rx', rx.bytes, d.t),
					txBytes: tx.bytes, rxBytes: rx.bytes, txPk: tx.packets, rxPk: rx.packets,
					txRate: tx.rate, rxRate: rx.rate, retries: tx.retries, failed: tx.failed,
					inactive: st.inactive, uptime: st.connected_time
				});
			});
		});

		/* 2. por cable y red superior, según el colector */
		var perPort = {};
		Object.keys(hist).forEach(function(mac) { var c = hist[mac]; if (c.on && c.kind === 'wired') (perPort[c.where] = perPort[c.where] || []).push(mac); });
		Object.keys(hist).forEach(function(mac) {
			var c = hist[mac];
			if (byMac[mac] || own[mac]) return;
			var r = base(mac);
			r.network = netOf(r.ip) || (c.net ? label(c.net) : '–');
			if (c.kind === 'wired') {
				var dev = d.devs[c.where] || {}, link = dev.link || {}, stt = dev.stats || {};
				var speed = link.speed > 0 ? link.speed : c.speed;
				var solo = (perPort[c.where] || []).length === 1;
				Object.assign(r, {
					kind: 'wired', port: c.where, conn: _('Puerto %s').format(String(c.where).toUpperCase()), tech: speedTxt(speed), speed: speed, solo: solo,
					exp: !c.on ? null : speed >= 100 && link.duplex !== 'half' ? [ _('Excelente'), 'ok' ] : [ _('Regular'), 'warn' ],
					channel: '–'
				});
				if (c.on && solo) {
					r.down = self.rate(mac + ':ptx', stt.tx_bytes, d.t);
					r.up = self.rate(mac + ':prx', stt.rx_bytes, d.t);
				}
			}
			else if (c.kind === 'wifi') {      /* WiFi de este router, ahora sin conexión */
				Object.assign(r, { kind: 'wifi', ssid: c.ssid, conn: (c.ssid || 'WiFi') + (c.band ? ' · ' + (c.band === '5g' ? '5 GHz' : _('2,4 GHz')) : ''), band: c.band === '5g' ? '5' : '2.4', channel: '–', tech: '–' });
			}
			else {
				var viaWifi = /^phy|^wlan/.test(c.where || c.dev || '');
				Object.assign(r, {
					kind: 'up', gw: !!c.gw, conn: c.gw ? _('Puerta de enlace') : _('Red superior%s').format(viaWifi ? (' ' + _('(enlace WiFi)')) : c.where ? ' · ' + String(c.where).toUpperCase() : ''),
					channel: '–', tech: '–'
				});
				if (c.gw && !r.name) r.name = _('Puerta de enlace');
			}
			r.online = !!c.on;
			if (r.online && r.since) r.uptime = d.t - r.since;
		});

		/* 3. sin colector: equipos de las pistas de LuCI */
		if (!d.hist) Object.keys(d.hints).forEach(function(k) {
			var mac = k.toUpperCase();
			if (byMac[mac] || own[mac] || !(d.hints[k].ipaddrs || []).length) return;
			var r = base(mac);
			Object.assign(r, { kind: 'up', online: true, conn: _('Red superior'), network: netOf(r.ip) || '–', channel: '–', tech: '–' });
		});

		/* 4. clientes añadidos a mano que aún no se han visto */
		Object.keys(alias).forEach(function(mac) {
			if (byMac[mac]) return;
			var r = base(mac);
			Object.assign(r, { kind: 'none', conn: _('Nunca visto'), network: '–', channel: '–', tech: '–' });
		});

		rows.forEach(function(r) {
			r.activity = r.down != null || r.up != null ? (r.down || 0) + (r.up || 0) : null;
			r.expKey = r.kind === 'wired' && r.online ? 'cable' : r.exp ? r.exp[0] : 'none';
			r.nameKey = r.alias ? 'alias' : r.auto ? 'auto' : 'none';
		});
		return rows;
	},

	refresh: function() {
		return this.fetch().then(L.bind(function(d) {
			this.rows = this.model(d);
			this.paint();
		}, this));
	},

	/* ------------------------------------------------------------ filtros */
	passFilters: function(r, skip) {
		var p = this.prefs;
		if (skip !== 'scope') {
			if (p.scope === 'online' && !r.online) return false;
			if (p.scope === 'offline' && r.online) return false;
		}
		if (!p.showUp && r.kind === 'up' && skip !== 'showUp') return false;
		if (skip !== 'type' && p.type !== 'all') {
			if (p.type === 'wired' ? r.kind !== 'wired' : r.kind !== p.type) return false;
		}
		if (skip !== 'nets' && p.nets[r.network] === false) return false;
		if (skip !== 'bands' && r.kind === 'wifi' && p.bands[r.band] === false) return false;
		if (skip !== 'exp' && p.exp[r.expKey] === false) return false;
		if (skip !== 'names') {
			var on = Object.keys(p.names).filter(function(k) { return p.names[k]; });
			if (on.length && !on.some(function(k) { return k === 'blocked' ? r.blocked : k === 'noted' ? !!r.note : r.nameKey === k; })) return false;
		}
		if (this.query) {
			var hay = [ r.name, r.hostname, r.mac, r.ips.join(' '), r.conn, r.network, r.vendor, r.note ].join(' ').toLowerCase();
			if (hay.indexOf(this.query) < 0) return false;
		}
		return true;
	},

	sortVal: function(r, k) {
		switch (k) {
		case 'type':     return (r.online ? 0 : 1) + '' + ({ wifi: 0, wired: 1, up: 2, none: 3 }[r.kind]) + (r.name ? 'a' + r.name.toLowerCase() : 'z' + (r.ip ? ('000' + ip2n(r.ip)).slice(-10) : r.mac));
		case 'name':     return (r.name || '~' + r.mac).toLowerCase();
		case 'ip':       return r.ip ? ip2n(r.ip) : Infinity;
		case 'exp':
		case 'signal':   return r.signal != null ? -r.signal : Infinity;
		case 'activity': case 'down': case 'up': case 'uptime': return -(r[k] || 0);
		case 'usage':    return r.usage ? -(r.usage[0] + r.usage[1]) : 0;
		case 'last':     return -(r.online ? Infinity : r.last || 0);
		case 'first':    return r.first || Infinity;
		default:         return String(r[k] || '~').toLowerCase();
		}
	},

	/* ------------------------------------------------------------ celdas */
	cell: function(r, k) {
		var off = !r.online;
		switch (k) {
		case 'name':
			var dot = E('span', { 'class': 'c-dot' + (off ? ' off' : r.kind === 'wifi' && r.inactive > 60000 ? ' idle' : '') });
			return E('div', { 'class': 'c-cname' }, [
				dot, svg(ICON[r.gw ? 'gw' : r.kind === 'wired' ? 'wired' : r.kind === 'up' ? 'up' : 'wifi']),
				E('span', { 'class': 'c-cname-txt' + (r.name ? '' : ' c-mac') }, [ r.name || r.mac ]),
				r.blocked ? E('span', { 'class': 'c-tag c-tag-err' }, [ _('Bloqueado') ]) : ''
			]);
		case 'exp':      return r.exp && !off ? E('span', { 'class': 'c-exp c-exp-' + r.exp[1] }, [ r.exp[0] ]) : '–';
		case 'tech':     return r.kind === 'wired' && r.tech !== '–' ? E('span', { 'class': r.speed >= 1000 ? 'c-exp-ok' : 'c-exp-warn' }, [ r.tech ]) : (r.tech || '–');
		case 'ssid':     return r.ssid || '–';
		case 'mac':      return r.mac;
		case 'signal':   return r.signal != null && !off ? r.signal + ' dBm' : '–';
		case 'activity': return off || r.activity == null ? '–' : fmtRate(r.activity);
		case 'down':     return off || r.down == null ? '–' : E('span', { 'class': 'c-down' }, [ '↓ ' + fmtRate(r.down) ]);
		case 'up':       return off || r.up == null ? '–' : E('span', { 'class': 'c-up' }, [ '↑ ' + fmtRate(r.up) ]);
		case 'usage':    return r.usage && (r.usage[0] + r.usage[1]) ? fmtBytes(r.usage[0] + r.usage[1]) : '–';
		case 'uptime':   return off ? '–' : fmtDur(r.uptime);
		case 'last':     return r.online ? _('En línea') : ago(r.last);
		case 'first':    return when(r.first);
		case 'ip':       return r.ip || '–';
		default:         return r[k] || '–';
		}
	},

	/* [texto, clase] de la etiqueta que va al lado del nombre en la tarjeta */
	pillOf: function(r) {
		if (r.blocked) return [ _('Bloqueado'), 'err' ];
		if (!r.online) return [ _('Sin conexión'), '' ];
		if (cui.linkLocal(r.ip)) return [ _('Sin IP de la red'), 'warn' ];
		if (r.kind === 'up') return [ r.gw ? _('Puerta de enlace') : _('Red superior'), 'ok' ];
		if (r.kind === 'wired' && r.tech && r.tech !== '–') return [ r.tech, r.exp ? r.exp[1] : 'ok' ];
		return r.exp || [ _('En línea'), 'ok' ];
	},

	/* respeta las columnas elegidas en las opciones de visualización */
	clientTile: function(r, cols) {
		var self = this, on = {};
		cols.forEach(function(c) { on[c[0]] = true; });
		var val = function(k) { return on[k] ? self.cell(r, k) : null; };
		var conn = r.kind === 'up' ? String(r.conn || '').replace(/^(Red superior|Puerta de enlace)( · )?/, '').replace(/^ \((.*)\)$/, '$1') : r.conn;
		return cui.tile({
			key: r.mac, name: r.name || r.mac, mac: !r.name, on: r.online,
			icon: ICON[r.gw ? 'gw' : r.kind === 'wired' ? 'wired' : r.kind === 'up' ? 'up' : 'wifi'],
			selected: !!(this.panel && this.panel.type === 'client' && this.panel.mac === r.mac),
			pill: this.pillOf(r),
			sum: [
				val('vendor'), on.conn ? conn : null, val('network'), r.kind === 'wifi' ? val('tech') : null, val('channel'), val('signal'),
				val('ip'), val('mac'), r.hostname !== r.name ? val('hostname') : null, val('note')
			],
			met: [
				on.down && on.up ? null : [ _('Actividad'), val('activity') ],
				[ _('Bajada'), val('down') ], [ _('Subida'), val('up') ],
				[ _('Uso 24 h'), val('usage') ], [ _('Conectado'), val('uptime') ],
				r.online ? null : [ _('Última vez'), self.cell(r, 'last') ], [ _('Primera vez'), val('first') ]
			].filter(Boolean),
			onClick: function() { self.open({ type: 'client', mac: r.mac, tab: (self.panel && self.panel.tab) || 'sum' }); }
		});
	},

	/* ------------------------------------------------------------ pintado */
	paint: function() {
		var self = this, p = this.prefs, k = p.sort, dir = p.dir;
		var rows = this.rows.filter(function(r) { return self.passFilters(r); });
		rows.sort(function(a, b) { var x = self.sortVal(a, k), y = self.sortVal(b, k); return (x < y ? -1 : x > y ? 1 : 0) * dir; });

		/* recuentos de los segmentos (con el resto de filtros aplicados) */
		var cnt = function(skip, test) { return self.rows.filter(function(r) { return self.passFilters(r, skip) && test(r); }).length; };
		var tc = { all: cnt('type', function() { return true; }), wifi: cnt('type', function(r) { return r.kind === 'wifi'; }), wired: cnt('type', function(r) { return r.kind === 'wired'; }), up: cnt('type', function(r) { return r.kind === 'up'; }) };
		this.typeEl.querySelectorAll('[data-v]').forEach(function(a) {
			a.lastChild.textContent = '(' + tc[a.dataset.v] + ')';
			a.classList.toggle('active', p.type === a.dataset.v);
			a.hidden = a.dataset.v === 'up' && !p.showUp;
		});
		this.scopeEl.querySelectorAll('[data-v]').forEach(function(a) { a.classList.toggle('active', p.scope === a.dataset.v); });
		var nf = this.activeFilters();
		this.optsBtn.classList.toggle('on', nf > 0);
		this.optsBtn.title = nf ? _('%s filtros activos').format(nf) : _('Opciones de visualización');

		var cols = COLS.filter(function(c) { return self.colOn(c); });
		var none = this.rows.length ? (p.scope === 'offline' ? _('No hay clientes sin conexión en el historial.') : _('Ningún cliente coincide con los filtros.')) : _('Todavía no hay datos.');
		this.noteEl.textContent = this.hist.updated ? '' : _('Historial no disponible (servicio consola-stats parado)');
		this.wrapEl.hidden = this.narrow;
		this.tilesEl.hidden = !this.narrow;

		/* sin sitio para la tabla: una tarjeta por cliente */
		if (this.narrow) {
			cui.fillTiles(this.tilesEl, rows.length ? rows.map(function(r) { return self.clientTile(r, cols); }) : [ E('p', { 'class': 'c-tiles-empty' }, [ none ]) ]);
			return this.paintPanel();
		}

		/* cabecera */
		this.headEl.innerHTML = '';
		cols.forEach(function(c) {
			var th = E('th', { 'data-k': c[0], 'class': (c[3] ? 'c-num' : '') + (k === c[0] ? ' sorted' : ''), 'data-dir': k === c[0] ? (dir > 0 ? 'asc' : 'desc') : '' }, [ c[1] ]);
			th.addEventListener('click', function() {
				if (p.sort === c[0]) p.dir = -p.dir; else { p.sort = c[0]; p.dir = 1; }
				self.savePrefs(); self.paint();
			});
			self.headEl.appendChild(th);
		});

		/* filas */
		var body = this.bodyEl;
		body.innerHTML = '';
		if (!rows.length)
			body.appendChild(E('tr', { 'class': 'c-empty' }, [ E('td', { 'colspan': cols.length }, [ none ]) ]));
		rows.forEach(function(r) {
			var sel = self.panel && self.panel.type === 'client' && self.panel.mac === r.mac;
			var tr = E('tr', { 'class': 'c-crow' + (sel ? ' selected' : '') + (r.online ? '' : ' c-offline') }, cols.map(function(c) {
				return E('td', { 'data-title': c[1], 'class': (c[3] ? 'c-num' : '') + (c[0] === 'ip' || c[0] === 'mac' ? ' c-mono' : '') }, [ self.cell(r, c[0]) ]);
			}));
			tr.addEventListener('click', function() { self.open({ type: 'client', mac: r.mac, tab: (self.panel && self.panel.tab) || 'sum' }); });
			body.appendChild(tr);
		});

		this.paintPanel();
	},

	activeFilters: function() {
		var p = this.prefs, n = 0;
		if (!p.showUp) n++;
		[ 'nets', 'bands', 'exp' ].forEach(function(g) { Object.keys(p[g]).forEach(function(k) { if (p[g][k] === false) n++; }); });
		Object.keys(p.names).forEach(function(k) { if (p.names[k]) n++; });
		return n;
	},

	open: function(target) {
		var same = this.panel && target && this.panel.type === target.type && (target.type !== 'client' || this.panel.mac === target.mac);
		if (same && !target.keep) this.panel = null;
		else this.panel = target;
		this.paint();
	},

	/* ------------------------------------------------------------ panel */
	paintPanel: function() {
		var p = this.panel;
		if (!p) return cui.fillPanel(this.panelEl, null);
		if (p.type === 'opts') return this.paintOpts();
		var r = null;
		for (var i = 0; i < this.rows.length; i++) if (this.rows[i].mac === p.mac) r = this.rows[i];
		if (!r) { this.panel = null; return cui.fillPanel(this.panelEl, null); }
		/* no repintar el formulario de ajustes mientras se escribe en él */
		var ae = document.activeElement;
		if (p.tab === 'set' && this.panelEl.dataset.view === r.mac + ':set' && ae && this.panelEl.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName)) return;
		var keep = this.panelEl.dataset.view === r.mac + ':' + p.tab ? this.panelEl.scrollTop : 0;
		this.panelEl.dataset.view = r.mac + ':' + p.tab;

		var self = this;
		var tabs = this.tabs([ [ 'sum', IC.eye, _('Resumen') ], [ 'stats', IC.bars, _('Estadísticas') ], [ 'set', IC.gear, _('Ajustes') ] ], p.tab, function(t) {
			self.panel = { type: 'client', mac: r.mac, tab: t }; self.paintPanel();
		});
		var head = cui.panelHead(r.gw ? 'gw' : r.kind === 'wired' ? 'wired' : r.kind === 'up' ? 'up' : 'wifi', r.name || r.mac,
			(r.online ? _('En línea') : _('Sin conexión%s').format(r.last ? ' · ' + ago(r.last).toLowerCase() : '')) + (r.network && r.network !== '–' ? ' · ' + r.network : ''),
			function() { self.open(null); });

		var body = p.tab === 'stats' ? this.panelStats(r) : p.tab === 'set' ? this.panelSettings(r) : this.panelSummary(r);
		cui.fillPanel(this.panelEl, [ head, tabs ].concat(body));
		this.panelEl.scrollTop = keep;
	},

	tabs: function(list, cur, onPick) {
		return E('div', { 'class': 'c-ptabs', 'role': 'tablist' }, list.map(function(t) {
			var b = E('button', { 'type': 'button', 'role': 'tab', 'class': 'c-ptab' + (t[0] === cur ? ' active' : ''), 'aria-selected': t[0] === cur ? 'true' : 'false', 'title': t[2] });
			if (t[1]) b.appendChild(svg(t[1]));
			b.appendChild(E('span', {}, [ t[2] ]));
			b.addEventListener('click', function() { onPick(t[0]); });
			return b;
		}));
	},

	timeline: function(r) {
		var h = r.hist || {}, now = Math.floor(Date.now() / 1000), cur = now - now % 3600, segs = [];
		for (var i = 23; i >= 0; i--) {
			var key = String(cur - i * 3600), cls = '';
			if (h.p && h.p[key]) {
				if (h.sig && h.sig[key] && h.sig[key][1]) {
					var e = cui.experience(Math.round(h.sig[key][0] / h.sig[key][1]));
					cls = e ? e[1] : 'ok';
				}
				else cls = 'ok';
			}
			segs.push(E('i', { 'class': cls, 'title': new Date((cur - i * 3600) * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + (cls ? '' : (' ' + _('· sin conexión'))) }));
		}
		return E('div', { 'class': 'c-tline' }, [
			E('div', { 'class': 'c-tline-bar' }, segs),
			E('div', { 'class': 'c-tline-x' }, [ E('span', {}, [ _('Hace 24 h') ]), E('span', {}, [ _('Hace 12 h') ]), E('span', {}, [ _('Ahora') ]) ])
		]);
	},

	panelSummary: function(r) {
		var k = cui.kv.bind(cui), s = cui.sect.bind(cui);
		var expTitle = r.kind === 'wired' ? _('Experiencia con conexión por cable') : r.kind === 'wifi' ? _('Experiencia WiFi') : _('Presencia');
		return [
			E('div', { 'class': 'c-pcard' }, [
				E('div', { 'class': 'c-pcard-top' }, [
					E('div', {}, [
						E('strong', {}, [ r.name || r.mac ]),
						E('span', {}, [ r.online ? _('Conectado a %s').format(r.conn) : (r.kind === 'none' ? _('Aún no se ha conectado') : _('Última conexión: %s').format(r.conn || '–')) ])
					])
				])
			]),
			E('div', { 'class': 'c-pcard' }, [
				E('div', { 'class': 'c-pcard-row' }, [ E('strong', {}, [ expTitle ]), r.online && r.kind === 'wired' ? E('span', { 'class': 'c-exp-ok' }, [ r.tech ]) : r.online && r.exp ? E('span', { 'class': 'c-exp c-exp-' + r.exp[1] }, [ r.exp[0] ]) : E('span', { 'class': 'c-muted' }, [ r.online ? '–' : _('Sin conexión') ]) ]),
				this.timeline(r),
				E('div', { 'class': 'c-pcard-row c-muted' }, [
					E('span', {}, [ r.online && r.down != null ? '↓ ' + fmtRate(r.down) + '   ↑ ' + fmtRate(r.up) : r.online ? (r.solo ? _('Midiendo…') : r.kind === 'wired' ? _('Varios equipos en este puerto: el tráfico no se separa') : _('El tráfico de la red superior no pasa por este router')) : '' ]),
					E('span', {}, [ r.online ? fmtDur(r.uptime) : '' ])
				])
			]),
			s('', [
				k(_('Red'), r.network),
				k(_('Dirección IP'), r.ips.join(', ') || null),
				k(_('Dirección MAC'), r.mac + (cui.privateMac(r.mac) ? (' ' + _('(aleatoria)')) : '')),
				k(_('Nombre de host'), r.hostname),
				k(_('Proveedor'), r.vendor !== '–' ? r.vendor : null),
				k(_('Conexión'), r.conn),
				r.kind === 'wifi' && r.online ? k(_('Tecnología'), r.tech) : r.kind === 'wired' ? k(_('Velocidad del puerto'), r.tech) : null,
				r.kind === 'wifi' && r.online ? k(_('Canal'), r.channel) : null,
				r.signal != null && r.online ? k(_('Señal'), r.signal + ' dBm' + (r.noise ? (' ' + _('(ruido %s dBm)').format(r.noise)) : '')) : null,
				r.txRate && r.online ? k(_('Tasa de enlace'), '↓ ' + fmtRate(r.txRate * 1000) + ' · ↑ ' + fmtRate((r.rxRate || 0) * 1000)) : null,
				r.txPk != null && r.online ? k(_('Paq./bytes de bajada'), r.txPk + ' / ' + fmtBytes(r.txBytes)) : null,
				r.rxPk != null && r.online ? k(_('Paq./bytes de subida'), r.rxPk + ' / ' + fmtBytes(r.rxBytes)) : null,
				r.retries != null && r.online && r.txPk ? k(_('Reintentos TX'), (r.retries / (r.txPk + r.retries) * 100).toFixed(1) + ' %') : null,
				k(_('Visto por primera vez'), r.first ? when(r.first) : null),
				!r.online ? k(_('Última vez'), r.last ? when(r.last) : null) : null,
				r.note ? E('p', { 'class': 'c-muted c-note' }, [ r.note ]) : null
			])
		];
	},

	panelStats: function(r) {
		var h = (r.hist && r.hist.h) || {}, now = Math.floor(Date.now() / 1000), cur = now - now % 3600;
		var vals = [], max = 0;
		for (var i = 23; i >= 0; i--) {
			var v = h[String(cur - i * 3600)] || [ 0, 0 ];
			vals.push({ t: cur - i * 3600, d: v[0], u: v[1] });
			max = Math.max(max, v[0] + v[1]);
		}
		var u24 = r.usage || [ 0, 0 ];
		var bars = E('div', { 'class': 'c-hbars' }, vals.map(function(v) {
			var hd = max ? v.d / max * 100 : 0, hu = max ? v.u / max * 100 : 0;
			return E('div', { 'class': 'c-hbar', 'title': new Date(v.t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · ↓ ' + fmtBytes(v.d) + ' · ↑ ' + fmtBytes(v.u) }, [
				E('i', { 'class': 'up', 'style': 'height:' + hu.toFixed(1) + '%' }),
				E('i', { 'class': 'down', 'style': 'height:' + hd.toFixed(1) + '%' })
			]);
		}));
		var ev = ((r.hist && r.hist.ev) || []).slice().reverse();
		var canMeasure = r.kind === 'wifi' || (r.kind === 'wired' && r.down != null) || u24[0] + u24[1] > 0;

		return [
			E('div', { 'class': 'c-pcard' }, [
				E('div', { 'class': 'c-pcard-row' }, [ E('strong', {}, [ _('Actividad de tráfico') ]), E('span', { 'class': 'c-muted' }, [ _('Últimas 24 h') ]) ]),
				canMeasure ? E('div', {}, [
					E('div', { 'class': 'c-pcard-row' }, [
						E('span', {}, [ E('span', { 'class': 'c-arrow down' }, [ '↓ ' ]), fmtBytes(u24[0]) ]),
						E('span', {}, [ E('span', { 'class': 'c-arrow up' }, [ '↑ ' ]), fmtBytes(u24[1]) ]),
						E('strong', {}, [ fmtBytes(u24[0] + u24[1]) ])
					]),
					bars,
					E('div', { 'class': 'c-tline-x' }, [ E('span', {}, [ _('Hace 24 h') ]), E('span', {}, [ _('Hace 12 h') ]), E('span', {}, [ _('Ahora') ]) ]),
					r.tot ? E('p', { 'class': 'c-muted c-note' }, [ _('Desde que se vio por primera vez: ↓ %s · ↑ %s').format(fmtBytes(r.tot[0]), fmtBytes(r.tot[1])) ]) : ''
				]) : E('p', { 'class': 'c-muted' }, [ r.kind === 'up'
					? _('Este equipo no pasa por este router (está en la red superior), así que no se puede medir su tráfico desde aquí.')
					: _('Hay varios equipos detrás de este puerto: el tráfico no se puede separar por equipo.') ]),
				E('p', { 'class': 'c-muted c-note' }, [ _('El desglose por aplicación (DNS, YouTube, …) requiere inspección de paquetes, que este router no tiene.') ])
			]),
			E('div', { 'class': 'c-pcard' }, [
				E('div', { 'class': 'c-pcard-row' }, [ E('strong', {}, [ _('Registros de conexión') ]) ]),
				ev.length ? E('ul', { 'class': 'c-evlog' }, ev.map(function(e) {
					return E('li', { 'class': e.off ? 'off' : 'on' }, [
						E('span', {}, [ (e.off ? (_('Desconectado de') + ' ') : (_('Conectado a') + ' ')) + (e.at || '–') ]),
						e.off && (e.d || e.u) ? E('span', { 'class': 'c-evlog-bytes' }, [ E('span', { 'class': 'c-arrow down' }, [ '↓ ' ]), fmtBytes(e.d), '  ', E('span', { 'class': 'c-arrow up' }, [ '↑ ' ]), fmtBytes(e.u) ]) : '',
						E('span', { 'class': 'c-muted' }, [ when(e.t) ])
					]);
				})) : E('p', { 'class': 'c-muted' }, [ _('Aún no hay conexiones registradas.') ])
			])
		];
	},

	panelSettings: function(r) {
		var self = this;
		var name = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'value': r.alias || '', 'placeholder': r.auto || r.mac, 'maxlength': '64' });
		var note = E('textarea', { 'class': 'cbi-input-textarea', 'rows': '3', 'maxlength': '300', 'placeholder': _('Por ejemplo: dónde está o de quién es') }, [ r.note || '' ]);
		var save = E('button', { 'type': 'button', 'class': 'btn cbi-button cbi-button-action' }, [ _('Guardar') ]);
		save.addEventListener('click', function() {
			save.disabled = true;
			self.saveClient(r.mac, { name: name.value.trim(), note: note.value.trim(), blocked: r.blocked }).then(function() {
				ui.addNotification(null, E('p', {}, [ _('Guardado.') ]), 'info');
			}).finally(function() { save.disabled = false; });
		});

		var kick = r.kind === 'wifi' && r.online && r.ap ? E('button', { 'type': 'button', 'class': 'btn cbi-button' }, [ _('Desconectar') ]) : null;
		if (kick) kick.addEventListener('click', function() {
			kick.disabled = true;
			L.resolveDefault(rpc.declare({ object: 'hostapd.' + r.ap, method: 'del_client', params: [ 'addr', 'reason', 'deauth', 'ban_time' ] })(r.mac.toLowerCase(), 5, true, 0), null)
				.then(function() { ui.addNotification(null, E('p', {}, [ _('Se ha desconectado %s. Puede volver a conectarse enseguida.').format(r.name || r.mac) ]), 'info'); window.setTimeout(L.bind(self.refresh, self), 1500); });
		});

		var canBlock = r.kind === 'wifi' || r.kind === 'none' || r.blocked;
		var block = E('button', { 'type': 'button', 'class': 'btn cbi-button ' + (r.blocked ? 'cbi-button-action' : 'cbi-button-negative') }, [ r.blocked ? _('Desbloquear') : _('Bloquear') ]);
		block.disabled = !canBlock;
		block.addEventListener('click', function() {
			var blocking = !r.blocked;
			if (blocking && !confirm(_('¿Bloquear %s? El router lo desconectará de sus redes WiFi y no le dejará volver a conectarse.').format(r.name || r.mac))) return;
			block.disabled = true;
			self.saveClient(r.mac, { name: r.alias || '', note: r.note || '', blocked: blocking }).then(function() {
				if (blocking && r.ap) return L.resolveDefault(rpc.declare({ object: 'hostapd.' + r.ap, method: 'del_client', params: [ 'addr', 'reason', 'deauth', 'ban_time' ] })(r.mac.toLowerCase(), 5, true, 90000), null);
			}).then(function() {
				ui.addNotification(null, E('p', {}, [ blocking ? _('Bloqueado. Se aplica en todas las redes WiFi de este router.') : _('Desbloqueado. Podrá volver a conectarse en un minuto y medio como mucho.') ]), 'info');
			});
		});

		var forget = (r.alias || r.note || r.blocked) ? E('button', { 'type': 'button', 'class': 'btn cbi-button cbi-button-negative' }, [ _('Quitar nombre, nota y bloqueo') ]) : null;
		if (forget) forget.addEventListener('click', function() {
			forget.disabled = true;
			self.saveClient(r.mac, { name: '', note: '', blocked: false });
		});

		var relay = r.network && /casa|cliente/i.test(r.network) && r.kind !== 'wired';
		return [
			E('div', { 'class': 'c-pcard c-pform' }, [
				E('label', {}, [ E('span', {}, [ _('Nombre') ]), name ]),
				E('label', {}, [ E('span', {}, [ _('Nota') ]), note ]),
				E('div', { 'class': 'c-pform-actions' }, [
					r.auto ? E('span', { 'class': 'c-muted' }, [ _('Nombre automático: %s').format(r.auto) ]) : E('span'),
					save
				])
			]),
			E('div', { 'class': 'c-pcard' }, [
				E('div', { 'class': 'c-pcard-row' }, [ E('strong', {}, [ _('Configuración de IP') ]) ]),
				E('p', { 'class': 'c-muted' }, [ r.kind === 'none' ? _('Sin datos todavía.')
					: _('La dirección %s la asigna %s. Para fijarla, reserva la IP en ese servidor.').format(r.ip || '', relay || r.kind === 'up' ? _('la puerta de enlace de la red superior') : _('el servidor DHCP de esta red')) ])
			]),
			E('div', { 'class': 'c-pcard c-pactions' }, [
				kick, block, forget,
				!canBlock ? E('p', { 'class': 'c-muted c-note' }, [ r.kind === 'wired' ? _('Los equipos por cable no se pueden bloquear desde aquí.') : _('Este equipo no se conecta a una red WiFi de este router; bloquéalo en el punto de acceso al que se conecta.') ]) : null
			].filter(Boolean))
		];
	},

	saveClient: function(mac, v) {
		var self = this, s = sid(mac), exists = !!uci.get('consola', s);
		var vals = { mac: mac }, dels = [];
		if (v.name) vals.name = v.name; else dels.push('name');
		if (v.note) vals.note = v.note; else dels.push('note');
		if (v.blocked) vals.blocked = '1'; else dels.push('blocked');
		var empty = !v.name && !v.note && !v.blocked;
		var p;
		if (empty) p = exists ? callUciDelS('consola', s) : Promise.resolve();
		else if (exists) p = callUciSet('consola', s, vals).then(function() { return callUciDel('consola', s, dels); });
		else p = callUciAdd('consola', 'client', s, vals);
		return p.then(function() { return callCommit('consola'); }).then(function() {
			uci.unload('consola');
			return uci.load('consola');
		}).then(function() { return self.refresh(); }).catch(function(e) {
			ui.addNotification(null, E('p', {}, [ _('No se pudo guardar: %s. Si acabas de actualizar el tema, cierra la sesión y vuelve a entrar.').format(e.message || e) ]), 'danger');
		});
	},

	/* ------------------------------------------------------------ opciones de visualización */
	paintOpts: function() {
		var self = this, p = this.prefs, tab = this.panel.tab || 'filters';
		var close = function() { self.open(null); };
		var head = E('div', { 'class': 'c-panel-head' }, [
			E('div', { 'class': 'c-panel-ico' }, [ svg(IC.sliders) ]),
			E('div', { 'class': 'c-panel-title' }, [ E('strong', {}, [ _('Opciones de visualización') ]), E('span', {}, [ _('Se guardan en este navegador') ]) ]),
			(function() { var b = E('button', { 'class': 'c-panel-close', 'type': 'button', 'aria-label': _('Cerrar') }); b.appendChild(svg(ICON.close)); b.addEventListener('click', close); return b; })()
		]);
		var tabs = this.tabs([ [ 'filters', null, _('Filtros') ], [ 'cols', null, _('Columnas') ] ], tab, function(t) { self.panel = { type: 'opts', tab: t }; self.paintOpts(); });

		var check = function(label, on, count, onChange) {
			var cb = E('input', { 'type': 'checkbox' });
			cb.checked = on;
			cb.addEventListener('change', function() { onChange(cb.checked); self.savePrefs(); self.paint(); });
			return E('label', { 'class': 'c-opt' }, [ cb, E('span', {}, [ label ]), count != null ? E('span', { 'class': 'c-opt-n' }, [ String(count) ]) : '' ]);
		};
		var group = function(title, items) { return E('div', { 'class': 'c-pcard c-optgroup' }, [ title ? E('h4', {}, [ title ]) : '' ].concat(items)); };
		var count = function(skip, test) { return self.rows.filter(function(r) { return self.passFilters(r, skip) && test(r); }).length; };

		var body;
		if (tab === 'cols') {
			body = [ group(_('Columnas visibles'), COLS.map(function(c) {
				if (c[0] === 'name') return E('label', { 'class': 'c-opt disabled' }, [ E('input', { 'type': 'checkbox', 'checked': '', 'disabled': '' }), E('span', {}, [ c[1] ]) ]);
				return check(c[1], self.colOn(c), null, function(on) { p.cols[c[0]] = on; });
			})) ];
		}
		else {
			var netNames = {};
			this.rows.forEach(function(r) { if (r.network && r.network !== '–') netNames[r.network] = true; });
			body = [
				group('', [ check(_('Mostrar los equipos de la red superior'), p.showUp, count('showUp', function(r) { return r.kind === 'up'; }), function(on) { p.showUp = on; }) ]),
				group(_('Redes'), Object.keys(netNames).sort().map(function(n) {
					return check(n, p.nets[n] !== false, count('nets', function(r) { return r.network === n; }), function(on) { p.nets[n] = on; });
				})),
				group(_('Banda WiFi'), [ [ '2.4', _('2,4 GHz') ], [ '5', '5 GHz' ] ].map(function(b) {
					return check(b[1], p.bands[b[0]] !== false, count('bands', function(r) { return r.kind === 'wifi' && r.band === b[0]; }), function(on) { p.bands[b[0]] = on; });
				})),
				group(_('Experiencia'), EXP_KEYS.map(function(e) {
					return check(e[1], p.exp[e[0]] !== false, count('exp', function(r) { return r.expKey === e[0]; }), function(on) { p.exp[e[0]] = on; });
				})),
				group(_('Clientes'), [ E('p', { 'class': 'c-muted c-note' }, [ _('Marca uno o varios para ver solo esos.') ]) ].concat(NAME_KEYS.map(function(n) {
					return check(n[1], !!p.names[n[0]], count('names', function(r) { return n[0] === 'blocked' ? r.blocked : n[0] === 'noted' ? !!r.note : r.nameKey === n[0]; }), function(on) { p.names[n[0]] = on; });
				})))
			];
		}
		var reset = E('a', { 'href': '#', 'class': 'c-link c-opts-reset' }, [ _('Restaurar predeterminado') ]);
		reset.addEventListener('click', function(ev) {
			ev.preventDefault();
			if (tab === 'cols') p.cols = {};
			else Object.assign(p, { showUp: true, nets: {}, bands: {}, exp: {}, names: {} });
			self.savePrefs(); self.paint();
		});
		var keep = this.panelEl.dataset.view === 'opts:' + tab ? this.panelEl.scrollTop : 0;
		this.panelEl.dataset.view = 'opts:' + tab;
		cui.fillPanel(this.panelEl, [ head, tabs ].concat(body, [ E('div', { 'class': 'c-panel-sect' }, [ reset ]) ]));
		this.panelEl.scrollTop = keep;
	},

	addClient: function() {
		var self = this;
		var mac = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'placeholder': 'AA:BB:CC:DD:EE:FF' });
		var name = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'maxlength': '64' });
		var note = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'maxlength': '300' });
		var err = E('p', { 'class': 'c-muted', 'style': 'color:var(--c-err-text)' });
		ui.showModal(_('Añadir cliente'), [
			E('div', { 'class': 'c-pform' }, [
				E('label', {}, [ E('span', {}, [ _('Dirección MAC') ]), mac ]),
				E('label', {}, [ E('span', {}, [ _('Alias / nombre del dispositivo') ]), name ]),
				E('label', {}, [ E('span', {}, [ _('Nota (opcional)') ]), note ]),
				err
			]),
			E('div', { 'class': 'right' }, [
				E('button', { 'class': 'btn cbi-button', 'click': ui.hideModal }, [ _('Cancelar') ]), ' ',
				E('button', { 'class': 'btn cbi-button cbi-button-action', 'click': function() {
					var m = mac.value.trim().replace(/-/g, ':').toUpperCase();
					if (!validMac(m)) { err.textContent = _('Escribe una dirección MAC válida, por ejemplo AA:BB:CC:DD:EE:FF.'); return; }
					if (!name.value.trim()) { err.textContent = _('Escribe un nombre.'); return; }
					var cur = self.aliases()[m] || {};
					self.saveClient(m, { name: name.value.trim(), note: note.value.trim() || cur.note || '', blocked: !!cur.blocked }).then(ui.hideModal);
				} }, [ _('Añadir cliente') ])
			])
		]);
		mac.focus();
	},

	/* ------------------------------------------------------------ render */
	render: function() {
		var self = this;
		this.loadPrefs();

		var seg = function(list, key) {
			var el = E('div', { 'class': 'c-seg' });
			list.forEach(function(f) {
				var a = E('a', { 'class': 'c-seg-opt', 'href': '#', 'data-v': f[0] }, [ f[1], f[2] ? E('span', { 'class': 'c-count' }, [ '' ]) : '' ]);
				a.addEventListener('click', function(ev) { ev.preventDefault(); self.prefs[key] = f[0]; self.savePrefs(); self.paint(); });
				el.appendChild(a);
			});
			return el;
		};
		this.typeEl = seg([ [ 'all', _('Todos'), true ], [ 'wifi', 'WiFi', true ], [ 'wired', _('Cableado'), true ], [ 'up', _('Red superior'), true ] ], 'type');
		this.scopeEl = seg([ [ 'online', _('En línea') ], [ 'offline', _('Sin conexión') ], [ 'all', _('Todos') ] ], 'scope');

		var iconBtn = function(icon, title, fn) {
			var b = E('button', { 'type': 'button', 'class': 'c-iconbtn', 'title': title, 'aria-label': title });
			b.appendChild(svg(icon));
			b.addEventListener('click', fn);
			return b;
		};
		var addBtn = iconBtn(IC.plus, _('Añadir cliente'), function() { self.addClient(); });
		this.optsBtn = iconBtn(IC.sliders, _('Opciones de visualización'), function() { self.open({ type: 'opts', tab: 'filters' }); });

		this.noteEl = E('div', { 'class': 'c-toolbar-note' });
		this.headEl = E('tr');
		this.bodyEl = E('tbody', {}, [ E('tr', { 'class': 'c-empty' }, [ E('td', {}, [ E('span', { 'class': 'spinning' }, [ _('Cargando clientes…') ]) ]) ]) ]);
		this.panelEl = E('aside', { 'class': 'c-panel' });

		var wrap = this.wrapEl = E('div', { 'class': 'c-ctable-wrap' }, [ E('table', { 'class': 'c-ctable c-ctable-sticky' }, [ E('thead', {}, [ this.headEl ]), this.bodyEl ]) ]);
		wrap.addEventListener('scroll', function() { wrap.classList.toggle('c-scrolled', wrap.scrollLeft > 0); }, { passive: true });

		this.tilesEl = E('div', { 'class': 'c-tiles', 'hidden': '' });
		this.narrow = false;

		var root = E('div', { 'class': 'c-clients' }, [
			E('div', { 'class': 'c-toolbar' }, [
				cui.searchBox(function(q) { self.query = q; self.paint(); }),
				this.typeEl, E('div', { 'class': 'c-toolbar-spacer' }), this.noteEl, this.scopeEl, addBtn, this.optsBtn
			]),
			wrap, this.tilesEl,
			this.panelEl
		]);

		/* tabla o tarjetas, según el ancho que queda (también cambia al abrir el panel o girar el móvil) */
		new ResizeObserver(function() {
			var w = root.clientWidth, narrow = w > 0 && w < 760;
			if (!w || narrow === self.narrow) return;
			self.narrow = narrow;
			if (self.rows) self.paint();
		}).observe(root);

		document.addEventListener('keydown', function(ev) { if (ev.key === 'Escape' && self.panel && !document.querySelector('#modal_overlay:not([style*="none"]) .modal')) self.open(null); });

		/* #mac=AA:BB:… (desde Topología) abre ese cliente */
		var want = /^#mac=([0-9A-Fa-f:]{17})$/.exec(location.hash || '');
		this.refresh().then(function() {
			if (want) self.open({ type: 'client', mac: want[1].toUpperCase(), tab: 'sum' });
		});
		poll.add(L.bind(this.refresh, this), cui.interval());
		return root;
	}
});

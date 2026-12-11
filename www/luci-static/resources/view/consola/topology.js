'use strict';
'require view';
'require rpc';
'require poll';
'require uci';
'require ui';
'require consola.ui as cui';

/*
 * luci-theme-consola — vista Topología
 *
 * Árbol de izquierda (Internet) a derecha (equipos), o de arriba abajo:
 *   Internet → puerta de enlace → red cableada / punto de acceso superior
 *   → este router → equipos por puerto y redes WiFi → clientes WiFi.
 *
 * Lienzo con zoom y desplazamiento (rueda, arrastrar, pellizcar, botones), ramas que se
 * contraen, filtros y vista de tráfico. Pensado para routers modestos:
 *   - las posiciones se calculan (no se mide el DOM) y solo se reconstruye el dibujo
 *     cuando cambia la forma del árbol; en cada lectura solo se actualizan textos;
 *   - en cada lectura se piden solo los contadores (dispositivos y estaciones WiFi);
 *     nombres, rutas y tabla del puente, una de cada tres;
 *   - con la pestaña oculta no se pide nada al router;
 *   - el tráfico es una animación CSS de una línea por enlace activo, que se detiene
 *     fuera de pantalla y con «Reducir animaciones».
 * Qué hay detrás de cada puerto sale de la tabla del puente (/sys/class/net/<br>/brforward).
 */

var callIfDump  = rpc.declare({ object: 'network.interface', method: 'dump', expect: { 'interface': [] } });
var callWifi    = rpc.declare({ object: 'luci-rpc', method: 'getWirelessDevices', expect: { '': {} } });
var callNetDevs = rpc.declare({ object: 'luci-rpc', method: 'getNetworkDevices', expect: { '': {} } });
var callBoard   = rpc.declare({ object: 'system', method: 'board', expect: { '': {} } });
var callAssoc   = rpc.declare({ object: 'iwinfo', method: 'assoclist', params: [ 'device' ], expect: { results: [] } });
var callRead    = rpc.declare({ object: 'file', method: 'read', params: [ 'path' ], expect: { data: '' } });
var callUciAdd  = rpc.declare({ object: 'uci', method: 'add', params: [ 'config', 'type', 'name', 'values' ] });
var callUciAddA = rpc.declare({ object: 'uci', method: 'add', params: [ 'config', 'type', 'values' ] });   /* sección anónima */
var callUciSet  = rpc.declare({ object: 'uci', method: 'set', params: [ 'config', 'section', 'values' ] });
var callUciDel  = rpc.declare({ object: 'uci', method: 'delete', params: [ 'config', 'section', 'options' ] });
var callUciDelS = rpc.declare({ object: 'uci', method: 'delete', params: [ 'config', 'section' ] });
var callCommit  = rpc.declare({ object: 'uci', method: 'commit', params: [ 'config' ] });
var callAplicar = rpc.declare({ object: 'consola.fw', method: 'velocidad_aplicar', expect: { '': {} } });

var MAX_KIDS = 40;          /* equipos por rama antes de agruparlos en «+N más» */
var SLOW_EVERY = 3;         /* nombres, rutas y tabla del puente: una lectura de cada tres */
var COL = 380, ROW = 88;    /* horizontal: distancia entre columnas y entre filas */
var VCOL = 240, VROW = 200; /* vertical */
var NODE_H = 52, ZMIN = 0.1, ZMAX = 2;
var PREF_KEY = 'consola.topo';

var S = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">';
var IC = {
	cloud:    S + '<path d="M7 18h10.5a4 4 0 00.6-7.95A6 6 0 006.4 9.1 4.5 4.5 0 007 18z"/></svg>',
	sw:       S + '<rect x="2.5" y="7" width="19" height="10" rx="2"/><path d="M6 12h.01M9 12h.01M12 12h.01M15 12h.01M18 12h.01"/></svg>',
	ap:       S + '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/></svg>',
	host:     S + '<rect x="3" y="4.5" width="18" height="12" rx="1.5"/><path d="M8.5 20h7M12 16.5V20"/></svg>',
	more:     S + '<path d="M6 12h.01M12 12h.01M18 12h.01"/></svg>',
	phone:    S + '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/></svg>',
	tablet:   S + '<rect x="4.5" y="2.5" width="15" height="19" rx="2"/><path d="M11 18.5h2"/></svg>',
	laptop:   S + '<rect x="4.5" y="5" width="15" height="10.5" rx="1.5"/><path d="M2.5 19h19"/></svg>',
	tv:       S + '<rect x="2.5" y="6" width="19" height="12.5" rx="1.5"/><path d="M8 2.5l4 3.5 4-3.5"/></svg>',
	camera:   S + '<circle cx="12" cy="10" r="5.5"/><circle cx="12" cy="10" r="1.8"/><path d="M8 20.5h8M12 15.5v5"/></svg>',
	smart:    S + '<path d="M9 3v4M15 3v4"/><rect x="6" y="7" width="12" height="9" rx="2"/><path d="M12 16v5"/></svg>',
	speaker:  S + '<rect x="6" y="2.5" width="12" height="19" rx="2"/><circle cx="12" cy="14.5" r="3.2"/><circle cx="12" cy="7" r=".8"/></svg>',
	printer:  S + '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="1.5"/><path d="M7 14h10v7H7z"/></svg>',
	console:  S + '<path d="M6.5 8h11A4.5 4.5 0 0122 12.5v.5a3.5 3.5 0 01-6.3 2.1L15 14H9l-.7 1.1A3.5 3.5 0 012 13v-.5A4.5 4.5 0 016.5 8z"/><path d="M7.5 10.5v3M6 12h3M15.5 11.5h.01M17.5 13h.01"/></svg>',
	server:   S + '<rect x="4" y="3" width="16" height="7" rx="1.5"/><rect x="4" y="14" width="16" height="7" rx="1.5"/><path d="M8 6.5h.01M8 17.5h.01"/></svg>',
	watch:    S + '<rect x="7" y="6" width="10" height="12" rx="2.5"/><path d="M9 6l1-3.5h4L15 6M9 18l1 3.5h4l1-3.5"/></svg>',
	sliders:  S + '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>',
	flow:     S + '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5 3.5-5 3.5z"/></svg>',
	rotate:   S + '<path d="M4 12a8 8 0 0113.7-5.6L20 8.7"/><path d="M20 4v4.7h-4.7"/><path d="M20 12a8 8 0 01-13.7 5.6L4 15.3"/><path d="M4 20v-4.7h4.7"/></svg>',
	plus:     S + '<path d="M12 5v14M5 12h14"/></svg>',
	minus:    S + '<path d="M5 12h14"/></svg>',
	fit:      S + '<circle cx="12" cy="12" r="3"/><path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5"/><circle cx="12" cy="12" r="7.5"/></svg>',
	eye:      S + '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
	bars:     S + '<path d="M5 20V10M12 20V4M19 20v-7"/></svg>',
	gear:     S + '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>',
	net:      S + '<rect x="9" y="2.5" width="6" height="5" rx="1"/><rect x="2.5" y="16.5" width="6" height="5" rx="1"/><rect x="15.5" y="16.5" width="6" height="5" rx="1"/><path d="M12 7.5V12M5.5 16.5V12h13v4.5"/></svg>'
};

/* tipos de equipo que se pueden elegir como icono (el valor se guarda en /etc/config/consola) */
var TYPES = [
	[ 'phone', _('Teléfono') ], [ 'tablet', _('Tableta') ], [ 'laptop', 'Laptop' ], [ 'host', _('Computadora') ],
	[ 'tv', _('TV / reproductor') ], [ 'camera', _('Cámara') ], [ 'smart', _('Dispositivo inteligente') ], [ 'speaker', _('Altavoz') ],
	[ 'printer', _('Impresora') ], [ 'console', _('Consola de juegos') ], [ 'server', _('Servidor / NAS') ], [ 'ap', _('Punto de acceso / switch') ],
	[ 'watch', _('Reloj') ], [ 'more', _('Otro') ]
];
var TYPE_NAME = {};
TYPES.forEach(function(t) { TYPE_NAME[t[0]] = t[1]; });

/* icono automático por el nombre; las MAC aleatorias suelen ser teléfonos */
var GUESS = [
	[ /ipad|\btab\b|tablet|galaxy[-_ ]?tab/i, 'tablet' ],
	[ /m[oó]vil|celular|tel[eé]fono/i, 'phone' ],
	[ /port[aá]til/i, 'laptop' ],
	[ /enchufe|bombillo|bombilla|foco|interruptor|sensor/i, 'smart' ],
	[ /c[aá]mara/i, 'camera' ],
	[ /impresora/i, 'printer' ],
	[ /altavoz|bocina/i, 'speaker' ],
	[ /iphone|galaxy|redmi|xiaomi|poco|pixel|android|tecno|infinix|moto|huawei|honor|oppo|vivo|realme|nokia|phone|samsung-sm/i, 'phone' ],
	[ /televisor|\btv\b|smart[-_ ]?tv|fire[-_ ]?tv|firestick|roku|chromecast|shield|apple[-_ ]?tv|insignia|bravia|webos|tizen/i, 'tv' ],
	[ /watch/i, 'watch' ],
	[ /laptop|macbook|notebook|thinkpad|victus|pavilion|ideapad|vivobook|zenbook|aspire|inspiron|latitude/i, 'laptop' ],
	[ /desktop|imac|\bpc\b|workstation/i, 'host' ],
	[ /cam\b|camera|ipcam|ezviz|hikvision|dahua|reolink|wyze/i, 'camera' ],
	[ /printer|epson|canon|brother|laserjet|deskjet|officejet/i, 'printer' ],
	[ /xbox|playstation|\bps[345]\b|nintendo|switch-console/i, 'console' ],
	[ /echo|alexa|sonos|homepod|nest[-_ ]?(mini|audio)|speaker/i, 'speaker' ],
	[ /nas\b|synology|qnap|server|raspberry|pi-hole/i, 'server' ],
	[ /esp[-_]?\d|tuya|shelly|sonoff|tasmota|plug|bulb|smartlife|meross|tapo/i, 'smart' ],
	[ /linksys|tp-?link|unifi|\bu6\b|usw|mikrotik|openwrt|router|extender|mesh/i, 'ap' ]
];
function guessType(name, mac) {
	for (var i = 0; i < GUESS.length; i++) if (GUESS[i][0].test(name || '')) return GUESS[i][1];
	return cui.privateMac(mac || '') ? 'phone' : 'host';
}

function icon(name, cls) { return cui.svg(IC[name] || cui.ICON[name] || IC.host, cls); }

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

function portLabel(p) { return p === 'wan' ? 'WAN' : String(p).replace(/^lan(\d+)$/, 'LAN $1'); }
function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
function sid(mac) { return 'c_' + mac.replace(/:/g, '').toLowerCase(); }
function sumRates(list) {
	var o = null;
	list.forEach(function(r) { if (r) { o = o || { d: 0, u: 0 }; o.d += r.d || 0; o.u += r.u || 0; } });
	return o;
}
/* nivel de tráfico (0–4) para el grosor y la velocidad de la animación */
function level(r) {
	var v = r ? (r.d || 0) + (r.u || 0) : 0;
	return v < 8e3 ? 0 : v < 2e5 ? 1 : v < 2e6 ? 2 : v < 2e7 ? 3 : 4;
}
function rateTxt(r) { return r && level(r) ? '↓ ' + cui.fmtRate(r.d) + '  ↑ ' + cui.fmtRate(r.u) : ''; }

return view.extend({
	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	prev: {},
	lastRate: {},
	tick: 0,
	cache: null,
	graph: null,
	sel: null,             /* id del nodo con el panel abierto */
	ptab: 'sum',
	panelMode: null,       /* 'node' | 'net' | 'opts' */
	netSel: null,          /* red resaltada con los botones de red */
	view: null,            /* { x, y, k } */
	moved: false,          /* el usuario ha movido el lienzo: no reencuadrar solo */
	sig: '',
	els: null,

	load: function() {
		return Promise.all([
			uci.load('network').catch(function() {}),
			uci.load('consola').catch(function() {}),
			uci.load('dhcp').catch(function() {}),
			uci.load('firewall').catch(function() {}),
			L.resolveDefault(callBoard(), {})
		]);
	},

	/* ------------------------------------------------------------ preferencias */
	loadPrefs: function() {
		var p = {};
		try { p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch (e) {}
		this.prefs = Object.assign({ orient: null, traffic: false, collapsed: {}, kinds: {}, nets: {}, labels: {} }, p);
	},
	savePrefs: function() { try { localStorage.setItem(PREF_KEY, JSON.stringify(this.prefs)); } catch (e) {} },
	labelOn: function(k) { return this.prefs.labels[k] !== false; },

	/* orientación elegida; si no se ha elegido, vertical en pantallas más altas que anchas */
	orient: function() {
		if (this.prefs.orient) return this.prefs.orient;
		var st = this.stageEl;
		return st && st.clientWidth && st.clientHeight > st.clientWidth * 1.2 ? 'v' : 'h';
	},

	/* ------------------------------------------------------------ datos */
	rate: function(key, bytes, t) {
		var p = this.prev[key], v = null;
		if (bytes == null) return null;
		if (p && t > p.t && bytes >= p.b) v = (bytes - p.b) * 8 / (t - p.t);
		this.prev[key] = { b: bytes, t: t };
		return v;
	},

	fetch: function() {
		var self = this, slow = !this.cache || (this.tick++ % SLOW_EVERY === 0);
		var c = this.cache || {};
		var s = slow ? Promise.all([
			L.resolveDefault(callIfDump(), []),
			L.resolveDefault(callWifi(), {}),
			cui.hostHints(),
			cui.entrada()
		]) : Promise.resolve(null);

		return Promise.all([ s, L.resolveDefault(callNetDevs(), {}) ]).then(function(r) {
			var devs = r[1] || {};
			if (r[0]) {
				var wifi = r[0][1] || {}, wifs = [], ent = r[0][3];
				Object.keys(wifi).forEach(function(radio) {
					(wifi[radio].interfaces || []).forEach(function(i) {
						/* el enlace WiFi en espera (Internet por el puerto WAN) no se dibuja */
						if (ent && i.config && i.config.mode === 'sta' && L.toArray(i.config.network).indexOf(ent.red) >= 0) return;
						if (i.ifname && i.config) wifs.push({ radio: radio, ifname: i.ifname, mode: i.config.mode, ssid: i.config.ssid, network: L.toArray(i.config.network)[0], iw: i.iwinfo || {} });
					});
				});
				c = { ifaces: r[0][0] || [], wifs: wifs, hints: r[0][2] || {}, where: c.where || {}, ent: ent };
			}
			return Promise.all([
				Promise.all(c.wifs.map(function(i) { return L.resolveDefault(callAssoc(i.ifname), []).then(function(st) { return st || []; }); })),
				slow ? cui.learned(devs) : Promise.resolve(c.where)
			]).then(function(x) {
				c.where = x[1] || {};
				self.cache = c;
				var t = Date.now() / 1000, wifs = c.wifs.map(function(w, i) { return Object.assign({}, w, { stations: x[0][i] }); });
				var d = { ifaces: c.ifaces, wifs: wifs, devs: devs, hints: c.hints, where: c.where, t: t, ent: c.ent };
				self.measure(d);
				return d;
			});
		});
	},

	/* velocidades: por dispositivo de red (rx/tx) y por estación WiFi (desde el punto de acceso) */
	measure: function(d) {
		var self = this, dev = {}, sta = {};
		Object.keys(d.devs).forEach(function(n) {
			var st = d.devs[n].stats || {};
			dev[n] = { rx: self.rate('d:' + n + ':rx', st.rx_bytes, d.t), tx: self.rate('d:' + n + ':tx', st.tx_bytes, d.t) };
		});
		d.wifs.forEach(function(w) {
			if (w.mode !== 'ap') return;
			w.stations.forEach(function(st) {
				var m = String(st.mac).toUpperCase();
				sta[m] = { d: self.rate('s:' + m + ':tx', (st.tx || {}).bytes, d.t), u: self.rate('s:' + m + ':rx', (st.rx || {}).bytes, d.t) };
				if (sta[m].d == null) sta[m] = null;
			});
		});
		d.rates = { dev: dev, sta: sta };
	},

	/* de un dispositivo de red: hacia abajo (tx) o hacia arriba (rx, enlaces de subida) */
	devRate: function(d, name, uplink) {
		var r = d.rates.dev[name];
		if (!r || r.rx == null || r.tx == null) return null;
		return uplink ? { d: r.rx, u: r.tx } : { d: r.tx, u: r.rx };
	},

	/* ------------------------------------------------------------ modelo */
	model: function(d) {
		var self = this, board = this.board || {}, devs = d.devs, P = this.prefs;
		var nodes = {}, edges = [], order = [];
		var counts = { kinds: { w24: 0, w5: 0, wired: 0 }, nets: {} };
		var add = function(col, n) { nodes[n.id] = n; n.col = col; order.push(n.id); return n; };
		var link = function(from, to, o) { edges.push(Object.assign({ from: from, to: to, tree: true }, o || {})); };
		var hint = function(mac) { return d.hints[mac] || d.hints[mac.toLowerCase()] || {}; };
		var own = {};
		Object.keys(devs).forEach(function(k) { if (devs[k].mac) own[devs[k].mac.toUpperCase()] = true; });

		/* redes con dirección IPv4 (para saber en qué red está cada equipo) */
		var nets = [];
		d.ifaces.forEach(function(i) {
			if (!i.up || i.interface === 'loopback') return;
			(i['ipv4-address'] || []).forEach(function(a) { nets.push({ name: i.interface, addr: a.address, mask: a.mask, proto: i.proto, dev: i.l3_device || i.device }); });
		});
		var netOf = function(ip) {
			if (!ip) return null;
			for (var j = 0; j < nets.length; j++) if (cui.inNet(ip, nets[j].addr, nets[j].mask)) return nets[j].name;
			return null;
		};

		/* nombres e iconos propios (Clientes / Ajustes de este panel) */
		var custom = {};
		(uci.sections('consola', 'client') || []).forEach(function(s) { if (s.mac) custom[s.mac.toUpperCase()] = s; });

		/* puerta de enlace por defecto */
		var gwIp = null, gwIface = null;
		d.ifaces.forEach(function(i) {   /* la de menor métrica */
			(i.route || []).forEach(function(r) {
				if (r.target !== '0.0.0.0' || r.mask !== 0 || r.table || (gwIface && (i.metric || 0) >= (gwIface.metric || 0))) return;
				gwIp = r.nexthop; gwIface = i;
			});
		});
		var gwMac = null, gwIps = [];
		Object.keys(d.hints).forEach(function(m) {
			if ((d.hints[m].ipaddrs || []).indexOf(gwIp) >= 0) { gwMac = m.toUpperCase(); gwIps = d.hints[m].ipaddrs; }
		});
		var uplinkPort = gwMac ? d.where[gwMac] : null;
		if (d.ent && devs.wan) uplinkPort = 'wan';

		var inet = add(0, { id: 'inet', kind: 'inet', title: 'Internet', sub: gwIp ? _('Ruta por %s').format(gwIp) : _('Sin ruta por defecto'), ok: !!gwIp, icon: 'cloud' });

		var gw = null;
		if (gwIp) {
			gw = add(1, { id: 'gw', kind: 'gw', title: (gwMac && hint(gwMac).name) || _('Puerta de enlace'), sub: gwIps.length > 1 ? gwIps.join(' · ') : gwIp, ok: true, icon: 'gw', mac: gwMac, ips: gwIps.length ? gwIps : [ gwIp ] });
			link('inet', 'gw', { kind: 'wan' });
		}

		/* equipos aprendidos por puerto (sin los propios ni la puerta de enlace) */
		var byPort = {};
		Object.keys(d.where).forEach(function(mac) {
			if (own[mac] || mac === gwMac) return;
			(byPort[d.where[mac]] = byPort[d.where[mac]] || []).push(mac);
		});

		/* red cableada superior */
		var upNode = null, upRates = [];
		if (gw && gwIface && !/^(wwan|phy)/.test(gwIface.l3_device || '')) {
			var upHosts = uplinkPort ? (byPort[uplinkPort] || []) : [];
			upNode = add(2, {
				id: 'upnet', kind: 'upnet', icon: 'sw',
				title: _('Red cableada superior'),
				sub: upHosts.length ? plural(upHosts.length, _('equipo más'), _('equipos más')) : (_('Por cable · %s').format(d.ent ? _('puerto WAN') : gwIface.interface)),
				ok: true, hosts: upHosts, port: uplinkPort, iface: gwIface.interface
			});
			link('gw', 'upnet', { kind: 'net' });
		}

		/* puntos de acceso superiores (enlaces WiFi cliente) */
		var upAps = [];
		d.wifs.filter(function(i) { return i.mode === 'sta'; }).forEach(function(s) {
			var ap = (s.stations || [])[0];
			var bssid = ap ? String(ap.mac).toUpperCase() : null;
			var g = bssid ? upAps.filter(function(a) { return a.bssids.some(function(b) { return sameRadio(b, bssid); }); })[0] : null;
			if (!g) { g = { id: 'upap' + upAps.length, bssids: [], links: [] }; upAps.push(g); }
			if (bssid) g.bssids.push(bssid);
			g.links.push({ sta: s, ap: ap });
		});
		upAps.forEach(function(g) {
			add(2, {
				id: g.id, kind: 'upap', icon: 'ap', ok: g.links.some(function(l) { return l.ap; }),
				title: _('Punto de acceso superior'),
				sub: g.links.map(function(l) { return l.sta.ssid; }).join(' · '),
				links: g.links
			});
			if (gw) link('gw', g.id, { kind: 'net' });
		});

		/* este router */
		var router = add(3, { id: 'router', kind: 'router', icon: 'router', title: board.hostname || 'OpenWrt', sub: board.model || '', ok: true, self: true });
		var routerLinked = false;
		var toRouter = function(from, o) { link(from, 'router', Object.assign(o, { tree: !routerLinked })); routerLinked = true; };
		if (upNode) {
			var ul = uplinkPort ? (devs[uplinkPort] || {}) : {};
			var ur = uplinkPort ? self.devRate(d, uplinkPort, true) : null;
			upRates.push(ur);
			upNode.rate = ur;
			toRouter('upnet', { kind: 'wired', label: (uplinkPort ? portLabel(uplinkPort) : 'Cable') + (speedTxt(ul.link) ? ' · ' + speedTxt(ul.link) : ''), port: true, rate: ur });
		}
		if (gw && !upNode && !upAps.length) toRouter('gw', { kind: 'wired' });
		upAps.forEach(function(g) {
			var gr = [];
			g.links.forEach(function(l, i) {
				var r = self.devRate(d, l.sta.ifname, true);
				gr.push(r);
				toRouter(g.id, {
					kind: 'wifi', off: i - (g.links.length - 1) / 2, down: !l.ap, ssid: true,
					label: l.sta.ssid + (l.ap ? ' · ' + (l.ap.signal ? l.ap.signal + ' dBm' : cui.band(l.sta.iw.channel)) : (' ' + _('· sin conexión'))),
					rate: r
				});
			});
			nodes[g.id].rate = sumRates(gr);
			upRates = upRates.concat(gr);
		});
		var wanRate = sumRates(upRates);
		inet.rate = wanRate;
		if (gw) gw.rate = wanRate;
		edges.forEach(function(e) { if (e.from === 'inet' || e.from === 'gw') e.rate = wanRate; });
		router.rate = wanRate;

		/* aguas abajo */
		var hostNode = function(col, mac, extra) {
			var h = hint(mac), ip = (h.ipaddrs || [])[0], cu = custom[mac] || {};
			var name = h.name || (cui.privateMac(mac) ? _('Equipo (MAC privada)') : mac);
			return add(col, Object.assign({
				id: 'h:' + mac, kind: 'host', title: name, sub: ip || mac, ok: true, mac: mac, ips: h.ipaddrs || [],
				net: netOf(ip), icon: cu.icon && IC[cu.icon] ? cu.icon : guessType(h.name, mac), iconSet: !!cu.icon, alias: cu.name || null
			}, extra || {}));
		};
		/* filtros de Opciones de visualización (y cuenta para sus casillas) */
		var shown = function(kind, mac) {
			var net = netOf((hint(mac).ipaddrs || [])[0]);
			counts.kinds[kind]++;
			if (net) counts.nets[net] = (counts.nets[net] || 0) + 1;
			return P.kinds[kind] !== false && (!net || P.nets[net] !== false);
		};
		var kidsOf = function(parent, col, macs, extraFn) {
			var vis = macs.filter(function(m) { return shown(extraFn(m).kind, m); });
			parent.total = macs.length;
			if (P.collapsed[parent.id]) { parent.folded = vis.length; return; }
			vis.slice(0, MAX_KIDS).forEach(function(mac) {
				var e = extraFn(mac);
				hostNode(col, mac, e.node);
				link(parent.id, 'h:' + mac, e.edge);
			});
			if (vis.length > MAX_KIDS) {
				add(col, { id: 'more:' + parent.id, kind: 'more', icon: 'more', title: _('+%s equipos más').format(vis.length - MAX_KIDS), sub: _('Ver la lista en Clientes'), ok: true, href: L.url('admin/consola-clients') });
				link(parent.id, 'more:' + parent.id, { kind: 'wired' });
			}
			parent.kids = Math.min(vis.length, MAX_KIDS + 1);
		};

		var down = [];
		Object.keys(byPort).sort().forEach(function(p) {
			if (p === uplinkPort || /^phy\d+-ap|^wlan/.test(p)) return;
			var macs = byPort[p], dv = devs[p] || {}, label = portLabel(p) + (speedTxt(dv.link) ? ' · ' + speedTxt(dv.link) : '');
			var pr = self.devRate(d, p, false);
			if (macs.length === 1) {
				if (!shown('wired', macs[0])) return;
				hostNode(4, macs[0], { port: p, rate: pr, wired: true });
				link('router', 'h:' + macs[0], { kind: 'wired', label: label, port: true, rate: pr });
			}
			else {
				var swn = add(4, { id: 'sw:' + p, kind: 'sw', icon: 'sw', title: _('Switch en %s').format(portLabel(p)), sub: plural(macs.length, _('equipo'), _('equipos')), ok: true, port: p, hosts: macs, rate: pr });
				link('router', 'sw:' + p, { kind: 'wired', label: label, port: true, rate: pr });
				kidsOf(swn, 5, macs, function() { return { kind: 'wired', node: { port: p, wired: true }, edge: { kind: 'wired' } }; });
			}
			down.push(pr);
		});

		/* redes WiFi de este router (una por SSID, juntando bandas) y sus clientes */
		var ssids = {};
		d.wifs.filter(function(i) { return i.mode === 'ap'; }).forEach(function(i) {
			var s = ssids[i.ssid] = ssids[i.ssid] || { ssid: i.ssid, network: i.network, bands: [], stations: [], ifaces: [] };
			if (i.iw.channel && s.bands.indexOf(cui.band(i.iw.channel)) < 0) s.bands.push(cui.band(i.iw.channel));
			s.ifaces.push(i);
			(i.stations || []).forEach(function(st) { s.stations.push({ st: st, ap: i }); });
		});
		Object.keys(ssids).forEach(function(k, idx) {
			var s = ssids[k], id = 'ssid:' + idx, byMac = {};
			s.stations.forEach(function(x) { byMac[String(x.st.mac).toUpperCase()] = x; });
			var sr = sumRates(Object.keys(byMac).map(function(m) { return d.rates.sta[m]; }));
			var sn = add(4, { id: id, kind: 'ssid', icon: 'wifi', title: s.ssid, sub: (s.bands.join(' + ') || 'WiFi') + ' · ' + plural(Object.keys(byMac).length, _('cliente'), _('clientes')), ok: true, network: s.network, bands: s.bands, stations: s.stations, ifaces: s.ifaces, rate: sr });
			link('router', id, { kind: 'wifi', rate: sr });
			down.push(sr);
			kidsOf(sn, 5, Object.keys(byMac), function(mac) {
				var x = byMac[mac], ch = x.ap.iw.channel, b5 = ch > 14;
				return {
					kind: b5 ? 'w5' : 'w24',
					node: { wifi: true, st: x.st, ssid: s.ssid, ap: x.ap.ifname, band: ch ? cui.band(ch) : '', exp: cui.experience(x.st.signal), rate: d.rates.sta[mac] },
					edge: { kind: 'wifi', ssid: true, label: (x.st.signal ? x.st.signal + ' dBm' : ''), sig: x.st.signal, rate: d.rates.sta[mac] }
				};
			});
		});
		if (!router.rate) router.rate = sumRates(down);

		/* una rama de puerto con un solo equipo también se puede plegar: no; solo los grupos */
		return { nodes: nodes, edges: edges, order: order, nets: nets, counts: counts, gwIface: gwIface && gwIface.interface };
	},

	/* ------------------------------------------------------------ disposición */
	layout: function(g) {
		var H = this.orient() !== 'v', kids = {}, parentOf = {};
		g.edges.forEach(function(e) { if (e.tree) { (kids[e.from] = kids[e.from] || []).push(e.to); parentOf[e.to] = e.from; } });

		/* columnas lógicas presentes → índice compacto */
		var cols = [];
		g.order.forEach(function(id) { if (cols.indexOf(g.nodes[id].col) < 0) cols.push(g.nodes[id].col); });
		cols.sort(function(a, b) { return a - b; });
		var ci = function(n) { return cols.indexOf(n.col); };

		/* aguas abajo: árbol ordenado desde el router (hojas en filas consecutivas) */
		var row = {}, next = 0;
		var place = function(id) {
			var ks = kids[id] || [];
			if (!ks.length) { row[id] = next++; return; }
			var before = next;
			ks.forEach(function(k) { if ((kids[k] || []).length && next > before) next += 0.35; place(k); });
			row[id] = (row[ks[0]] + row[ks[ks.length - 1]]) / 2;
			if (id !== 'router' && ks.length > 1) next += 0.35;
		};
		place('router');
		var ry = row.router;

		/* aguas arriba: en la línea del router; varios en una columna, repartidos alrededor */
		var pre = {};
		g.order.forEach(function(id) { var n = g.nodes[id]; if (n.col < g.nodes.router.col) (pre[n.col] = pre[n.col] || []).push(id); });
		Object.keys(pre).forEach(function(c) {
			pre[c].forEach(function(id, i) { row[id] = ry + (i - (pre[c].length - 1) / 2); });
		});

		var pos = {}, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
		g.order.forEach(function(id) {
			var n = g.nodes[id], w = n.kind === 'host' || n.kind === 'more' ? 184 : 196, c = ci(n), r = row[id] || 0, p;
			if (H) p = { x: c * COL, y: r * ROW - NODE_H / 2, w: w, h: NODE_H };
			else p = { x: r * VCOL - w / 2, y: c * VROW, w: w, h: NODE_H };
			pos[id] = p;
			minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
			maxX = Math.max(maxX, p.x + p.w); maxY = Math.max(maxY, p.y + p.h + 18);
		});
		return { pos: pos, H: H, box: { x: minX - 24, y: minY - 40, w: maxX - minX + 48, h: maxY - minY + 64 }, kids: kids };
	},

	/* línea de a hasta b: se dobla pronto y llega recta (ahí va la etiqueta).
	   fan: abanico de varios enlaces del mismo origen; at: desplazamiento del extremo de llegada en px */
	edgePath: function(a, b, H, fan, at) {
		var f = (fan || 0) * 8, t = (at || 0) + f, k;
		if (H) {
			var x1 = a.x + a.w, y1 = a.y + a.h / 2 + f, x2 = b.x, y2 = b.y + b.h / 2 + t;
			k = Math.min(44, (x2 - x1) / 4);
			return { d: 'M' + x1 + ' ' + y1 + ' C' + (x1 + k) + ' ' + y1 + ' ' + (x1 + k) + ' ' + y2 + ' ' + (x1 + 2 * k) + ' ' + y2 + ' L' + x2 + ' ' + y2, lx: x2 - 10, ly: y2, side: 'l' };
		}
		var X1 = a.x + a.w / 2 + f, Y1 = a.y + a.h, X2 = b.x + b.w / 2 + t, Y2 = b.y;
		k = Math.min(36, (Y2 - Y1) / 4);
		return { d: 'M' + X1 + ' ' + Y1 + ' C' + X1 + ' ' + (Y1 + k) + ' ' + X2 + ' ' + (Y1 + k) + ' ' + X2 + ' ' + (Y1 + 2 * k) + ' L' + X2 + ' ' + Y2,
			lx: X2 + (t < 0 ? -8 : 8), ly: Y2 - 24, side: t < 0 ? 'vl' : 'vr' };
	},

	/* ------------------------------------------------------------ dibujo */
	refresh: function() {
		if (document.hidden && this.data) return Promise.resolve();   /* sin trabajo para el router con la pestaña oculta */
		if (this.busy) return this.busy;                                /* nunca dos lecturas a la vez */
		var self = this;
		return this.busy = this.fetch().then(function(d) {
			self.data = d;
			var hc = self.hintCache = {};
			Object.keys(d.hints).forEach(function(m) { hc[m.toUpperCase()] = d.hints[m]; });
			self.redraw();
			self.stageEl.classList.add('c-ready');
			self.stageEl.classList.remove('c-failed');
		}).catch(function(err) {
			console.error(_('Topología:'), err);
			if (!self.graph) {
				self.stageEl.classList.add('c-failed');
				self.waitEl.textContent = _('No se pudo dibujar la red. Se vuelve a intentar en unos segundos…');
			}
		}).then(function() { self.busy = null; });
	},

	redraw: function() {
		if (!this.data) return;
		this.graph = this.model(this.data);
		var g = this.graph, P = this.prefs;
		var sig = this.orient() + '|' + g.order.map(function(id) { var n = g.nodes[id]; return id + (n.folded != null ? '~' + n.folded : ''); }).join(',')
			+ '|' + g.edges.map(function(e) { return e.from + '>' + e.to + (e.tree ? '' : '*'); }).join(',');
		if (sig !== this.sig) { this.sig = sig; this.build(); }
		else this.update();
		if (!this.view) { this.size(); this.fit(false); }   /* se dibujó antes de tener tamaño */
		this.paintChips();
		if (this.panelMode) this.paintPanel(true);
	},

	/* forma nueva: posiciones, nodos y líneas */
	build: function() {
		var self = this, g = this.graph, L_ = this.layout(g), els = this.els = this.els || {};
		this.lay = L_;
		var world = this.worldEl, nodesEl = this.nodesEl, svgEl = this.svgEl, labelsEl = this.labelsEl;
		this.stageEl.classList.toggle('c-topo-v', !L_.H);

		/* nodos: se reutilizan por id */
		var keep = {};
		g.order.forEach(function(id) {
			var n = g.nodes[id], p = L_.pos[id], el = els[id];
			if (!el) {
				el = els[id] = self.nodeEl(id);
				nodesEl.appendChild(el);
			}
			keep[id] = true;
			el.style.left = p.x + 'px';
			el.style.top = p.y + 'px';
			el.style.width = p.w + 'px';
			self.fillNode(el, n);
		});
		Object.keys(els).forEach(function(id) { if (!keep[id]) { els[id].remove(); delete els[id]; } });

		/* líneas, flujo y etiquetas */
		var NS = 'http://www.w3.org/2000/svg';
		svgEl.textContent = '';
		labelsEl.textContent = '';
		var b = L_.box;
		svgEl.setAttribute('viewBox', b.x + ' ' + b.y + ' ' + b.w + ' ' + b.h);
		svgEl.setAttribute('width', b.w); svgEl.setAttribute('height', b.h);
		svgEl.style.left = b.x + 'px'; svgEl.style.top = b.y + 'px';
		this.edgeEls = [];
		/* varias líneas que llegan al mismo equipo (enlaces de subida del router): extremos repartidos, en el orden de sus orígenes */
		var inc = {};
		g.edges.forEach(function(e) { if (L_.pos[e.from] && L_.pos[e.to]) (inc[e.to] = inc[e.to] || []).push(e); });
		var at = new Map();
		Object.keys(inc).forEach(function(to) {
			var list = inc[to];
			if (list.length < 2) return;
			var key = function(e) { var p = L_.pos[e.from]; return (L_.H ? p.y : p.x) + (e.off || 0); };
			list.slice().sort(function(x, y) { return key(x) - key(y); }).forEach(function(e, i) {
				at.set(e, (i - (list.length - 1) / 2) * (L_.H ? 22 : 64));
			});
		});
		var seen = {};
		g.edges.forEach(function(e) {
			var a = L_.pos[e.from], c = L_.pos[e.to];
			if (!a || !c) return;
			var geo = self.edgePath(a, c, L_.H, at.has(e) ? 0 : e.off, at.get(e) || 0);
			var base = document.createElementNS(NS, 'path');
			base.setAttribute('d', geo.d);
			var flow = document.createElementNS(NS, 'path');
			flow.setAttribute('d', geo.d);
			svgEl.appendChild(base);
			svgEl.appendChild(flow);
			var lab = E('div', { 'class': 'c-tlab', 'data-side': geo.side, 'style': 'left:' + geo.lx + 'px;top:' + geo.ly + 'px' }, [ E('span', { 'class': 'c-tlab-t' }), E('span', { 'class': 'c-tlab-r' }) ]);
			labelsEl.appendChild(lab);
			self.edgeEls.push({ k: self.edgeKey(e, seen), e: e, base: base, flow: flow, lab: lab });
		});
		this.update();
		if (!this.moved || !this.view) { this.size(); this.fit(false); }
	},

	nodeEl: function(id) {
		var self = this;
		var el = E('div', { 'class': 'c-tnode', 'data-id': id, 'role': 'button', 'tabindex': '0' }, [
			E('span', { 'class': 'c-tnode-ico' }),
			E('span', { 'class': 'c-tnode-txt' }, [ E('strong'), E('span') ]),
			E('span', { 'class': 'c-tnode-exp' }),
			E('span', { 'class': 'c-tnode-rate' })
		]);
		var go = function() {
			var n = self.graph && self.graph.nodes[id];
			if (!n) return;
			if (n.href) location.href = n.href; else self.select(id);
		};
		el.addEventListener('click', function(ev) { if (!self.dragged) go(); ev.stopPropagation(); });
		el.addEventListener('keydown', function(ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(); } });
		el.addEventListener('mouseenter', function() { self.hover(id, true); });
		el.addEventListener('mouseleave', function() { self.hover(id, false); });
		return el;
	},

	fillNode: function(el, n) {
		var cls = 'c-tnode c-tnode-' + n.kind + (n.self ? ' self' : '') + (this.sel === n.id ? ' selected' : '') + (n.ok ? '' : ' down')
			+ (this.netSel && n.kind === 'host' && n.net !== this.netSel ? ' dim' : '');
		if (el.className !== cls) el.className = cls;
		el.title = n.title + (n.sub ? ' — ' + n.sub : '');
		var ico = el.firstChild;
		if (ico.dataset.icon !== n.icon) { ico.dataset.icon = n.icon; ico.textContent = ''; ico.appendChild(icon(n.icon)); }
		var txt = el.children[1];
		if (txt.firstChild.textContent !== n.title) txt.firstChild.textContent = n.title;
		if (txt.lastChild.textContent !== (n.sub || '')) txt.lastChild.textContent = n.sub || '';
		var exp = el.children[2];
		exp.className = 'c-tnode-exp' + (n.exp ? ' c-exp-' + n.exp[1] : '');
		exp.title = n.exp ? _('Experiencia: %s').format(n.exp[0]) : '';
		el.children[3].textContent = this.prefs.traffic ? rateTxt(n.rate) : '';

		/* botón para plegar o desplegar la rama */
		var fold = el.querySelector('.c-tfold');
		var canFold = n.kids || n.folded != null;
		if (canFold && !fold) {
			var self = this;
			fold = E('button', { 'type': 'button', 'class': 'c-tfold' });
			fold.addEventListener('click', function(ev) {
				ev.stopPropagation();
				var c = self.prefs.collapsed;
				if (c[n.id]) delete c[n.id]; else c[n.id] = true;
				self.savePrefs();
				self.redraw();
			});
			el.appendChild(fold);
		}
		else if (!canFold && fold) { fold.remove(); fold = null; }
		if (fold) {
			var folded = n.folded != null;
			fold.textContent = folded ? '+' + n.folded : '−';
			fold.title = folded ? _('Mostrar %s').format(plural(n.folded, _('equipo'), _('equipos'))) : _('Ocultar los equipos de esta rama');
			fold.setAttribute('aria-label', fold.title);
			fold.classList.toggle('folded', folded);
		}
	},

	/* misma forma: solo textos, clases y velocidades */
	/* clave estable de una línea (puede haber varias entre los mismos equipos) */
	edgeKey: function(e, seen) {
		var k = e.from + '>' + e.to;
		seen[k] = (seen[k] || 0) + 1;
		return k + '#' + seen[k];
	},

	update: function() {
		var self = this, g = this.graph, P = this.prefs, els = this.els || {};
		g.order.forEach(function(id) { if (els[id]) self.fillNode(els[id], g.nodes[id]); });
		/* las líneas dibujadas se enlazan con las del último modelo: velocidades y textos al día */
		var cur = {}, seen = {};
		g.edges.forEach(function(e) { cur[self.edgeKey(e, seen)] = e; });
		(this.edgeEls || []).forEach(function(x) {
			if (cur[x.k]) x.e = cur[x.k];
			var e = x.e, dim = self.netSel && (self.isDim(e.to) || self.isDim(e.from));
			/* sin medida en esta vuelta (primera lectura, fallo puntual): se mantiene la anterior */
			var r = e.rate || self.lastRate[x.k] || null;
			if (e.rate) self.lastRate[x.k] = e.rate;
			var lv = level(r), up = r && (r.u || 0) > (r.d || 0);
			x.base.setAttribute('class', 'c-tedge c-tedge-' + e.kind + (e.down ? ' down' : '') + (lv >= 2 ? ' busy' : '') + (dim ? ' dim' : ''));
			/* con el tráfico activado todas las líneas en uso se mueven: hacia el equipo (bajada) o hacia Internet (subida) */
			x.flow.setAttribute('class', 'c-tflow' + (P.traffic && !e.down && !dim ? ' on l' + lv + (up ? ' up' : '') : ''));
			x.base.dataset.from = e.from; x.base.dataset.to = e.to;
			var t = e.label || '';
			if (e.ssid && !self.labelOn('ssid')) t = e.sig ? (self.labelOn('signal') ? e.sig + ' dBm' : '') : '';
			if (e.ssid && !self.labelOn('signal')) t = t.replace(/ ?·? ?-?\d+ dBm$/, '');
			if (e.port && !self.labelOn('port')) t = '';
			x.lab.firstChild.textContent = t;
			x.lab.lastChild.textContent = '';   /* la velocidad se ve bajo cada equipo */
			x.lab.className = 'c-tlab' + (e.down ? ' down' : '') + (dim ? ' dim' : '') + (t ? '' : ' empty');
			x.lab.dataset.from = e.from; x.lab.dataset.to = e.to;
		});
		this.stageEl.classList.toggle('c-traffic', !!P.traffic);
		if (this.trafficBtn) this.trafficBtn.classList.toggle('on', !!P.traffic);
	},

	isDim: function(id) {
		var n = this.graph.nodes[id];
		return n && n.kind === 'host' && n.net !== this.netSel;
	},

	hover: function(id, on) {
		this.stageEl.classList.toggle('c-topo-hl', on);
		this.stageEl.querySelectorAll('[data-from]').forEach(function(el) {
			var hit = on && (el.dataset.from === id || el.dataset.to === id);
			if (el.classList) el.classList.toggle('hl', hit);
			else el.setAttribute('class', (el.getAttribute('class') || '').replace(/ hl\b/, '') + (hit ? ' hl' : ''));
		});
	},

	/* ------------------------------------------------------------ zoom y desplazamiento */
	apply: function(anim) {
		var v = this.view, w = this.worldEl;
		if (!v) return;
		w.classList.toggle('c-anim', !!anim);
		w.style.transform = 'translate(' + v.x.toFixed(1) + 'px,' + v.y.toFixed(1) + 'px) scale(' + v.k.toFixed(4) + ')';
		this.stageEl.style.setProperty('--c-k', v.k.toFixed(3));
		if (this.zoomOut) { this.zoomOut.disabled = v.k <= ZMIN + 1e-3; this.zoomIn.disabled = v.k >= ZMAX - 1e-3; }
	},

	/* el lienzo ocupa lo que queda de ventana bajo lo que haya encima (avisos de LuCI, etc.) */
	size: function() {
		var st = this.stageEl, top = st.getBoundingClientRect().top + window.scrollY;
		var sab = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--c-sab')) || 0;   /* barra inferior del iPhone */
		var h = Math.max(360, Math.round(window.innerHeight - top - 16 - sab));
		if (Math.abs(st.offsetHeight - h) > 2) st.style.height = h + 'px';
	},

	fit: function(anim) {
		var b = this.lay && this.lay.box, st = this.stageEl;
		if (!b || !st.clientWidth) return;
		var W = st.clientWidth, Hh = st.clientHeight, pad = 28, top = 56;
		var k = Math.min((W - pad * 2) / b.w, (Hh - pad - top) / b.h, 1.1);
		k = Math.max(ZMIN, k);
		/* en el móvil, el encuadre automático no encoge la red hasta hacerla ilegible: se centra en
		   el router a un tamaño que se lee; el botón «Encuadrar» (anim) sí la muestra entera */
		var r = this.lay.pos && this.lay.pos.router;
		if (!anim && W < 600 && k < 0.45 && r) {
			k = 0.45;
			this.view = { k: k, x: W / 2 - (r.x + r.w / 2) * k, y: top + (Hh - top - pad) / 2 - (r.y + r.h / 2) * k };
		}
		else this.view = { k: k, x: (W - b.w * k) / 2 - b.x * k, y: top + (Hh - top - pad - b.h * k) / 2 - b.y * k };
		this.moved = false;
		this.apply(anim);
	},

	zoomAt: function(f, cx, cy, anim) {
		var v = this.view;
		if (!v) return;
		var k = Math.min(ZMAX, Math.max(ZMIN, v.k * f));
		if (cx == null) { cx = this.stageEl.clientWidth / 2; cy = this.stageEl.clientHeight / 2; }
		v.x = cx - (cx - v.x) * k / v.k;
		v.y = cy - (cy - v.y) * k / v.k;
		v.k = k;
		this.moved = true;
		this.apply(anim);
	},

	/* lleva un nodo a la vista si el panel lo tapa o está fuera */
	reveal: function(id) {
		var p = this.lay && this.lay.pos[id], v = this.view, st = this.stageEl;
		if (!p || !v) return;
		var right = st.clientWidth - (document.body.classList.contains('c-panel-open') && window.innerWidth > 860 ? 0 : 0);
		var sx = p.x * v.k + v.x, sy = p.y * v.k + v.y, sw = p.w * v.k;
		var dx = 0, dy = 0;
		if (sx < 16) dx = 16 - sx; else if (sx + sw > right - 16) dx = right - 16 - sx - sw;
		if (sy < 60) dy = 60 - sy; else if (sy + NODE_H * v.k > st.clientHeight - 16) dy = st.clientHeight - 16 - sy - NODE_H * v.k;
		if (dx || dy) { v.x += dx; v.y += dy; this.apply(true); }
	},

	bindCanvas: function() {
		var self = this, st = this.stageEl, pts = {}, start = null;
		var local = function(ev) { var r = st.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };

		st.addEventListener('wheel', function(ev) {
			if (!self.view) return;
			ev.preventDefault();
			var p = local(ev), dz = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
			if (ev.ctrlKey || Math.abs(dz) >= 1) self.zoomAt(Math.exp(-dz * (ev.ctrlKey ? 0.01 : 0.0018)), p.x, p.y, false);
		}, { passive: false });

		st.addEventListener('pointerdown', function(ev) {
			if (ev.button !== 0 || ev.target.closest('.c-tbar, .c-tzoom, .c-tfold, .c-tlegend')) return;
			pts[ev.pointerId] = local(ev);
			self.dragged = false;
			start = { v: Object.assign({}, self.view), pts: JSON.parse(JSON.stringify(pts)) };
			if (Object.keys(pts).length === 1 && ev.target.closest('.c-tnode')) return;   /* un clic en un nodo no arrastra hasta moverse */
			try { st.setPointerCapture(ev.pointerId); } catch (e) {}
		});
		st.addEventListener('pointermove', function(ev) {
			if (!pts[ev.pointerId] || !start || !self.view) return;
			pts[ev.pointerId] = local(ev);
			var ids = Object.keys(pts);
			if (ids.length === 1) {
				var a = start.pts[ids[0]], b = pts[ids[0]];
				if (!a) return;
				if (!self.dragged && Math.abs(b.x - a.x) + Math.abs(b.y - a.y) < 5) return;
				if (!self.dragged) { try { st.setPointerCapture(ev.pointerId); } catch (e) {} }
				self.dragged = true;
				st.classList.add('c-dragging');
				self.view.x = start.v.x + b.x - a.x;
				self.view.y = start.v.y + b.y - a.y;
				self.view.k = start.v.k;
			}
			else if (ids.length === 2 && start.pts[ids[0]] && start.pts[ids[1]]) {   /* pellizcar */
				var p0 = start.pts[ids[0]], p1 = start.pts[ids[1]], q0 = pts[ids[0]], q1 = pts[ids[1]];
				var d0 = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1, d1 = Math.hypot(q1.x - q0.x, q1.y - q0.y);
				var k = Math.min(ZMAX, Math.max(ZMIN, start.v.k * d1 / d0));
				var cx0 = (p0.x + p1.x) / 2, cy0 = (p0.y + p1.y) / 2, cx1 = (q0.x + q1.x) / 2, cy1 = (q0.y + q1.y) / 2;
				self.view.k = k;
				self.view.x = cx1 - (cx0 - start.v.x) * k / start.v.k;
				self.view.y = cy1 - (cy0 - start.v.y) * k / start.v.k;
				self.dragged = true;
			}
			self.moved = true;
			self.apply(false);
		});
		var end = function(ev) {
			delete pts[ev.pointerId];
			start = Object.keys(pts).length ? { v: Object.assign({}, self.view), pts: JSON.parse(JSON.stringify(pts)) } : null;
			st.classList.remove('c-dragging');
			window.setTimeout(function() { self.dragged = false; }, 0);
		};
		st.addEventListener('pointerup', end);
		st.addEventListener('pointercancel', end);
		st.addEventListener('click', function(ev) {
			if (!self.dragged && !ev.target.closest('.c-tnode, .c-tbar, .c-tzoom, .c-tlegend') && self.panelMode === 'node') self.closePanel();
		});
		st.addEventListener('keydown', function(ev) {
			if (ev.target !== st) return;
			var step = 60, v = self.view;
			if (!v) return;
			if (ev.key === '+' || ev.key === '=') self.zoomAt(1.25, null, null, true);
			else if (ev.key === '-') self.zoomAt(0.8, null, null, true);
			else if (ev.key === '0') self.fit(true);
			else if (/^Arrow/.test(ev.key)) {
				v.x += ev.key === 'ArrowLeft' ? step : ev.key === 'ArrowRight' ? -step : 0;
				v.y += ev.key === 'ArrowUp' ? step : ev.key === 'ArrowDown' ? -step : 0;
				self.moved = true; self.apply(true);
			}
			else return;
			ev.preventDefault();
		});
	},

	/* ------------------------------------------------------------ botones de red */
	paintChips: function() {
		var self = this, g = this.graph, box = this.chipsEl;
		/* redes locales: sin la de salida (salvo que tenga equipos) ni las VPN */
		var list = g.nets.filter(function(n) {
			return !/^(wireguard|openvpn|vpnc|l2tp|pptp)$/.test(n.proto) && (n.name !== g.gwIface || g.counts.nets[n.name]);
		});
		var key = list.map(function(n) { return n.name; }).join(',') + '|' + this.netSel;
		if (box.dataset.key === key) return;
		box.dataset.key = key;
		box.textContent = '';
		list.forEach(function(n) {
			var b = E('button', { 'type': 'button', 'class': 'c-tchip' + (self.netSel === n.name ? ' on' : ''), 'title': _('Ver los equipos de %s').format(cap(n.name)) }, [ cap(n.name) ]);
			b.addEventListener('click', function() {
				if (self.netSel === n.name) { self.netSel = null; self.closePanel(); }
				else { self.netSel = n.name; self.panelMode = 'net'; self.sel = null; }
				self.update(); self.paintChips(); self.paintPanel();
			});
			box.appendChild(b);
		});
	},

	/* ------------------------------------------------------------ panel lateral */
	select: function(id) {
		if (this.sel === id && this.panelMode === 'node') return this.closePanel();
		this.sel = id;
		this.panelMode = 'node';
		this.netSel = null;
		this.update();
		this.paintChips();
		this.paintPanel();
		var self = this;
		window.setTimeout(function() { self.reveal(id); }, 220);
	},

	closePanel: function() {
		this.sel = null;
		this.panelMode = null;
		this.netSel = null;
		if (this.graph) { this.update(); this.paintChips(); }
		cui.fillPanel(this.panelEl, null);
	},

	tabs: function(list, cur, onPick) {
		return E('div', { 'class': 'c-ptabs', 'role': 'tablist' }, list.map(function(t) {
			var b = E('button', { 'type': 'button', 'role': 'tab', 'class': 'c-ptab' + (t[0] === cur ? ' active' : ''), 'aria-selected': t[0] === cur ? 'true' : 'false', 'title': t[2] });
			b.appendChild(icon(t[1]));
			b.appendChild(E('span', {}, [ t[2] ]));
			b.addEventListener('click', function() { onPick(t[0]); });
			return b;
		}));
	},

	/* soft = repintado por una lectura nueva: no tocar el formulario mientras se escribe */
	paintPanel: function(soft) {
		var self = this, mode = this.panelMode;
		if (!mode) return cui.fillPanel(this.panelEl, null);
		var ae = document.activeElement;
		if (soft && ae && this.panelEl.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
		if (soft && mode === 'node' && this.ptab === 'set') return;
		var view = mode + ':' + (this.sel || this.netSel || '') + ':' + this.ptab;
		var keep = this.panelEl.dataset.view === view ? this.panelEl.scrollTop : 0;
		this.panelEl.dataset.view = view;
		var nodes = mode === 'opts' ? this.panelOpts() : mode === 'net' ? this.panelNet() : this.panelNode();
		if (!nodes) { this.panelMode = null; return cui.fillPanel(this.panelEl, null); }
		cui.fillPanel(this.panelEl, nodes);
		this.panelEl.scrollTop = keep;
	},

	head: function(ico, title, sub) {
		var self = this, close = E('button', { 'class': 'c-panel-close', 'type': 'button', 'aria-label': _('Cerrar') });
		close.appendChild(cui.svg(cui.ICON.close));
		close.addEventListener('click', function(ev) { ev.stopPropagation(); self.closePanel(); });
		return E('div', { 'class': 'c-panel-head' }, [
			E('div', { 'class': 'c-panel-ico' }, [ icon(ico) ]),
			E('div', { 'class': 'c-panel-title' }, [ E('strong', {}, [ title ]), E('span', {}, [ sub || '' ]) ]),
			close
		]);
	},

	panelNode: function() {
		var self = this, g = this.graph, n = g && this.sel ? g.nodes[this.sel] : null;
		if (!n) return null;
		var k = cui.kv.bind(cui), s = cui.sect.bind(cui);
		var hostList = function(macs) {
			return macs.slice(0, 40).map(function(m) {
				var h = self.hintCache[m] || {};
				var row = h.name ? k(h.name, (h.ipaddrs || [])[0] || m) : k(m, (h.ipaddrs || [])[0] || _('Sin IP conocida'));
				if (row && g.nodes['h:' + m]) { row.classList.add('c-kv-link'); row.addEventListener('click', function() { self.select('h:' + m); }); }
				return row;
			});
		};
		var goto = function(txt, path) { return s('', [ E('a', { 'class': 'c-link', 'href': L.url(path) }, [ txt ]) ]); };
		var rates = function(r) { return r && r.d != null ? k(_('Tráfico ahora'), '↓ ' + cui.fmtRate(r.d) + '  ·  ↑ ' + cui.fmtRate(r.u)) : null; };
		var parentName = function() {
			var e = g.edges.filter(function(e) { return e.to === n.id && e.tree; })[0];
			return e && g.nodes[e.from] ? g.nodes[e.from].title : null;
		};

		if (n.kind === 'host') {
			var tabs = this.tabs([ [ 'sum', 'eye', _('Resumen') ], [ 'stats', 'bars', _('Estadísticas') ], [ 'set', 'gear', _('Ajustes') ] ], this.ptab, function(t) { self.ptab = t; self.paintPanel(); });
			var body = this.ptab === 'stats' ? this.hostStats(n) : this.ptab === 'set' ? this.hostSettings(n) : this.hostSummary(n, parentName());
			return [ this.head(n.icon, n.title, n.wifi ? 'WiFi · ' + n.ssid + (n.band ? ' · ' + n.band : '') : _('Cable%s').format(n.port ? ' · ' + portLabel(n.port) : '')), tabs ].concat(body);
		}

		var ico = { inet: 'cloud', gw: 'gw', upnet: 'sw', upap: 'ap', router: 'router', ssid: 'wifi', sw: 'sw' }[n.kind] || 'host';
		var body2 = [];
		if (n.kind === 'inet')
			body2 = [ s(_('Salida'), [ k(_('Estado'), n.ok ? _('Con ruta por defecto') : _('Sin ruta por defecto')), k(_('Siguiente salto'), n.sub.replace(/^Ruta por /, '')), rates(n.rate) ]), goto(_('Probar la conexión en Ajustes → Internet'), 'admin/network/internet') ];
		else if (n.kind === 'gw')
			body2 = [ s(_('Puerta de enlace'), [ k(_('Direcciones IP'), n.ips.join(', ')), k(_('Dirección MAC'), n.mac), rates(n.rate) ]) ];
		else if (n.kind === 'upnet')
			body2 = [
				s(_('Enlace'), [ k(_('Puerto de este router'), n.port ? portLabel(n.port) : _('Desconocido')), k(_('Interfaz'), n.iface), rates(n.rate) ]),
				n.hosts.length ? s(_('Equipos vistos detrás de %s (%s)').format(n.port ? portLabel(n.port) : _('este enlace'), n.hosts.length), hostList(n.hosts)) : null,
				s('', [ E('p', { 'class': 'c-muted c-note' }, [ _('Son los equipos cuyo tráfico ha pasado por este puerto hacia el router: switches, puntos de acceso y equipos de la red superior.') ]) ])
			];
		else if (n.kind === 'upap')
			body2 = n.links.map(function(l) {
				return s(l.sta.ssid, [
					k(_('Estado'), l.ap ? _('Conectado') : _('Sin conexión')),
					k('BSSID', l.ap ? String(l.ap.mac).toUpperCase() : null),
					k(_('Señal'), l.ap && l.ap.signal ? l.ap.signal + ' dBm' : null),
					k(_('Canal'), l.sta.iw.channel ? l.sta.iw.channel + ' · ' + cui.band(l.sta.iw.channel) : null),
					k(_('Interfaz'), l.sta.ifname + (l.sta.network ? ' (' + l.sta.network + ')' : ''))
				]);
			}).concat([ s('', [ rates(n.rate) ]), goto(_('Ver los enlaces en Dispositivos'), 'admin/consola-devices') ]);
		else if (n.kind === 'router')
			body2 = [ s(_('Este router'), [ k(_('Modelo'), n.sub), k('Firmware', (this.board.release || {}).description), rates(n.rate) ]), goto(_('Ver detalle en Dispositivos'), 'admin/consola-devices'), goto(_('Ver los puertos'), 'admin/consola-ports') ];
		else if (n.kind === 'ssid')
			body2 = [
				s(_('Red WiFi'), [ k(_('Nombre (SSID)'), n.title), k(_('Bandas'), n.bands.join(' + ') || null), k(_('Red'), n.network ? cap(n.network) : null), k(_('Clientes'), String(n.total || 0)), rates(n.rate) ]),
				n.stations.length ? s(_('Clientes'), hostList(n.stations.map(function(x) { return String(x.st.mac).toUpperCase(); }).filter(function(m, i, a) { return a.indexOf(m) === i; }))) : null,
				goto(_('Ajustes de esta red WiFi'), 'admin/network/consola-wifi')
			];
		else if (n.kind === 'sw')
			body2 = [ s(_('Equipos detrás de %s (%s)').format(portLabel(n.port), n.hosts.length), hostList(n.hosts)), s('', [ rates(n.rate) ]), goto(_('Ver el puerto'), 'admin/consola-ports') ];

		return [ this.head(ico, n.title, n.sub) ].concat(body2);
	},

	hostSummary: function(n, parent) {
		var k = cui.kv.bind(cui), s = cui.sect.bind(cui), st = n.st || {}, rx = st.rx || {}, tx = st.tx || {};
		var r = n.rate;
		return [
			E('div', { 'class': 'c-pcard' }, [
				E('div', { 'class': 'c-pcard-top' }, [
					E('div', { 'class': 'c-tpic' }, [ icon(n.icon) ]),
					E('div', {}, [
						E('strong', {}, [ TYPE_NAME[n.icon] || _('Equipo') ]),
						E('span', {}, [ _('Conectado a %s').format(parent || _('este router')) ])
					])
				])
			]),
			E('div', { 'class': 'c-pcard' }, [
				E('div', { 'class': 'c-pcard-row' }, [
					E('strong', {}, [ n.wifi ? _('Experiencia WiFi') : _('Conexión por cable') ]),
					n.wifi ? cui.expEl(n.exp) : E('span', { 'class': 'c-exp-ok' }, [ n.port ? portLabel(n.port) : 'Cable' ])
				]),
				E('div', { 'class': 'c-pcard-row c-muted' }, [
					E('span', {}, r && r.d != null
						? [ E('span', { 'class': 'c-arrow down' }, [ '↓ ' ]), cui.fmtRate(r.d), '   ', E('span', { 'class': 'c-arrow up' }, [ '↑ ' ]), cui.fmtRate(r.u) ]
						: [ n.wired ? _('Varios equipos en este puerto: el tráfico no se separa') : _('Midiendo…') ]),
					E('span', {}, [ n.wifi ? cui.fmtDur(st.connected_time) : '' ])
				]),
				n.wifi ? E('div', { 'class': 'c-pcard-row' }, [
					E('span', {}, [ n.band || '' ]),
					E('span', {}, [ st.signal ? st.signal + ' dBm' : '' ])
				]) : ''
			]),
			s('', [
				k(_('Red'), n.net ? cap(n.net) : null),
				k(_('Dirección IP'), n.ips.join(', ') || null),
				k(_('Dirección MAC'), n.mac + (cui.privateMac(n.mac) ? (' ' + _('(aleatoria)')) : '')),
				k(_('Conexión'), n.wifi ? n.ssid + (n.band ? ' · ' + n.band : '') : (n.port ? 'Cable · ' + portLabel(n.port) : 'Cable')),
				n.wifi && tx.rate ? k(_('Tasa de enlace'), '↓ ' + cui.fmtRate(tx.rate * 1000) + ' · ↑ ' + cui.fmtRate((rx.rate || 0) * 1000)) : null,
				n.wifi && tx.bytes != null ? k(_('Datos desde que se conectó'), '↓ ' + cui.fmtBytes(tx.bytes) + ' · ↑ ' + cui.fmtBytes(rx.bytes)) : null,
				cui.privateMac(n.mac) ? E('p', { 'class': 'c-muted c-note' }, [ _('Usa una dirección MAC privada (aleatoria): puede cambiar con el tiempo.') ]) : null
			]),
			s('', [ E('a', { 'class': 'c-link', 'href': L.url('admin/consola-clients') + '#mac=' + n.mac }, [ _('Abrir en Clientes') ]) ])
		];
	},

	/* 24 h de uso y registro de conexiones, del colector consola-stats (se lee al abrir la pestaña) */
	hostStats: function(n) {
		var self = this, box = E('div', {}, [ E('div', { 'class': 'c-pcard' }, [ E('span', { 'class': 'spinning' }, [ _('Cargando…') ]) ]) ]);
		var now = Date.now();
		var get = this.histAt && now - this.histAt < 30000 ? Promise.resolve(this.hist)
			: L.resolveDefault(callRead('/tmp/consola/clients.json'), '').then(function(t) {
				try { self.hist = (JSON.parse(t || '{}') || {}).clients || {}; } catch (e) { self.hist = {}; }
				self.histAt = Date.now();
				return self.hist;
			});
		get.then(function(hist) {
			var c = hist[n.mac] || {}, h = c.h || {}, cur = Math.floor(now / 1000), vals = [], max = 0, sd = 0, su = 0;
			cur -= cur % 3600;
			for (var i = 23; i >= 0; i--) {
				var v = h[String(cur - i * 3600)] || [ 0, 0 ];
				vals.push({ t: cur - i * 3600, d: v[0], u: v[1] });
				max = Math.max(max, v[0] + v[1]); sd += v[0]; su += v[1];
			}
			var ev = (c.ev || []).slice(-12).reverse();
			box.textContent = '';
			box.appendChild(E('div', { 'class': 'c-pcard' }, [
				E('div', { 'class': 'c-pcard-row' }, [ E('strong', {}, [ _('Actividad de tráfico') ]), E('span', { 'class': 'c-muted' }, [ _('Últimas 24 h') ]) ]),
				sd + su > 0 ? E('div', {}, [
					E('div', { 'class': 'c-pcard-row' }, [
						E('span', {}, [ E('span', { 'class': 'c-arrow down' }, [ '↓ ' ]), cui.fmtBytes(sd) ]),
						E('span', {}, [ E('span', { 'class': 'c-arrow up' }, [ '↑ ' ]), cui.fmtBytes(su) ]),
						E('strong', {}, [ cui.fmtBytes(sd + su) ])
					]),
					E('div', { 'class': 'c-hbars' }, vals.map(function(v) {
						return E('div', { 'class': 'c-hbar', 'title': new Date(v.t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · ↓ ' + cui.fmtBytes(v.d) + ' · ↑ ' + cui.fmtBytes(v.u) }, [
							E('i', { 'class': 'up', 'style': 'height:' + (max ? v.u / max * 100 : 0).toFixed(1) + '%' }),
							E('i', { 'class': 'down', 'style': 'height:' + (max ? v.d / max * 100 : 0).toFixed(1) + '%' })
						]);
					})),
					E('div', { 'class': 'c-tline-x' }, [ E('span', {}, [ _('Hace 24 h') ]), E('span', {}, [ _('Hace 12 h') ]), E('span', {}, [ _('Ahora') ]) ])
				]) : E('p', { 'class': 'c-muted' }, [ n.wifi ? _('Aún no hay datos de este equipo.') : _('Los equipos por cable solo se miden cuando están solos en un puerto.') ])
			]));
			box.appendChild(E('div', { 'class': 'c-pcard' }, [
				E('div', { 'class': 'c-pcard-row' }, [ E('strong', {}, [ _('Registros de conexión') ]) ]),
				ev.length ? E('ul', { 'class': 'c-evlog' }, ev.map(function(e) {
					return E('li', { 'class': e.off ? 'off' : 'on' }, [
						E('span', {}, [ (e.off ? (_('Desconectado de') + ' ') : (_('Conectado a') + ' ')) + (e.at || '–') ]),
						E('span', { 'class': 'c-muted' }, [ e.t ? new Date(e.t * 1000).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '' ])
					]);
				})) : E('p', { 'class': 'c-muted' }, [ _('Aún no hay conexiones registradas.') ])
			]));
			box.appendChild(E('p', { 'class': 'c-muted c-note c-tnote' }, [ _('El historial lo guarda el servicio consola-stats cada 30 segundos.') ]));
		});
		return [ box ];
	},

	/* Ajustes de un equipo, al estilo de las consolas: identidad, velocidad, IP, reglas y acciones */
	hostSettings: function(n) {
		var self = this, mac = n.mac, cu = uci.get('consola', sid(mac)) || {};
		var hintName = (this.hintCache[mac] || {}).name;
		var label = cu.name || hintName || mac;
		var card = function(title, kids, cls) {
			return E('div', { 'class': 'c-pcard c-pform' + (cls ? ' ' + cls : '') }, [ title ? E('div', { 'class': 'c-pcard-title' }, [ title ]) : '' ].concat(kids));
		};

		/* identidad */
		var name = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'value': cu.name || '', 'placeholder': hintName || mac, 'maxlength': '64' });
		var note = E('textarea', { 'class': 'cbi-input-textarea', 'rows': '2', 'maxlength': '300', 'placeholder': _('Por ejemplo: dónde está o de quién es') }, [ cu.note || '' ]);
		var auto = guessType(hintName, mac);
		var iconSel = this.iconPicker(cu.icon || '', auto);

		/* límite de velocidad (perfiles de Ajustes → Perfiles) */
		var profs = (uci.sections('consola', 'velperfil') || []).filter(function(p) { return p['.name'] !== 'vp_ilimitado'; });
		var curProf = '';
		(uci.sections('consola', 'velperfil') || []).forEach(function(p) {
			if (L.toArray(p.mac).map(function(m) { return String(m).toUpperCase(); }).indexOf(mac) >= 0) curProf = p['.name'];
		});
		var fmtK = function(k) { return k ? (k >= 1000 ? (k / 1000) + ' Mbps' : k + ' Kbps') : _('sin límite'); };
		var sel = E('select', { 'class': 'cbi-input-select' }, [ E('option', { 'value': '' }, [ _('Según su red') ]),
			E('option', { 'value': 'vp_ilimitado' }, [ _('Ilimitado (aunque su red tenga límite)') ]) ]
			.concat(profs.map(function(p) { return E('option', { 'value': p['.name'] }, [ (p.nombre || p['.name']) + ' · ↓ ' + fmtK(+p.bajada) + ' ↑ ' + fmtK(+p.subida) ]); })));
		sel.value = curProf;
		var limitsOff = uci.get('consola', 'velocidad', 'activo') === '0';

		/* configuración de IP: solo si este router reparte las direcciones de su red */
		var ip = (n.ips || [])[0] || '';
		var dhcp = this.dhcpFor(n.net), host = this.dhcpHost(mac);
		var fixOn = E('input', { 'type': 'checkbox' }), dnsOn = E('input', { 'type': 'checkbox' });
		var fixIp = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'placeholder': ip || '192.168.1.50', 'value': host ? host.ip || '' : ip });
		fixOn.checked = !!host; dnsOn.checked = !!(host && host.dns === '1');
		var syncIp = function() { fixIp.disabled = !fixOn.checked; dnsOn.disabled = !fixOn.checked; if (!fixOn.checked) dnsOn.checked = false; };
		fixOn.addEventListener('change', syncIp); syncIp();
		var ipCard = dhcp
			? card(_('Configuración de IP'), [
				E('label', { 'class': 'c-pcheck' }, [ fixOn, E('span', {}, [ _('Dirección IP fija') ]) ]),
				E('div', { 'class': 'c-pcheck-sub' }, [ fixIp ]),
				E('label', { 'class': 'c-pcheck' }, [ dnsOn, E('span', {}, [ _('Registro DNS local') ]),
					E('small', { 'class': 'c-muted' }, [ _('Los demás equipos lo encontrarán por su nombre (%s).').format(this.dnsName(name.value || label) || 'nombre') ]) ])
			])
			: card(_('Configuración de IP'), [
				E('p', { 'class': 'c-muted c-tnote' }, [ _('%s la reparte otro equipo (el router principal o la puerta de enlace). Para fijarla, resérvala allí.').format(ip ? _('La dirección %s').format(ip) : _('Su dirección')) ])
			]);

		/* reglas de tráfico que ya mencionan este equipo y enlace para crear una */
		var rules = (uci.sections('firewall', 'rule') || []).filter(function(r) {
			return L.toArray(r.src_mac).some(function(m) { return String(m).toUpperCase() === mac; });
		});
		var zone = this.zoneOf(n.net);
		var wan = (uci.sections('firewall', 'zone') || []).some(function(z) { return z.name === 'wan'; }) ? 'wan' : '';
		var rulesUrl = L.url('admin/network/firewall/rules');
		var ruleCard = card(_('Reglas de tráfico'), [
			E('p', { 'class': 'c-muted c-tnote' }, [ _('Limita lo que puede hacer %s: bloquear Internet a ciertas horas, impedir que llegue a otras redes, etc.').format(label) ]),
			rules.length ? E('ul', { 'class': 'c-tlist' }, rules.map(function(r) {
				return E('li', {}, [ E('span', {}, [ r.name || _('Regla sin nombre') ]), E('span', { 'class': 'c-muted' }, [ r.enabled === '0' ? _('desactivada') : (r.target || 'ACCEPT') === 'ACCEPT' ? _('permite') : _('bloquea') ]) ]);
			})) : '',
			E('div', { 'class': 'c-pform-actions' }, [
				rules.length ? E('a', { 'class': 'c-link', 'href': rulesUrl }, [ _('Ver todas las reglas') ]) : E('span'),
				E('a', { 'class': 'btn cbi-button', 'href': rulesUrl + '#c-add=' + zone + ':' + wan + ':mac=' + mac }, [ _('Crear regla') ])
			])
		]);

		/* guardar */
		var save = E('button', { 'type': 'button', 'class': 'btn cbi-button cbi-button-action' }, [ _('Guardar') ]);
		save.addEventListener('click', function() {
			if (dhcp && fixOn.checked && !/^\d{1,3}(\.\d{1,3}){3}$/.test(fixIp.value.trim()))
				return ui.addNotification(null, E('p', {}, [ _('Escribe una dirección IP válida, por ejemplo %s.').format(ip || '192.168.1.50') ]), 'warning');
			save.disabled = true; save.textContent = _('Guardando…');
			self.saveHost(mac, {
				name: name.value.trim(), note: note.value.trim(), icon: iconSel.value(), blocked: cu.blocked === '1',
				oldProf: curProf, newProf: sel.value,
				dhcp: dhcp ? { on: fixOn.checked, ip: fixIp.value.trim(), dns: dnsOn.checked, host: host, label: name.value.trim() || label } : null
			}).then(function(ok) {
				if (ok) ui.addNotification(null, E('p', {}, [ _('Guardado.') ]), 'info');
			}).finally(function() { save.disabled = false; save.textContent = _('Guardar'); });
		});

		return [
			card(null, [
				E('label', {}, [ E('span', {}, [ _('Nombre') ]), name ]),
				E('label', {}, [ E('span', {}, [ _('Nota') ]), note ]),
				E('div', { 'class': 'c-pform-l' }, [ E('span', {}, [ _('Icono') ]), iconSel.el ]),
				E('label', {}, [ E('span', {}, [ _('Límite de velocidad') ]), sel,
					E('small', { 'class': 'c-muted' }, [ limitsOff ? _('Los límites están desactivados en Ajustes → Perfiles: se guarda, pero no se aplica hasta activarlos.') : _('Los perfiles se crean en Ajustes → Perfiles.') ]) ])
			]),
			ipCard,
			E('div', { 'class': 'c-psave' }, [ save ]),
			ruleCard,
			this.hostActions(n, cu, label)
		];
	},

	/* selector de icono desplegable: el icono elegido a la vista, la lista solo al abrirlo */
	iconPicker: function(cur, auto) {
		var picked = cur, opts = [ [ '', _('Automático (%s)').format((TYPE_NAME[auto] || _('Otro')).toLowerCase()), auto ] ].concat(TYPES.map(function(t) { return [ t[0], t[1], t[0] ]; }));
		var face = E('span', { 'class': 'c-tsel-face' });
		var btn = E('button', { 'type': 'button', 'class': 'c-tsel-btn', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' }, [ face, E('span', { 'class': 'c-tsel-chev', 'aria-hidden': 'true' }, [ '▾' ]) ]);
		var menu = E('div', { 'class': 'c-tsel-menu', 'role': 'listbox', 'tabindex': '-1', 'hidden': '' });
		var wrap = E('div', { 'class': 'c-tsel' }, [ btn, menu ]);
		var paint = function() {
			var o = opts.filter(function(x) { return x[0] === picked; })[0] || opts[0];
			face.textContent = ''; face.appendChild(icon(o[2])); face.appendChild(E('span', {}, [ o[1] ]));
			menu.querySelectorAll('[role="option"]').forEach(function(x) { x.setAttribute('aria-selected', x.dataset.v === picked ? 'true' : 'false'); });
		};
		var close = function(focus) { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', outside, true); if (focus) btn.focus(); };
		var outside = function(ev) { if (!wrap.contains(ev.target)) close(false); };
		var open = function() {
			menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
			document.addEventListener('pointerdown', outside, true);
			(menu.querySelector('[aria-selected="true"]') || menu.firstChild).focus();
		};
		opts.forEach(function(o) {
			var it = E('div', { 'class': 'c-tsel-opt', 'role': 'option', 'tabindex': '-1', 'data-v': o[0] }, [ icon(o[2]), E('span', {}, [ o[1] ]) ]);
			it.addEventListener('click', function() { picked = o[0]; paint(); close(true); });
			menu.appendChild(it);
		});
		btn.addEventListener('click', function() { if (menu.hidden) open(); else close(true); });
		menu.addEventListener('keydown', function(ev) {
			var items = [].slice.call(menu.children), i = items.indexOf(document.activeElement);
			if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); items[(i + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
			else if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); if (i >= 0) items[i].click(); }
			else if (ev.key === 'Escape' || ev.key === 'Tab') { ev.preventDefault(); ev.stopPropagation(); close(true); }
		});
		paint();
		return { el: wrap, value: function() { return picked; } };
	},

	/* Reconectar · Bloquear · Eliminar */
	hostActions: function(n, cu, label) {
		var self = this, mac = n.mac, blocked = cu.blocked === '1', wifi = !!(n.wifi && n.ap);
		var kick = function(ban) {
			return L.resolveDefault(rpc.declare({ object: 'hostapd.' + n.ap, method: 'del_client', params: [ 'addr', 'reason', 'deauth', 'ban_time' ] })(mac.toLowerCase(), 5, true, ban), null);
		};
		var row = function(text, cls, hint, fn) {
			var b = E('button', { 'type': 'button', 'class': 'c-paction' + (cls ? ' ' + cls : '') }, [ E('span', {}, [ text ]), hint ? E('small', {}, [ hint ]) : '' ]);
			b.addEventListener('click', function() { b.disabled = true; Promise.resolve(fn()).finally(function() { b.disabled = false; }); });
			return b;
		};
		var list = [];
		if (wifi) list.push(row(_('Reconectar'), '', _('Lo desconecta un momento para que vuelva a entrar.'), function() {
			return kick(0).then(function() { ui.addNotification(null, E('p', {}, [ _('%s se ha desconectado y volverá a conectarse enseguida.').format(label) ]), 'info'); });
		}));
		if (wifi || blocked) list.push(row(blocked ? _('Desbloquear') : _('Bloquear'), blocked ? '' : 'danger',
			blocked ? _('Podrá volver a conectarse en un minuto y medio como mucho.') : _('No podrá conectarse a ninguna red WiFi de este router.'), function() {
			if (!blocked && !confirm(_('¿Bloquear %s? El router lo desconectará de sus redes WiFi y no le dejará volver.').format(label))) return;
			return self.saveHost(mac, { name: cu.name || '', note: cu.note || '', icon: cu.icon || '', blocked: !blocked, quiet: true })
				.then(function(ok) { if (ok && !blocked) return kick(90000); });
		}));
		list.push(row(_('Eliminar'), 'danger', _('Olvida su nombre, nota, icono, bloqueo y límite de velocidad.'), function() {
			if (!confirm(_('¿Eliminar los ajustes de %s? Se borran su nombre, nota, icono, bloqueo y límite de velocidad. Su historial y sus reglas de tráfico se conservan.').format(label))) return;
			var prof = '';
			(uci.sections('consola', 'velperfil') || []).forEach(function(p) {
				if (L.toArray(p.mac).map(function(m) { return String(m).toUpperCase(); }).indexOf(mac) >= 0) prof = p['.name'];
			});
			return self.saveHost(mac, { name: '', note: '', icon: '', blocked: false, oldProf: prof, newProf: '' }).then(function(ok) {
				if (ok && blocked && wifi) ui.addNotification(null, E('p', {}, [ _('Ajustes eliminados. %s ya puede volver a conectarse.').format(label) ]), 'info');
			});
		}));
		return E('div', { 'class': 'c-pcard c-pactlist' }, list.concat(wifi ? [] : [
			E('p', { 'class': 'c-muted c-tnote' }, [ n.wired ? _('Los equipos por cable no se pueden desconectar ni bloquear desde el router: hazlo en su puerto o con una regla de tráfico.') : _('Este equipo no está en una red WiFi de este router.') ])
		]));
	},

	/* sección DHCP de esta red, si este router reparte sus direcciones */
	dhcpFor: function(net) {
		if (!net) return null;
		return (uci.sections('dhcp', 'dhcp') || []).filter(function(s) {
			return s.interface === net && s.ignore !== '1' && s.dhcpv4 !== 'disabled';
		})[0] || null;
	},
	dhcpHost: function(mac) {
		return (uci.sections('dhcp', 'host') || []).filter(function(h) {
			return L.toArray(h.mac).some(function(m) { return String(m).toUpperCase() === mac; });
		})[0] || null;
	},
	dnsName: function(s) {
		return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
	},
	zoneOf: function(net) {
		var z = (uci.sections('firewall', 'zone') || []).filter(function(z) { return L.toArray(z.network).indexOf(net) >= 0; })[0];
		return z ? z.name : 'lan';
	},

	/* guarda nombre, nota, icono, bloqueo, perfil de velocidad e IP fija */
	saveHost: function(mac, v) {
		var self = this, s = sid(mac), cur = uci.get('consola', s), ops = [], cfgs = [ 'consola' ];
		var vals = { mac: mac }, dels = [];
		[ [ 'name', v.name ], [ 'note', v.note ], [ 'icon', v.icon ], [ 'blocked', v.blocked ? '1' : '' ] ].forEach(function(o) {
			if (o[1]) vals[o[0]] = o[1]; else dels.push(o[0]);
		});
		var empty = !v.name && !v.note && !v.icon && !v.blocked;
		if (cur) ops.push(empty ? function() { return callUciDelS('consola', s); }
			: function() { return callUciSet('consola', s, vals).then(function() { return callUciDel('consola', s, dels); }); });
		else if (!empty) ops.push(function() { return callUciAdd('consola', 'client', s, vals); });

		var profChanged = v.oldProf !== undefined && v.oldProf !== v.newProf;
		if (profChanged) {
			var listOf = function(p) { return L.toArray(uci.get('consola', p, 'mac')).map(function(m) { return String(m).toUpperCase(); }); };
			if (v.oldProf) {
				var rest = listOf(v.oldProf).filter(function(m) { return m !== mac; });
				ops.push(rest.length ? function() { return callUciSet('consola', v.oldProf, { mac: rest }); } : function() { return callUciDel('consola', v.oldProf, [ 'mac' ]); });
			}
			if (v.newProf) {
				var lst = listOf(v.newProf).concat([ mac ]);
				if (v.newProf === 'vp_ilimitado' && !uci.get('consola', 'vp_ilimitado'))
					ops.push(function() { return callUciAdd('consola', 'velperfil', 'vp_ilimitado', { id: '1', nombre: _('Ilimitado'), mac: lst }); });
				else ops.push(function() { return callUciSet('consola', v.newProf, { mac: lst }); });
			}
		}

		/* IP fija (y nombre en el DNS local) en el DHCP de este router */
		var d = v.dhcp;
		if (d && (d.on || d.host)) {
			var hv = { mac: mac, ip: d.ip, name: this.dnsName(d.label) || undefined, dns: d.dns ? '1' : undefined };
			var same = d.host && d.on && d.host.ip === d.ip && (d.host.dns === '1') === d.dns && (d.host.name || '') === (hv.name || '');
			if (!same) {
				cfgs.push('dhcp');
				if (!d.on) ops.push(function() { return callUciDelS('dhcp', d.host['.name']); });
				else if (d.host) ops.push(function() {
					return callUciSet('dhcp', d.host['.name'], { ip: hv.ip, name: hv.name || '', dns: hv.dns || '' }).then(function() {
						var gone = [ 'name', 'dns' ].filter(function(k) { return !hv[k]; });
						return gone.length ? callUciDel('dhcp', d.host['.name'], gone) : null;
					});
				});
				else ops.push(function() {
					var o = { mac: mac, ip: hv.ip };
					if (hv.name) o.name = hv.name;
					if (hv.dns) o.dns = '1';
					return callUciAddA('dhcp', 'host', o);
				});
			}
		}

		var seq = ops.reduce(function(a, f) { return a.then(f); }, Promise.resolve());
		return seq.then(function() { return Promise.all(cfgs.map(function(c) { return callCommit(c); })); })
			.then(function() { if (profChanged) return callAplicar().then(function(r) { if (!r || r.ok === false) throw new Error(r && r.error ? _(r.error) : _('el router no pudo aplicar el límite')); }); })
			.then(function() { cfgs.forEach(function(c) { uci.unload(c); }); return Promise.all(cfgs.map(function(c) { return uci.load(c); })); })
			.then(function() { self.cache = null; return self.refresh(); })
			.then(function() { if (self.panelMode === 'node' && self.ptab === 'set') self.paintPanel(); return true; })
			.catch(function(e) {
				ui.addNotification(null, E('p', {}, [ _('No se pudo guardar: %s. Si acabas de actualizar el tema, cierra la sesión y vuelve a entrar.').format(e && e.message || e) ]), 'danger');
				return false;
			});
	},

	panelNet: function() {
		var self = this, g = this.graph, name = this.netSel;
		var net = g.nets.filter(function(x) { return x.name === name; })[0];
		if (!net) return null;
		var k = cui.kv.bind(cui), s = cui.sect.bind(cui);
		var hosts = g.order.map(function(id) { return g.nodes[id]; }).filter(function(n) { return n.kind === 'host' && n.net === name; });
		var rows = hosts.slice(0, 60).map(function(n) {
			var r = k(n.title, n.sub);
			if (r) { r.classList.add('c-kv-link'); r.addEventListener('click', function() { self.select(n.id); }); }
			return r;
		});
		var relay = net.proto === 'static' && (uci.sections('network', 'interface') || []).some(function(x) { return x.proto === 'relay' && L.toArray(x.network).indexOf(name) >= 0; });
		return [
			this.head('net', cap(name), net.addr + '/' + net.mask),
			s(_('Red'), [
				k(_('Nombre'), cap(name)),
				k(_('Dirección del router'), net.addr),
				k(_('Subred'), net.addr.replace(/\.\d+$/, '.0') + '/' + net.mask),
				k(_('Tipo'), relay ? _('Relé de la red superior') : net.proto === 'dhcp' ? _('Cliente DHCP') : net.proto === 'static' ? _('Dirección fija') : net.proto),
				k(_('Dispositivo'), net.dev),
				k(_('Equipos en el mapa'), String(hosts.length) + (g.counts.nets[name] > hosts.length ? (' ' + _('(de %s)').format(g.counts.nets[name])) : ''))
			]),
			rows.length ? s(_('Equipos'), rows) : s('', [ E('p', { 'class': 'c-muted' }, [ _('No hay equipos de esta red en el mapa ahora mismo.') ]) ]),
			s('', [
				E('p', { 'class': 'c-muted c-note' }, [ _('Los equipos de otras redes se atenúan en el mapa mientras este panel está abierto.') ]),
				E('a', { 'class': 'c-link', 'href': L.url('admin/network/network') }, [ _('Editar la red en Ajustes → Redes') ]), E('br'),
				E('a', { 'class': 'c-link', 'href': L.url('admin/network/firewall/consola') }, [ _('Ver su zona y qué puede hacer') ])
			])
		];
	},

	panelOpts: function() {
		var self = this, P = this.prefs, g = this.graph;
		var check = function(label, on, count, onChange) {
			var cb = E('input', { 'type': 'checkbox' });
			cb.checked = on;
			cb.addEventListener('change', function() { onChange(cb.checked); self.savePrefs(); self.redraw(); });
			return E('label', { 'class': 'c-opt' }, [ cb, E('span', {}, [ label ]), count != null ? E('span', { 'class': 'c-opt-n' }, [ String(count) ]) : '' ]);
		};
		var group = function(title, items) { return E('div', { 'class': 'c-pcard c-optgroup' }, [ title ? E('h4', {}, [ title ]) : '' ].concat(items)); };
		var nets = Object.keys(g.counts.nets).sort();
		var reset = E('a', { 'href': '#', 'class': 'c-link c-opts-reset' }, [ _('Restaurar predeterminado') ]);
		reset.addEventListener('click', function(ev) {
			ev.preventDefault();
			Object.assign(P, { kinds: {}, nets: {}, labels: {}, collapsed: {} });
			self.savePrefs(); self.redraw(); self.paintPanel();
		});
		var orient = E('div', { 'class': 'c-seg' }, [ [ 'h', 'Horizontal' ], [ 'v', 'Vertical' ] ].map(function(o) {
			var a = E('a', { 'href': '#', 'class': 'c-seg-opt' + (self.orient() === o[0] ? ' active' : '') }, [ o[1] ]);
			a.addEventListener('click', function(ev) { ev.preventDefault(); self.setOrient(o[0]); self.paintPanel(); });
			return a;
		}));
		return [
			this.head('sliders', _('Opciones de visualización'), _('Se guardan en este navegador')),
			group(_('Clientes'), [
				check(_('WiFi de 2,4 GHz'), P.kinds.w24 !== false, g.counts.kinds.w24, function(on) { P.kinds.w24 = on; }),
				check(_('WiFi de 5 GHz'), P.kinds.w5 !== false, g.counts.kinds.w5, function(on) { P.kinds.w5 = on; }),
				check(_('Por cable'), P.kinds.wired !== false, g.counts.kinds.wired, function(on) { P.kinds.wired = on; })
			]),
			nets.length > 1 ? group(_('Redes'), nets.map(function(nm) {
				return check(cap(nm), P.nets[nm] !== false, g.counts.nets[nm], function(on) { P.nets[nm] = on; });
			})) : null,
			group(_('Etiquetas de las líneas'), [
				check(_('Nombre de la red WiFi'), this.labelOn('ssid'), null, function(on) { P.labels.ssid = on; }),
				check(_('Señal WiFi (dBm)'), this.labelOn('signal'), null, function(on) { P.labels.signal = on; }),
				check(_('Puerto y velocidad del cable'), this.labelOn('port'), null, function(on) { P.labels.port = on; })
			]),
			group(_('Orientación'), [ orient ]),
			E('div', { 'class': 'c-panel-sect' }, [ reset ])
		].filter(Boolean);
	},

	setOrient: function(o) {
		this.prefs.orient = o;
		this.savePrefs();
		this.moved = false;
		this.sig = '';
		this.redraw();
		this.fit(true);
	},

	/* ------------------------------------------------------------ render */
	render: function(data) {
		var self = this;
		this.board = data[4] || {};
		this.hintCache = {};
		this.loadPrefs();

		var btn = function(ic, title, fn, cls) {
			var b = E('button', { 'type': 'button', 'class': 'c-tbtn' + (cls ? ' ' + cls : ''), 'title': title, 'aria-label': title });
			b.appendChild(icon(ic));
			b.addEventListener('click', function(ev) { ev.stopPropagation(); fn(b); });
			return b;
		};

		this.svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		this.svgEl.setAttribute('class', 'c-topo-svg');
		this.svgEl.setAttribute('aria-hidden', 'true');
		this.labelsEl = E('div', { 'class': 'c-topo-labels' });
		this.nodesEl = E('div', { 'class': 'c-topo-nodes' });
		this.worldEl = E('div', { 'class': 'c-topo-world' }, [ this.svgEl, this.labelsEl, this.nodesEl ]);
		this.panelEl = E('aside', { 'class': 'c-panel' });
		this.chipsEl = E('div', { 'class': 'c-tchips' });

		this.trafficBtn = btn('flow', _('Mostrar u ocultar el tráfico en tiempo real'), function() {
			self.prefs.traffic = !self.prefs.traffic; self.savePrefs(); self.update();
			if (self.graph) self.graph.order.forEach(function(id) { if (self.els[id]) self.fillNode(self.els[id], self.graph.nodes[id]); });
		});
		var bar = E('div', { 'class': 'c-tbar' }, [
			E('div', { 'class': 'c-tbar-grp' }, [
				btn('sliders', _('Opciones de visualización'), function() {
					if (self.panelMode === 'opts') return self.closePanel();
					self.panelMode = 'opts'; self.sel = null; self.netSel = null; self.update(); self.paintChips(); self.paintPanel();
				}),
				this.trafficBtn,
				btn('rotate', _('Cambiar la orientación (horizontal o vertical)'), function() { self.setOrient(self.orient() === 'v' ? 'h' : 'v'); })
			]),
			E('div', { 'class': 'c-tbar-grp' }, [
				btn('plus', _('Crear una red'), function() { location.href = L.url('admin/network/network') + '#c-add=static'; }),
				this.chipsEl
			])
		]);
		this.zoomIn = btn('plus', _('Acercar'), function() { self.zoomAt(1.25, null, null, true); });
		this.zoomOut = btn('minus', _('Alejar'), function() { self.zoomAt(0.8, null, null, true); });
		var zoom = E('div', { 'class': 'c-tzoom' }, [
			btn('fit', _('Encuadrar toda la red'), function() { self.fit(true); }),
			E('div', { 'class': 'c-tzoom-pm' }, [ this.zoomIn, this.zoomOut ])
		]);
		var legend = E('div', { 'class': 'c-tlegend' }, [
			E('span', {}, [ E('i', { 'class': 'c-leg-wired' }), 'Cable' ]),
			E('span', {}, [ E('i', { 'class': 'c-leg-wifi' }), 'WiFi' ]),
			E('span', {}, [ E('i', { 'class': 'c-leg-net' }), _('A través de la red') ])
		]);

		var stage = this.stageEl = E('div', { 'class': 'c-topo-stage', 'tabindex': '0', 'aria-label': _('Mapa de la red. Usa + y − para el zoom, 0 para encuadrar y las flechas para moverte.') }, [
			this.worldEl, bar, zoom, legend,
			this.waitEl = E('div', { 'class': 'c-topo-wait' }, [ E('span', { 'class': 'spinning' }, [ _('Dibujando la red…') ]) ])
		]);
		this.wrapEl = E('div', { 'class': 'c-topo' }, [ stage, this.panelEl ]);
		this.bindCanvas();

		/* reencuadrar al cambiar el tamaño si el usuario no ha movido el mapa */
		var rt;
		var onResize = function() { clearTimeout(rt); rt = setTimeout(function() { self.size(); if (!self.prefs.orient && self.data) self.redraw(); if (!self.moved || !self.view) self.fit(false); }, 120); };
		if (window.ResizeObserver) new ResizeObserver(onResize).observe(stage);
		window.addEventListener('resize', onResize);

		/* la animación del tráfico se detiene si el mapa no se ve */
		var vis = function(on) { stage.classList.toggle('c-paused', !on || document.hidden); };
		if (window.IntersectionObserver) new IntersectionObserver(function(en) { vis(en[en.length - 1].isIntersecting); }).observe(stage);
		document.addEventListener('visibilitychange', function() { vis(!document.hidden); if (!document.hidden) self.refresh(); });

		document.addEventListener('keydown', function(ev) {
			if (ev.key === 'Escape' && self.panelMode && !document.querySelector('#modal_overlay:not([style*="none"]) .modal')) self.closePanel();
		});

		this.refresh();
		poll.add(L.bind(this.refresh, this), Math.max(cui.interval(), 5));
		return this.wrapEl;
	}
});

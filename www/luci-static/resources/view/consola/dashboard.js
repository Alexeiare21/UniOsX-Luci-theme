'use strict';
'require view';
'require rpc';
'require poll';
'require uci';
'require fs';
'require ui';
'require consola.ui as cui';

/*
 * luci-theme-consola — Panel
 *
 * Resumen del router por bloques:
 *   barra superior:  recursos (procesador, memoria, almacenamiento, temperatura) y avisos;
 *   primer bloque:   Internet (latencia a varios destinos) y router (cadena Internet → red
 *                    superior → router → clientes) en una tarjeta, y al lado el tráfico en vivo;
 *   después:         Redes, en el orden de la conexión (entrada de Internet,
 *                    puertos LAN, redes activas y, en una línea, las que no tienen conexión);
 *                    radios WiFi con su canal y ocupación,
 *                    clientes por tipo y accesos rápidos.
 * Las interfaces auxiliares (relés, enlaces WiFi cliente, wan6) se pliegan dentro de
 * la red a la que sirven en lugar de mostrarse sueltas.
 */

var callInfo    = rpc.declare({ object: 'system', method: 'info' });
var callBoard   = rpc.declare({ object: 'system', method: 'board' });
var callIfDump  = rpc.declare({ object: 'network.interface', method: 'dump', expect: { 'interface': [] } });
var callNetDevs = rpc.declare({ object: 'luci-rpc', method: 'getNetworkDevices', expect: { '': {} } });
var callWifi    = rpc.declare({ object: 'luci-rpc', method: 'getWirelessDevices', expect: { '': {} } });
var callHints   = rpc.declare({ object: 'luci-rpc', method: 'getHostHints', expect: { '': {} } });
var callAssoc   = rpc.declare({ object: 'iwinfo', method: 'assoclist', params: [ 'device' ], expect: { results: [] } });
var callSurvey  = rpc.declare({ object: 'iwinfo', method: 'survey', params: [ 'device' ], expect: { results: [] } });
var callRead    = rpc.declare({ object: 'file', method: 'read', params: [ 'path' ], expect: { data: '' } });

var S = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">';
var IC = {
	globe:  S + '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/></svg>',
	users:  S + '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0111 0"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.2A4.5 4.5 0 0120.5 18.5"/></svg>',
	cpu:    S + '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/></svg>',
	net:    S + '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-2h12v2"/></svg>',
	chart:  S + '<path d="M3 3v18h18"/><path d="M7 15l4-5 3 3 5-7"/></svg>',
	shield: S + '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/></svg>',
	log:    S + '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/></svg>',
	save:   S + '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/></svg>',
	power:  S + '<path d="M12 3v8"/><path d="M6.3 7.3a8 8 0 1011.4 0"/></svg>',
	dhcp:   S + '<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01"/></svg>',
	pulse:  S + '<path d="M3 12h4l3-7 4 14 3-7h4"/></svg>'
};

var CH24 = [ 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13 ];
var CH5  = [ 36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144, 149, 153, 157, 161, 165 ];
var CH5_LABEL = [ 36, 52, 100, 116, 132, 149, 165 ];

var HIST_MAX = 120, HIST_KEY = 'consola-dash-hist';

var TYPES = [
	[ 'cable',  'Cable',            'var(--c-ok)' ],
	[ 'wifi6',  'WiFi 6',           'var(--c-accent)' ],
	[ 'wifi5',  'WiFi 5',           'var(--c-violet)' ],
	[ 'wifi4',  'WiFi 4',           'var(--c-cyan)' ],
	[ 'legacy', _('WiFi antiguo'),     'var(--c-text-4)' ]
];

var QUICK = [
	[ _('Redes'),           IC.net,    'admin/network/network' ],
	[ 'WiFi',            cui.ICON.wifi, 'admin/network/consola-wifi' ],
	[ _('DHCP y DNS'),      IC.dhcp,   'admin/network/dhcp' ],
	[ _('Cortafuegos'),     IC.shield, 'admin/network/firewall/consola' ],
	[ _('Registro'),        IC.log,    'admin/status/logs' ],
	[ _('Copia y firmware'), IC.save,  'admin/system/flash' ],
	[ _('Reiniciar'),       IC.power,  'admin/system/reboot' ]
];

/* ----------------------------------------------------------------- utilidades */

function n2ip(n) { return [ n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255 ].join('.'); }

function facts(ip, mask) {
	if (!ip || mask == null) return null;
	var m = mask ? (0xffffffff << (32 - mask)) >>> 0 : 0, n = cui.ip2n(ip);
	var net = (n & m) >>> 0, bc = (net | (~m >>> 0)) >>> 0;
	return {
		network: n2ip(net) + '/' + mask, netmask: n2ip(m), broadcast: n2ip(bc),
		first: n2ip(net + 1), last: n2ip(bc - 1), usable: Math.max(0, bc - net - 1)
	};
}

function v4(i) { return (i && (i['ipv4-address'] || [])[0]) || null; }

function defRoute(i) {
	var r = ((i && i.route) || []).filter(function(r) { return r.target === '0.0.0.0' && r.mask === 0 && !r.table; })[0];
	return r ? r.nexthop : null;
}

function widthOf(htmode) { var m = /(\d+)/.exec(htmode || ''); return m ? +m[1] : 20; }

function gen(c) {
	var t = c.tx || {}, r = c.rx || {};
	if (t.eht || r.eht || t.he || r.he) return 'wifi6';
	if (t.vht || r.vht) return 'wifi5';
	if (t.ht || r.ht) return 'wifi4';
	return 'legacy';
}

function title(n) { return /^(lan|wan)\d*$/.test(n) ? n.toUpperCase() : n.charAt(0).toUpperCase() + n.slice(1); }

function pctLevel(p) { return p >= 90 ? 'err' : p >= 70 ? 'warn' : 'ok'; }

function msTxt(t) {
	if (!t) return '–';
	if (t.running && t.ms == null) return '…';
	if (!t.ok) return _('Sin respuesta');
	return t.ms != null ? (t.ms < 10 ? t.ms.toFixed(1) : Math.round(t.ms)) + ' ms' : _('Responde');
}

function ping(host) {
	return fs.exec('/bin/ping', [ '-c', '2', '-W', '2', '-w', '3', '-q', host ]).then(function(r) {
		var out = (r && r.stdout) || '';
		var rx = /(\d+) packets received/.exec(out), avg = /= [\d.]+\/([\d.]+)\//.exec(out);
		return { ok: !!(rx && +rx[1] > 0), ms: avg ? +avg[1] : null };
	}).catch(function() { return { ok: false }; });
}

function niceMax(v) {
	if (!(v > 0)) return 1e6;
	var p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
	return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

function card(cls, head, link) {
	var body = E('div', { 'class': 'c-dcard-body' });
	var h = E('div', { 'class': 'c-dcard-head' }, [ E('h3', {}, [ head ]) ]);
	if (link) h.appendChild(E('a', { 'class': 'c-link c-dcard-more', 'href': L.url(link[1]) }, [ link[0] ]));
	return { el: E('section', { 'class': 'c-dcard ' + (cls || '') }, [ h, body ]), body: body, head: h };
}

function meter(label, pct, value, sub) {
	pct = Math.max(0, Math.min(100, pct || 0));
	return E('div', { 'class': 'c-dmeter', 'title': sub || null }, [
		E('div', { 'class': 'c-dmeter-top' }, [ E('span', {}, [ label ]), E('strong', {}, [ value ]) ]),
		E('div', { 'class': 'c-dmeter-bar' }, [ E('i', { 'class': pctLevel(pct), 'style': 'width:' + pct.toFixed(1) + '%' }) ])
	]);
}

function fill(el, nodes) {
	el.innerHTML = '';
	(nodes || []).forEach(function(n) { if (n) el.appendChild(n); });
}

function menuHas(tree, path) {
	var node = tree, parts = path.split('/');
	for (var i = 0; i < parts.length; i++) {
		node = node && node.children && node.children[parts[i]];
		if (!node) return false;
	}
	return true;
}

/* --------------------------------------------------------------------- vista */

return view.extend({
	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	prev: null,
	pings: {},
	pinging: false,
	selected: null,
	m: null,

	load: function() {
		return Promise.all([
			L.resolveDefault(callBoard(), {}),
			Promise.all([ 'network', 'wireless' ].map(function(c) { return uci.load(c).catch(function() {}); })),
			L.resolveDefault(ui.menu.load(), {}),
			Promise.all([ 0, 1, 2, 3 ].map(function(i) { return L.resolveDefault(callRead('/sys/class/hwmon/hwmon' + i + '/name'), null); }))
		]);
	},

	/* ------------------------------------------------------------ datos */

	/*
	 * Interfaces WiFi a consultar (estaciones y ocupación del canal). En la primera carga aún
	 * no se conocen: sin esto la primera lectura no preguntaba a ninguna y los enlaces superiores
	 * salían «sin conexión» (y sus redes «Sin enlace») hasta la siguiente actualización.
	 */
	wifiLists: function(wifi) {
		var apIfs = [], surveyIfs = [];
		Object.keys(wifi || {}).sort().forEach(function(rn) {
			var ap = null, sta = null;
			(wifi[rn].interfaces || []).forEach(function(w) {
				var c = w.config || {};
				if (!w.ifname || c.disabled === '1' || (c.mode !== 'ap' && c.mode !== 'sta')) return;
				apIfs.push(w.ifname);
				if (c.mode === 'ap') ap = ap || w.ifname; else sta = sta || w.ifname;
			});
			if (ap || sta) surveyIfs.push(ap || sta);
		});
		this.apIfs = apIfs;
		this.surveyIfs = surveyIfs;
	},

	refresh: function() {
		var self = this;
		if (!this.apIfs)
			return L.resolveDefault(callWifi(), {}).then(function(w) { self.wifiLists(w); return self.refresh(); });
		var apIfs = this.apIfs, surveyIfs = this.surveyIfs || [];
		return Promise.all([
			L.resolveDefault(callInfo(), {}),
			L.resolveDefault(callIfDump(), []),
			L.resolveDefault(callNetDevs(), {}),
			L.resolveDefault(callWifi(), {}),
			cui.hostHints(),
			L.resolveDefault(callRead('/proc/stat'), ''),
			Promise.all(this.hwmon.map(function(h) { return L.resolveDefault(callRead('/sys/class/hwmon/' + h.dir + '/temp1_input'), null); })),
			Promise.all(apIfs.map(function(n) { return L.resolveDefault(callAssoc(n), []); })),
			Promise.all(surveyIfs.map(function(n) { return L.resolveDefault(callSurvey(n), []); })),
			cui.entrada()
		]).then(function(r) {
			var devs = r[2] || {};
			return L.resolveDefault(cui.learned(devs), {}).then(function(learned) {
				var assoc = {}, survey = {};
				apIfs.forEach(function(n, i) { assoc[n] = r[7][i] || []; });
				surveyIfs.forEach(function(n, i) { survey[n] = r[8][i] || []; });
				self.ingest({
					info: r[0] || {}, ifaces: r[1] || [], devs: devs, wifi: r[3] || {}, hints: r[4] || {},
					stat: r[5] || '', temps: r[6], assoc: assoc, survey: survey, learned: learned, ent: r[9]
				});
				self.paint();
			});
		});
	},

	ingest: function(d) {
		var self = this, now = Date.now(), prev = this.prev, dt = prev ? (now - prev.t) / 1000 : 0;
		var cur = { t: now, dev: {}, sta: {}, survey: {}, cpu: null };
		var rate = function(key, rx, tx, store) {
			store[key] = { rx: rx, tx: tx };
			var p = prev && (store === cur.dev ? prev.dev : prev.sta)[key];
			if (!p || dt <= 0 || rx < p.rx || tx < p.tx) return null;
			return { rx: (rx - p.rx) * 8 / dt, tx: (tx - p.tx) * 8 / dt };
		};

		var byName = {};
		d.ifaces.forEach(function(i) { byName[i.interface] = i; });

		/* Internet por el puerto WAN con un enlace WiFi de reserva (servicio consola-entrada) */
		var ent = d.ent, entIf = ent && byName[ent.modo === 'cable' ? 'entrada' : 'wan'];
		if (!entIf) ent = null;

		/* ---- CPU (/proc/stat) */
		var cpu = null, cl = /^cpu\s+(.+)$/m.exec(d.stat);
		if (cl) {
			var v = cl[1].trim().split(/\s+/).map(Number), total = v.reduce(function(a, b) { return a + b; }, 0), idle = v[3] + (v[4] || 0);
			cur.cpu = { total: total, busy: total - idle };
			if (prev && prev.cpu && total > prev.cpu.total) cpu = (cur.cpu.busy - prev.cpu.busy) / (total - prev.cpu.total) * 100;
		}

		/* ---- temperaturas por phy */
		var temps = {};
		this.hwmon.forEach(function(h, i) { var t = +d.temps[i]; if (t > 0) temps[h.phy || h.name] = t / 1000; });

		/* ---- WiFi: radios, interfaces AP y STA */
		var radios = [], aps = [], stas = {}, apIfs = [], surveyIfs = [];
		Object.keys(d.wifi).sort().forEach(function(rn) {
			var rd = d.wifi[rn], cfg = rd.config || {}, ifs = rd.interfaces || [];
			var radio = { name: rn, band: cfg.band === '2g' || (+cfg.channel > 0 && +cfg.channel <= 14) ? '2g' : '5g', cfg: cfg, disabled: rd.disabled || cfg.disabled === '1', aps: [], sta: [], iw: null };
			ifs.forEach(function(w) {
				var c = w.config || {};
				if (!w.ifname || c.disabled === '1') return;
				if (!radio.iw && w.iwinfo && w.iwinfo.channel) radio.iw = w.iwinfo;
				if (c.mode === 'sta') {
					if (ent && L.toArray(c.network).indexOf(ent.red) >= 0) return;   /* en espera: no es un fallo */
					var st = { ifname: w.ifname, ssid: c.ssid, radio: radio, iw: w.iwinfo || {} };
					radio.sta.push(st);
					L.toArray(c.network).forEach(function(n) { stas[n] = st; });
					apIfs.push(w.ifname);
				}
				else if (c.mode === 'ap') {
					var ap = { ifname: w.ifname, ssid: c.ssid, radio: radio, nets: L.toArray(c.network), clients: d.assoc[w.ifname] || [] };
					radio.aps.push(ap); aps.push(ap); apIfs.push(w.ifname);
				}
			});
			var first = radio.aps[0] || radio.sta[0];
			if (first) surveyIfs.push(first.ifname);
			radio.surveyIf = first ? first.ifname : null;
			radios.push(radio);
		});
		this.apIfs = apIfs;
		this.surveyIfs = surveyIfs;

		/* ocupación del canal y datos de cada radio */
		radios.forEach(function(rd) {
			var iw = rd.iw || {}, freq = iw.frequency;
			var e = (d.survey[rd.surveyIf] || []).filter(function(s) { return s.mhz === freq; })[0];
			if (e) {
				cur.survey[rd.name] = { busy: e.busy_time, active: e.active_time };
				var p = prev && prev.survey[rd.name];
				if (p && e.active_time > p.active) rd.util = Math.min(100, (e.busy_time - p.busy) / (e.active_time - p.active) * 100);
				else if (e.active_time > 0) rd.util = e.busy_time / e.active_time * 100;
			}
			rd.channel = iw.channel || +rd.cfg.channel || null;
			rd.width = widthOf(iw.htmode || rd.cfg.htmode);
			rd.center = iw.center_chan1 || rd.channel;
			rd.temp = temps[iw.phy];
			var tries = 0, pk = 0, n = 0;
			rd.aps.forEach(function(ap) {
				n += ap.clients.length;
				ap.clients.forEach(function(c) { tries += (c.tx || {}).retries || 0; pk += ((c.tx || {}).packets || 0) + ((c.tx || {}).retries || 0); });
			});
			rd.nclients = n;
			rd.retries = pk ? tries / pk * 100 : null;
			rd.sta.forEach(function(st) { st.ap = (d.assoc[st.ifname] || [])[0] || null; });
		});

		/* ---- clientes WiFi (con tasa a partir de los bytes) */
		var clients = [];
		aps.forEach(function(ap) {
			ap.clients.forEach(function(c) {
				var h = d.hints[c.mac] || d.hints[String(c.mac).toLowerCase()] || {};
				var rr = rate(c.mac, (c.rx || {}).bytes || 0, (c.tx || {}).bytes || 0, cur.sta);
				clients.push({
					mac: c.mac, name: h.name || (h.ipaddrs || [])[0] || c.mac, ip: (h.ipaddrs || [])[0],
					type: gen(c), band: ap.radio.band, ssid: ap.ssid, signal: c.signal,
					/* desde el punto de vista del cliente: lo que el router envía es su bajada */
					down: rr ? rr.tx : null, up: rr ? rr.rx : null
				});
			});
		});

		/* ---- red superior: puerto por el que se ve la puerta de enlace */
		var lanSec = uci.get('network', 'lan') ? 'lan' : null;
		var vlans = uci.sections('network', 'bridge-vlan') || [];
		var portsOf = function(dev) {
			var vm = /\.(\d+)$/.exec(dev || ''), out = [];
			if (vm) vlans.forEach(function(bv) {
				if (bv.vlan !== vm[1]) return;
				L.toArray(bv.ports).forEach(function(p) {
					var pm = /^([^:]+)(?::([ut]))?(\*)?$/.exec(p);
					if (pm) out.push({ port: pm[1], tagged: pm[2] === 't', link: !!(((d.devs[pm[1]] || {}).link || {}).carrier) });
				});
			});
			return out;
		};
		var noCable = function(n, dev) {
			var ps = portsOf(dev);
			return ps.length > 0 && !ps.some(function(p) { return p.link; }) && !aps.some(function(ap) { return ap.nets.indexOf(n) >= 0; });
		};

		/* por dónde se sale a Internet: la ruta por defecto de menor métrica que tenga enlace */
		var exit = null;
		Object.keys(byName).forEach(function(n) {
			var i = byName[n], g = i.up && defRoute(i), dev = i.l3_device || i.device;
			if (!g || noCable(n, dev) || (exit && (i.metric || 0) >= exit.metric)) return;
			var a = v4(i);
			exit = { iface: n, dev: dev, gw: g, metric: i.metric || 0, addr: a ? a.address + '/' + a.mask : null, sta: stas[n] || null };
		});
		var gwIp = exit && exit.gw;
		if (!gwIp && lanSec) gwIp = uci.get('network', 'lan', 'gateway');
		var gwMac = null;
		Object.keys(d.hints).forEach(function(mac) { if ((d.hints[mac].ipaddrs || []).indexOf(gwIp) >= 0) gwMac = mac.toUpperCase(); });
		var uplinkPort = gwMac ? d.learned[gwMac] : null;

		/* equipos por cable: aprendidos en puertos físicos, salvo el de la red superior */
		var wiredBy = {};
		Object.keys(d.learned).forEach(function(mac) {
			var p = d.learned[mac];
			if (/^phy|^wlan/.test(p) || p === uplinkPort) return;
			(wiredBy[p] = wiredBy[p] || []).push(mac);
		});

		/* ---- redes */
		var secs = uci.sections('network', 'interface') || [];
		var relays = {}, staCfg = {};
		(uci.sections('wireless', 'wifi-iface') || []).forEach(function(w) {
			if (w.mode !== 'sta') return;
			var off = w.disabled === '1' || uci.get('wireless', w.device, 'disabled') === '1';
			L.toArray(w.network).forEach(function(n) { if (!staCfg[n] || staCfg[n].off) staCfg[n] = { ssid: w.ssid, off: off }; });
		});
		secs.forEach(function(s) {
			if (s.proto !== 'relay') return;
			var nets = L.toArray(s.network), up = nets.filter(function(n) { return stas[n] || staCfg[n]; })[0];
			nets.forEach(function(n) { if (n !== up) relays[n] = { up: up, gateway: s.gateway, name: s['.name'] }; });
		});
		var hasWan = secs.some(function(s) { return s['.name'] === 'wan'; });
		var nets = [];
		secs.forEach(function(s) {
			var n = s['.name'], i = byName[n] || {};
			if (n === 'loopback' || s.proto === 'relay' || stas[n] || staCfg[n]) return;
			if (hasWan && n !== 'wan' && s.device && s.device === uci.get('network', 'wan', 'device')) return;   /* wan6 */

			var dev = s.device || i.l3_device || i.device || '';
			var vm = /\.(\d+)$/.exec(dev), vlan = vm ? +vm[1] : null;
			var ports = portsOf(dev);
			var ssids = aps.filter(function(ap) { return ap.nets.indexOf(n) >= 0; });
			var rl = relays[n], st = rl ? stas[rl.up] : null, cab = !!(rl && ent && ent.red === rl.up), wi = rl ? (cab ? entIf : byName[rl.up] || {}) : null;
			var a = v4(rl ? wi : i);
			var net = {
				id: n, name: title(n), vlan: vlan, dev: dev, proto: s.proto, ports: ports, ssids: ssids,
				addr: a ? a.address + '/' + a.mask : (s.ipaddr || null), ip: a && a.address, mask: a && a.mask,
				kind: n === 'wan' ? 'wan' : rl ? 'relay' : 'local'
			};
			net.wifiClients = ssids.reduce(function(t, ap) { return t + ap.clients.length; }, 0);
			net.wired = 0;
			ports.forEach(function(p) { if (!p.tagged) net.wired += (wiredBy[p.port] || []).length; });

			if (cab) {
				var rtr = ent.modo === 'router';   /* otra red: este router reparte las direcciones */
				net.cable = ent.modo;
				net.up = !!wi.up;
				net.state = net.up ? _('Activa') : _('Sin dirección');
				net.gw = rl.gateway;
				if (rtr) { net.addr = rl.gateway; net.ip = net.mask = null; }
				net.uplink = _('Cable · puerto WAN%s').format(rtr ? '' : (' ' + _('(relé)')));
				net.role = rtr ? _('Este router reparte las direcciones') : _('Extendida desde la red superior');
				net.relay = rl; net.upIface = wi.interface;
				net.rateDev = rtr ? dev : ent.dev;
				net.wanDir = !rtr;
			}
			else if (net.kind === 'relay') {
				var ok = !!(st && st.ap && wi.up), cfg = staCfg[rl.up];
				net.up = ok;
				net.quiet = !ok && !st && !!(cfg && cfg.off);   /* apagada a propósito: no es un fallo */
				net.state = ok ? _('Activa') : net.quiet ? _('Desactivada') : (st && st.ap ? _('Sin dirección') : _('Sin enlace'));
				net.gw = rl.gateway || defRoute(wi);
				net.uplink = 'WiFi · ' + (st ? st.ssid : (cfg && cfg.ssid) || title(rl.up || n)) + (net.quiet ? (' ' + _('(desactivado)')) : (' ' + _('(relé)')));
				net.role = _('Extendida desde la red superior');
				net.sta = st; net.relay = rl; net.upIface = rl.up;
				net.rateDev = st && st.ifname;
				net.wanDir = true;
			}
			else if (net.kind === 'wan') {
				var wd = d.devs[dev] || {}, carrier = !!((wd.link || {}).carrier);
				var w6 = secs.filter(function(x) { return x['.name'] !== 'wan' && x.device === dev; })[0];
				net.up = !!i.up;
				net.state = i.up ? _('Conectada') : (carrier ? _('Esperando dirección') : _('Sin cable'));
				net.gw = defRoute(i);
				net.uplink = i.up ? 'Cable · ' + (s.proto || 'dhcp').toUpperCase() : _('No se usa');
				net.role = _('Puerto de Internet por cable%s').format(w6 ? (' ' + _('· IPv4 e IPv6')) : '');
				net.v6 = w6 ? w6['.name'] : null;
				net.rateDev = dev;
				net.wanDir = true;
				if (ent && ent.modo === 'cable') {   /* el tráfico ya se cuenta en la red que lo usa */
					net.up = true;
					net.state = _('Conectada');
					net.uplink = cui.entradaTxt(ent);
					net.rateDev = null;
					net.wanDir = false;
				}
			}
			else {
				var g = defRoute(i) || s.gateway;
				net.quiet = !!i.up && noCable(n, dev);
				net.up = !!i.up && !net.quiet;
				net.state = net.quiet ? _('Sin cable') : i.up ? _('Activa') : _('Inactiva');
				net.gw = g;
				net.uplink = net.quiet ? _('Cable sin conectar') : g ? 'Cable' + (uplinkPort ? ' · ' + uplinkPort.toUpperCase() : '') + ' → ' + g : (s.proto === 'none' ? _('Solo local') : '—');
				net.role = a ? _('Dirección del router: %s').format(a.address) : (s.proto === 'none' ? _('Sin dirección propia') : '');
				net.rateDev = i.l3_device || dev;
			}
			nets.push(net);
		});
		/* puertos LAN, con la red que lleva cada uno */
		var lanPorts = Object.keys(d.devs).filter(function(p) { return /^lan\d+$/.test(p); }).sort(function(a, b) { return a.slice(3) - b.slice(3); }).map(function(p) {
			var dv = d.devs[p], l = dv.link || {}, native = null, tagged = [];
			nets.forEach(function(x) {
				var e = x.ports.filter(function(y) { return y.port === p; })[0];
				if (e && e.tagged) tagged.push(x.name);
				else if (e || (dv.master && x.dev === dv.master)) native = x.name;
			});
			return { port: p, up: !!l.carrier, speed: l.speed, native: native, tagged: tagged, hosts: (wiredBy[p] || []).length, uplink: p === uplinkPort };
		});

		/* tasas por red y total hacia Internet (enlaces de subida de las redes) */
		var tot = { rx: 0, tx: 0, ok: false }, totBytes = { rx: 0, tx: 0 };
		var seen = {};
		nets.forEach(function(net) {
			var dv = d.devs[net.rateDev];
			var st2 = dv && dv.stats;
			if (!st2) return;
			var rr = rate(net.rateDev, st2.rx_bytes || 0, st2.tx_bytes || 0, cur.dev);
			/* en la subida, lo recibido es bajada; en una red local, lo enviado a los equipos */
			net.down = rr ? (net.wanDir ? rr.rx : rr.tx) : null;
			net.upr = rr ? (net.wanDir ? rr.tx : rr.rx) : null;
			net.bytes = { down: net.wanDir ? st2.rx_bytes : st2.tx_bytes, up: net.wanDir ? st2.tx_bytes : st2.rx_bytes };
			if (net.wanDir && !seen[net.rateDev]) {
				seen[net.rateDev] = true;
				totBytes.rx += st2.rx_bytes || 0; totBytes.tx += st2.tx_bytes || 0;
				if (rr) { tot.rx += rr.rx; tot.tx += rr.tx; tot.ok = true; }
			}
		});

		if (exit) {
			var xs = (d.devs[exit.dev] || {}).stats, xr = xs && rate(exit.dev, xs.rx_bytes || 0, xs.tx_bytes || 0, cur.dev);
			exit.down = xr ? xr.rx : null;
			exit.up = xr ? xr.tx : null;
			exit.txt = ent && entIf.interface === exit.iface ? cui.entradaTxt(ent) : exit.sta ? 'WiFi · ' + exit.sta.ssid
				: exit.dev === uci.get('network', 'wan', 'device') || exit.iface === 'wan' ? _('Cable · puerto WAN')
				: uplinkPort ? 'Cable · ' + uplinkPort.toUpperCase() : title(exit.iface);
		}

		if (exit && ent && staCfg[ent.red]) exit.spare = 'WiFi · ' + staCfg[ent.red].ssid;

		this.prev = cur;

		if (tot.ok) this.pushHist(now, tot.rx, tot.tx);

		var wiredTotal = Object.keys(wiredBy).reduce(function(t, p) { return t + wiredBy[p].length; }, 0);
		var mem = d.info.memory || {}, root = d.info.root || {};

		this.m = {
			info: d.info, byName: byName, nets: nets, exit: exit, lanPorts: lanPorts, radios: radios, clients: clients,
			wired: wiredTotal, wiredBy: wiredBy, uplinkPort: uplinkPort, gwIp: gwIp, gwMac: gwMac,
			cpu: cpu, temps: temps, tot: tot.ok ? tot : null, totBytes: totBytes,
			mem: mem.total ? { used: mem.total - (mem.available || mem.free), total: mem.total } : null,
			disk: root.total ? { used: root.used, total: root.total } : null,
			lanIp: (function() { var a = v4(byName.lan); return a ? a.address : uci.get('network', 'lan', 'ipaddr'); })()
		};

		if (!this.pingHosts) {
			this.pingHosts = [];
			if (gwIp) this.pingHosts.push([ gwIp, _('Red superior') ]);
			this.pingHosts.push([ '1.1.1.1', 'Cloudflare' ], [ '8.8.8.8', 'Google' ]);
		}
	},

	pushHist: function(t, rx, tx) {
		var h = this.hist;
		h.t.push(t); h.rx.push(rx); h.tx.push(tx);
		while (h.t.length > HIST_MAX) { h.t.shift(); h.rx.shift(); h.tx.shift(); }
		try { sessionStorage.setItem(HIST_KEY, JSON.stringify(h)); } catch (e) {}
	},

	runPings: function() {
		if (this.pinging || !this.pingHosts) return Promise.resolve();
		var self = this;
		this.pinging = true;
		this.pingHosts.forEach(function(h) { self.pings[h[0]] = Object.assign({}, self.pings[h[0]] || {}, { running: true }); });
		this.paintSide();
		/* cada ping en su propia petición, separadas para que no se pongan en cola */
		return Promise.all(this.pingHosts.map(function(h, i) {
			return new Promise(function(res) { window.setTimeout(res, i * 80); })
				.then(function() { return ping(h[0]); })
				.then(function(r) { self.pings[h[0]] = r; self.paintSide(); });
		})).then(function() {
			self.pinging = false;
			self.pingedAt = new Date();
			self.paintSide();
		});
	},

	/* ------------------------------------------------------------ pintado */

	issues: function() {
		var m = this.m, out = [];
		if (!m) return out;
		var ext = (this.pingHosts || []).slice(-2).map(function(h) { return this.pings[h[0]]; }, this);
		if (ext.length && ext.every(function(p) { return p && !p.running && !p.ok; }))
			out.push(_('El router no llega a Internet (no responden 1.1.1.1 ni 8.8.8.8).'));
		m.nets.forEach(function(n) { if (n.kind === 'relay' && !n.up && !n.quiet) out.push(_('La red %s no tiene enlace con la red superior (%s).').format(n.name, n.state.toLowerCase())); });
		if (m.cpu != null && m.cpu >= 90) out.push(_('El procesador está al %s %%.').format(Math.round(m.cpu)));
		if (m.mem && m.mem.used / m.mem.total >= .9) out.push(_('La memoria está casi llena.'));
		if (m.disk && m.disk.used / m.disk.total >= .9) out.push(_('El almacenamiento está casi lleno.'));
		Object.keys(m.temps).forEach(function(k) { if (m.temps[k] >= 85) out.push(_('La radio %s está a %s °C.').format(k, Math.round(m.temps[k]))); });
		return out;
	},

	paint: function() {
		if (!this.m) return;
		this.paintSide();
		this.paintChart();
		this.paintNets();
		this.paintRadios();
		this.paintClients();
		this.paintPanel();
	},

	paintSide: function() {
		var m = this.m, self = this;
		if (!m) return;

		/* estado general */
		var iss = this.issues();
		fill(this.alertEl, [
			E('span', { 'class': 'c-inet-dot ' + (iss.length ? 'warn' : 'ok') }),
			E('div', {}, [
				E('strong', {}, [ iss.length ? iss.length + ' ' + (iss.length === 1 ? _('aviso') : _('avisos')) : _('Todo funciona correctamente') ]),
				iss.length ? E('ul', {}, iss.map(function(t) { return E('li', {}, [ t ]); })) : E('span', {}, [ _('Redes, radios y recursos sin problemas.') ])
			])
		]);
		this.alertEl.className = 'c-dash-alert' + (iss.length ? ' warn' : '');

		/* router: cadena */
		var inet = this.pings['1.1.1.1'] || this.pings['8.8.8.8'];
		var inetOk = inet && !inet.running ? inet.ok : null;
		var gwP = m.gwIp ? this.pings[m.gwIp] : null;
		var nClients = m.clients.length + m.wired, nUp = m.nets.filter(function(x) { return x.up; }).length;
		var node = function(icon, value, label, state) {
			var ico = E('span', { 'class': 'c-chain-ico ' + (state || '') });
			ico.appendChild(cui.svg(icon));
			return E('div', { 'class': 'c-chain-node' }, [ ico, E('strong', {}, [ value ]), E('span', {}, [ label ]) ]);
		};
		var short = function(p) { return !p || (p.running && p.ms == null) ? '…' : !p.ok ? _('Caída') : p.ms != null ? (p.ms < 10 ? p.ms.toFixed(1) : Math.round(p.ms)) + ' ms' : 'OK'; };
		var link = function(ok) { return E('i', { 'class': 'c-chain-link' + (ok === false ? ' down' : ok ? ' ok' : '') }); };
		var b = this.board || {}, rel = b.release || {};
		fill(this.routerEl.body, [
			E('div', { 'class': 'c-dash-model' }, [
				E('strong', {}, [ b.model || b.hostname || 'Router' ]),
				E('span', { 'class': 'c-pill ok' }, [ _('En línea') ])
			]),
			E('div', { 'class': 'c-chain' }, [
				node(IC.globe, short(inet), 'Internet', inetOk === false ? 'err' : inetOk ? 'ok' : ''),
				link(inetOk),
				node(cui.ICON.gw, m.gwIp ? short(gwP) : '—', _('Red superior'), gwP && !gwP.running && !gwP.ok ? 'err' : ''),
				link(gwP && !gwP.running ? gwP.ok : null),
				node(cui.ICON.router, nUp + ' ' + (nUp === 1 ? _('red') : _('redes')), _('Este router'), 'accent'),
				link(true),
				node(IC.users, String(nClients), _('Clientes'))
			]),
			E('div', { 'class': 'c-dash-kv' }, [
				cui.kv(_('Activo desde hace'), cui.fmtDur(m.info.uptime)),
				cui.kv(_('IP de gestión'), m.lanIp),
				cui.kv(_('Puerta de enlace'), m.gwIp ? m.gwIp + (m.exit && m.exit.sta ? ' · WiFi' : m.exit && m.exit.spare ? ' · WAN' : m.uplinkPort ? ' · ' + m.uplinkPort.toUpperCase() : '') : null),
				cui.kv(_('Sistema'), rel.distribution ? rel.distribution + ' ' + rel.version : null)
			].filter(Boolean))
		]);

		/* Internet */
		var btn = E('button', { 'class': 'btn cbi-button c-dash-btn', 'type': 'button', 'disabled': this.pinging ? '' : null }, [ this.pinging ? _('Probando…') : _('Probar ahora') ]);
		btn.addEventListener('click', function() { self.runPings(); });
		var tot = m.tot;
		fill(this.inetEl.body, [
			E('div', { 'class': 'c-dash-inet-state' }, [
				E('span', { 'class': 'c-inet-dot ' + (inetOk == null ? '' : inetOk ? 'ok' : 'err') }),
				E('strong', {}, [ inetOk == null ? _('Comprobando…') : inetOk ? _('Conectado') : _('Sin conexión') ]),
				m.exit && m.exit.txt ? E('span', { 'class': 'c-muted' }, [ m.exit.txt ]) : ''
			]),
			E('div', { 'class': 'c-lat' }, (this.pingHosts || []).map(function(h) {
				var p = self.pings[h[0]];
				var cls = !p || p.running ? '' : !p.ok ? 'err' : p.ms > 100 ? 'warn' : 'ok';
				return E('div', { 'class': 'c-lat-item' }, [
					E('strong', { 'class': cls }, [ msTxt(p) ]),
					E('span', { 'title': h[0] }, [ h[1] ])
				]);
			})),
			E('div', { 'class': 'c-dash-foot' }, [
				E('div', { 'class': 'c-dash-rates' }, [
					E('div', {}, [ E('span', { 'class': 'c-arrow down' }, [ '↓' ]), E('strong', {}, [ tot ? cui.fmtRate(tot.rx) : '–' ]) ]),
					E('div', {}, [ E('span', { 'class': 'c-arrow up' }, [ '↑' ]), E('strong', {}, [ tot ? cui.fmtRate(tot.tx) : '–' ]) ])
				]),
				E('div', { 'class': 'c-dash-probe' }, [
					E('span', { 'class': 'c-muted' }, [ this.pingedAt ? _('Medido a las %s').format(this.pingedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) : '' ]),
					btn
				])
			])
		]);

		/* recursos */
		var temps = Object.keys(m.temps).map(function(k) { return Math.round(m.temps[k]); });
		fill(this.resEl, [
			meter(_('Procesador'), m.cpu, m.cpu != null ? Math.round(m.cpu) + ' %' : '…',
				m.info.load ? _('Carga media %s').format(m.info.load.map(function(l) { return (l / 65536).toFixed(2); }).join(' · ')) : null),
			m.mem ? meter(_('Memoria'), m.mem.used / m.mem.total * 100, Math.round(m.mem.used / m.mem.total * 100) + ' %',
				_('%s de %s').format(cui.fmtBytes(m.mem.used), cui.fmtBytes(m.mem.total))) : null,
			m.disk ? meter(_('Almacenamiento'), m.disk.used / m.disk.total * 100, Math.round(m.disk.used / m.disk.total * 100) + ' %',
				_('%s de %s').format(cui.fmtBytes(m.disk.used * 1024), cui.fmtBytes(m.disk.total * 1024))) : null,
			temps.length ? meter('Radios', Math.max.apply(null, temps), temps.join(' · ') + ' °C', _('Temperatura de las radios WiFi')) : null
		]);
	},

	/* -- tráfico en vivo ---------------------------------------------- */
	buildChart: function() {
		var NS = 'http://www.w3.org/2000/svg', self = this;
		var mk = function(tag, attrs) { var e = document.createElementNS(NS, tag); Object.keys(attrs).forEach(function(k) { e.setAttribute(k, attrs[k]); }); return e; };
		var svg = mk('svg', { 'viewBox': '0 0 600 180', 'preserveAspectRatio': 'none', 'class': 'c-chart-svg' });
		var defs = mk('defs', {}), grad = mk('linearGradient', { id: 'c-dash-grad', x1: 0, y1: 0, x2: 0, y2: 1 });
		grad.appendChild(mk('stop', { offset: '0', 'stop-color': 'var(--c-accent)', 'stop-opacity': '.32' }));
		grad.appendChild(mk('stop', { offset: '1', 'stop-color': 'var(--c-accent)', 'stop-opacity': '0' }));
		defs.appendChild(grad); svg.appendChild(defs);
		this.ch = {
			area: mk('path', { 'class': 'c-chart-area', fill: 'url(#c-dash-grad)' }),
			rx:   mk('path', { 'class': 'c-chart-rx', 'vector-effect': 'non-scaling-stroke' }),
			tx:   mk('path', { 'class': 'c-chart-tx', 'vector-effect': 'non-scaling-stroke' }),
			svg: svg
		};
		svg.appendChild(this.ch.area); svg.appendChild(this.ch.rx); svg.appendChild(this.ch.tx);

		this.ch.yl = E('div', { 'class': 'c-chart-y' });
		this.ch.xl = E('div', { 'class': 'c-chart-x' });
		this.ch.cursor = E('div', { 'class': 'c-chart-cursor' });
		this.ch.tip = E('div', { 'class': 'c-chart-tip' });
		this.ch.now = E('div', { 'class': 'c-chart-now' });
		var plot = E('div', { 'class': 'c-chart-plot' }, [ svg, this.ch.cursor, this.ch.tip ]);
		this.ch.plot = plot;

		var hover = function(ev) {
			var h = self.hist, n = h.t.length;
			if (n < 2) return;
			var r = plot.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width;
			var step = 1 / (HIST_MAX - 1), idx = Math.round((n - 1) - (1 - x) / step);
			if (idx < 0 || idx >= n) { leave(); return; }
			var px = (1 - (n - 1 - idx) * step) * 100;
			self.ch.cursor.style.left = px + '%';
			self.ch.cursor.style.opacity = 1;
			self.ch.tip.style.opacity = 1;
			self.ch.tip.style.left = px + '%';
			self.ch.tip.classList.toggle('flip', px > 70);
			fill(self.ch.tip, [
				E('span', { 'class': 'c-muted' }, [ new Date(h.t[idx]).toLocaleTimeString() ]),
				E('div', {}, [ E('i', { 'class': 'down' }), _('Bajada') + ' ', E('strong', {}, [ cui.fmtRate(h.rx[idx]) ]) ]),
				E('div', {}, [ E('i', { 'class': 'up' }), _('Subida') + ' ', E('strong', {}, [ cui.fmtRate(h.tx[idx]) ]) ])
			]);
		};
		var leave = function() { self.ch.cursor.style.opacity = 0; self.ch.tip.style.opacity = 0; };
		plot.addEventListener('mousemove', hover);
		plot.addEventListener('mouseleave', leave);

		fill(this.chartEl.body, [
			this.ch.now,
			E('div', { 'class': 'c-chart' }, [ this.ch.yl, plot ]),
			this.ch.xl
		]);
	},

	paintChart: function() {
		var h = this.hist, n = h.t.length, m = this.m, ch = this.ch;
		var max = niceMax(Math.max.apply(null, [ 1e5 ].concat(h.rx, h.tx)));
		var W = 600, H = 180, step = W / (HIST_MAX - 1);
		var X = function(i) { return (W - (n - 1 - i) * step).toFixed(1); };
		var Y = function(v) { return (H - Math.min(v / max, 1) * (H - 4)).toFixed(1); };
		var line = function(arr) { return arr.map(function(v, i) { return (i ? 'L' : 'M') + X(i) + ' ' + Y(v); }).join(''); };
		if (n >= 2) {
			ch.rx.setAttribute('d', line(h.rx));
			ch.tx.setAttribute('d', line(h.tx));
			ch.area.setAttribute('d', line(h.rx) + 'L' + X(n - 1) + ' ' + H + 'L' + X(0) + ' ' + H + 'Z');
		}
		fill(ch.yl, [ max, max / 2, 0 ].map(function(v) { return E('span', {}, [ v ? cui.fmtRate(v) : '0' ]); }));

		/* ventana fija: HIST_MAX muestras al intervalo elegido; los datos entran por la derecha */
		var span = (HIST_MAX - 1) * cui.interval();
		fill(ch.xl, [ E('span', {}, [ _('Hace %s').format(cui.fmtDur(span)) ]), E('span', {}, [ n >= 2 ? '' : _('Midiendo…') ]), E('span', {}, [ _('Ahora') ]) ]);

		var names = m.nets.filter(function(x) { return x.wanDir && (x.up || (x.kind === 'relay' && !x.quiet)); }).map(function(x) { return x.name; });
		var tot = m.tot;
		fill(ch.now, [
			E('div', { 'class': 'c-chart-legend' }, [
				E('div', {}, [ E('i', { 'class': 'down' }), E('span', {}, [ _('Bajada') ]), E('strong', {}, [ tot ? cui.fmtRate(tot.rx) : '–' ]) ]),
				E('div', {}, [ E('i', { 'class': 'up' }), E('span', {}, [ _('Subida') ]), E('strong', {}, [ tot ? cui.fmtRate(tot.tx) : '–' ]) ])
			]),
			E('div', { 'class': 'c-chart-totals' }, [
				E('span', {}, [ _('Desde el arranque: ↓ %s · ↑ %s').format(cui.fmtBytes(m.totBytes.rx), cui.fmtBytes(m.totBytes.tx)) ]),
				names.length ? E('span', { 'class': 'c-muted' }, [ _('Suma de las salidas de %s').format(names.join(', ')) ]) : ''
			])
		]);
	},

	/* -- redes ----------------------------------------------------------- */
	/* [texto, clase] del estado de Internet: hay salida y responden los destinos de prueba */
	inetState: function() {
		var p = this.pings['1.1.1.1'], q = this.pings['8.8.8.8'];
		var bad = function(x) { return x && !x.running && !x.ok; };
		return !this.m.exit ? [ _('Sin conexión'), 'err' ] : bad(p) && bad(q) ? [ _('Sin Internet'), 'err' ] : [ _('Conectado'), 'ok' ];
	},

	rateEl: function(down, up) {
		return E('span', { 'class': 'c-net-rate' }, down != null ? [
			E('span', { 'class': 'c-arrow down' }, [ '↓' ]), cui.fmtRate(down), '  ',
			E('span', { 'class': 'c-arrow up' }, [ '↑' ]), cui.fmtRate(up)
		] : [ '–' ]);
	},

	/* tarjeta: { badge, color, name, sub, pill, role, rows: [ [ etiqueta, valor ] ], foot: [ … ], id } */
	netCard: function(o) {
		var self = this;
		var el = E('article', Object.assign({
			'class': 'c-net' + (o.id ? '' : ' c-net-static') + (o.id && this.selected === o.id ? ' selected' : '')
		}, o.id ? { 'tabindex': '0', 'role': 'button', 'aria-label': o.label } : {}), [
			E('div', { 'class': 'c-net-head' }, [
				E('span', { 'class': 'c-net-badge', 'style': '--c-net:' + o.color }, [ o.badge ]),
				E('div', { 'class': 'c-net-title' }, [ E('strong', {}, [ o.name ]), E('span', {}, [ o.sub ]) ]),
				o.pill ? E('span', { 'class': 'c-pill ' + o.pill[1] }, [ o.pill[0] ]) : ''
			]),
			o.role ? E('div', { 'class': 'c-net-role' }, [ o.role ]) : '',
			E('dl', { 'class': 'c-net-rows' }, [].concat.apply([], o.rows.filter(Boolean).map(function(r) { return [ E('dt', {}, [ r[0] ]), E('dd', {}, [ r[1] ]) ]; }))),
			E('div', { 'class': 'c-net-foot' }, o.foot)
		]);
		if (o.id) {
			el.addEventListener('click', function() { self.select(o.id); });
			el.addEventListener('keydown', function(ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); self.select(o.id); } });
		}
		return el;
	},

	inetCard: function() {
		var m = this.m, x = m.exit, w = m.nets.filter(function(n) { return n.kind === 'wan'; })[0];
		var p = this.pings['1.1.1.1'] || this.pings['8.8.8.8'];
		return this.netCard({
			id: ':internet', label: 'Internet', name: 'Internet', sub: x ? x.txt : _('Sin salida'),
			badge: cui.svg(IC.globe), color: 'var(--c-ok)', pill: this.inetState(),
			rows: [
				[ _('Dirección'), x && x.addr || '—' ],
				[ _('Puerta de enlace'), x ? x.gw : '—' ],
				w ? [ _('Puerto WAN'), E('span', { 'class': 'c-pill ' + (w.up ? 'ok' : '') }, [ w.up ? _('Conectado') : w.state ]) ] : null,
				x && x.spare ? [ _('De reserva'), x.spare ] : null
			],
			foot: [
				E('span', {}, p && p.ok && p.ms != null ? [ E('strong', {}, [ msTxt(p) ]), ' ' + _('de latencia') ] : [ _('Latencia –') ]),
				this.rateEl(x ? x.down : null, x ? x.up : null)
			]
		});
	},

	portsCard: function() {
		var ps = this.m.lanPorts, on = ps.filter(function(p) { return p.up; }).length;
		if (!ps.length) return null;
		return this.netCard({
			name: _('Puertos LAN'), sub: _('%s de %s con cable').format(on, ps.length), badge: cui.svg(cui.ICON.port), color: 'var(--c-accent)',
			rows: ps.map(function(p) {
				var net = p.native || (p.tagged.length ? _('Troncal') : '—');
				var sp = p.speed >= 1000 ? p.speed / 1000 + ' Gbps' : p.speed > 0 ? p.speed + ' Mbps' : _('Con cable');
				return [ p.port.toUpperCase().replace('LAN', 'LAN '), E('span', { 'class': 'c-port-row' }, [
					E('span', { 'title': p.tagged.length ? _('Etiquetadas: %s').format(p.tagged.join(', ')) : '' }, [
						net + (p.tagged.length ? ' + ' + p.tagged.length + ' VLAN' : '') + (p.uplink ? (' ' + _('· red superior')) : p.hosts ? ' · ' + p.hosts + ' ' + (p.hosts === 1 ? _('equipo') : _('equipos')) : '')
					]),
					E('span', { 'class': 'c-pill ' + (!p.up ? '' : p.speed > 0 && p.speed < 1000 ? 'warn' : 'ok') }, [ p.up ? sp : _('Sin cable') ])
				]) ];
			}),
			foot: [ E('span', {}, [ _('Red de cada puerto') ]), E('a', { 'class': 'c-link', 'href': L.url('admin/consola-ports') }, [ _('Ver puertos') ]) ]
		});
	},

	paintNets: function() {
		var self = this, m = this.m;
		var count = function(n) { return n.wifiClients + n.wired; };
		var pill = function(n) { return [ n.state, n.up ? 'ok' : n.quiet ? '' : 'err' ]; };
		var sub = function(n) { return n.vlan != null ? 'VLAN ' + n.vlan : n.dev; };
		var all = m.nets.filter(function(n) { return n.kind !== 'wan'; });

		/* primero la entrada de Internet, luego los puertos y las redes activas (antes, las que tienen clientes) */
		var active = all.filter(function(n) { return n.up; }).sort(function(a, b) {
			return (count(b) - count(a)) || ((a.vlan || 0) - (b.vlan || 0));
		});
		fill(this.netsEl, [ this.inetCard(), this.portsCard() ].concat(active.map(function(n) {
			var cnt = count(n);
			return self.netCard({
				id: n.id, label: _('Red %s').format(n.name), name: n.name, sub: sub(n), pill: pill(n), role: n.role,
				badge: n.vlan != null ? String(n.vlan) : '–',
				color: [ 'var(--c-accent)', 'var(--c-violet)', 'var(--c-cyan)', 'var(--c-ok)' ][m.nets.indexOf(n) % 4],
				rows: [
					[ _('Dirección'), n.addr || '—' ],
					[ _('Sale por'), n.uplink ],
					n.ssids.length ? [ 'WiFi', E('span', { 'class': 'c-chips' }, self.ssidChips(n.ssids)) ] : null,
					n.ports.length ? [ _('Puertos'), E('span', { 'class': 'c-chips' }, n.ports.map(function(p) {
						return E('span', { 'class': 'c-chip' + (p.link ? ' on' : ''), 'title': p.link ? _('Con enlace') : _('Sin enlace') }, [ p.port.toUpperCase() + (p.tagged ? (' ' + _('· etiq.')) : '') ]);
					})) ] : null
				],
				foot: [ E('span', {}, [ E('strong', {}, [ String(cnt) ]), ' ' + (cnt === 1 ? _('cliente') : _('clientes')) ]), self.rateEl(n.down, n.upr) ]
			});
		})));

		/* y las que no tienen conexión, en una línea */
		var off = all.filter(function(n) { return !n.up; });
		this.offEl.hidden = !off.length;
		cui.fillTiles(this.offEl, off.map(function(n) {
			return cui.tile({
				key: n.id, icon: n.kind === 'relay' ? cui.ICON.link : cui.ICON.gw, name: n.name, flat: true, selected: self.selected === n.id,
				pill: pill(n), sum: n.quiet ? [ sub(n) ] : [ sub(n), n.uplink ], onClick: function() { self.select(n.id); }
			});
		}));
	},

	ssidChips: function(ssids) {
		var by = {};
		ssids.forEach(function(ap) {
			var e = by[ap.ssid] = by[ap.ssid] || { bands: [], n: 0 };
			e.bands.push(ap.radio.band === '2g' ? (window.C_EN ? '2.4' : '2,4') : '5');
			e.n += ap.clients.length;
		});
		return Object.keys(by).map(function(s) {
			return E('span', { 'class': 'c-chip on', 'title': _('%s clientes').format(by[s].n) }, [ s + ' · ' + by[s].bands.sort().join('/') + ' GHz' ]);
		});
	},

	/* -- radios ---------------------------------------------------------- */
	paintRadios: function() {
		var self = this, m = this.m, seen = {};
		this.radioCards = this.radioCards || {};
		var order = m.radios.slice().sort(function(a, b) { return a.band < b.band ? -1 : a.band > b.band ? 1 : 0; });
		order.forEach(function(rd) {
			var c = self.radioCards[rd.name];
			seen[rd.name] = true;
			if (!c) {
				c = self.radioCards[rd.name] = card('c-dash-radio', '', [ _('Ajustes WiFi'), 'admin/network/consola-wifi' ]);
				self.trioEl.insertBefore(c.el, self.clientEl.el);
			}
			c.head.firstChild.textContent = _('Radio %s').format(rd.band !== '2g' ? '5 GHz' : _('2,4 GHz'));
			fill(c.body, [ self.radioNode(rd) ]);
		});
		Object.keys(this.radioCards).forEach(function(k) { if (!seen[k]) { self.radioCards[k].el.remove(); delete self.radioCards[k]; } });
	},

	radioNode: function(rd) {
		{
			var is5 = rd.band !== '2g', chans = is5 ? CH5 : CH24;
			var span = rd.width / 20, half = is5 ? (span - 1) * 2 : (rd.width >= 40 ? 2 : 0);
			var lo = rd.center - half, hi = rd.center + half;
			var strip = E('div', { 'class': 'c-chstrip' + (is5 ? ' c5' : '') }, chans.map(function(c) {
				var on = rd.channel && c >= lo && c <= hi;
				var lbl = !is5 || CH5_LABEL.indexOf(c) >= 0 || c === rd.channel;
				return E('div', { 'class': 'c-ch' + (on ? ' on' : '') + (c === rd.channel ? ' pri' : '') + (is5 && (c === 100 || c === 149) ? ' gap' : ''), 'title': _('Canal %s').format(c) }, [
					E('i'), E('span', {}, [ lbl ? String(c) : '' ])
				]);
			}));
			var stat = function(v, l, cls) { return E('div', { 'class': 'c-stat' }, [ E('strong', { 'class': cls || '' }, [ v ]), E('span', {}, [ l ]) ]); };
			var ssids = {};
			rd.aps.forEach(function(ap) { ssids[ap.ssid] = (ssids[ap.ssid] || 0) + ap.clients.length; });
			var iw = rd.iw || {};
			return E('div', { 'class': 'c-dradio' + (rd.disabled ? ' off' : '') }, [
				E('div', { 'class': 'c-radio-head' }, [
					E('span', {}, [ rd.disabled ? _('Apagada') : rd.channel ? _('Canal %s · %s MHz').format(rd.channel, rd.width) : _('Sin canal') ])
				]),
				strip,
				E('div', { 'class': 'c-dradio-stats' }, [
					stat(rd.util != null ? Math.round(rd.util) + ' %' : '–', _('Ocupación'), rd.util >= 70 ? 'c-warn' : ''),
					stat(String(rd.nclients), _('Clientes')),
					stat(rd.retries != null ? rd.retries.toFixed(1) + ' %' : '–', _('Reintentos TX'), rd.retries >= 25 ? 'c-warn' : ''),
					stat(iw.txpower != null ? iw.txpower + ' dBm' : '–', _('Potencia')),
					stat(iw.noise ? iw.noise + ' dBm' : '–', _('Ruido')),
					rd.temp ? stat(Math.round(rd.temp) + ' °C', _('Temperatura')) : null
				].filter(Boolean)),
				E('div', { 'class': 'c-dradio-foot' }, [
					E('span', { 'class': 'c-chips' }, Object.keys(ssids).map(function(s) { return E('span', { 'class': 'c-chip on' }, [ s + ' · ' + ssids[s] ]); })),
					rd.sta.length ? E('span', { 'class': 'c-muted' }, [
						_('Enlace superior: %s').format(rd.sta.map(function(st) { return st.ssid + (st.ap ? ' ' + st.ap.signal + ' dBm' : (' ' + _('(sin conexión)'))); }).join(' · '))
					]) : ''
				])
			]);
		}
	},

	/* -- clientes -------------------------------------------------------- */
	paintClients: function() {
		var m = this.m, groups = {};
		TYPES.forEach(function(t) { groups[t[0]] = { n: 0, sig: [] }; });
		groups.cable.n = m.wired;
		m.clients.forEach(function(c) { groups[c.type].n++; if (c.signal) groups[c.type].sig.push(c.signal); });
		var total = TYPES.reduce(function(t, x) { return t + groups[x[0]].n; }, 0);

		/* anillo */
		var NS = 'http://www.w3.org/2000/svg', R = 40, C = 2 * Math.PI * R, off = 0;
		var svg = document.createElementNS(NS, 'svg');
		svg.setAttribute('viewBox', '0 0 100 100');
		svg.setAttribute('class', 'c-donut');
		var bg = document.createElementNS(NS, 'circle');
		[ [ 'cx', 50 ], [ 'cy', 50 ], [ 'r', R ], [ 'class', 'c-donut-bg' ] ].forEach(function(a) { bg.setAttribute(a[0], a[1]); });
		svg.appendChild(bg);
		TYPES.forEach(function(t) {
			var n = groups[t[0]].n;
			if (!n) return;
			var len = n / total * C, seg = document.createElementNS(NS, 'circle');
			[ [ 'cx', 50 ], [ 'cy', 50 ], [ 'r', R ], [ 'stroke', t[2] ], [ 'class', 'c-donut-seg' ],
			  [ 'stroke-dasharray', Math.max(0, len - (total > 1 ? 1.2 : 0)).toFixed(2) + ' ' + C.toFixed(2) ],
			  [ 'stroke-dashoffset', (-off).toFixed(2) ] ].forEach(function(a) { seg.setAttribute(a[0], a[1]); });
			off += len;
			svg.appendChild(seg);
		});

		var avg = function(a) { return a.length ? a.reduce(function(x, y) { return x + y; }, 0) / a.length : null; };
		var rows = TYPES.filter(function(t) { return groups[t[0]].n; }).map(function(t) {
			var g = groups[t[0]], s = avg(g.sig);
			return E('tr', {}, [
				E('td', {}, [ E('span', { 'class': 'c-key', 'style': 'background:' + t[2] }), t[1] ]),
				E('td', {}, [ t[0] === 'cable' ? E('span', { 'class': 'c-muted' }, [ '—' ]) : cui.expEl(cui.experience(s ? Math.round(s) : null)) ]),
				E('td', { 'class': 'c-num' }, [ String(g.n) ])
			]);
		});

		var top = m.clients.filter(function(c) { return c.down != null; }).sort(function(a, b) { return (b.down + b.up) - (a.down + a.up); }).slice(0, 5);

		fill(this.clientEl.body, [
			E('div', { 'class': 'c-dclients' }, [
				E('div', { 'class': 'c-donut-wrap' }, [ svg, E('div', { 'class': 'c-donut-c' }, [ E('strong', {}, [ String(total) ]), E('span', {}, [ total === 1 ? _('cliente') : _('clientes') ]) ]) ]),
				rows.length ? E('table', { 'class': 'c-dtable' }, [
					E('thead', {}, [ E('tr', {}, [ E('th', {}, [ _('Tipo') ]), E('th', {}, [ _('Experiencia') ]), E('th', { 'class': 'c-num' }, [ _('Conexiones') ]) ]) ]),
					E('tbody', {}, rows)
				]) : E('p', { 'class': 'c-muted' }, [ _('No hay clientes conectados a este router.') ])
			]),
			top.length ? E('div', { 'class': 'c-dtop' }, [
				E('h4', {}, [ _('Más activos ahora') ]),
				E('ul', {}, top.map(function(c) {
					return E('li', {}, [
						E('span', { 'class': 'c-dtop-name', 'title': c.mac }, [ c.name ]),
						E('span', { 'class': 'c-muted' }, [ c.ssid + ' · ' + (c.band === '2g' ? _('2,4 GHz') : '5 GHz') ]),
						E('span', { 'class': 'c-num' }, [ E('span', { 'class': 'c-arrow down' }, [ '↓' ]), cui.fmtRate(c.down), ' ', E('span', { 'class': 'c-arrow up' }, [ '↑' ]), cui.fmtRate(c.up) ])
					]);
				}))
			]) : ''
		]);
	},

	/* -- panel lateral de una red ----------------------------------------- */
	select: function(id) {
		this.selected = this.selected === id ? null : id;
		this.paintNets();
		this.paintPanel();
	},

	paintInetPanel: function() {
		var self = this, m = this.m, x = m.exit, ap = x && x.sta && x.sta.ap, k = cui.kv.bind(cui), s = cui.sect.bind(cui);
		var w = m.nets.filter(function(n) { return n.kind === 'wan'; })[0];
		cui.fillPanel(this.panelEl, [
			cui.panelHead('gw', 'Internet', this.inetState()[0], function() { self.select(null); }),
			x ? s(_('Salida actual'), [
				k(_('Entra por'), x.txt),
				k(_('Interfaz'), x.iface + (x.dev ? ' (' + x.dev + ')' : '')),
				k(_('Dirección'), x.addr),
				k(_('Puerta de enlace'), x.gw),
				k(_('De reserva'), x.spare || null),
				ap ? k(_('Punto de acceso'), String(ap.mac).toUpperCase()) : null,
				ap ? k(_('Señal'), ap.signal + ' dBm' + (ap.signal > -20 ? (' ' + _('(muy alta: equipos muy cerca)')) : '')) : null
			]) : s(_('Salida actual'), [ E('p', { 'class': 'c-muted c-note' }, [ _('El router no tiene ahora ninguna salida a Internet.') ]) ]),
			w ? s(_('Puerto WAN'), [
				k(_('Estado'), w.state),
				k(_('Dirección'), w.addr),
				k(_('Protocolo'), String(w.proto || 'dhcp').toUpperCase() + (w.v6 ? ' · IPv6 (' + w.v6 + ')' : '')),
				k(_('Interfaz'), w.id + (w.dev ? ' (' + w.dev + ')' : ''))
			]) : null,
			x && x.down != null ? s(_('Tráfico'), [ k(_('Ahora'), '↓ ' + cui.fmtRate(x.down) + ' · ↑ ' + cui.fmtRate(x.up)) ]) : null,
			s('', [
				E('a', { 'class': 'c-link', 'href': L.url('admin/network/internet') }, [ _('Ver las conexiones a Internet') ]),
				E('a', { 'class': 'c-link', 'href': L.url('admin/network/network') }, [ _('Editar en Ajustes → Redes') ])
			])
		]);
	},

	paintPanel: function() {
		var self = this, m = this.m, n = null, k = cui.kv.bind(cui), s = cui.sect.bind(cui);
		if (m && this.selected === ':internet') return this.paintInetPanel();
		if (m) m.nets.forEach(function(x) { if (x.id === self.selected) n = x; });
		if (!n) return cui.fillPanel(this.panelEl, null);
		var f = facts(n.ip, n.mask), st = n.sta, ap = st && st.ap;
		var proto = { dhcp: 'DHCP', 'static': _('Estática'), none: _('Sin dirección propia'), pppoe: 'PPPoE', dhcpv6: 'DHCPv6' };

		cui.fillPanel(this.panelEl, [
			cui.panelHead(n.kind === 'relay' ? 'link' : n.kind === 'wan' ? 'port' : 'gw', _('Red %s').format(n.name), n.state, function() { self.select(null); }),
			s(_('Red'), [
				k(_('Interfaz'), n.id + (n.dev ? ' (' + n.dev + ')' : '')),
				k('VLAN', n.vlan != null ? String(n.vlan) : null),
				k(_('Protocolo'), proto[n.proto] || n.proto),
				n.kind === 'relay' && n.cable !== 'router' ? k(_('Dirección'), n.addr ? _('%s (en %s)').format(n.addr, n.upIface) : null) : k(_('Dirección'), n.addr),
				n.v6 ? k('IPv6', n.v6 + ' (DHCPv6)') : null,
				n.role ? E('p', { 'class': 'c-muted c-note' }, [ n.kind === 'relay'
					? n.cable === 'router' ? _('El cable del puerto WAN trae otra red: este router da las direcciones a los equipos y solo les deja salir a Internet. Al quitarlo, vuelve al enlace WiFi.')
						: _('Los equipos de esta red reciben su dirección del router superior a través del %s; el router reenvía el tráfico entre ambos lados (relayd).%s').format(n.cable ? _('cable del puerto WAN') : _('enlace WiFi'), n.cable ? (' ' + _('Al quitar el cable, vuelve al enlace WiFi.')) : '')
					: n.role ]) : null
			]),
			f ? s(_('Subred'), [
				E('div', { 'class': 'c-facts' }, [
					[ _('Red'), f.network ], [ _('Máscara'), f.netmask ], [ _('Difusión'), f.broadcast ],
					[ _('Rango'), f.first + ' – ' + f.last ], [ _('Direcciones útiles'), String(f.usable) ],
					[ _('Puerta de enlace'), n.gw || '—' ]
				].map(function(x) { return E('div', {}, [ E('span', {}, [ x[0] ]), E('strong', {}, [ x[1] ]) ]); }))
			]) : null,
			s(_('Salida'), [
				k(_('Sale por'), n.uplink),
				ap ? k(_('Punto de acceso'), String(ap.mac).toUpperCase()) : null,
				ap ? k(_('Señal'), ap.signal + ' dBm' + (ap.signal > -20 ? (' ' + _('(muy alta: equipos muy cerca)')) : '')) : null,
				ap && ap.tx && ap.tx.rate ? k(_('Tasa de enlace'), '↑ ' + cui.fmtRate(ap.tx.rate * 1000) + (ap.rx && ap.rx.rate ? ' · ↓ ' + cui.fmtRate(ap.rx.rate * 1000) : '')) : null,
				ap ? k(_('Conectado desde hace'), cui.fmtDur(ap.connected_time)) : null
			]),
			n.ssids.length ? s('WiFi', n.ssids.map(function(a) {
				return k(a.ssid + ' · ' + (a.radio.band === '2g' ? _('2,4 GHz') : '5 GHz'), a.clients.length + ' ' + (a.clients.length === 1 ? _('cliente') : _('clientes')));
			})) : null,
			n.ports.length ? s(_('Puertos'), n.ports.map(function(p) {
				var w = (m.wiredBy[p.port] || []).length;
				return k(p.port.toUpperCase(), (p.tagged ? _('Etiquetada') : _('Sin etiqueta (nativa)')) + ' · ' + (p.link ? _('con enlace') : _('sin enlace')) +
					(p.port === m.uplinkPort ? (' ' + _('· red superior')) : w ? ' · ' + w + ' ' + (w === 1 ? _('equipo') : _('equipos')) : ''));
			})) : null,
			s(_('Tráfico'), [
				k(_('Ahora'), n.down != null ? '↓ ' + cui.fmtRate(n.down) + ' · ↑ ' + cui.fmtRate(n.upr) : null),
				n.bytes ? k(_('Desde el arranque'), '↓ ' + cui.fmtBytes(n.bytes.down) + ' · ↑ ' + cui.fmtBytes(n.bytes.up)) : null
			]),
			s('', [
				E('a', { 'class': 'c-link', 'href': L.url('admin/network/network') }, [ _('Editar en Ajustes → Redes') ]),
				n.ssids.length || st ? E('a', { 'class': 'c-link', 'href': L.url('admin/network/consola-wifi') }, [ _('WiFi de esta red en Ajustes → WiFi') ]) : null
			])
		]);
	},

	/* ------------------------------------------------------------ render */

	render: function(data) {
		var self = this, tree = data[2] || {};
		this.board = data[0] || {};
		this.hwmon = [];
		(data[3] || []).forEach(function(name, i) {
			if (!name) return;
			name = String(name).trim();
			var pm = /phy(\d+)$/.exec(name);
			self.hwmon.push({ dir: 'hwmon' + i, name: name, phy: pm ? 'phy' + pm[1] : null });
		});

		this.hist = { t: [], rx: [], tx: [] };
		try {
			var h = JSON.parse(sessionStorage.getItem(HIST_KEY) || 'null');
			if (h && h.t && h.t.length && Date.now() - h.t[h.t.length - 1] < 120000) this.hist = h;
		} catch (e) {}

		this.alertEl  = E('div', { 'class': 'c-dash-alert' }, [ E('span', { 'class': 'spinning' }, [ _('Cargando…') ]) ]);
		this.routerEl = card('', 'Router', [ _('Dispositivos'), 'admin/consola-devices' ]);
		this.inetEl   = card('', 'Internet', [ _('Detalles'), 'admin/network/internet' ]);
		this.resEl    = E('a', { 'class': 'c-dash-res', 'href': L.url('admin/status/overview') });
		this.chartEl  = card('c-dash-chart', _('Tráfico hacia Internet'));
		this.clientEl = card('c-dash-clients', _('Clientes'), [ _('Ver todos'), 'admin/consola-clients' ]);
		this.trioEl   = E('div', { 'class': 'c-dash-row c-dash-trio' }, [ this.clientEl.el ]);
		this.netsEl   = E('div', { 'class': 'c-nets' });
		this.offEl    = E('div', { 'class': 'c-tiles c-nets-off' });
		this.panelEl  = E('aside', { 'class': 'c-panel' });
		this.buildChart();

		var quick = QUICK.filter(function(q) { return menuHas(tree, q[2]); }).map(function(q) {
			var ico = E('span', { 'class': 'c-quick-ico' });
			ico.appendChild(cui.svg(q[1]));
			return E('a', { 'class': 'c-quick', 'href': L.url(q[2]) }, [ ico, E('span', {}, [ q[0] ]) ]);
		});

		var root = E('div', { 'class': 'c-dash' }, [
			E('div', { 'class': 'c-dash-top' }, [
				E('h2', { 'name': 'content' }, [ _('Panel') ]),
				E('div', { 'class': 'c-dash-reswrap' }, [ this.resEl ]),
				this.alertEl
			]),
			E('div', { 'class': 'c-dash-main' }, [
					E('div', { 'class': 'c-dash-hero' }, [
						E('div', { 'class': 'c-dash-duo' }, [ this.inetEl.el, this.routerEl.el ]),
						this.chartEl.el
					]),
					E('section', { 'class': 'c-dash-block' }, [
						E('div', { 'class': 'c-dcard-head c-dash-block-head' }, [
							E('h3', {}, [ _('Redes') ]),
							E('a', { 'class': 'c-link c-dcard-more', 'href': L.url('admin/network/network') }, [ _('Ajustes → Redes') ])
						]),
						this.netsEl, this.offEl
					]),
					this.trioEl,
					quick.length ? E('section', { 'class': 'c-dcard c-dash-quick' }, [
						E('div', { 'class': 'c-dcard-head' }, [ E('h3', {}, [ _('Accesos rápidos') ]) ]),
						E('div', { 'class': 'c-quicks' }, quick)
					]) : ''
			]),
			this.panelEl
		]);

		document.addEventListener('keydown', function(ev) { if (ev.key === 'Escape' && self.selected) self.select(null); });

		/* primera muestra, segunda al segundo (para tener tasas enseguida) y luego el intervalo elegido */
		this.refresh().then(function() {
			window.setTimeout(function() { self.refresh(); }, 1000);
			self.runPings();
		});
		poll.add(L.bind(this.refresh, this), cui.interval());
		poll.add(L.bind(this.runPings, this), 60);
		return root;
	}
});

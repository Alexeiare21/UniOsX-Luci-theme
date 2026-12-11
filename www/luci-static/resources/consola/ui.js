'use strict';
'require baseclass';
'require rpc';
'require uci';

/*
 * luci-theme-consola — utilidades compartidas por las vistas propias
 * (iconos, formatos, experiencia WiFi y piezas del panel lateral).
 * Uso en una vista:  'require consola.ui as cui';
 */

var S = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">';

var callHintsRaw = rpc.declare({ object: 'luci-rpc', method: 'getHostHints', expect: { '': {} } });
var callRead = rpc.declare({ object: 'file', method: 'read', params: [ 'path', 'base64' ], expect: { data: '' } });

/* brforward: entradas de 16 bytes: mac[6] port_no is_local ageing[4] port_hi pad unused[2] */
function parseFdb(b64) {
	var out = [], bin;
	if (!b64) return out;
	try { bin = atob(String(b64).replace(/\s+/g, '')); } catch (e) { return out; }
	for (var o = 0; o + 16 <= bin.length; o += 16) {
		var mac = [];
		for (var i = 0; i < 6; i++) mac.push(('0' + bin.charCodeAt(o + i).toString(16)).slice(-2));
		out.push({ mac: mac.join(':').toUpperCase(), port: bin.charCodeAt(o + 6) | (bin.charCodeAt(o + 12) << 8), local: bin.charCodeAt(o + 7) === 1 });
	}
	return out;
}

var ICON = {
	wifi:   S + '<path d="M5 12.55a11 11 0 0114 0"/><path d="M1.42 9a16 16 0 0121.16 0"/><path d="M8.53 16.11a6 6 0 016.95 0"/><circle cx="12" cy="20" r=".6" fill="currentColor"/></svg>',
	wired:  S + '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 16v-3h1.5v-2h5v2H16v3z"/></svg>',
	up:     S + '<path d="M12 19V5M5 12l7-7 7 7"/></svg>',
	gw:     S + '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/></svg>',
	router: S + '<rect x="2.5" y="13" width="19" height="7" rx="2"/><path d="M6.5 16.5h.01M10 16.5h.01"/><path d="M8 9.5a5.5 5.5 0 018 0M5.5 7a9 9 0 0113 0"/></svg>',
	link:   S + '<path d="M5 12.55a11 11 0 0114 0"/><path d="M8.53 16.11a6 6 0 016.95 0"/><path d="M12 20V11"/><path d="M9 14l3-3 3 3"/></svg>',
	port:   S + '<path d="M4 5h16v11h-4v3H8v-3H4z"/><path d="M8.5 8.5v2.5M11 8.5v2.5M13.5 8.5v2.5M16 8.5v2.5"/></svg>',
	search: S + '<circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/></svg>',
	close:  S + '<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>'
};

/* 169.254.x.x es la dirección que un equipo se pone solo mientras espera la de la red */
function linkLocal(ip) { return /^169\.254\./.test(ip || ''); }

return baseclass.extend({
	ICON: ICON,

	linkLocal: linkLocal,

	/* en las pistas de LuCI, las 169.254.x.x van al final: la primera es la que se muestra */
	tidyHints: function(hints) {
		Object.keys(hints).forEach(function(m) {
			var ips = hints[m].ipaddrs;
			if (ips && ips.some(linkLocal))
				hints[m].ipaddrs = ips.filter(function(ip) { return !linkLocal(ip); }).concat(ips.filter(linkLocal));
		});
		return hints;
	},

	svg: function(markup, cls) {
		var el = new DOMParser().parseFromString(markup.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" class="' + (cls || 'c-ci') + '" '), 'image/svg+xml').documentElement;
		return document.importNode(el, true);
	},

	ip2n: function(ip) {
		var p = String(ip).split('.');
		return (((+p[0]) << 24) >>> 0) + ((+p[1]) << 16) + ((+p[2]) << 8) + (+p[3]);
	},

	inNet: function(ip, addr, mask) {
		var m = mask ? (0xffffffff << (32 - mask)) >>> 0 : 0;
		return ((this.ip2n(ip) & m) >>> 0) === ((this.ip2n(addr) & m) >>> 0);
	},

	fmtRate: function(bps) {
		if (bps == null || isNaN(bps)) return '–';
		if (bps < 1000) return Math.round(bps) + ' bps';
		if (bps < 1e6) return (bps / 1e3).toFixed(bps < 1e4 ? 1 : 0) + ' Kbps';
		if (bps < 1e9) return (bps / 1e6).toFixed(bps < 1e7 ? 1 : 0) + ' Mbps';
		return (bps / 1e9).toFixed(2) + ' Gbps';
	},

	fmtBytes: function(b) {
		if (b == null || isNaN(b)) return '–';
		var u = [ 'B', 'KB', 'MB', 'GB', 'TB' ], i = 0;
		while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
		return (i ? b.toFixed(b < 10 ? 2 : 1) : b) + ' ' + u[i];
	},

	fmtDur: function(s) {
		if (s == null || isNaN(s)) return '–';
		s = Math.floor(s);
		var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
		if (d) return d + ' d ' + h + ' h';
		if (h) return h + ' h ' + m + ' min';
		if (m) return m + ' min';
		return s + ' s';
	},

	/* segundos entre actualizaciones de las vistas (Ajustes → Apariencia) */
	interval: function() {
		var n = +(document.body && document.body.dataset.refresh);
		return [ 3, 5, 10, 30 ].indexOf(n) >= 0 ? n : 5;
	},

	/*
	 * Dónde ha aprendido cada puente cada dirección MAC: { 'AA:BB:..': 'lan1', ... }.
	 * devs = resultado de luci-rpc getNetworkDevices. Solo ve equipos que han enviado
	 * algo que haya llegado al router; las direcciones propias se descartan.
	 */
	learned: function(devs) {
		var bridges = Object.keys(devs).filter(function(n) { return devs[n].devtype === 'bridge' || /^br-/.test(n); });
		var ports = Object.keys(devs).filter(function(n) { return devs[n].master && bridges.indexOf(devs[n].master) >= 0; });
		return Promise.all([
			Promise.all(bridges.map(function(b) { return L.resolveDefault(callRead('/sys/class/net/' + b + '/brforward', true), '').then(function(d) { return [ b, parseFdb(d) ]; }); })),
			Promise.all(ports.map(function(p) { return L.resolveDefault(callRead('/sys/class/net/' + p + '/brport/port_no'), '').then(function(v) { return [ p, parseInt(v, 16) ]; }); }))
		]).then(function(x) {
			var portNo = {}, where = {};
			x[1].forEach(function(e) { if (!isNaN(e[1])) portNo[devs[e[0]].master + ':' + e[1]] = e[0]; });
			x[0].forEach(function(e) {
				e[1].forEach(function(f) { if (!f.local && portNo[e[0] + ':' + f.port]) where[f.mac] = portNo[e[0] + ':' + f.port]; });
			});
			return where;
		});
	},

	/*
	 * Nombres de los clientes: { 'AA:BB:..': nombre }. Primero el nombre propio que se le
	 * puso en Clientes (/etc/config/consola), luego el de DNS inverso que guarda consola-stats.
	 */
	clientNames: function() {
		return Promise.all([
			L.resolveDefault(uci.load('consola'), null),
			L.resolveDefault(callRead('/tmp/consola/clients.json'), '')
		]).then(function(r) {
			var out = {};
			try {
				var c = (JSON.parse(r[1] || '{}') || {}).clients || {};
				Object.keys(c).forEach(function(m) { if (c[m].rdns) out[m] = c[m].rdns; });
			} catch (e) {}
			try { (uci.sections('consola', 'client') || []).forEach(function(s) { if (s.mac && s.name) out[s.mac.toUpperCase()] = s.name; }); } catch (e) {}
			return out;
		});
	},

	/* getHostHints de LuCI con los nombres de clientNames() encima */
	/*
	 * Internet por el cable del puerto WAN con un enlace WiFi de reserva (servicio consola-entrada):
	 * { modo: 'cable' | 'router', tipo, vlan, dev, red, local } o null si no se está usando.
	 */
	entrada: function() {
		return L.resolveDefault(callRead('/tmp/consola/entrada.json', false), '').then(function(t) {
			try { var e = JSON.parse(t); return e.modo === 'cable' || e.modo === 'router' ? e : null; }
			catch (x) { return null; }
		});
	},

	entradaTxt: function(e) { return _('Cable · puerto WAN%s').format(e.tipo === 'vlan' ? ' · VLAN ' + e.vlan : ''); },

	hostHints: function() {
		return Promise.all([ L.resolveDefault(callHintsRaw(), {}), this.clientNames() ]).then(function(r) {
			var h = this.tidyHints(r[0] || {}), names = r[1], keyOf = {};
			Object.keys(h).forEach(function(k) { keyOf[k.toUpperCase()] = k; });
			Object.keys(names).forEach(function(m) {
				var k = keyOf[m];
				if (k) h[k] = Object.assign({}, h[k], { name: names[m] });
				else h[m] = { name: names[m] };
			});
			return h;
		}.bind(this));
	},

	privateMac: function(mac) { return /^.[26AE]/i.test(mac); },

	band: function(ch) { return ch > 14 ? '5 GHz' : _('2,4 GHz'); },

	/* [texto, clase] según la señal en dBm */
	experience: function(sig) {
		if (sig == null || sig === 0) return null;
		if (sig >= -60) return [ _('Excelente'), 'ok' ];
		if (sig >= -70) return [ _('Buena'), 'good' ];
		if (sig >= -78) return [ _('Regular'), 'warn' ];
		return [ _('Deficiente'), 'err' ];
	},

	expEl: function(exp) {
		return exp ? E('span', { 'class': 'c-exp c-exp-' + exp[1] }, [ exp[0] ]) : '–';
	},

	/* --- panel lateral --- */
	kv: function(k, v) {
		if (v == null || v === '') return null;
		return E('div', { 'class': 'c-kv' }, [ E('span', {}, [ k ]), E('span', {}, [ v ]) ]);
	},

	sect: function(title, items) {
		items = (items || []).filter(Boolean);
		return items.length ? E('div', { 'class': 'c-panel-sect' }, [ title ? E('h4', {}, [ title ]) : '' ].concat(items)) : null;
	},

	panelHead: function(icon, title, sub, onClose) {
		var close = E('button', { 'class': 'c-panel-close', 'type': 'button', 'aria-label': _('Cerrar') });
		close.appendChild(this.svg(ICON.close));
		close.addEventListener('click', function(ev) { ev.stopPropagation(); onClose(); });
		var ico = E('div', { 'class': 'c-panel-ico' });
		ico.appendChild(this.svg(ICON[icon] || ICON.gw));
		return E('div', { 'class': 'c-panel-head' }, [
			ico,
			E('div', { 'class': 'c-panel-title' }, [ E('strong', {}, [ title ]), E('span', {}, [ sub || '' ]) ]),
			close
		]);
	},

	/* rellena el panel; nodes = lista de nodos (los null se ignoran) */
	fillPanel: function(panel, nodes) {
		panel.innerHTML = '';
		document.body.classList.toggle('c-panel-open', !!nodes);
		(nodes || []).filter(Boolean).forEach(function(n) { panel.appendChild(n); });
	},

	/*
	 * Tarjeta de un equipo o puerto: icono, nombre y estado en la misma línea; debajo un resumen y los datos.
	 *   o = { key, icon, name, mac, on, flat, selected, pill: [ texto, clase ], sum: [ … ], met: [ [ etiqueta, valor, fijo ] ], onClick }
	 * Lo que esté vacío o sea «–» no se pinta, salvo los datos fijos. Con flat, todo queda en una sola línea.
	 */
	tile: function(o) {
		var has = function(v) { return v != null && v !== '' && v !== '–' && !(v.nodeType && v.textContent === '–'); };
		var sum = [];
		(o.sum || []).filter(has).forEach(function(v) { if (sum.length) sum.push(' · '); sum.push(v); });
		var met = (o.met || []).filter(function(m) { return m[2] || has(m[1]); });
		var sumEl = sum.length ? E('div', { 'class': 'c-tile-sum' }, sum) : null;
		var head = E('div', { 'class': 'c-tile-head' }, [
			this.svg(o.icon),
			E('button', { 'type': 'button', 'class': 'c-tile-name' + (o.mac ? ' c-mac' : ''), 'title': o.name }, [ o.name ]),
			o.flat ? sumEl : null,
			o.pill ? E('span', { 'class': 'c-pill ' + (o.pill[1] || '') }, [ o.pill[0] ]) : null
		].filter(Boolean));
		var el = E('div', {
			'class': 'c-tile' + (o.on ? ' on' : '') + (o.flat ? ' flat' : '') + (o.selected ? ' selected' : ''), 'data-key': o.key
		}, [
			head,
			o.flat ? null : sumEl,
			met.length ? E('dl', { 'class': 'c-tile-met' }, met.map(function(m) {
				return E('div', {}, [ E('dt', {}, [ m[0] ]), E('dd', {}, [ m[1] ]) ]);
			})) : null
		].filter(Boolean));
		el.addEventListener('click', o.onClick);
		return el;
	},

	/* pinta las tarjetas sin perder el foco del teclado al refrescar los datos */
	fillTiles: function(box, nodes) {
		var cur = box.contains(document.activeElement) && document.activeElement.closest('.c-tile'), key = cur && cur.dataset.key;
		box.innerHTML = '';
		nodes.filter(Boolean).forEach(function(n) { box.appendChild(n); });
		if (key) box.querySelectorAll('.c-tile').forEach(function(t) {
			if (t.dataset.key === key) t.querySelector('.c-tile-name').focus({ preventScroll: true });
		});
	},

	searchBox: function(onInput) {
		var input = E('input', { 'type': 'search', 'placeholder': _('Buscar'), 'autocomplete': 'off' });
		input.addEventListener('input', function() { onInput(input.value.trim().toLowerCase()); });
		var box = E('label', { 'class': 'c-search' }, [ input ]);
		box.insertBefore(this.svg(ICON.search), box.firstChild);
		return box;
	}
});

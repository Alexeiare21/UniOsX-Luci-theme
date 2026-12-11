'use strict';
'require view';
'require rpc';
'require uci';
'require ui';
'require poll';
'require consola.ui as cui';

/*
 * luci-theme-consola — Ajustes → Perfiles → Límite de velocidad
 *
 * Perfiles de velocidad al estilo de las consolas de red: una lista con «Crear nuevo» y
 * «Administrar», y un formulario por perfil con la velocidad de bajada y de subida y a quién
 * se aplica (redes enteras o equipos concretos). El perfil asignado a un equipo manda sobre el
 * de su red; «Ilimitado» deja libres a los equipos y redes que se le asignen.
 *
 * Los perfiles viven en /etc/config/consola (secciones velperfil y velocidad) y se aplican al
 * momento: tras guardar, consola.fw velocidad_aplicar genera las reglas de nftables
 * (/usr/share/consola/velocidad.uc) y recarga el cortafuegos.
 */

var callUciAdd  = rpc.declare({ object: 'uci', method: 'add', params: [ 'config', 'type', 'name', 'values' ] });
var callUciSet  = rpc.declare({ object: 'uci', method: 'set', params: [ 'config', 'section', 'values' ] });
var callUciDel  = rpc.declare({ object: 'uci', method: 'delete', params: [ 'config', 'section', 'options' ] });
var callUciDelS = rpc.declare({ object: 'uci', method: 'delete', params: [ 'config', 'section' ] });
var callCommit  = rpc.declare({ object: 'uci', method: 'commit', params: [ 'config' ] });
var callIfDump  = rpc.declare({ object: 'network.interface', method: 'dump', expect: { 'interface': [] } });
var callRead    = rpc.declare({ object: 'file', method: 'read', params: [ 'path' ], expect: { data: '' } });
var callEstado  = rpc.declare({ object: 'consola.fw', method: 'velocidad_estado', expect: { '': {} } });
var callAplicar = rpc.declare({ object: 'consola.fw', method: 'velocidad_aplicar', expect: { '': {} } });

var FREE = 'vp_ilimitado';
var MAX_KBPS = 1000000;   // 1000 Mbps
var MIN_KBPS = 2;         // 0,002 Mbps

var S = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">';
var IC = {
	info:  '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="10"/><rect x="11" y="10.5" width="2" height="7" rx="1" fill="var(--c-surface)"/><circle cx="12" cy="7.5" r="1.25" fill="var(--c-surface)"/></svg>',
	back:  S + '<path d="M15 18l-6-6 6-6"/></svg>',
	down:  S + '<path d="M12 5v14M6 13l6 6 6-6"/></svg>',
	up:    S + '<path d="M12 19V5M6 11l6-6 6 6"/></svg>',
	net:   S + '<rect x="9" y="2" width="6" height="5" rx="1"/><rect x="2" y="17" width="6" height="5" rx="1"/><rect x="16" y="17" width="6" height="5" rx="1"/><path d="M12 7v5M5 17v-2a2 2 0 012-2h10a2 2 0 012 2v2"/></svg>',
	dev:   S + '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>',
	close: S + '<path d="M6 6l12 12M18 6L6 18"/></svg>',
	chev:  S + '<path d="M6 9l6 6 6-6"/></svg>'
};

function arr(v) { return v == null ? [] : Array.isArray(v) ? v : String(v).split(/\s+/).filter(Boolean); }
function svg(m, cls) { return cui.svg(m, cls || 'c-ci'); }
function normMac(m) {
	var h = String(m || '').replace(/[^0-9a-f]/gi, '');
	return h.length === 12 ? h.match(/../g).join(':').toUpperCase() : null;
}
function num(v) { return String(v).replace('.', window.C_EN ? '.' : ','); }

/* kbit/s → «4 Mbps», «0,5 Mbps», «256 Kbps» */
function fmtRate(kbps) {
	kbps = +kbps;
	if (!kbps) return null;
	if (kbps >= 1000) return num(+(kbps / 1000).toFixed(kbps % 1000 ? 3 : 0)) + ' Mbps';
	return num(kbps) + ' Kbps';
}

function infoTip(text) {
	var t = E('span', { 'class': 'c-vel-tip', 'tabindex': '0', 'role': 'note', 'aria-label': text }, [ svg(IC.info), E('span', { 'class': 'c-vel-tip-box' }, [ text ]) ]);
	return t;
}

return view.extend({
	load: function() {
		return Promise.all([
			L.resolveDefault(uci.load('consola'), null),
			L.resolveDefault(uci.load('network'), null),
			L.resolveDefault(uci.load('wireless'), null),
			L.resolveDefault(callIfDump(), []),
			L.resolveDefault(callRead('/tmp/consola/clients.json'), ''),
			L.resolveDefault(cui.hostHints(), {}),
			L.resolveDefault(callEstado(), {})
		]);
	},

	/* --- modelo -------------------------------------------------------------------------- */
	model: function(r) {
		var self = this;
		var dump = r[3] || [], st = {};
		dump.forEach(function(i) { st[i.interface] = i; });

		/* redes a las que tiene sentido aplicar un límite: las de los equipos, no las de salida */
		var sta = {};
		uci.sections('wireless', 'wifi-iface').forEach(function(w) { if (w.mode === 'sta') arr(w.network).forEach(function(n) { sta[n] = true; }); });
		var nets = [];
		uci.sections('network', 'interface').forEach(function(s) {
			var n = s['.name'], p = s.proto || 'none';
			if (n === 'loopback' || /^w?wan/.test(n) || sta[n]) return;
			if ([ 'relay', 'dhcp', 'dhcpv6', 'pppoe', 'pppoa', 'pptp', 'l2tp', '3g', 'qmi', 'ncm', 'modemmanager', 'wireguard', 'openvpn' ].indexOf(p) >= 0) return;
			var i = st[n] || {};
			nets.push({ name: n, dev: i.l3_device || i.device || s.device || ('br-' + n), up: !!i.up, ip: ((i['ipv4-address'] || [])[0] || {}).address || (arr(s.ipaddr)[0] || '').split('/')[0] });
		});
		var netOfDev = {};
		nets.forEach(function(n) { netOfDev[n.dev] = n.name; });

		/* equipos conocidos: los que ha visto consola-stats y los de getHostHints */
		var clients = {}, hints = r[5] || {};
		try {
			var c = (JSON.parse(r[4] || '{}') || {}).clients || {};
			Object.keys(c).forEach(function(m) {
				var x = c[m];
				clients[m.toUpperCase()] = { mac: m.toUpperCase(), ip: x.ip || '', net: netOfDev[x.dev] || '', on: !!x.on, last: x.last || x.first || 0 };
			});
		} catch (e) {}
		Object.keys(hints).forEach(function(k) {
			var m = normMac(k); if (!m) return;
			var h = hints[k], o = clients[m] || (clients[m] = { mac: m, ip: '', net: '', on: false, last: 0 });
			if (h.name) o.name = h.name;
			if (!o.ip && h.ipaddrs && h.ipaddrs[0]) o.ip = h.ipaddrs[0];
		});

		var g = uci.get('consola', 'velocidad', 'activo');
		var profiles = uci.sections('consola', 'velperfil').map(function(s) {
			var free = s['.name'] === FREE;
			return {
				sid: s['.name'], id: free ? 1 : +s.id || 0, nombre: free ? _('Ilimitado') : (s.nombre || s['.name']), free: free,
				bajada: free ? 0 : +s.bajada || 0, subida: free ? 0 : +s.subida || 0,
				red: arr(s.red), mac: arr(s.mac).map(normMac).filter(Boolean)
			};
		});
		if (!profiles.some(function(p) { return p.free; }))
			profiles.unshift({ sid: FREE, id: 1, nombre: _('Ilimitado'), free: true, bajada: 0, subida: 0, red: [], mac: [], virtual: true });
		profiles.sort(function(a, b) { return (b.free - a.free) || (a.id - b.id); });

		this.d = {
			activo: g !== '0', hasGlobal: uci.get('consola', 'velocidad') != null,
			profiles: profiles, nets: nets, clients: clients, estado: (r[6] && r[6].perfiles) || {}
		};
		return this.d;
	},

	reload: function() {
		uci.unload('consola');
		return this.load().then(L.bind(function(r) { this.model(r); }, this));
	},

	profileOf: function(kind, key) {
		return this.d.profiles.filter(function(p) { return p[kind].indexOf(key) >= 0; })[0] || null;
	},

	clientName: function(mac) {
		var c = this.d.clients[mac];
		return (c && c.name) || mac;
	},

	netLabel: function(n) {
		return _('Red %s').format(n);
	},

	/* --- pintado ------------------------------------------------------------------------- */
	render: function(r) {
		this.model(r);
		this.root = E('div', { 'class': 'c-vel' });
		this.showList();
		var self = this;
		poll.add(function() {
			if (self.mode !== 'list') return;
			return L.resolveDefault(callEstado(), {}).then(function(e) {
				self.d.estado = (e && e.perfiles) || {};
				self.paintLive();
			});
		}, 10);
		return this.root;
	},

	/* --- lista de perfiles ---------------------------------------------------------------- */
	showList: function() {
		this.mode = 'list';
		this.manage = false;
		this.sel = {};
		var self = this;
		document.body.classList.remove('c-vel-editing');

		var sw = E('input', { 'type': 'checkbox', 'id': 'c-vel-on', 'class': 'c-vel-switch', 'role': 'switch' });
		sw.checked = this.d.activo;
		sw.addEventListener('change', function() { self.setActive(sw.checked, sw); });

		this.tableEl = E('div', { 'class': 'c-vel-tablewrap' });
		this.footEl = E('div', { 'class': 'c-vel-links' });

		this.root.innerHTML = '';
		this.root.appendChild(E('h2', { 'name': 'content', 'class': 'c-vel-h' }, [ _('Límite de velocidad') ]));
		this.root.appendChild(E('div', { 'class': 'c-vel-banner' }, [
			svg(IC.info, 'c-ci c-vel-banner-ico'),
			E('span', {}, [ _('Crea perfiles de velocidad y aplícalos a redes enteras o a equipos concretos. Si un equipo tiene su propio perfil, manda sobre el de su red; con «Ilimitado» nunca se le limita.') ])
		]));
		this.root.appendChild(E('div', { 'class': 'c-vel-card' }, [
			E('div', { 'class': 'c-vel-master' }, [
				E('label', { 'for': 'c-vel-on' }, [
					E('strong', {}, [ _('Límites de velocidad activos') ]),
					E('span', {}, [ _('Si lo apagas, nadie queda limitado, pero los perfiles se conservan para volver a encenderlos.') ])
				]),
				sw
			]),
			this.tableEl,
			this.footEl
		]));
		this.paintTable();
	},

	paintTable: function() {
		var self = this, d = this.d;
		var head = E('tr', {}, [
			this.manage ? E('th', { 'class': 'c-vel-chk' }, [ this.allBox() ]) : null,
			E('th', {}, [ _('Nombre') ]),
			E('th', {}, [ _('Límite de bajada') ]),
			E('th', {}, [ _('Límite de subida') ]),
			E('th', {}, [ _('Aplicado a') ]),
			E('th', { 'class': 'c-vel-live-h' }, [ _('Ahora') ])
		].filter(Boolean));

		var rows = d.profiles.map(function(p) {
			var tr = E('tr', { 'class': 'c-vel-row' + (p.free ? ' free' : '') + (self.sel[p.sid] ? ' sel' : ''), 'data-sid': p.sid, 'tabindex': self.manage ? null : '0' }, [
				self.manage ? E('td', { 'class': 'c-vel-chk' }, [ self.rowBox(p) ]) : null,
				E('td', { 'class': 'c-vel-name' }, [ p.nombre ]),
				E('td', { 'class': 'c-vel-d' }, [ self.rateCell(p.bajada, 'down', p.free) ]),
				E('td', { 'class': 'c-vel-u' }, [ self.rateCell(p.subida, 'up', p.free) ]),
				E('td', { 'class': 'c-vel-to' }, [ self.appliedTo(p) ]),
				E('td', { 'class': 'c-vel-live', 'data-live': p.sid }, [ self.liveText(p) ])
			].filter(Boolean));
			tr.addEventListener('click', function(ev) {
				if (self.manage) {
					if (p.free || ev.target.tagName === 'INPUT') return;
					var b = tr.querySelector('input'); b.checked = !b.checked; b.dispatchEvent(new Event('change'));
					return;
				}
				self.showForm(p);
			});
			tr.addEventListener('keydown', function(ev) { if (!self.manage && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); self.showForm(p); } });
			return tr;
		});

		this.tableEl.innerHTML = '';
		this.tableEl.appendChild(E('table', { 'class': 'c-vel-table' + (this.manage ? ' manage' : '') }, [ E('thead', {}, [ head ]), E('tbody', {}, rows) ]));
		this.paintFoot();
	},

	rateCell: function(kbps, dir, free) {
		var t = fmtRate(kbps);
		if (!t) return E('span', { 'class': 'c-vel-unl' }, [ _('Ilimitado') ]);
		return E('span', { 'class': 'c-vel-rate ' + dir }, [ svg(dir === 'down' ? IC.down : IC.up, 'c-ci c-vel-arrow'), t ]);
	},

	appliedTo: function(p) {
		var parts = [];
		p.red.forEach(function(n) { parts.push(E('span', { 'class': 'c-vel-tag net' }, [ svg(IC.net, 'c-ci'), _('Red %s').format(n) ])); });
		if (p.mac.length) parts.push(E('span', { 'class': 'c-vel-tag dev' }, [ svg(IC.dev, 'c-ci'), p.mac.length + ' ' + (p.mac.length === 1 ? _('equipo') : _('equipos')) ]));
		return parts.length ? E('span', { 'class': 'c-vel-tags' }, parts) : E('span', { 'class': 'c-vel-none' }, [ _('Sin asignar') ]);
	},

	liveText: function(p) {
		if (p.free || (!p.bajada && !p.subida)) return '–';
		if (!this.d.activo) return _('En pausa');
		var e = this.d.estado[p.sid];
		if (!e) return (p.red.length || p.mac.length) ? _('0 equipos') : '–';
		return e.equipos + ' ' + (e.equipos === 1 ? _('equipo') : _('equipos'));
	},

	paintLive: function() {
		var self = this;
		this.d.profiles.forEach(function(p) {
			var td = self.tableEl && self.tableEl.querySelector('[data-live="' + p.sid + '"]');
			if (td) td.textContent = self.liveText(p);
		});
	},

	allBox: function() {
		var self = this, list = this.d.profiles.filter(function(p) { return !p.free; });
		var n = list.filter(function(p) { return self.sel[p.sid]; }).length;
		var b = E('input', { 'type': 'checkbox', 'class': 'c-box', 'aria-label': _('Seleccionar todos') });
		b.checked = n > 0 && n === list.length;
		b.indeterminate = n > 0 && n < list.length;
		b.disabled = !list.length;
		b.addEventListener('change', function() {
			var on = n !== list.length;
			list.forEach(function(p) { if (on) self.sel[p.sid] = true; else delete self.sel[p.sid]; });
			self.paintTable();
		});
		return b;
	},

	rowBox: function(p) {
		var self = this, b = E('input', { 'type': 'checkbox', 'class': 'c-box', 'aria-label': _('Seleccionar %s').format(p.nombre) });
		b.checked = !!this.sel[p.sid];
		b.disabled = !!p.free;
		b.addEventListener('change', function() {
			if (b.checked) self.sel[p.sid] = true; else delete self.sel[p.sid];
			self.paintTable();
		});
		return b;
	},

	paintFoot: function() {
		var self = this, f = this.footEl;
		f.innerHTML = '';
		var link = function(text, cls, fn) {
			var a = E('button', { 'type': 'button', 'class': 'c-vel-link' + (cls ? ' ' + cls : '') }, [ text ]);
			a.addEventListener('click', fn);
			return a;
		};
		if (!this.manage) {
			f.appendChild(link(_('Crear nuevo'), '', function() { self.showForm(null); }));
			f.appendChild(E('span', { 'class': 'c-vel-sep', 'role': 'separator' }));
			f.appendChild(link(_('Administrar'), '', function() { self.manage = true; self.sel = {}; self.paintTable(); }));
		}
		else {
			var n = Object.keys(this.sel).length;
			if (n) {
				f.appendChild(link(_('Eliminar'), 'danger', function() { self.removeSelected(); }));
				f.appendChild(E('span', { 'class': 'c-vel-sep', 'role': 'separator' }));
			}
			f.appendChild(link(_('Hecho'), '', function() { self.manage = false; self.sel = {}; self.paintTable(); }));
		}
	},

	/* --- formulario ---------------------------------------------------------------------- */
	showForm: function(p) {
		var self = this, d = this.d, isNew = !p;
		this.mode = 'form';
		document.body.classList.add('c-vel-editing');
		var orig = p || { sid: null, nombre: '', bajada: 0, subida: 0, red: [], mac: [], free: false };
		this.f = { p: orig, isNew: isNew, red: orig.red.slice(), mac: orig.mac.slice() };

		var nameIn = E('input', { 'type': 'text', 'class': 'c-vel-in', 'placeholder': _('Por ejemplo: Plan 4 Mbps'), 'maxlength': '40', 'value': orig.nombre });
		var down = this.rateField(orig.bajada), up = this.rateField(orig.subida);
		this.f.nameIn = nameIn; this.f.down = down; this.f.up = up;

		this.toEl = E('div', { 'class': 'c-vel-to-field' });
		this.btnBar = E('div', { 'class': 'c-vel-bar' });

		var back = E('button', { 'type': 'button', 'class': 'c-vel-back', 'aria-label': _('Volver a la lista') }, [ svg(IC.back) ]);
		back.addEventListener('click', function() { self.leaveForm(); });

		var rows = [];
		if (orig.free) {
			rows.push(this.row(_('Nombre'), null, E('div', { 'class': 'c-vel-static' }, [ _('Ilimitado') ]), _('Perfil fijo: no se puede renombrar ni borrar.')));
			rows.push(this.row(_('Velocidad'), null, E('div', { 'class': 'c-vel-static' }, [ _('Sin límite de bajada ni de subida') ]),
				_('Úsalo para excepciones: los equipos y redes que pongas aquí nunca se limitan, aunque su red tenga otro perfil.')));
		}
		else {
			rows.push(this.row(_('Nombre'), _('Un nombre para reconocer el perfil en la lista, por ejemplo según la velocidad o para quién es.'), nameIn, null, 'nombre'));
			rows.push(this.row(_('Límite de bajada'), _('Lo más rápido que puede descargar cada equipo: páginas, vídeos, actualizaciones. El límite va de 0,002 a 1000 Mbps.'), down.el,
				_('Vacío = sin límite de bajada. Se cuenta por equipo: dos equipos con 4 Mbps pueden usar 4 Mbps cada uno.'), 'bajada'));
			rows.push(this.row(_('Límite de subida'), _('Lo más rápido que puede enviar cada equipo: fotos que sube, videollamadas, copias en la nube. El límite va de 0,002 a 1000 Mbps.'), up.el,
				_('Vacío = sin límite de subida. Suele ponerse la mitad que la bajada.'), 'subida'));
		}
		rows.push(this.row(_('Aplicar a'), _('Elige redes enteras (todos sus equipos) o equipos concretos. Un equipo o una red solo puede estar en un perfil: si ya estaba en otro, pasa a este.'), this.toEl,
			_('El perfil de un equipo manda sobre el de su red.'), 'aplicar'));

		this.root.innerHTML = '';
		this.root.appendChild(E('div', { 'class': 'c-vel-form' }, [
			E('div', { 'class': 'c-vel-form-head' }, [ back, E('h2', { 'name': 'content' }, [ isNew ? _('Nuevo perfil') : orig.nombre ]) ]),
			E('div', { 'class': 'c-vel-rows' }, rows),
			this.btnBar
		]));

		[ nameIn, down.input, up.input ].forEach(function(i) { i.addEventListener('input', function() { self.validate(false); self.paintBar(); }); });
		[ down.unit, up.unit ].forEach(function(s) { s.addEventListener('change', function() { self.validate(false); self.paintBar(); }); });
		this.paintTo();
		this.paintBar();
		if (isNew) nameIn.focus();
	},

	row: function(label, tip, field, sub, key) {
		return E('div', { 'class': 'c-vel-frow', 'data-key': key || '' }, [
			E('div', { 'class': 'c-vel-flabel' }, [ E('span', {}, [ label ]), tip ? infoTip(tip) : '' ]),
			E('div', { 'class': 'c-vel-ffield' }, [ field, E('div', { 'class': 'c-vel-err' }), sub ? E('div', { 'class': 'c-vel-sub' }, [ sub ]) : '' ])
		]);
	},

	/* número + unidad (Mbps/Kbps) con flechas, como el resto de la consola */
	rateField: function(kbps) {
		var useK = kbps && kbps < 1000;
		var input = E('input', { 'type': 'text', 'class': 'c-vel-in c-vel-num', 'placeholder': _('Ilimitado'), 'inputmode': 'decimal', 'autocomplete': 'off', 'maxlength': '10' });
		if (kbps) input.value = num(useK ? kbps : +(kbps / 1000).toFixed(3));
		var unit = E('select', { 'class': 'c-vel-unit', 'aria-label': _('Unidad') }, [
			E('option', { 'value': 'm' }, [ 'Mbps' ]), E('option', { 'value': 'k' }, [ 'Kbps' ])
		]);
		unit.value = useK ? 'k' : 'm';
		var step = function(dir) {
			var v = parseFloat(String(input.value).replace(',', '.')) || 0;
			var s = unit.value === 'k' ? (v < 100 ? 8 : 64) : (v < 1 ? 0.25 : 1);
			v = Math.max(0, +(v + dir * s).toFixed(3));
			input.value = v ? num(v) : '';
			input.dispatchEvent(new Event('input'));
		};
		var bUp = E('button', { 'type': 'button', 'class': 'c-vel-step', 'tabindex': '-1', 'aria-label': _('Más') }, [ svg(IC.chev, 'c-ci flip') ]);
		var bDn = E('button', { 'type': 'button', 'class': 'c-vel-step', 'tabindex': '-1', 'aria-label': _('Menos') }, [ svg(IC.chev, 'c-ci') ]);
		bUp.addEventListener('click', function() { step(1); });
		input.addEventListener('keydown', function(ev) { if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') { ev.preventDefault(); step(ev.key === 'ArrowUp' ? 1 : -1); } });
		bDn.addEventListener('click', function() { step(-1); });
		var el = E('div', { 'class': 'c-vel-rate-in' }, [ input, unit, E('span', { 'class': 'c-vel-steps' }, [ bUp, bDn ]) ]);
		return {
			el: el, input: input, unit: unit,
			kbps: function() {
				var raw = String(input.value).trim().replace(',', '.');
				if (raw === '') return 0;
				if (!/^\d*(\.\d*)?$/.test(raw) || raw === '.') return NaN;
				var v = parseFloat(raw);
				if (isNaN(v)) return NaN;
				return Math.round(unit.value === 'k' ? v : v * 1000);
			}
		};
	},

	/* chips de lo elegido + «Editar» que abre el selector */
	paintTo: function() {
		var self = this, f = this.f, box = this.toEl;
		box.innerHTML = '';
		var chips = E('div', { 'class': 'c-vel-chips' });
		f.red.forEach(function(n) { chips.appendChild(self.chip(IC.net, _('Red %s').format(n), function() { f.red = f.red.filter(function(x) { return x !== n; }); self.paintTo(); self.paintBar(); })); });
		f.mac.forEach(function(m) { chips.appendChild(self.chip(IC.dev, self.clientName(m), function() { f.mac = f.mac.filter(function(x) { return x !== m; }); self.paintTo(); self.paintBar(); }, m)); });
		if (!f.red.length && !f.mac.length) chips.appendChild(E('span', { 'class': 'c-vel-none' }, [ _('Nadie todavía') ]));
		var edit = E('button', { 'type': 'button', 'class': 'c-vel-link' }, [ _('Editar (%s)').format(f.red.length + f.mac.length) ]);
		edit.addEventListener('click', function(ev) { ev.stopPropagation(); self.openPicker(box); });
		box.appendChild(chips);
		box.appendChild(edit);
	},

	chip: function(icon, text, onRemove, title) {
		var x = E('button', { 'type': 'button', 'class': 'c-vel-chip-x', 'aria-label': _('Quitar %s').format(text) }, [ svg(IC.close) ]);
		x.addEventListener('click', function(ev) { ev.stopPropagation(); onRemove(); });
		return E('span', { 'class': 'c-vel-chip', 'title': title || '' }, [ svg(icon), E('span', {}, [ text ]), x ]);
	},

	/* selector: buscar, redes, equipos (conectados primero) y alta manual por MAC */
	openPicker: function(anchor) {
		var self = this, f = this.f, d = this.d;
		if (this.pickEl) this.closePicker();
		var tmpRed = f.red.slice(), tmpMac = f.mac.slice(), q = '';
		var list = E('div', { 'class': 'c-vel-pick-list' });

		var other = function(kind, key) {
			var p = self.profileOf(kind, key);
			return p && p.sid !== f.p.sid ? p : null;
		};
		var item = function(kind, key, icon, title, meta, on) {
			var b = E('input', { 'type': 'checkbox', 'class': 'c-box' });
			var sel = kind === 'red' ? tmpRed : tmpMac;
			b.checked = sel.indexOf(key) >= 0;
			b.addEventListener('change', function() {
				var a = kind === 'red' ? tmpRed : tmpMac, i = a.indexOf(key);
				if (b.checked && i < 0) a.push(key);
				if (!b.checked && i >= 0) a.splice(i, 1);
			});
			var o = other(kind, key);
			return E('label', { 'class': 'c-vel-pick-item' + (on === false ? ' off' : '') }, [
				b, svg(icon),
				E('span', { 'class': 'c-vel-pick-t' }, [ E('span', {}, [ title ]), o ? E('em', {}, [ _('en «%s»').format(o.nombre) ]) : '' ]),
				E('span', { 'class': 'c-vel-pick-m' }, [ meta ])
			]);
		};
		var paint = function() {
			list.innerHTML = '';
			var nets = d.nets.filter(function(n) { return !q || (n.name + ' ' + n.dev + ' ' + n.ip).toLowerCase().indexOf(q) >= 0; });
			if (nets.length) {
				list.appendChild(E('div', { 'class': 'c-vel-pick-h' }, [ _('Redes') ]));
				nets.forEach(function(n) { list.appendChild(item('red', n.name, IC.net, _('Red %s').format(n.name), n.ip || n.dev)); });
			}
			var macs = Object.keys(d.clients);
			tmpMac.forEach(function(m) { if (macs.indexOf(m) < 0) macs.push(m); });
			macs = macs.filter(function(m) {
				var c = d.clients[m] || {};
				return !q || ((c.name || '') + ' ' + m + ' ' + (c.ip || '')).toLowerCase().indexOf(q) >= 0;
			}).sort(function(a, b) {
				var ca = d.clients[a] || {}, cb = d.clients[b] || {};
				return ((cb.on ? 1 : 0) - (ca.on ? 1 : 0)) || String(ca.name || a).localeCompare(String(cb.name || b));
			});
			if (macs.length) {
				list.appendChild(E('div', { 'class': 'c-vel-pick-h' }, [ _('Dispositivos') ]));
				macs.forEach(function(m) {
					var c = d.clients[m] || {};
					list.appendChild(item('mac', m, IC.dev, c.name || m, (c.ip ? c.ip + ' · ' : '') + m, c.on));
				});
			}
			if (!list.childNodes.length) list.appendChild(E('div', { 'class': 'c-vel-pick-empty' }, [ _('Nada coincide con la búsqueda.') ]));
		};

		var search = cui.searchBox(function(v) { q = v; paint(); });
		var macIn = E('input', { 'type': 'text', 'class': 'c-vel-in', 'placeholder': _('Añadir por MAC: AA:BB:CC:DD:EE:FF'), 'autocomplete': 'off', 'spellcheck': 'false' });
		var macAdd = E('button', { 'type': 'button', 'class': 'btn cbi-button' }, [ _('Añadir') ]);
		var macErr = E('div', { 'class': 'c-vel-err' });
		var addMac = function() {
			var m = normMac(macIn.value);
			if (!m) { macErr.textContent = _('Escribe una MAC completa, por ejemplo AA:BB:CC:DD:EE:FF.'); return; }
			macErr.textContent = '';
			if (tmpMac.indexOf(m) < 0) tmpMac.push(m);
			macIn.value = '';
			paint();
		};
		macAdd.addEventListener('click', addMac);
		macIn.addEventListener('keydown', function(ev) { if (ev.key === 'Enter') { ev.preventDefault(); addMac(); } });

		var cancel = E('button', { 'type': 'button', 'class': 'c-vel-link' }, [ _('Cancelar') ]);
		var save = E('button', { 'type': 'button', 'class': 'btn cbi-button cbi-button-action c-vel-pick-ok' }, [ _('Guardar') ]);
		cancel.addEventListener('click', function() { self.closePicker(); });
		save.addEventListener('click', function() {
			f.red = tmpRed; f.mac = tmpMac;
			self.closePicker(); self.paintTo(); self.paintBar();
		});

		this.pickEl = E('div', { 'class': 'c-vel-pick', 'role': 'dialog', 'aria-label': _('Aplicar a') }, [
			search, list,
			E('div', { 'class': 'c-vel-pick-mac' }, [ macIn, macAdd ]), macErr,
			E('div', { 'class': 'c-vel-pick-foot' }, [ cancel, save ])
		]);
		this.pickEl.addEventListener('click', function(ev) { ev.stopPropagation(); });
		anchor.appendChild(this.pickEl);
		paint();
		var inp = search.querySelector('input'); if (inp) inp.focus();
		this._outside = function() { self.closePicker(); };
		this._esc = function(ev) { if (ev.key === 'Escape') self.closePicker(); };
		setTimeout(function() { document.addEventListener('click', self._outside); document.addEventListener('keydown', self._esc); }, 0);
	},

	closePicker: function() {
		if (this.pickEl && this.pickEl.parentNode) this.pickEl.parentNode.removeChild(this.pickEl);
		this.pickEl = null;
		document.removeEventListener('click', this._outside);
		document.removeEventListener('keydown', this._esc);
	},

	/* valores del formulario y errores por campo. Los de número se ven al escribir; el de
	   nombre vacío, solo después de pulsar Agregar / Aplicar cambios (submit). */
	validate: function(submit) {
		var f = this.f, p = f.p, d = this.d, errs = {}, v = { red: f.red.slice(), mac: f.mac.slice() };
		if (!p.free) {
			v.nombre = f.nameIn.value.trim();
			v.bajada = f.down.kbps();
			v.subida = f.up.kbps();
			if (!v.nombre) errs.nombre = _('Ponle un nombre al perfil.');
			else if (d.profiles.some(function(o) { return o.sid !== p.sid && o.nombre.toLowerCase() === v.nombre.toLowerCase(); })) errs.nombre = _('Ya hay un perfil con ese nombre.');
			[ 'bajada', 'subida' ].forEach(function(k) {
				var x = v[k];
				if (isNaN(x)) errs[k] = _('Escribe un número.');
				else if (x && x < MIN_KBPS) errs[k] = _('El límite tiene que ser como mínimo 0,002 Mbps (2 Kbps).');
				else if (x > MAX_KBPS) errs[k] = _('El límite tiene que ser como máximo 1000 Mbps.');
			});
		}
		if (submit) f.shown = true;
		this.root.querySelectorAll('.c-vel-frow').forEach(function(r) {
			var k = r.dataset.key, e = r.querySelector(':scope > .c-vel-ffield > .c-vel-err');
			var msg = errs[k];
			if (k === 'nombre' && !f.shown && !v.nombre) msg = null;
			if (e) e.textContent = msg || '';
			r.classList.toggle('bad', !!msg);
		});
		return { v: v, errs: errs, ok: !Object.keys(errs).length };
	},

	dirty: function() {
		var f = this.f, p = f.p;
		var same = function(a, b) { return a.slice().sort().join() === b.slice().sort().join(); };
		if (!same(f.red, p.red) || !same(f.mac, p.mac)) return true;
		if (p.free) return false;
		return f.nameIn.value.trim() !== (p.nombre || '') || f.down.kbps() !== (p.bajada || 0) || f.up.kbps() !== (p.subida || 0);
	},

	paintBar: function() {
		var self = this, f = this.f, bar = this.btnBar, dirty = this.dirty();
		bar.innerHTML = '';
		var main = E('button', { 'type': 'button', 'class': 'btn cbi-button cbi-button-action c-vel-main' }, [ f.isNew ? _('Agregar') : _('Aplicar cambios') ]);
		main.disabled = !f.isNew && !dirty;
		main.addEventListener('click', function() { self.saveForm(main); });
		bar.appendChild(main);
		if (dirty) {
			var c = E('button', { 'type': 'button', 'class': 'c-vel-link' }, [ _('Cancelar') ]);
			c.addEventListener('click', function() { self.showForm(f.isNew ? null : f.p); });
			bar.appendChild(c);
		}
		bar.classList.toggle('hidden-main', !f.isNew && !dirty);
	},

	leaveForm: function() {
		this.closePicker();
		this.showList();
	},

	/* --- guardar ------------------------------------------------------------------------- */
	saveForm: function(btn) {
		var self = this, f = this.f, p = f.p, d = this.d;
		var r = this.validate(true);
		if (!r.ok) {
			var first = this.root.querySelector('.c-vel-frow.bad input');
			if (first) first.focus();
			return;
		}
		var v = r.v, sid = p.sid, ops = [];

		if (!d.hasGlobal) ops.push(function() { return callUciAdd('consola', 'velocidad', 'velocidad', { activo: '1' }); });

		if (p.free) {
			sid = FREE;
			var vals0 = { id: '1', nombre: _('Ilimitado') };
			if (p.virtual) ops.push(function() { return callUciAdd('consola', 'velperfil', FREE, vals0); });
		}
		else {
			var id = p.id;
			if (f.isNew) {
				id = 2;
				d.profiles.forEach(function(o) { if (o.id >= id) id = o.id + 1; });
				sid = 'vp_' + id;
			}
			var vals = { id: String(id), nombre: v.nombre };
			var dels = [];
			if (v.bajada) vals.bajada = String(v.bajada); else dels.push('bajada');
			if (v.subida) vals.subida = String(v.subida); else dels.push('subida');
			if (f.isNew) ops.push(function() { return callUciAdd('consola', 'velperfil', sid, vals); });
			else {
				ops.push(function() { return callUciSet('consola', sid, vals); });
				if (dels.length) ops.push(function() { return callUciDel('consola', sid, dels); });
			}
		}

		/* listas de este perfil */
		[ 'red', 'mac' ].forEach(function(k) {
			if (v[k].length) ops.push(function() { var o = {}; o[k] = v[k]; return callUciSet('consola', sid, o); });
			else if (!f.isNew && !p.virtual) ops.push(function() { return callUciDel('consola', sid, [ k ]); });
		});

		/* lo elegido sale de cualquier otro perfil */
		d.profiles.forEach(function(o) {
			if (o.sid === sid || o.virtual) return;
			[ 'red', 'mac' ].forEach(function(k) {
				var keep = o[k].filter(function(x) { return v[k].indexOf(x) < 0; });
				if (keep.length === o[k].length) return;
				if (keep.length) ops.push(function() { var x = {}; x[k] = keep; return callUciSet('consola', o.sid, x); });
				else ops.push(function() { return callUciDel('consola', o.sid, [ k ]); });
			});
		});

		this.commit(ops, btn, f.isNew ? _('Perfil creado.') : _('Cambios aplicados.')).then(function(ok) {
			if (ok) self.showList();
		});
	},

	removeSelected: function() {
		var self = this, sids = Object.keys(this.sel).filter(function(s) { return s !== FREE; });
		if (!sids.length) return;
		var names = this.d.profiles.filter(function(p) { return sids.indexOf(p.sid) >= 0; }).map(function(p) { return _('«%s»').format(p.nombre); });
		ui.showModal(_('Eliminar perfiles'), [
			E('p', {}, [ _('%s. Sus redes y equipos quedarán sin límite (o con el perfil de su red).').format((sids.length === 1 ? (_('Se eliminará el perfil') + ' ') : (_('Se eliminarán los perfiles') + ' ')) + names.join(', ')) ]),
			E('div', { 'class': 'right' }, [
				E('button', { 'class': 'btn', 'click': ui.hideModal }, [ _('Cancelar') ]), ' ',
				E('button', { 'class': 'btn cbi-button-negative', 'click': function() {
					ui.hideModal();
					var ops = sids.map(function(s) { return function() { return callUciDelS('consola', s); }; });
					self.commit(ops, null, sids.length === 1 ? _('Perfil eliminado.') : _('Perfiles eliminados.')).then(function(ok) {
						if (ok) { self.manage = false; self.sel = {}; self.showList(); }
					});
				} }, [ _('Eliminar') ])
			])
		]);
	},

	setActive: function(on, sw) {
		var self = this, d = this.d;
		var ops = [ d.hasGlobal
			? function() { return callUciSet('consola', 'velocidad', { activo: on ? '1' : '0' }); }
			: function() { return callUciAdd('consola', 'velocidad', 'velocidad', { activo: on ? '1' : '0' }); } ];
		sw.disabled = true;
		this.commit(ops, null, on ? _('Límites de velocidad activados.') : _('Límites de velocidad desactivados: nadie queda limitado.')).then(function(ok) {
			sw.disabled = false;
			if (!ok) sw.checked = !on;
			self.showList();
		});
	},

	/* ejecuta las operaciones en orden, guarda y aplica; devuelve true si todo fue bien */
	commit: function(ops, btn, okMsg) {
		var self = this, label = btn && btn.textContent;
		if (btn) { btn.disabled = true; btn.textContent = _('Aplicando…'); }
		var seq = ops.reduce(function(acc, fn) { return acc.then(fn); }, Promise.resolve());
		return seq.then(function() { return callCommit('consola'); })
			.then(function() { return callAplicar(); })
			.then(function(res) {
				if (!res || res.ok === false) throw new Error(res && res.error ? _(res.error) : _('El router no pudo aplicar los límites.'));
				return self.reload().then(function() { self.toast(okMsg, 'ok'); return true; });
			})
			.catch(function(e) {
				self.toast(_('No se pudo guardar: %s').format(e && e.message || e), 'err');
				return self.reload().then(function() { return false; }, function() { return false; });
			})
			.finally(function() { if (btn) { btn.disabled = false; btn.textContent = label; } });
	},

	toast: function(msg, kind) {
		if (ui.cToast) return ui.cToast(msg, kind);
		var t = E('div', { 'class': 'c-vel-toast ' + (kind || 'ok'), 'role': 'status' }, [ msg ]);
		document.body.appendChild(t);
		setTimeout(function() { t.classList.add('show'); }, 10);
		setTimeout(function() { t.classList.remove('show'); setTimeout(function() { t.remove(); }, 300); }, kind === 'err' ? 7000 : 3000);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});

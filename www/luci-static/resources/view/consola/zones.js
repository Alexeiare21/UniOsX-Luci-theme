'use strict';
'require view';
'require uci';
'require ui';
'require consola.ui as cui';
'require consola.help as H';

/*
 * luci-theme-consola — Ajustes → Seguridad → Zonas
 *
 * Vista de zonas al estilo de las consolas de red modernas:
 *   - mapa: Internet → este router → cada zona con sus redes;
 *   - matriz origen × destino (más «Este router») con casillas de color;
 *   - al pulsar una casilla, panel lateral que explica el cruce, permite permitir/bloquear
 *     y lista las reglas de ese par (con «Crear regla para este par»).
 *
 * Traducción a fw4 (OpenWrt):
 *   A → B (zonas distintas)  = existe «config forwarding» A→B (si no, manda defaults.forward)
 *   A → A                     = opción forward de la zona (reenvío dentro de la zona)
 *   A → Este router           = opción input de la zona
 *   Este router → A           = opción output de la zona
 *   Reglas (n)                = config rule / config redirect con ese origen y destino
 * Las respuestas (established/related) siempre se aceptan en fw4: por eso «Solo respuestas»
 * aparece cuando solo existe el sentido contrario.
 * Los cambios quedan como cambios sin aplicar; se aplican con «Guardar y aplicar» de LuCI,
 * que revierte solo si se pierde el acceso.
 */

var ROUTER = '@router';

var STATE = {
	ok: 'Permitir todo',
	no: 'Bloqueado',
	re: 'Solo respuestas',
	na: '—'
};

function arr(v) { return v == null ? [] : Array.isArray(v) ? v : String(v).split(/\s+/).filter(Boolean); }
function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
var ACRO = { lan: 'LAN', iot: 'IoT', vpn: 'VPN', dmz: 'DMZ', wg: 'WireGuard' };
function nice(n) { return String(n || '').split('_').map(function(p, i) { return ACRO[p] || (i ? p : cap(p)); }).join(' '); }
function allowed(p) { return String(p || '').toUpperCase() === 'ACCEPT'; }

var IC = {
	globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/></svg>',
	home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/></svg>',
	relay: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
	shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/></svg>',
	router: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="13" width="19" height="7" rx="2"/><path d="M6.5 16.5h.01M10 16.5h.01"/><path d="M8 9.5a5.5 5.5 0 018 0M5.5 7a9 9 0 0113 0"/></svg>',
	arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'
};

return view.extend({
	load: function() {
		return Promise.all([ uci.load('firewall'), uci.load('network') ]);
	},

	/* --- modelo -------------------------------------------------------------------------- */
	model: function() {
		var relayNets = {}, ifaces = {}, host = location.hostname;
		uci.sections('network', 'interface').forEach(function(s) {
			ifaces[s['.name']] = s;
			if (s.proto === 'relay') arr(s.network).forEach(function(n) { relayNets[n] = s['.name']; });
		});
		var meNet = null;
		Object.keys(ifaces).forEach(function(n) {
			arr(ifaces[n].ipaddr).forEach(function(ip) { if (ip.split('/')[0] === host) meNet = n; });
		});

		var zones = uci.sections('firewall', 'zone').map(function(z) {
			var nets = arr(z.network), name = z.name || z['.name'];
			var kind = (z.masq === '1' || name === 'wan') ? 'ext'
				: (nets.length && nets.every(function(n) { return relayNets[n] || ifaces[n] && ifaces[n].proto === 'relay'; })) ? 'relay' : 'int';
			var main = nets.filter(function(n) { return !/^wwan/.test(n); })[0] || nets[0] || name;
			return {
				sid: z['.name'], name: name, nets: nets, kind: kind,
				label: kind === 'ext' ? 'Internet' : nice(main),
				input: (z.input || 'ACCEPT').toUpperCase(), output: (z.output || 'ACCEPT').toUpperCase(), forward: (z.forward || 'ACCEPT').toUpperCase(),
				me: meNet != null && nets.indexOf(meNet) >= 0
			};
		});
		var byName = {};
		zones.forEach(function(z) { byName[z.name] = z; });

		this.m = {
			zones: zones, byName: byName, relayNets: relayNets, ifaces: ifaces, meNet: meNet,
			defFwd: ((uci.sections('firewall', 'defaults')[0] || {}).forward || 'REJECT').toUpperCase(),
			fwds: uci.sections('firewall', 'forwarding').filter(function(f) { return f.enabled !== '0'; }),
			rules: uci.sections('firewall', 'rule').filter(function(r) { return r.enabled !== '0'; }),
			redirects: uci.sections('firewall', 'redirect').filter(function(r) { return r.enabled !== '0'; })
		};
		return this.m;
	},

	label: function(n) { return n === ROUTER ? 'Este router' : (this.m.byName[n] || {}).label || n; },

	hasFwd: function(s, d) { return this.m.fwds.some(function(f) { return f.src === s && f.dest === d; }); },

	/* reglas y reenvíos de puertos que afectan al par s → d */
	rulesFor: function(s, d) {
		var out = [];
		this.m.rules.forEach(function(r) {
			var src = r.src || '', dst = r.dest || '';
			var ok = s === ROUTER ? (src === '' && dst !== '' && (dst === d || dst === '*'))
				: d === ROUTER ? ((src === s || src === '*') && dst === '')
				: ((src === s || src === '*') && (dst === d || dst === '*'));
			if (ok) out.push({ sid: r['.name'], name: r.name || 'Regla sin nombre', target: (r.target || 'ACCEPT').toUpperCase(), proto: arr(r.proto).join('/'), port: r.dest_port || '', type: 'rule' });
		});
		this.m.redirects.forEach(function(r) {
			var src = r.src || 'wan', dst = r.dest || 'lan';
			if ((r.target || 'DNAT').toUpperCase() === 'DNAT' && src === s && dst === d)
				out.push({ sid: r['.name'], name: r.name || 'Reenvío de puerto', target: 'DNAT', proto: arr(r.proto).join('/'), port: r.src_dport || '', type: 'redirect' });
		});
		return out;
	},

	cell: function(s, d) {
		var m = this.m, zs = m.byName[s], zd = m.byName[d], c = { s: s, d: d };
		if (s === ROUTER && d === ROUTER) return { s: s, d: d, kind: 'none', state: 'na', rules: [] };
		if (s === ROUTER) { c.kind = 'output'; c.state = allowed(zd.output) ? 'ok' : 'no'; }
		else if (d === ROUTER) { c.kind = 'input'; c.state = allowed(zs.input) ? 'ok' : 'no'; }
		else if (s === d) { c.kind = 'intra'; c.state = allowed(zs.forward) ? 'ok' : 'no'; }
		else {
			c.kind = 'fwd';
			c.state = (this.hasFwd(s, d) || allowed(m.defFwd)) ? 'ok' : this.hasFwd(d, s) ? 're' : 'no';
		}
		c.rules = this.rulesFor(s, d);
		c.relay = c.kind === 'intra' && zs.kind === 'relay';
		return c;
	},

	/* explicación en lenguaje claro de una casilla */
	explain: function(c) {
		var A = '«' + this.label(c.s) + '»', B = '«' + this.label(c.d) + '»', zs = this.m.byName[c.s];
		switch (c.kind) {
		case 'fwd':
			if (c.state === 'ok') return 'Los equipos de ' + A + ' pueden abrir conexiones hacia ' + B + (this.hasFwd(c.s, c.d) ? '.' : ' (el cortafuegos acepta por defecto lo que pasa entre zonas).');
			if (c.state === 're') return A + ' no puede abrir conexiones hacia ' + B + ', pero sí responder a las que ' + B + ' abre hacia ' + A + '.';
			return A + ' no puede abrir conexiones hacia ' + B + '. Lo que no está permitido entre zonas se rechaza.';
		case 'intra':
			if (c.relay) return 'Imprescindible para el relé: ' + this.m.byName[c.s].nets.join(' ↔ ') + ' van en esta zona para que sus equipos lleguen al router principal. ' + (c.state === 'ok' ? 'Está permitido, como debe.' : 'Está bloqueado: los equipos de esta zona se quedarían sin Internet.');
			if (zs.nets.length < 2) return 'Tráfico que entra y sale por la misma zona (' + A + '). Con una sola red apenas se usa.';
			return c.state === 'ok' ? 'Las redes de ' + A + ' (' + zs.nets.join(', ') + ') pueden hablar entre sí a través del router.' : 'Las redes de ' + A + ' (' + zs.nets.join(', ') + ') no pueden hablar entre sí a través del router.';
		case 'input':
			if (zs.kind === 'ext') return c.state === 'ok' ? 'Cualquiera en Internet puede conectarse al router (panel, SSH…). Es peligroso.' : 'Desde Internet el router no acepta conexiones' + (c.rules.length ? ', salvo las de las reglas de abajo.' : '.');
			return c.state === 'ok' ? 'Los equipos de ' + A + ' pueden usar el router: panel de control, DHCP y DNS.' : 'Los equipos de ' + A + ' no pueden usar el router' + (c.rules.length ? ', salvo lo que permiten las reglas de abajo (por ejemplo DHCP o DNS).' : '. Si el router les da DHCP o DNS, no les funcionarán.');
		case 'output':
			return c.state === 'ok' ? 'El router puede abrir conexiones hacia ' + B + ' (actualizaciones, hora, DNS…).' : 'El router no puede abrir conexiones hacia ' + B + '.';
		}
		return '';
	},

	/* --- pintado ------------------------------------------------------------------------- */
	render: function() {
		this.model();
		this.panelEl = E('aside', { 'class': 'c-panel' });
		this.mapEl = E('div', { 'class': 'c-zmap' });
		this.mxEl = E('div', { 'class': 'c-zmx-wrap' });
		var self = this;

		var root = E('div', { 'class': 'c-zones' }, [
			E('h2', { 'name': 'content' }, [ 'Zonas' ]),
			E('p', { 'class': 'cbi-map-descr' }, [ 'Una zona agrupa redes que se tratan igual. En lugar de una regla por red, decides qué puede hacer cada zona con las demás: salir a Internet, ver otras redes o usar el router.' ]),
			H.intro('c-z-intro', 'Cómo leer esta página', [
				{ cols: [
					[ 'Mapa', [ 'Cada tarjeta es una zona con sus redes.', 'Las redes en relé se extienden desde un router principal.' ] ],
					[ 'Matriz', [ 'Filas: desde dónde sale el tráfico. Columnas: hacia dónde va.', 'Pulsa una casilla para ver qué significa y cambiarla.' ] ]
				] },
				{ note: 'Las respuestas siempre vuelven: si una zona puede abrir conexiones hacia otra, la otra puede contestar aunque no pueda iniciar nada. Los cambios quedan sin aplicar hasta que pulses «Guardar y aplicar».' }
			]),
			E('section', { 'class': 'c-vpn-sec' }, [
				E('div', { 'class': 'c-zsec-head' }, [
					E('h3', {}, [ 'Mapa de zonas' ]),
					(function() {
						var b = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button' }, [ 'Crear zona' ]);
						b.addEventListener('click', function() { self.wizard(); });
						return b;
					})()
				]),
				this.mapEl
			]),
			E('section', { 'class': 'c-vpn-sec' }, [
				E('h3', {}, [ 'Matriz de zonas' ]),
				E('p', { 'class': 'c-vpn-descr' }, [ 'Origen (filas) → destino (columnas). Pulsa una casilla para ver o cambiar ese cruce.' ]),
				this.mxEl,
				E('div', { 'class': 'c-zleg' }, [
					E('span', { 'class': 'c-zcell ok' }, [ STATE.ok ]), E('span', {}, [ 'pueden abrir conexiones' ]),
					E('span', { 'class': 'c-zcell no' }, [ STATE.no ]), E('span', {}, [ 'no pueden' ]),
					E('span', { 'class': 'c-zcell re' }, [ STATE.re ]), E('span', {}, [ 'solo contestan' ]),
					E('span', { 'class': 'c-zcell ru' }, [ 'Reglas (n)' ]), E('span', {}, [ 'hay excepciones' ])
				])
			]),
			E('p', { 'class': 'c-vpn-muted c-zadv' }, [
				'¿Necesitas enmascaramiento, MSS o la protección contra inundaciones SYN? ',
				E('a', { 'href': L.url('admin/network/firewall/zones') }, [ 'Zonas (avanzado)' ]),
				' · ',
				E('a', { 'href': L.url('admin/network/firewall/rules') }, [ 'Reglas de tráfico' ])
			]),
			this.panelEl
		]);

		this.paint();
		document.addEventListener('keydown', function(ev) {
			if (ev.key === 'Escape' && self.sel && !document.body.classList.contains('modal-overlay-active')) self.select(null);
		});
		return root;
	},

	paint: function() {
		this.paintMap();
		this.paintMatrix();
		if (this.sel) this.select(this.sel.s, this.sel.d);
	},

	zoneCard: function(z) {
		var self = this, icon = z.kind === 'ext' ? IC.globe : z.kind === 'relay' ? IC.relay : z.me ? IC.shield : IC.home;
		var tag = z.kind === 'ext' ? 'Externa' : z.kind === 'relay' ? 'Relé' : 'Interna';
		var line = [];
		if (z.kind !== 'ext') {
			line.push(allowed(z.input) ? 'Usa el router' : 'No usa el router');
			var ext = this.m.zones.filter(function(o) { return o.kind === 'ext'; })[0];
			if (ext && z.kind !== 'relay') line.push(this.cell(z.name, ext.name).state === 'ok' ? 'sale a Internet' : 'sin Internet por aquí');
			if (z.kind === 'relay') line.push('sale por su router principal');
		}
		else line.push(allowed(z.input) ? 'acepta conexiones al router' : 'rechaza conexiones nuevas');
		var edit = E('button', { 'class': 'c-zedit', 'type': 'button' }, [ 'Redes' ]);
		edit.addEventListener('click', function() { self.editNets(z); });
		return E('div', { 'class': 'c-zcard ' + z.kind + (z.me ? ' me' : '') }, [
			E('div', { 'class': 'c-zcard-head' }, [
				E('span', { 'class': 'c-zcard-ico' }, [ cui.svg(icon) ]),
				E('div', { 'class': 'c-zcard-title' }, [ E('strong', {}, [ z.label ]), E('span', {}, [ 'zona ' + z.name ]) ]),
				E('span', { 'class': 'c-ifh-tag' }, [ tag ])
			]),
			E('div', { 'class': 'c-zchips' }, z.nets.length ? z.nets.map(function(n) {
				return E('span', { 'class': 'c-zchip' + (n === self.m.meNet ? ' me' : ''), 'title': n === self.m.meNet ? 'Estás conectado por esta red' : '' }, [ n ]);
			}) : [ E('span', { 'class': 'c-vpn-muted' }, [ 'Sin redes' ]) ]),
			E('div', { 'class': 'c-zcard-foot' }, [ E('span', {}, [ cap(line.join(' · ')) ]), edit ])
		]);
	},

	paintMap: function() {
		var self = this, m = this.m;
		var ext = m.zones.filter(function(z) { return z.kind === 'ext'; });
		var inner = m.zones.filter(function(z) { return z.kind !== 'ext'; });
		this.mapEl.innerHTML = '';
		this.mapEl.appendChild(E('div', { 'class': 'c-zcol c-zcol-ext' }, ext.map(function(z) { return self.zoneCard(z); })));
		this.mapEl.appendChild(E('div', { 'class': 'c-zhub' }, [
			E('span', { 'class': 'c-zhub-line' }),
			E('div', { 'class': 'c-zhub-node' }, [ cui.svg(IC.router), E('strong', {}, [ 'Este router' ]), E('span', {}, [ location.hostname ]) ]),
			E('span', { 'class': 'c-zhub-line' })
		]));
		this.mapEl.appendChild(E('div', { 'class': 'c-zcol c-zcol-int' }, inner.map(function(z) { return self.zoneCard(z); })));
	},

	paintMatrix: function() {
		var self = this, names = this.m.zones.map(function(z) { return z.name; }).concat([ ROUTER ]);
		var head = E('tr', {}, [ E('th', { 'class': 'c-zmx-corner' }, [ E('span', {}, [ 'Origen ↓ · Destino →' ]) ]) ].concat(names.map(function(n) {
			return E('th', {}, [ self.label(n) ]);
		})));
		var body = E('tbody');
		names.forEach(function(s) {
			var tr = E('tr', {}, [ E('th', { 'scope': 'row' }, [ self.label(s) ]) ]);
			names.forEach(function(d) {
				var c = self.cell(s, d), cls = c.state, main = STATE[c.state], sub = '';
				if (c.relay && c.state === 'ok') sub = 'relé';
				if (c.rules.length && c.state !== 'na') { sub = STATE[c.state].toLowerCase(); cls = 'ru'; main = 'Reglas (' + c.rules.length + ')'; }
				var btn = E(c.state === 'na' ? 'span' : 'button', {
					'class': 'c-zcell ' + cls + (self.sel && self.sel.s === s && self.sel.d === d ? ' sel' : ''),
					'type': c.state === 'na' ? null : 'button',
					'data-s': s, 'data-d': d,
					'title': c.state === 'na' ? '' : self.label(s) + ' → ' + self.label(d)
				}, [ E('strong', {}, [ main ]), sub ? E('small', {}, [ sub ]) : '' ]);
				if (c.state !== 'na') btn.addEventListener('click', function() { self.select(s, d); });
				tr.appendChild(E('td', {}, [ btn ]));
			});
			body.appendChild(tr);
		});
		this.mxEl.innerHTML = '';
		this.mxEl.appendChild(E('table', { 'class': 'c-zmx' }, [ E('thead', {}, [ head ]), body ]));
	},

	/* --- panel de una casilla ------------------------------------------------------------ */
	select: function(s, d) {
		var self = this;
		this.mxEl.querySelectorAll('.c-zcell.sel').forEach(function(b) { b.classList.remove('sel'); });
		if (s == null) { this.sel = null; return cui.fillPanel(this.panelEl, null); }
		this.sel = { s: s, d: d };
		var b = this.mxEl.querySelector('.c-zcell[data-s="' + s + '"][data-d="' + d + '"]');
		if (b) b.classList.add('sel');

		var c = this.cell(s, d);
		var kindTxt = { fwd: 'Entre zonas', intra: 'Dentro de la zona', input: 'Hacia el router', output: 'Desde el router' }[c.kind];
		var head = cui.panelHead('gw', this.label(s) + ' → ' + this.label(d), kindTxt, function() { self.select(null); });

		var pill = E('span', { 'class': 'c-zcell ' + c.state + ' c-zcell-inline' }, [ E('strong', {}, [ STATE[c.state] ]) ]);
		var what = E('div', { 'class': 'c-panel-sect' }, [
			E('h4', {}, [ 'Qué significa' ]),
			E('p', { 'class': 'c-zp-state' }, [ pill, c.rules.length ? E('span', { 'class': 'c-vpn-muted' }, [ ' + ' + c.rules.length + (c.rules.length === 1 ? ' excepción' : ' excepciones') ]) : '' ]),
			E('p', { 'class': 'c-zp-text' }, [ this.explain(c) ])
		]);

		var act = this.actions(c);
		var rules = E('div', { 'class': 'c-panel-sect' }, [
			E('h4', {}, [ c.rules.length ? 'Reglas de este cruce' : 'Excepciones' ]),
			c.rules.length ? E('ul', { 'class': 'c-zrules' }, c.rules.map(function(r) {
				var t = r.target === 'ACCEPT' ? [ 'ok', 'Permite' ] : r.target === 'DNAT' ? [ 'ru', 'Reenvía' ] : [ 'no', r.target === 'DROP' ? 'Descarta' : 'Rechaza' ];
				return E('li', {}, [
					E('span', { 'class': 'c-zcell c-zcell-inline ' + t[0] }, [ E('strong', {}, [ t[1] ]) ]),
					E('span', { 'class': 'c-zrule-name' }, [ r.name ]),
					E('span', { 'class': 'c-zrule-meta' }, [ [ r.proto, r.port ? 'puerto ' + r.port : '' ].filter(Boolean).join(' · ') ])
				]);
			})) : E('p', { 'class': 'c-zp-text' }, [ 'No hay reglas para este cruce. Una regla permite o bloquea algo concreto (un equipo, un puerto…) sin cambiar el resto.' ]),
			E('div', { 'class': 'c-zp-links' }, [
				E('a', { 'class': 'btn cbi-button cbi-button-neutral', 'href': L.url('admin/network/firewall/rules') + '#c-add=' + (s === ROUTER ? '' : s) + ':' + (d === ROUTER ? '' : d) }, [ 'Crear regla para este cruce' ]),
				c.rules.some(function(r) { return r.type === 'rule'; }) ? E('a', { 'class': 'c-link', 'href': L.url('admin/network/firewall/rules') }, [ 'Ver en Reglas de tráfico' ]) : '',
				c.rules.some(function(r) { return r.type === 'redirect'; }) ? E('a', { 'class': 'c-link', 'href': L.url('admin/network/firewall/forwards') }, [ 'Ver en Reenvío de puertos' ]) : ''
			])
		]);

		cui.fillPanel(this.panelEl, [ head, what, act, rules ]);
	},

	actions: function(c) {
		var self = this, zs = this.m.byName[c.s], zd = this.m.byName[c.d];
		var note = E('div', { 'class': 'c-zp-note' });
		var mk = function(label, to) {
			var cur = (to === 'allow') === (c.state === 'ok');
			var b = E('button', { 'class': 'btn cbi-button ' + (cur ? 'cbi-button-action c-zbtn-cur' : 'cbi-button-neutral'), 'type': 'button', 'aria-pressed': cur ? 'true' : 'false' }, [ label ]);
			b.addEventListener('click', function() { if (!cur) self.change(c, to, note); });
			return b;
		};
		var hint = c.state === 're' ? 'Ahora solo contesta. «Permitir todo» deja que también abra conexiones.' : '';
		return E('div', { 'class': 'c-panel-sect' }, [
			E('h4', {}, [ 'Cambiar' ]),
			E('div', { 'class': 'c-zp-btns' }, [ mk('Permitir todo', 'allow'), mk('Bloquear', 'block') ]),
			hint ? E('p', { 'class': 'c-zp-text' }, [ hint ]) : '',
			note
		]);
	},

	/* comprueba avisos y protecciones; pide confirmación si hace falta */
	change: function(c, to, note) {
		var self = this, zs = this.m.byName[c.s], zd = this.m.byName[c.d], warn = null, extra = null;
		var src = c.s === ROUTER ? null : zs;
		note.innerHTML = '';

		if (to === 'block') {
			if (c.kind === 'input' && zs.me)
				return note.appendChild(E('p', { 'class': 'c-ifh-box c-ifh-warn' }, [ 'No se puede: estás conectado al router desde «' + zs.label + '». Bloquearlo te dejaría fuera del panel.' ]));
			if (c.relay)
				warn = 'Esto rompe el relé: los equipos de «' + zs.label + '» se quedarían sin Internet ni acceso al router principal.';
			else if (c.kind === 'input' && zs.kind !== 'ext') {
				extra = this.missingBasics(zs.name);
				warn = 'Los equipos de «' + zs.label + '» dejarán de poder abrir el panel del router.' + (extra.length ? ' Para que sigan obteniendo dirección IP y nombres, se crearán también las reglas: ' + extra.map(function(e) { return e.name; }).join(' y ') + '.' : '');
			}
			else if (c.kind === 'output')
				warn = 'El router no podrá abrir conexiones hacia «' + zd.label + '». Normalmente no hace falta bloquear esto.';
		}
		else {
			if (src && src.kind === 'ext' && c.kind !== 'output')
				warn = 'Esto abre ' + (c.kind === 'input' ? 'el router' : '«' + this.label(c.d) + '»') + ' a cualquiera en Internet. Si solo quieres publicar un servicio, usa un reenvío de puerto o una regla concreta.';
		}

		var go = function() { self.apply(c, to, extra).catch(function(e) { note.appendChild(E('p', { 'class': 'c-ifh-box c-ifh-warn' }, [ 'No se pudo guardar el cambio: ' + (e && e.message || e) ])); }); };
		if (!warn) return go();
		var yes = E('button', { 'class': 'btn cbi-button cbi-button-negative', 'type': 'button' }, [ to === 'block' ? 'Bloquear de todos modos' : 'Permitir de todos modos' ]);
		var no = E('button', { 'class': 'btn cbi-button cbi-button-neutral', 'type': 'button' }, [ 'Cancelar' ]);
		yes.addEventListener('click', go);
		no.addEventListener('click', function() { note.innerHTML = ''; });
		note.appendChild(E('div', { 'class': 'c-ifh-box c-ifh-warn' }, [ E('p', {}, [ warn ]), E('div', { 'class': 'c-zp-btns' }, [ yes, no ]) ]));
	},

	/* reglas DHCP/DNS que faltan para una zona que va a dejar de poder usar el router */
	missingBasics: function(zone) {
		var rules = this.m.rules, need = [
			{ name: 'Permitir DHCP (' + zone + ')', proto: 'udp', port: '67-68', test: /^(67|67-68|68)$/ },
			{ name: 'Permitir DNS (' + zone + ')', proto: 'tcp udp', port: '53', test: /^53$/ }
		];
		return need.filter(function(n) {
			return !rules.some(function(r) { return r.src === zone && !r.dest && (r.target || 'ACCEPT').toUpperCase() === 'ACCEPT' && n.test.test(String(r.dest_port || '')); });
		});
	},

	apply: function(c, to, extra) {
		var self = this, zs = this.m.byName[c.s], zd = this.m.byName[c.d];
		var pol = function(z) { return to === 'allow' ? 'ACCEPT' : z.kind === 'ext' ? 'DROP' : 'REJECT'; };
		if (c.kind === 'fwd') {
			if (to === 'allow' && !this.hasFwd(c.s, c.d)) {
				var sid = uci.add('firewall', 'forwarding');
				uci.set('firewall', sid, 'src', c.s);
				uci.set('firewall', sid, 'dest', c.d);
			}
			if (to === 'block') uci.sections('firewall', 'forwarding').forEach(function(f) {
				if (f.src === c.s && f.dest === c.d) uci.remove('firewall', f['.name']);
			});
		}
		else if (c.kind === 'intra') uci.set('firewall', zs.sid, 'forward', pol(zs));
		else if (c.kind === 'input') uci.set('firewall', zs.sid, 'input', pol(zs));
		else if (c.kind === 'output') uci.set('firewall', zd.sid, 'output', to === 'allow' ? 'ACCEPT' : 'REJECT');
		(extra || []).forEach(function(e) {
			var r = uci.add('firewall', 'rule');
			uci.set('firewall', r, 'name', e.name);
			uci.set('firewall', r, 'src', c.s);
			uci.set('firewall', r, 'proto', e.proto);
			uci.set('firewall', r, 'dest_port', e.port);
			uci.set('firewall', r, 'target', 'ACCEPT');
		});
		return uci.save().then(function() {
			return uci.load('firewall');
		}).then(function() {
			ui.changes.init();
			self.model();
			self.paint();
		});
	},

	/* --- redes de una zona --------------------------------------------------------------- */
	editNets: function(z) {
		var self = this, m = this.m, owner = {};
		m.zones.forEach(function(o) { o.nets.forEach(function(n) { owner[n] = o; }); });
		var nets = Object.keys(m.ifaces).filter(function(n) { return n !== 'loopback' && m.ifaces[n].proto !== 'relay'; });
		var boxes = nets.map(function(n) {
			var cb = E('input', { 'type': 'checkbox', 'value': n });
			cb.checked = z.nets.indexOf(n) >= 0;
			var lock = n === m.meNet;
			if (lock) cb.disabled = true;
			var o = owner[n], sub = lock ? 'Estás conectado por esta red: no se puede mover desde aquí.'
				: o && o !== z ? 'Ahora en «' + o.label + '»: al marcarla se mueve a esta zona.'
				: !o ? 'Sin zona: el cortafuegos la trata con la política por defecto.' : '';
			if (m.relayNets[n]) sub = (sub ? sub + ' ' : '') + 'Forma parte de un relé: debe ir en la misma zona que su pareja.';
			return E('label', { 'class': 'c-znet' }, [ cb, E('span', {}, [ E('strong', {}, [ n ]), sub ? E('small', {}, [ sub ]) : '' ]) ]);
		});
		var save = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button' }, [ 'Guardar' ]);
		var cancel = E('button', { 'class': 'btn cbi-button cbi-button-neutral', 'type': 'button' }, [ 'Cancelar' ]);
		cancel.addEventListener('click', ui.hideModal);
		save.addEventListener('click', function() {
			var picked = boxes.map(function(b) { return b.querySelector('input'); }).filter(function(cb) { return cb.checked; }).map(function(cb) { return cb.value; });
			m.zones.forEach(function(o) {
				if (o === z) return;
				var keep = o.nets.filter(function(n) { return picked.indexOf(n) < 0; });
				if (keep.length !== o.nets.length) uci.set('firewall', o.sid, 'network', keep.length ? keep : null);
			});
			uci.set('firewall', z.sid, 'network', picked.length ? picked : null);
			ui.hideModal();
			uci.save().then(function() { return uci.load('firewall'); }).then(function() { ui.changes.init(); self.model(); self.paint(); });
		});
		var del = '';
		if (z.kind === 'int' && !z.me) {
			del = E('button', { 'class': 'btn cbi-button cbi-button-negative c-zdel', 'type': 'button' }, [ 'Eliminar zona' ]);
			del.addEventListener('click', function() { self.deleteZone(z); });
		}
		ui.showModal('Redes de la zona «' + z.label + '»', [
			E('p', { 'class': 'c-ifh-when' }, [ 'Cada red pertenece a una sola zona y sigue sus permisos. Marca las redes que deben estar en esta zona.' ]),
			E('div', { 'class': 'c-znets' }, boxes),
			E('div', { 'class': 'right c-zmodal-foot' }, [ del, cancel, ' ', save ])
		]);
	},

	/* --- asistente «Crear zona» ---------------------------------------------------------- */
	/* plantillas: qué puede hacer la zona nueva (se pueden retocar antes de crearla) */
	templates: function() {
		var me = this.m.zones.filter(function(z) { return z.me; }).map(function(z) { return z.name; });
		return [
			{ k: 'guest', name: 'Invitados', icon: IC.home, zone: 'invitados', inet: true, to: [], from: [], router: 'basic', intra: false,
				what: 'Solo Internet. No ve tus otras redes y del router solo usa lo imprescindible (dirección IP y nombres).',
				when: 'Para el WiFi de visitas o equipos en los que no confías.' },
			{ k: 'iot', name: 'IoT y domótica', icon: IC.relay, zone: 'iot', inet: true, to: [], from: me, router: 'basic', intra: false,
				what: 'Salen a Internet. Tu red principal puede entrar para controlarlos, pero ellos no pueden abrir conexiones hacia tu red.',
				when: 'Enchufes, cámaras, bombillas, altavoces, televisores.' },
			{ k: 'dmz', name: 'Servidores (DMZ)', icon: IC.globe, zone: 'servidores', inet: true, to: [], from: me, router: 'basic', intra: false,
				what: 'Equipos que publican algo en Internet. Desde fuera solo se llega a los puertos que reenvíes; si uno cae, no alcanza tu red.',
				when: 'Un servidor web, de juegos o de archivos accesible desde fuera.' },
			{ k: 'vpn', name: 'Acceso remoto (VPN)', icon: IC.shield, zone: 'vpn', inet: true, to: me, from: [], router: 'all', intra: false,
				what: 'Quien entra por la VPN usa tu red principal y el router como si estuviera en casa.',
				when: 'Para la interfaz de un servidor WireGuard u OpenVPN.' },
			{ k: 'custom', name: 'Personalizada', icon: IC.router, zone: 'zona', inet: false, to: [], from: [], router: 'basic', intra: false,
				what: 'Empieza bloqueada: tú decides qué abre.',
				when: 'Si ninguna plantilla encaja.' }
		];
	},

	/* redes que pueden ir en una zona nueva: no el bucle local, ni relés, ni Internet, ni la tuya */
	candidates: function() {
		var m = this.m, owner = {};
		m.zones.forEach(function(z) { z.nets.forEach(function(n) { owner[n] = z; }); });
		return Object.keys(m.ifaces).filter(function(n) {
			var i = m.ifaces[n];
			return n !== 'loopback' && i.proto !== 'relay' && !m.relayNets[n] && n !== m.meNet && !(owner[n] && owner[n].kind === 'ext') && !/^wan6?$/.test(n);
		}).map(function(n) { return { name: n, owner: owner[n], proto: m.ifaces[n].proto }; });
	},

	wizard: function() {
		var self = this, m = this.m, tpls = this.templates(), cands = this.candidates();
		var ext = m.zones.filter(function(z) { return z.kind === 'ext'; })[0];
		var ints = m.zones.filter(function(z) { return z.kind === 'int'; });
		var o = null, body = E('div', { 'class': 'c-zwiz' });

		var pick = function(t) {
			o = { tpl: t, name: t.zone, nets: [], inet: t.inet, to: t.to.slice(), from: t.from.slice(), router: t.router, intra: t.intra };
			var taken = m.zones.map(function(z) { return z.name; });
			for (var i = 2, n = o.name; taken.indexOf(n) >= 0; i++) n = (t.zone + i).slice(0, 11);
			o.name = taken.indexOf(o.name) >= 0 ? n : o.name;
			if (t.k === 'vpn') o.nets = cands.filter(function(c) { return /^(wireguard|openvpn)$/.test(c.proto) && !c.owner; }).map(function(c) { return c.name; });
			form();
		};

		/* paso 1: plantilla */
		var cards = E('div', { 'class': 'c-zwiz-tpls' }, tpls.map(function(t) {
			var c = E('button', { 'class': 'c-zwiz-tpl', 'type': 'button', 'data-k': t.k }, [
				E('span', { 'class': 'c-zcard-ico' }, [ cui.svg(t.icon) ]),
				E('strong', {}, [ t.name ]),
				E('span', {}, [ t.what ]),
				E('small', {}, [ t.when ])
			]);
			c.addEventListener('click', function() {
				cards.querySelectorAll('.c-zwiz-tpl').forEach(function(x) { x.classList.toggle('sel', x === c); });
				pick(t);
			});
			return c;
		}));

		var cb = function(checked, label, sub, onchange, disabled) {
			var i = E('input', { 'type': 'checkbox' });
			i.checked = !!checked;
			if (disabled) i.disabled = true;
			i.addEventListener('change', function() { onchange(i.checked); summary(); });
			return E('label', { 'class': 'c-znet' }, [ i, E('span', {}, [ E('strong', { 'class': 'c-znet-plain' }, [ label ]), sub ? E('small', {}, [ sub ]) : '' ]) ]);
		};
		var toggleIn = function(list, v, on) { var i = list.indexOf(v); if (on && i < 0) list.push(v); if (!on && i >= 0) list.splice(i, 1); };
		var sumEl = E('ul', { 'class': 'c-zwiz-sum' }), errEl = E('p', { 'class': 'c-zwiz-err' });

		/* paso 2: nombre, redes y permisos */
		var form = function() {
			var nameIn = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'value': o.name, 'maxlength': 11, 'spellcheck': 'false' });
			nameIn.addEventListener('input', function() { o.name = nameIn.value.trim(); summary(); });
			var netList = cands.length ? cands.map(function(c) {
				return cb(o.nets.indexOf(c.name) >= 0, c.name,
					c.owner ? 'Ahora en «' + c.owner.label + '»: se moverá a la zona nueva.' : 'Sin zona todavía.',
					function(on) { toggleIn(o.nets, c.name, on); });
			}) : [ E('p', { 'class': 'c-ifh-box c-ifh-warn' }, [ 'No hay ninguna red libre para esta zona. Las redes en relé dependen del router principal y la tuya no se puede mover. Crea antes una red con subred propia en Redes → Interfaces (por ejemplo una VLAN o un WiFi nuevo) y vuelve aquí. Puedes crear la zona igualmente y asignarle la red después con «Redes».' ]) ];
			var routerSel = E('select', { 'class': 'cbi-input-select' }, [
				E('option', { 'value': 'basic' }, [ 'Solo lo imprescindible: dirección IP (DHCP) y nombres (DNS)' ]),
				E('option', { 'value': 'all' }, [ 'Todo: también el panel de control y SSH' ]),
				E('option', { 'value': 'none' }, [ 'Nada (si sus equipos tienen IP fija y otro DNS)' ])
			]);
			routerSel.value = o.router;
			routerSel.addEventListener('change', function() { o.router = routerSel.value; summary(); });

			body.innerHTML = '';
			body.appendChild(E('div', { 'class': 'c-zwiz-step' }, [
				E('h5', {}, [ '2. Nombre' ]),
				E('div', { 'class': 'c-zwiz-row' }, [ nameIn, E('small', {}, [ 'Minúsculas, números y «_», hasta 11 caracteres. Es el nombre interno de la zona.' ]) ])
			]));
			body.appendChild(E('div', { 'class': 'c-zwiz-step' }, [ E('h5', {}, [ '3. Redes que van en ella' ]), E('div', { 'class': 'c-znets' }, netList) ]));
			body.appendChild(E('div', { 'class': 'c-zwiz-step' }, [
				E('h5', {}, [ '4. Qué puede hacer' ]),
				E('div', { 'class': 'c-znets' }, [
					ext ? cb(o.inet, 'Salir a Internet', 'Sus equipos navegan normalmente.', function(on) { o.inet = on; }) : '',
					E('div', { 'class': 'c-zwiz-sub' }, [ 'Usar el router' ]),
					routerSel,
					ints.length ? E('div', { 'class': 'c-zwiz-sub' }, [ 'Zonas que pueden entrar en ella (ella solo contesta)' ]) : '',
					E('div', { 'class': 'c-zwiz-inline' }, ints.map(function(z) {
						return cb(o.from.indexOf(z.name) >= 0, z.label, null, function(on) { toggleIn(o.from, z.name, on); });
					})),
					ints.length ? E('div', { 'class': 'c-zwiz-sub' }, [ 'Zonas en las que puede entrar ella' ]) : '',
					E('div', { 'class': 'c-zwiz-inline' }, ints.map(function(z) {
						return cb(o.to.indexOf(z.name) >= 0, z.label, null, function(on) { toggleIn(o.to, z.name, on); });
					})),
					cb(o.intra, 'Sus redes se ven entre sí', 'Solo importa si pones más de una red en la zona.', function(on) { o.intra = on; })
				])
			]));
			body.appendChild(E('div', { 'class': 'c-zwiz-step' }, [ E('h5', {}, [ 'Se creará' ]), sumEl ]));
			summary();
		};

		var valid = function() {
			if (!/^[a-z][a-z0-9_]{0,10}$/.test(o.name)) return 'El nombre debe empezar por una letra y usar solo minúsculas, números o «_» (hasta 11).';
			if (m.zones.some(function(z) { return z.name === o.name; })) return 'Ya hay una zona llamada «' + o.name + '».';
			return '';
		};

		var summary = function() {
			var L2 = function(n) { return self.label(n); }, items = [];
			items.push('Zona «' + o.name + '»' + (o.nets.length ? ' con ' + o.nets.join(', ') : ' sin redes (asígnale una después con «Redes»)') + '.');
			if (o.inet && ext) items.push('Puede salir a Internet.');
			else items.push('No sale a Internet.');
			items.push(o.router === 'all' ? 'Puede usar todo el router.' : o.router === 'basic' ? 'Del router solo usa DHCP y DNS (2 reglas).' : 'No puede usar el router.');
			if (o.from.length) items.push(o.from.map(L2).join(' y ') + ' puede' + (o.from.length > 1 ? 'n' : '') + ' entrar en ella; ella solo contesta.');
			if (o.to.length) items.push('Puede entrar en ' + o.to.map(L2).join(' y ') + '.');
			items.push(o.intra ? 'Sus redes se ven entre sí.' : 'Todo lo demás queda bloqueado.');
			sumEl.innerHTML = '';
			items.forEach(function(t) { sumEl.appendChild(E('li', {}, [ t ])); });
			errEl.textContent = valid();
		};

		var create = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button' }, [ 'Crear zona' ]);
		var cancel = E('button', { 'class': 'btn cbi-button cbi-button-neutral', 'type': 'button' }, [ 'Cancelar' ]);
		cancel.addEventListener('click', ui.hideModal);
		create.addEventListener('click', function() {
			if (!o) { errEl.textContent = 'Elige primero un tipo de zona.'; return; }
			var e = valid();
			if (e) { errEl.textContent = e; return; }
			ui.hideModal();
			self.createZone(o, ext);
		});

		ui.showModal('Crear zona', [
			E('p', { 'class': 'c-ifh-when' }, [ 'Una zona nueva empieza aislada: elige una plantilla y ajusta lo que necesites. No se aplica nada hasta que pulses «Guardar y aplicar».' ]),
			E('div', { 'class': 'c-zwiz-step' }, [ E('h5', {}, [ '1. Tipo de zona' ]), cards ]),
			body,
			errEl,
			E('div', { 'class': 'right' }, [ cancel, ' ', create ])
		], 'c-zwiz-modal');
	},

	createZone: function(o, ext) {
		var self = this, m = this.m;
		/* las redes elegidas salen de su zona anterior */
		m.zones.forEach(function(z) {
			var keep = z.nets.filter(function(n) { return o.nets.indexOf(n) < 0; });
			if (keep.length !== z.nets.length) uci.set('firewall', z.sid, 'network', keep.length ? keep : null);
		});
		var sid = uci.add('firewall', 'zone');
		uci.set('firewall', sid, 'name', o.name);
		if (o.nets.length) uci.set('firewall', sid, 'network', o.nets);
		uci.set('firewall', sid, 'input', o.router === 'all' ? 'ACCEPT' : 'REJECT');
		uci.set('firewall', sid, 'output', 'ACCEPT');
		uci.set('firewall', sid, 'forward', o.intra ? 'ACCEPT' : 'REJECT');
		var fwd = function(s, d) { var f = uci.add('firewall', 'forwarding'); uci.set('firewall', f, 'src', s); uci.set('firewall', f, 'dest', d); };
		if (o.inet && ext) fwd(o.name, ext.name);
		o.from.forEach(function(z) { fwd(z, o.name); });
		o.to.forEach(function(z) { fwd(o.name, z); });
		if (o.router === 'basic') [
			{ name: 'Permitir DHCP (' + o.name + ')', proto: 'udp', port: '67-68' },
			{ name: 'Permitir DNS (' + o.name + ')', proto: 'tcp udp', port: '53' }
		].forEach(function(e) {
			var r = uci.add('firewall', 'rule');
			uci.set('firewall', r, 'name', e.name);
			uci.set('firewall', r, 'src', o.name);
			uci.set('firewall', r, 'proto', e.proto);
			uci.set('firewall', r, 'dest_port', e.port);
			uci.set('firewall', r, 'target', 'ACCEPT');
		});
		return this.commit();
	},

	commit: function() {
		var self = this;
		return uci.save().then(function() { return uci.load('firewall'); }).then(function() {
			ui.changes.init();
			self.model();
			self.paint();
		});
	},

	/* lo que se borra con una zona: reenvíos, reglas y reenvíos de puertos que la nombran */
	zoneRefs: function(name) {
		var refs = [];
		uci.sections('firewall', 'forwarding').forEach(function(f) { if (f.src === name || f.dest === name) refs.push({ sid: f['.name'], what: 'Permiso ' + f.src + ' → ' + f.dest }); });
		uci.sections('firewall', 'rule').forEach(function(r) { if (r.src === name || r.dest === name) refs.push({ sid: r['.name'], what: 'Regla «' + (r.name || 'sin nombre') + '»' }); });
		uci.sections('firewall', 'redirect').forEach(function(r) { if (r.src === name || r.dest === name) refs.push({ sid: r['.name'], what: 'Reenvío de puerto «' + (r.name || 'sin nombre') + '»' }); });
		return refs;
	},

	deleteZone: function(z) {
		var self = this, refs = this.zoneRefs(z.name);
		var yes = E('button', { 'class': 'btn cbi-button cbi-button-negative', 'type': 'button' }, [ 'Eliminar zona' ]);
		var no = E('button', { 'class': 'btn cbi-button cbi-button-neutral', 'type': 'button' }, [ 'Cancelar' ]);
		no.addEventListener('click', ui.hideModal);
		yes.addEventListener('click', function() {
			refs.forEach(function(r) { uci.remove('firewall', r.sid); });
			uci.remove('firewall', z.sid);
			ui.hideModal();
			self.select(null);
			self.commit();
		});
		ui.showModal('Eliminar la zona «' + z.label + '»', [
			E('p', {}, [ z.nets.length ? 'Sus redes (' + z.nets.join(', ') + ') se quedarán sin zona: el cortafuegos les aplicará la política por defecto, que rechaza casi todo.' : 'La zona no tiene redes.' ]),
			refs.length ? E('div', {}, [ E('p', {}, [ 'También se eliminará:' ]), E('ul', { 'class': 'c-zwiz-sum' }, refs.map(function(r) { return E('li', {}, [ r.what ]); })) ]) : '',
			E('p', { 'class': 'c-ifh-when' }, [ 'Queda como cambio sin aplicar; puedes deshacerlo con «Revertir» antes de aplicar.' ]),
			E('div', { 'class': 'right' }, [ no, ' ', yes ])
		]);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});

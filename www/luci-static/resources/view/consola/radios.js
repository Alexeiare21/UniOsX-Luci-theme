'use strict';
'require view';
'require poll';
'require consola.ui as cui';
'require consola.aire as aire';

/*
 * luci-theme-consola — Radios
 *
 *   Rendimiento  ocupación del canal en las últimas 24 h y señal de cada equipo
 *   Radios       ajustes de cada radio
 *   Entorno      espectro: qué redes hay alrededor y qué canales ocupan
 *
 * La ocupación la anota el servicio consola-stats (/usr/share/consola/collect.uc). Las gráficas son
 * un único SVG por pantalla, animado solo con CSS y redibujado solo cuando cambian sus datos.
 */

var esc = aire.esc, ic = aire.ic, exp = aire.exp;
var COL = { m: 'var(--g-mio)', s: 'var(--g-sup)', v: 'var(--g-vecino)' };
var TABS = [ [ 'rend', _('Rendimiento') ], [ 'rad', 'Radios' ], [ 'ent', _('Entorno') ] ];
var CACHE = 'consola-entorno', CADUCA = 10 * 60e3;

function lienzo(W, H, c, t) { return '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + t + '">' + c + '</svg>'; }
function frec(b, ch) { return b === '2' ? (ch === 14 ? 2484 : 2407 + 5 * ch) : b === '6' ? 5950 + 5 * ch : 5000 + 5 * ch; }
/* canal central de una red de este router */
function centro(b, ch, w) {
	if (w <= 20) return ch;
	if (b === '2') return ch <= 6 ? ch + 2 : ch - 2;
	var n = w / 20, base = b === '6' ? 1 : ch >= 149 ? 149 : ch >= 100 ? 100 : 36, g = Math.floor((ch - base) / 4 / n);
	return base + g * 4 * n + (n - 1) * 2;
}
function hora(ms) { var h = new Date(ms); return h.getHours() + ':' + String(h.getMinutes()).padStart(2, '0'); }
function redondo(v) { return [ 25, 50, 75, 100, 150, 300, 450, 600, 900, 1200, 1800, 2400, 3000, 6000 ].filter(function(x) { return x >= v; })[0] || Math.ceil(v / 3000) * 3000; }
function ley(l, pie) { return '<div class="cw-lg cw-pie">' + l.map(function(x) { return '<span><i style="background:var(--g-' + x[0] + ')"></i>' + x[1] + '</span>'; }).join('') + '</div>'; }

return view.extend({
	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	M: null,
	S: { rt: 'rend', rb: null, sub: 'res', scan: null, t: 0, busy: false, oc: {}, fr: {} },

	load: function() { return aire.carga().then(function() { return aire.datos(); }); },

	refresh: function() { return aire.datos().then(L.bind(function(m) { this.M = m; this.rellena(false); }, this)); },

	R: function() { var id = this.S.rb, l = this.M.radios; return l.filter(function(r) { return r.id === id; })[0] || l[0]; },
	el: function(k) { return this.root.querySelector('[data-p=' + k + ']'); },

	/* ============================================================ armazón de cada pestaña */
	arma: function() {
		var S = this.S, R = this.R(), c = '';
		var tabs = function(id, l, v) { return '<div class="cw-tabs" data-tabs="' + id + '">' + l.map(function(x) { return '<button type="button" class="' + (x[0] === v ? 'cw-on' : '') + '" data-v="' + esc(x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>'; };
		var tres = [ [ 'mio', _('Envía') ], [ 'sup', _('Recibe') ], [ 'otro', _('Redes vecinas') ] ];
		if (!R) c = '<div class="cw-card cw-empty">' + _('<strong>Este router no tiene radios WiFi</strong>') + '</div>';
		else if (S.rt === 'rend')
			c = '<div class="cw-rcs" data-p="tarj"></div><div class="cw-card cw-tw"><div class="cw-pn-h">' + tabs('sub', [ [ 'res', _('Resumen') ], [ 'cli', _('Equipos') ] ], S.sub) + '</div>' +
				(S.sub === 'res' ? ('<div class="cw-ch-t">' + _('Ocupación del canal en %s').format(R.t) + '<small>' + _('Últimas 24 horas, en % del tiempo') + '</small></div><div class="cw-plot" data-p="g"></div>' + ley(tres))
					: ('<div class="cw-ch-t">' + _('Señal y velocidad de cada equipo en %s').format(R.t) + '<small>' + _('Más a la derecha y más arriba, mejor') + '</small></div><div class="cw-plot" data-p="g"></div><div data-p="lis"></div>')) + '</div>';
		else if (S.rt === 'rad') c = '<div class="cw-card cw-tw" data-p="lis"></div>';
		else
			c = '<div class="cw-card" data-p="entc"><div class="cw-pn-h">' + tabs('rb', this.M.radios.map(function(r) { return [ r.id, r.t ]; }), R.id) + '<span class="cw-sp"></span><span class="cw-mut" data-p="hace"></span><button type="button" class="cw-btn" data-a="escanear">' + _('%sEscanear').format(ic('search')) + '</button></div><div class="cw-ch-t">' + _('Redes WiFi alrededor en %s').format(R.t) + '<small>' + _('Altura: fuerza de la señal, en dBm') + '</small></div><div class="cw-plot" data-p="g"></div>' + ley([ [ 'mio', _('Este router') ], [ 'sup', _('La WiFi de entrada') ], [ 'vecino', _('Vecinas') ] ]) + '</div><div class="cw-card cw-chs" data-p="chs" hidden></div><div class="cw-card cw-tw cw-sep" data-p="lis"></div>';
		this.root.innerHTML = '<div class="cw-rp-h"><h2>Radios</h2><div class="cw-seg" data-tabs="rt">' + TABS.map(function(t) { return '<button type="button" class="' + (S.rt === t[0] ? 'cw-on' : '') + '" aria-pressed="' + (S.rt === t[0]) + '" data-v="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div></div>' + c;
		this.firma = null;
		this.rellena(true);
		if (R && S.rt === 'ent') this.entra();
	},

	rellena: function(anim) {
		var S = this.S, R = this.R(), self = this;
		if (!R || !this.root.isConnected && !anim) return;
		if (S.rt === 'rend') {
			aire.pon(this.el('tarj'), this.M.radios.map(function(r) { return aire.rcard(r, r === R, 'sel'); }).join(''));
			if (S.sub === 'cli') aire.pon(this.el('lis'), this.tablaEquipos(R));
		}
		if (S.rt === 'rad') aire.pon(this.el('lis'), this.tablaRadios());
		if (S.rt === 'ent') {
			this.el('entc').classList.toggle('cw-busy', S.busy);
			this.root.querySelector('[data-a=escanear]').disabled = S.busy || R.off;
			var min = Math.floor((Date.now() - S.t) / 60e3);
			this.el('hace').textContent = R.off ? _('La radio está apagada') : S.busy ? _('Escaneando…') : !S.t ? '' : min < 1 ? _('Ahora mismo') : min === 1 ? _('Hace 1 minuto') : _('Hace %s minutos').format(min);
			aire.pon(this.el('lis'), this.tablaRedes());
			var ch = this.canales();
			this.el('chs').hidden = !ch;
			aire.pon(this.el('chs'), ch);
		}
		this.dibuja(anim);
	},

	/* ============================================================ tablas */
	tablaEquipos: function(R) {
		if (!R.cl.length) return '';
		return '<table class="cw-m"><thead><tr><th>' + _('Equipo') + '</th><th>' + _('Red') + '</th><th>' + _('Señal') + '</th><th class="cw-r">' + _('Velocidad') + '</th><th class="cw-r">' + _('Reintentos') + '</th></tr></thead><tbody>' + R.cl.slice().sort(function(a, b) { return b.s - a.s; }).map(function(x) {
			return '<tr data-dot="' + esc(x.mac) + '"><td><span class="cw-nm">' + esc(x.n) + '</span></td><td data-t="Red">' + esc(x.red) + '</td><td data-t="Señal"><span class="cw-num">' + x.s + ' dBm <span class="' + exp(x.s)[1] + '">' + exp(x.s)[0] + '</span></span></td><td data-t="Velocidad" class="cw-r cw-num">' + Math.round(x.v) + ' Mbps</td><td data-t="Reintentos" class="cw-r cw-num">' + x.re + ' %</td></tr>';
		}).join('') + '</tbody></table>';
	},
	tablaRadios: function() {
		var M = this.M;
		return '<table class="cw-m"><thead><tr><th>Radio</th><th>' + _('Canal') + '</th><th>' + _('Ancho') + '</th><th>' + _('Potencia') + '</th><th>' + _('Equipos') + '</th><th>' + _('Reintentos') + '</th><th>' + _('Señal media') + '</th><th>' + _('Tipo') + '</th></tr></thead><tbody>' + M.radios.map(function(r) {
			return '<tr class="cw-go" data-radio="' + esc(r.id) + '"><td><span class="cw-nm"><i class="cw-dot' + (r.off ? ' cw-off' : '') + '"></i><button type="button" class="cw-nb">' + r.t + '</button>' + (r.off ? ('<span class="cw-chip">' + _('Apagada') + '</span>') : '') + '</span></td><td data-t="Canal" class="cw-num"><span>' + (r.ch || '–') + (aire.manda(M, r) ? (' <span class="cw-chip">' + _('lo marca la WiFi de entrada') + '</span>') : '') + '</span></td><td data-t="Ancho" class="cw-num">' + r.w + ' MHz</td><td data-t="Potencia" class="cw-num">' + (r.pot ? r.pot + ' dBm' : _('Automática%s').format(r.dbm ? ' (' + r.dbm + ' dBm)' : '')) + '</td><td data-t="Equipos" class="cw-num">' + r.cl.length + '</td><td data-t="Reintentos" class="cw-num">' + r.re + '</td><td data-t="Señal media" class="cw-num">' + r.media + '</td><td data-t="Tipo">' + r.std + '</td></tr>';
		}).join('') + '</tbody></table>';
	},
	tablaRedes: function() {
		var L2 = this.redes().sort(function(a, b) { return b.d - a.d; });
		if (!L2.length) return this.S.busy ? '' : ('<div class="cw-empty">' + _('Pulsa Escanear para ver qué redes hay alrededor.') + '</div>');
		return '<table class="cw-m"><thead><tr><th>' + _('Nombre') + '</th><th>' + _('Señal') + '</th><th>' + _('Canal') + '</th><th>' + _('Ancho') + '</th></tr></thead><tbody>' + L2.map(function(x) {
			return '<tr data-dome="' + esc(x.id) + '"><td><span class="cw-nm"><i class="cw-sq" style="background:' + COL[x.k] + '"></i>' + esc(x.n) + '</span></td><td data-t="Señal" class="cw-num">' + (x.k === 'm' ? '–' : '<span>' + x.d + ' dBm <span class="' + exp(x.d)[1] + '">' + exp(x.d)[0] + '</span></span>') + '</td><td data-t="Canal" class="cw-num">' + x.ch + '</td><td data-t="Ancho" class="cw-num">' + x.w + ' MHz</td></tr>';
		}).join('') + '</tbody></table>';
	},

	/* ============================================================ entorno */
	redes: function() {
		var R = this.R(), M = this.M, out = [];
		if (R.ap.length && R.ch) {
			var ns = R.ap.map(function(a) { return a.ssid; }).filter(function(x, i, l) { return l.indexOf(x) === i; });
			out.push({ id: 'yo', n: ns.join(' ' + _('y') + ' '), ch: R.ch, c: centro(R.b, R.ch, R.w), w: R.w, d: -22, k: 'm' });
		}
		var suyas = M.enlaces.filter(function(e) { return e.e !== 'apagado' && e.radio.id === R.id; }).map(function(e) { return e.ssid; });
		(this.S.scan || []).forEach(function(n) {
			if (n.radio === R.id) out.push({ id: n.bssid, n: n.ssid || _('Red oculta'), ch: n.ch, c: n.centro, w: n.w, d: n.dbm, k: n.ssid && suyas.indexOf(n.ssid) >= 0 ? 's' : 'v' });
		});
		return out;
	},

	entra: function() {
		var S = this.S, R = this.R();
		if (!S.scan) try { var c = JSON.parse(sessionStorage.getItem(CACHE)); if (c && Array.isArray(c.l)) { S.scan = c.l; S.t = c.t; } } catch (e) {}
		var hay = (S.scan || []).some(function(n) { return n.radio === R.id; });
		if (S.scan) this.rellena(true);
		if (!R.off && (!hay || Date.now() - S.t > CADUCA) && S.mirada !== R.id + S.t) this.escanea();
		else this.ocupacion(R);
	},
	escanea: function() {
		var self = this, S = this.S, R = this.R();
		if (S.busy) return;
		S.busy = true; this.rellena(false);
		return aire.escanea(this.M).then(function(l) {
			S.scan = l; S.t = Date.now(); S.mirada = R.id + S.t;
			try { sessionStorage.setItem(CACHE, JSON.stringify({ t: S.t, l: l })); } catch (e) {}
		}, function() { aire.toast(_('No se ha podido escanear. Prueba otra vez.'), 'err'); }).then(function() {
			S.busy = false;
			self.firma = null;
			if (S.rt === 'ent') { self.rellena(true); return self.ocupacion(self.R()); }
		});
	},
	/* cuánto tiempo está ocupado cada canal, según la propia radio */
	ocupacion: function(R) {
		var self = this, S = this.S, dev = R.dev || R.id;
		return Promise.all([ S.fr[R.id] || L.resolveDefault(aire.callFreqs(dev), []), L.resolveDefault(aire.callSurvey(dev), []) ]).then(function(r) {
			var o = {};
			S.fr[R.id] = r[0].filter(function(f) { return f.band ? String(f.band).charAt(0) === R.b : aire.canalDe(f.mhz) === f.channel; });
			r[1].forEach(function(x) { if (x.active_time > 0) o[x.mhz] = Math.min(100, Math.round(100 * x.busy_time / x.active_time)); });
			S.oc[R.id] = o;
			if (S.rt === 'ent') self.rellena(false);
		});
	},
	canales: function() {
		var S = this.S, R = this.R(), o = S.oc[R.id], l = (S.fr[R.id] || []).filter(function(f) { return R.b !== '2' || f.channel <= 13; });
		if (!o || !l.length || !Object.keys(o).length) return '';
		var no = function(f) { return f.restricted || (f.flags || []).some(function(x) { return /no_ir/i.test(x); }); };
		/* en 5 GHz, con 40, 80 o 160 MHz los canales van por bloques: cambiar dentro del mismo no gana nada */
		var an = R.w || 20, bl = function(c) { return R.b === '2' ? c : c >= 149 ? 'b' + Math.floor((c - 149) / (an / 5)) : 'a' + Math.floor((c - 36) / (an / 5)); };
		var cabe = function(f) { return R.b === '2' || an === 20 || f.channel < 165 && (an === 40 || (f.flags || []).indexOf('no_' + an + 'mhz') < 0); };
		var uso = function(f) { return R.b === '2' ? o[f.mhz] : Math.max.apply(null, l.filter(function(x) { return bl(x.channel) === bl(f.channel) && o[x.mhz] != null; }).map(function(x) { return o[x.mhz]; })); };
		var m = aire.manda(this.M, R), val = l.filter(function(f) { return !no(f) && cabe(f) && o[f.mhz] != null && (R.b !== '2' || [ 1, 6, 11 ].indexOf(f.channel) >= 0); }).sort(function(a, b) { return uso(a) - uso(b); });
		var act = l.filter(function(f) { return f.channel === R.ch; })[0], best = val[0] && act && bl(val[0].channel) !== bl(act.channel) && uso(act) - uso(val[0]) >= 10 ? val[0].channel : null, prev = null;
		var txt = m ? _('Usas el %s, el mismo que «%s».').format(R.ch, esc(m.ssid)) : best ? _('El más libre es el %s. Ahora usas el %s.').format(best, R.ch) : R.ch ? _('Usas el %s%s').format(R.ch, val.some(function(f) { return bl(f.channel) !== bl(R.ch); }) ? _(', uno de los más libres.') : '.') : '';
		return '<div class="cw-chs-h">' + _('<strong>Ocupación de cada canal</strong>') + '<span class="cw-mut">' + txt + '</span>' + (best && !m ? ('<button type="button" class="cw-txtb" data-radio="' + esc(R.id) + '">' + _('Cambiar de canal') + '</button>') : '') + '</div><div class="cw-chr">' + l.map(function(f) {
			var h = prev && f.channel - prev > 5 ? '<span class="cw-gap"></span>' : '', x = no(f), v = o[f.mhz];
			prev = f.channel;
			return h + '<button type="button" class="' + (f.channel === R.ch ? 'cw-use ' : '') + (f.channel === best ? 'cw-best ' : '') + (x ? 'cw-no' : '') + '" data-ch="' + f.channel + '" data-oc="' + (x ? 'x' : v == null ? '' : v) + '" aria-label="' + _('Canal %s%s').format(f.channel, x ? _(', no permitido') : v == null ? _(', sin datos') : _(', %s %% ocupado').format(v)) + '"><span class="cw-bar">' + (x || v == null ? '' : '<i style="height:' + v + '%"></i>') + '</span><span>' + f.channel + '</span></button>';
		}).join('') + '</div>';
	},

	/* ============================================================ gráficas */
	dibuja: function(anim) {
		var el = this.root.querySelector('[data-p=g]'), S = this.S, R = this.R();
		if (!el) return;
		var W = Math.max(280, el.clientWidth), dat = S.rt === 'ent' ? this.redes() : S.sub === 'res' ? R.aire && R.aire.h || null : R.cl;
		var f = JSON.stringify([ W, R.id, S.rt, S.sub, dat, S.rt === 'rend' && S.sub === 'res' ? Math.floor(Date.now() / 9e5) : 0 ]);
		if (f === this.firma) return;
		this.firma = f;
		aire.tip();
		el.onpointermove = el.onpointerleave = null;
		if (S.rt === 'ent') this.espectro(el, W, anim);
		else if (S.sub === 'res') this.ocupa(el, W, anim, dat);
		else this.puntos(el, W, dat);
		if (this.ojo) { this.ojo.disconnect(); this.ojo.observe(el); }
	},

	/* espectro: cada red es una cúpula sobre los canales que ocupa */
	espectro: function(el, W0, anim) {
		var self = this, b = this.R().b, W = b === '2' ? W0 : Math.max(W0, 620), H = W0 < 560 ? 250 : 320, L1 = 40, RR = 10, T = 22, B = 26, X, ticks = [], c;
		if (b === '2') { X = function(f) { return L1 + (f - 2400) / 84 * (W - L1 - RR); }; for (c = 1; c <= 13; c++) ticks.push([ X(frec(b, c)), c ]); }
		else if (b === '6') { X = function(f) { return L1 + (f - 5935) / 1200 * (W - L1 - RR); }; for (c = 1; c <= 233; c += 16) ticks.push([ X(frec(b, c)), c ]); }
		else {
			var sg = [ [ 5160, 5340 ], [ 5480, 5730 ], [ 5730, 5900 ] ], gp = 12, k = (W - L1 - RR - gp) / 600, x = L1;
			sg.forEach(function(s, i) { s.x = x; x += (s[1] - s[0]) * k + (i === 0 ? gp : 0); });
			X = function(f) { var s = f < 5410 ? sg[0] : f < 5730 ? sg[1] : sg[2]; return s.x + (f - s[0]) * k; };
			[ 36, 40, 44, 48, 52, 56, 60, 64, 100, 108, 116, 124, 132, 140, 149, 153, 157, 161, 165, 173 ].forEach(function(n) { ticks.push([ X(frec(b, n)), n ]); });
		}
		var Y = function(d) { return T + (-20 - Math.max(-95, Math.min(-20, d))) / 75 * (H - T - B); }, y0 = H - B;
		var alto = function(t, yt) { return y0 - (y0 - yt) * Math.pow(1 - Math.pow(Math.min(1, Math.abs(t)), 5), .7); };
		var g = '', px = -99;
		for (var d = -20; d >= -95; d -= 15) g += '<line class="cw-g" x1="' + L1 + '" x2="' + (W - RR) + '" y1="' + Y(d) + '" y2="' + Y(d) + '"/><text x="' + (L1 - 8) + '" y="' + (Y(d) + 4) + '" text-anchor="end">' + d + '</text>';
		ticks.forEach(function(t) { g += '<line class="cw-g" x1="' + t[0] + '" x2="' + t[0] + '" y1="' + T + '" y2="' + y0 + '"/>'; if (t[0] - px > 22) { g += '<text x="' + t[0] + '" y="' + (H - 8) + '" text-anchor="middle">' + t[1] + '</text>'; px = t[0]; } });
		g += '<defs>' + Object.keys(COL).map(function(q) { return '<linearGradient id="cw-gr-' + q + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + COL[q] + '" stop-opacity="' + (q === 'v' ? .2 : .42) + '"/><stop offset="1" stop-color="' + COL[q] + '" stop-opacity=".03"/></linearGradient>'; }).join('') + '</defs>';
		var pri = { v: 0, s: 1, m: 2 }, dom = [];
		this.redes().sort(function(a, q) { return pri[a.k] - pri[q.k] || a.d - q.d; }).forEach(function(n, i) {
			var fc = frec(b, n.c), x1 = X(fc - n.w / 2 + .01), x2 = X(fc + n.w / 2 - .01), yt = Y(n.d), m = (x1 + x2) / 2, h = (x2 - x1) / 2, p = '';
			for (var q = 0; q <= 48; q++) { var t = Math.sin((-1 + q / 24) * Math.PI / 2); p += (q ? 'L' : 'M') + (m + t * h).toFixed(1) + ' ' + alto(t, yt).toFixed(1); }
			dom.push({ n: n, x1: x1, x2: x2, yt: yt, m: m, h: h });
			g += '<g class="cw-dome" data-d="' + esc(n.id) + '" style="--n:' + Math.min(i, 16) + '"><path d="' + p + 'Z" fill="url(#cw-gr-' + n.k + ')"/><path d="' + p + '" fill="none" stroke="' + COL[n.k] + '"/></g>';
		});
		var pu = [];
		dom.slice().reverse().forEach(function(q) {
			var n = q.n, tw = n.n.length * 6.8 + 8;
			if (n.k === 'v' && tw > (q.x2 - q.x1) * 1.4) return;
			var lx = Math.min(Math.max(q.m, L1 + tw / 2), W - RR - tw / 2), y = q.yt - 7;
			if (pu.length > 4 || pu.some(function(o) { return Math.abs(o.x - lx) < (o.tw + tw) / 2 && Math.abs(o.y - y) < 24; })) return;
			pu.push({ x: lx, y: y, tw: tw });
			g += '<text class="cw-lb" x="' + lx + '" y="' + y + '" text-anchor="middle">' + esc(n.n) + '</text>';
		});
		el.className = 'cw-plot' + (W > W0 ? ' cw-sc' : '') + (anim ? ' cw-anim' : '');
		el.innerHTML = lienzo(W, H, g, _('Redes WiFi por canal')) + '<div class="cw-sweep" style="--w:' + W + 'px"></div>';
		if (W > W0 && anim) { var yo = dom.filter(function(q) { return q.n.k === 'm'; })[0]; if (yo) el.scrollLeft = yo.m - W0 / 2; }
		el.onpointermove = function(e) {
			var r = el.querySelector('svg').getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, best = null, bd = 1e9;
			dom.forEach(function(q) { if (mx < q.x1 || mx > q.x2) return; var yc = alto((mx - q.m) / q.h, q.yt), z = Math.abs(my - yc) + (my < yc - 14 ? 40 : 0); if (z < bd) { bd = z; best = q; } });
			self.resalta(best && best.n.id);
			if (!best) return aire.tip();
			var n = best.n;
			aire.tip(e, n.n, [ [ _('Señal'), n.k === 'm' ? _('La emite este router') : n.d + ' dBm, ' + exp(n.d)[0].toLowerCase() ], [ _('Canal'), n.ch + ' (' + n.w + ' MHz)' ] ]);
		};
		el.onpointerleave = function() { self.resalta(); aire.tip(); };
	},
	resalta: function(id) {
		var g = this.root.querySelector('[data-p=g]');
		if (!g) return;
		g.classList.toggle('cw-focus', !!id);
		g.querySelectorAll('.cw-dome').forEach(function(d) { d.classList.toggle('cw-hl', d.dataset.d === id); });
		this.root.querySelectorAll('[data-dome]').forEach(function(t) { t.classList.toggle('cw-hl', t.dataset.dome === id); });
	},

	/* ocupación apilada: lo que envía, lo que recibe y lo que ocupan las vecinas suman el total */
	ocupa: function(el, W, anim, h) {
		var N = 96, paso = 900, fin = Math.floor(Date.now() / 1e3 / paso), d = [], n = 0, i;
		for (i = 0; i < N; i++) {
			var v = h && h[String(fin - N + 1 + i)];
			if (v && v[3] > 0) { d.push([ 100 * v[0] / v[3], 100 * v[1] / v[3], 100 * v[2] / v[3] ]); n++; }
			else d.push(null);
		}
		el.className = 'cw-plot' + (anim ? ' cw-anim' : '');
		if (!n) { el.innerHTML = '<div class="cw-empty">' + _('<strong>Todavía no hay datos</strong>El router acaba de empezar a medir. La gráfica se irá llenando sola.') + '</div>'; return; }
		var pico = Math.max.apply(null, d.map(function(q) { return q ? q[0] + q[1] + q[2] : 0; })), mx = Math.min(100, Math.max(20, Math.ceil(pico / 20) * 20));
		var H = W < 560 ? 220 : 260, L1 = 34, RR = 12, T = 10, B = 26, X = function(q) { return L1 + q / (N - 1) * (W - L1 - RR); }, Y = function(q) { return T + (1 - Math.min(q, mx) / mx) * (H - T - B); };
		var C = [ 'var(--g-mio)', 'var(--g-sup)', 'var(--g-otro)' ], g = '', cp = '', ms = function(q) { return (fin - N + 1 + q) * paso * 1e3; };
		for (i = 0; i <= 4; i++) g += '<line class="cw-g" x1="' + L1 + '" x2="' + (W - RR) + '" y1="' + Y(mx / 4 * i) + '" y2="' + Y(mx / 4 * i) + '"/><text x="' + (L1 - 8) + '" y="' + (Y(mx / 4 * i) + 4) + '" text-anchor="end">' + mx / 4 * i + '</text>';
		for (i = 0; i < 88; i += W < 560 ? 24 : 12) g += '<text x="' + X(i) + '" y="' + (H - 7) + '" text-anchor="' + (i ? 'middle' : 'start') + '">' + hora(ms(i)) + '</text>';
		g += '<text x="' + (W - RR) + '" y="' + (H - 7) + '" text-anchor="end">' + _('Ahora') + '</text>';
		/* tramos seguidos con datos; un punto suelto se dibuja como una franja estrecha */
		var tr = [], a = null;
		d.forEach(function(q, j) { if (q) { if (!a) tr.push(a = []); a.push([ j, q ]); } else a = null; });
		tr.forEach(function(t) {
			if (t.length === 1) t = [ [ Math.max(0, t[0][0] - .6), t[0][1] ], [ Math.min(N - 1, t[0][0] + .6), t[0][1] ] ];
			C.forEach(function(col, q) {
				var pt = function(nv) { return function(p) { var s = 0; for (var z = 0; z < nv; z++) s += p[1][z]; return X(p[0]).toFixed(1) + ' ' + Y(s).toFixed(1); }; };
				var top = t.map(pt(q + 1)), bot = t.map(pt(q)).reverse();
				cp += '<path d="M' + top.join('L') + 'L' + bot.join('L') + 'Z" fill="' + col + '" fill-opacity=".72"/>' + (q ? '<path d="M' + bot.join('L') + '" fill="none" stroke="var(--c-surface)" stroke-width="2"/>' : '');
			});
		});
		el.innerHTML = lienzo(W, H, g + '<g class="cw-capas">' + cp + '</g><line class="cw-cx" visibility="hidden" y1="' + T + '" y2="' + (H - B) + '" stroke="var(--c-text-1)"/>', _('Ocupación del canal en las últimas 24 horas'));
		var cx = el.querySelector('.cw-cx');
		el.onpointermove = function(e) {
			var x = e.clientX - el.querySelector('svg').getBoundingClientRect().left, j = Math.max(0, Math.min(N - 1, Math.round((x - L1) / (W - L1 - RR) * (N - 1)))), v = d[j], t = j === N - 1 ? _('Ahora') : hora(ms(j));
			cx.setAttribute('visibility', 'visible'); cx.setAttribute('x1', X(j)); cx.setAttribute('x2', X(j));
			if (!v) return aire.tip(e, t, [ [ _('Sin datos'), '' ] ]);
			var r = v.map(function(q) { return Math.round(q); });
			aire.tip(e, t, [ [ _('En uso'), r[0] + r[1] + r[2] + ' %' ], [ _('Envía'), r[0] + ' %', C[0] ], [ _('Recibe'), r[1] + ' %', C[1] ], [ _('Redes vecinas'), r[2] + ' %', C[2] ] ]);
		};
		el.onpointerleave = function() { cx.setAttribute('visibility', 'hidden'); aire.tip(); };
	},

	puntos: function(el, W, D) {
		var self = this;
		el.className = 'cw-plot';
		if (!D.length) { el.innerHTML = '<div class="cw-empty">' + _('<strong>Ningún equipo conectado</strong>Cuando se conecte alguno a esta radio, aparecerá aquí.') + '</div>'; return; }
		var mx = redondo(Math.max.apply(null, D.map(function(q) { return q.v; }))), H = W < 560 ? 220 : 260, L1 = 46, RR = 14, T = 26, B = 28;
		var X = function(s) { return L1 + (Math.max(-92, Math.min(-32, s)) + 92) / 60 * (W - L1 - RR); }, Y = function(v) { return T + (1 - v / mx) * (H - T - B); }, g = '';
		[ [ -92, -78, _('Débil'), '--c-err' ], [ -78, -70, _('Regular'), '--c-warn' ], [ -70, -60, _('Buena'), '--c-good-text' ], [ -60, -32, _('Excelente'), '--c-ok' ] ].forEach(function(z) { g += '<rect x="' + (X(z[0]) + 1) + '" y="' + T + '" width="' + (X(z[1]) - X(z[0]) - 2) + '" height="' + (H - T - B) + '" fill="var(' + z[3] + ')" opacity=".07"/><text class="cw-zl" x="' + (X(z[0]) + X(z[1])) / 2 + '" y="' + (T - 9) + '" text-anchor="middle">' + z[2] + '</text>'; });
		for (var i = 0; i <= 3; i++) { var v = mx / 3 * i; g += '<line class="cw-g" x1="' + L1 + '" x2="' + (W - RR) + '" y1="' + Y(v) + '" y2="' + Y(v) + '"/><text x="' + (L1 - 8) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + Math.round(v) + '</text>'; }
		g += '<text x="' + (L1 - 8) + '" y="' + (T - 9) + '" text-anchor="end">Mbps</text>';
		for (var s = -90; s <= -40; s += 10) g += '<text x="' + X(s) + '" y="' + (H - 8) + '" text-anchor="middle">' + s + '</text>';
		D.forEach(function(q) { g += '<circle class="cw-pt" data-pt="' + esc(q.mac) + '" cx="' + X(q.s) + '" cy="' + Y(q.v) + '" r="5.5" fill="var(--g-mio)" stroke="var(--c-surface)" stroke-width="2"/>'; });
		el.innerHTML = lienzo(W, H, g, _('Señal y velocidad de cada equipo'));
		el.onpointermove = function(e) {
			var r = el.querySelector('svg').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, b = null, m = 28;
			D.forEach(function(q) { var k = Math.hypot(X(q.s) - x, Y(q.v) - y); if (k < m) { m = k; b = q; } });
			self.marca(b && b.mac);
			if (b) aire.tip(e, b.n, [ [ _('Señal'), b.s + ' dBm, ' + exp(b.s)[0].toLowerCase() ], [ _('Velocidad'), Math.round(b.v) + ' Mbps' ], [ _('Reintentos'), b.re + ' %' ] ]); else aire.tip();
		};
		el.onpointerleave = function() { aire.tip(); self.marca(); };
	},
	marca: function(mac) {
		this.root.querySelectorAll('.cw-pt').forEach(function(c) { c.setAttribute('r', c.dataset.pt === mac ? 8 : 5.5); });
		this.root.querySelectorAll('[data-dot]').forEach(function(t) { t.classList.toggle('cw-hl', t.dataset.dot === mac); });
	},

	/* ============================================================ clics */
	clic: function(ev) {
		var t = ev.target.closest('button,[data-radio]'), S = this.S, self = this;
		if (!t || t.disabled) return;
		var d = t.dataset, fila = t.closest('[data-radio]'), g = t.closest('[data-tabs]');
		if (d.rc) { S.rb = d.rc; return this.arma(); }
		if (d.a === 'escanear') { this.escanea(); return; }
		if (fila) return aire.editRadio(this.M, this.M.radio(fila.dataset.radio), L.bind(this.refresh, this));
		if (!g) return;
		S[g.dataset.tabs] = d.v;
		if (g.dataset.tabs === 'rt') history.replaceState(null, '', '#' + d.v);
		this.arma();
		var b = self.root.querySelector('[data-tabs=' + g.dataset.tabs + '] .cw-on');
		if (b) b.focus({ preventScroll: true });
	},
	sobre: function(ev) {
		var t = ev.target.closest('[data-dome],[data-dot],[data-ch]');
		if (ev.type === 'pointerout') { if (t && !t.contains(ev.relatedTarget)) { if (t.dataset.dome) this.resalta(); else if (t.dataset.dot) this.marca(); else aire.tip(); } return; }
		if (!t) return;
		if (t.dataset.dome) this.resalta(t.dataset.dome);
		else if (t.dataset.dot) this.marca(t.dataset.dot);
		else aire.tip(ev, _('Canal %s').format(t.dataset.ch), [ t.dataset.oc === 'x' ? [ _('Estado'), _('No permitido aquí') ] : t.dataset.oc === '' ? [ _('Ocupado'), _('Sin datos') ] : [ _('Ocupado'), t.dataset.oc + ' %' ] ]);
	},

	render: function(m) {
		this.M = m;
		var self = this, S = this.S, h = window.location.hash.slice(1);
		if (TABS.some(function(t) { return t[0] === h; })) S.rt = h;
		S.rb = (m.radio(h) || m.radios.filter(function(r) { return !r.off; })[0] || m.radios[0] || {}).id;
		this.root = E('div', { 'class': 'cw' });
		this.root.addEventListener('click', L.bind(this.clic, this));
		[ 'pointermove', 'pointerout' ].forEach(function(e) { self.root.addEventListener(e, L.bind(self.sobre, self)); });
		/* la gráfica necesita el ancho real: se dibuja cuando la vista ya está en la página */
		window.requestAnimationFrame(function() {
			if (window.ResizeObserver) self.ojo = new ResizeObserver(function() { window.cancelAnimationFrame(self.rd); self.rd = window.requestAnimationFrame(function() { self.dibuja(false); }); });
			self.arma();
		});
		poll.add(L.bind(this.refresh, this), Math.max(cui.interval(), 5));
		return this.root;
	}
});

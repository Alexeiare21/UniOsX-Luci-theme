'use strict';
'require view';
'require rpc';
'require poll';
'require uci';
'require consola.ui as cui';
'require consola.aire as aire';

/*
 * luci-theme-consola — Ajustes → WiFi
 *
 * Dos bloques separados por el propio router:
 *   - arriba, la WiFi de la que recibe (enlaces en modo cliente) y la búsqueda de redes;
 *   - abajo, las redes que emite y sus radios.
 * La conexión a otra red la prueba el router (/usr/share/consola/wifi.uc): si algo falla, vuelve
 * solo a como estaba. La página estándar de LuCI sigue en la pestaña «Avanzado».
 */

var callSonda  = rpc.declare({ object: 'consola.wifi', method: 'sonda', params: [ 'ssid', 'mac' ], expect: { redes: [] }, nobatch: true });
var callCon    = rpc.declare({ object: 'consola.wifi', method: 'conectar', params: [ 'id', 'ssid', 'radio', 'red', 'local', 'uso', 'seguridad', 'clave', 'usuario', 'seccion', 'mac', 'forzar', 'dominio', 'sincert' ] });
var callProg   = rpc.declare({ object: 'consola.wifi', method: 'progreso', nobatch: true });
var callCancel = rpc.declare({ object: 'consola.wifi', method: 'cancelar' });
var callRecon  = rpc.declare({ object: 'consola.wifi', method: 'reconectar', params: [ 'dev' ] });

var esc = aire.esc, ic = aire.ic, exp = aire.exp;
var NUEVAS = [ [ 'sae-mixed', 'WPA2/WPA3' ], [ 'sae', 'WPA3' ], [ 'psk2', 'WPA2' ], [ 'none', _('Abierta') ] ];

function macBox(mac) {
	return '<div class="cw-mac"><div class="cw-l">' + _('MAC de este router en esta conexión') + '</div><div class="cw-m"><b>' + esc(mac) + '</b><button type="button" class="cw-btn cw-out" data-copy="' + esc(mac) + '">' + _('%sCopiar').format(ic('copy')) + '</button></div></div>';
}
function guia() {
	var pasos = function(k, l) { return '<ol class="cw-guide" data-g="' + k + '"' + (k === 'u' ? '' : ' hidden') + '>' + l.map(function(x) { return '<li><span>' + x + '</span></li>'; }).join('') + '</ol>'; };
	return '<div><div class="cw-tabs" data-tabs="g"><button type="button" class="cw-on" data-v="u">' + _('Consola de red') + '</button><button type="button" data-v="o">OpenWrt</button><button type="button" data-v="r">' + _('Otro router') + '</button></div>' + pasos('u', [ _('Abre <b>Ajustes → WiFi</b> y entra en la red.'), _('En <b>Avanzado</b>, elige <b>Manual</b> y baja hasta <b>Filtro de dirección MAC</b>.'), _('Pega la dirección, pulsa <b>Agregar</b> y después <b>Aplicar cambios</b>.') ]) + pasos('o', [ _('Abre <b>Red → Inalámbrico</b> y pulsa <b>Editar</b> en la red.'), _('Entra en la pestaña <b>Filtro MAC</b>.'), _('Añade la dirección a la lista de permitidos, guarda y aplica.') ]) + pasos('r', [ _('Entra en la configuración WiFi del otro router.'), _('Busca <b>Filtro MAC</b>, <b>Control de acceso</b> o <b>ACL</b>.'), _('Añade la dirección como permitida y guarda.') ]) + '</div>';
}
function nota(tipo, icono, titulo, texto) {
	return '<div class="cw-note' + (tipo ? ' cw-' + tipo : '') + '">' + ic(icono) + '<div>' + (titulo ? '<strong>' + titulo + '</strong>' : '') + texto + '</div></div>';
}
function boton(txt, a, cls) { return '<button type="button" class="cw-btn ' + (cls || '') + '" data-a="' + a + '">' + txt + '</button>'; }
function clave(id, ph) {
	return '<div class="cw-pw"><input class="cw-inp" id="' + id + '" type="password" autocomplete="new-password" spellcheck="false" placeholder="' + (ph || '') + '"><button type="button" data-a="ojo" aria-label="' + _('Mostrar la contraseña') + '">' + ic('eye') + '</button></div>';
}
function dominioOk(d) { return /^([a-z0-9-]+\.)+[a-z0-9-]{2,}$/i.test(d); }
function claveOk(c) { return c.length >= 8 && (c.length <= 63 || /^[0-9a-f]{64}$/i.test(c)); }

return view.extend({
	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	S: { scan: null, gr: null, busy: false, f: 't' },
	M: null,
	w: null,

	load: function() {
		return aire.carga().then(function() { return aire.datos(); });
	},

	refresh: function() {
		return aire.datos().then(L.bind(function(m) { this.M = m; this.pinta(); }, this));
	},

	/* ============================================================ bloque A: enlaces */
	enlace: function(e) {
		var R = e.radio, nombre = esc(e.ssid || _('Sin nombre')), uso = e.rel ? _('Repetidor de «%s»').format(esc(e.rel.local)) : _('Salida a Internet');
		if (e.e === 'apagado')
			return '<div class="cw-card cw-lk cw-lk-off"><div class="cw-lk-top">' + aire.sig(null) + '<div class="cw-lk-n"><strong>' + nombre + '</strong><span>' + _('%s · guardada').format(R.t) + '</span></div><div class="cw-lk-act"><button type="button" class="cw-btn" data-up="' + esc(e.sec) + '">' + _('Usar esta') + '</button><button type="button" class="cw-btn cw-lnk" data-olvida="' + esc(e.sec) + '">' + _('Olvidar') + '</button></div></div></div>';

		var pill = { ok: [ 'cw-ok', _('Conectado') ], sinip: [ 'cw-acc', _('Sin dirección') ], reserva: [ 'cw-acc', _('En reserva') ], fallo: [ 'cw-err', _('No conecta') ] }[e.e], n = '';
		if (e.e === 'reserva') n = nota('info', 'plug', _('Internet llega por el cable'), _('Esta WiFi está lista y entrará sola si el cable falla.'));
		if (e.e === 'sinip') n = nota('warn', 'warn', _('La red no le ha dado una dirección'), _('El router está conectado, pero la otra red no le entrega una dirección IP.'));
		if (e.e === 'fallo') n = this.fallo(e);
		var dbm = e.ap ? e.ap.signal : null, v = e.ap ? [ aire.mbps((e.ap.rx || {}).rate), aire.mbps((e.ap.tx || {}).rate) ] : null;
		return '<div class="cw-card cw-lk"><div class="cw-lk-top">' + aire.sig(dbm) + '<div class="cw-lk-n"><strong>' + nombre + '</strong><span>' + R.t + (e.ap && R.ch ? (' ' + _('· canal %s · %s MHz').format(R.ch, R.w)) : e.e === 'fallo' ? (' ' + _('· buscando')) : '') + '</span></div><span class="cw-pill ' + pill[0] + '">' + pill[1] + '</span></div>' + n + '<dl class="cw-facts">' + (dbm == null ? '' : ('<div><dt>' + _('Señal') + '</dt><dd><span class="cw-num">' + dbm + ' dBm</span><span class="' + exp(dbm)[1] + '">' + exp(dbm)[0] + '</span></dd></div>')) + (v ? ('<div><dt>' + _('Velocidad de enlace') + '</dt><dd class="cw-num">↓ ' + (v[0] || '–') + ' &nbsp;↑ ' + (v[1] || '–') + ' Mbps</dd></div>') : '') + '<div><dt>' + _('Cómo se usa') + '</dt><dd>' + uso + '</dd></div><div class="cw-w"><dt>' + _('MAC de este router') + '</dt><dd class="cw-num">' + esc(e.mac || '–') + (e.mac ? ('<button type="button" class="cw-copy" data-copy="' + esc(e.mac) + '" aria-label="' + _('Copiar la MAC') + '">' + ic('copy') + '</button>') : '') + '</dd></div></dl><div class="cw-lk-act"><button type="button" class="cw-btn" data-up="' + esc(e.sec) + '">' + _('Editar') + '</button>' + (e.dev ? ('<button type="button" class="cw-btn" data-recon="' + esc(e.dev) + '">' + _('Volver a conectar') + '</button>') : '') + '<button type="button" class="cw-btn cw-lnk" data-quita="' + esc(e.sec) + '">' + _('Desconectar') + '</button></div></div>';
	},

	/* por qué no conecta, según la última búsqueda */
	fallo: function(e) {
		var l = this.S.scan;
		if (!l) return nota('warn', 'warn', _('No consigue conectarse'), _('Busca las redes cercanas para saber por qué.'));
		var vis = l.filter(function(n) { return n.ssid === e.ssid && n.b === e.radio.b; }).sort(function(a, b) { return b.dbm - a.dbm; })[0];
		if (e.bssid && !l.some(function(n) { return n.bssid === e.bssid && n.ssid === e.ssid; })) {
			var otra = l.filter(function(n) { return n.bssid === e.bssid; })[0], dueno = otra && (otra.ssid || aire.vecina(l, otra));
			if (dueno === e.ssid) dueno = null;
			if (dueno || vis)
				return nota('err', 'warn', _('La antena guardada no es de esta red'), ((dueno ? _('Está buscando una antena que pertenece a «%s».').format(esc(dueno)) : _('Busca una antena que no aparece.')) + (vis ? (' ' + _('«%s» sí se ve, en el canal %s.').format(esc(e.ssid), vis.ch)) : '')) + '<br><button type="button" class="cw-btn cw-pri" data-antena="' + esc(e.sec) + '">' + _('Buscar cualquier antena de «%s»').format(esc(e.ssid)) + '</button>');
		}
		if (vis) return nota('warn', 'warn', _('La red está, pero no deja entrar al router'), _('Puede que la contraseña haya cambiado o que solo admita equipos de una lista. Pulsa Editar para volver a probar.'));
		return nota('warn', 'warn', _('La red no aparece'), _('Está apagada, fuera de alcance u oculta con una lista de equipos permitidos.'));
	},

	/* ============================================================ búsqueda */
	grupos: function() {
		var l = this.S.scan || [], out = [], idx = {};
		l.forEach(function(n) {
			/* abiertas, con contraseña y de empresa van por separado aunque se llamen igual */
			var k = n.ssid ? 's' + (n.seg[3] ? '1' : n.seg[2] ? '2' : '0') + n.ssid : 'h' + n.b + n.bssid, g = idx[k];
			if (!g) {
				g = idx[k] = { id: String(out.length), ssid: n.ssid, b: {}, seg: n.seg[1] };
				if (!n.ssid) { g.hid = true; g.near = aire.vecina(l, n); }
				out.push(g);
			}
			/* se entra con la antena de más señal, pero con la seguridad más alta que anuncie alguna */
			var v = g.b[n.b], alta = v && aire.fuerza(v.seg[0]) > aire.fuerza(n.seg[0]) ? v.seg : n.seg;
			g.b[n.b] = Object.assign({}, v && v.dbm >= n.dbm ? v : n, { seg: alta });
		});
		out.forEach(function(g) {
			g.seg = Object.keys(g.b).map(function(b) { return g.b[b].seg[1]; }).filter(function(x, i, l) { return l.indexOf(x) === i; }).join(' ' + _('y') + ' ');
			g.dbm = Math.max.apply(null, Object.keys(g.b).map(function(b) { return g.b[b].dbm; }));
		});
		return out;
	},

	filas: function() {
		var self = this, act = this.M.enlaces.filter(function(e) { return e.e === 'ok'; }).map(function(e) { return e.ssid; });
		return this.S.gr.filter(function(g) { return self.S.f === 't' || g.b[self.S.f]; }).sort(function(a, b) {
			return (act.indexOf(b.ssid) >= 0) - (act.indexOf(a.ssid) >= 0) || (a.hid ? 1 : 0) - (b.hid ? 1 : 0) || b.dbm - a.dbm;
		}).map(function(g, i) {
			var bs = Object.keys(g.b).sort(), con = !g.hid && act.indexOf(g.ssid) >= 0;
			return '<div class="cw-nr" style="--n:' + Math.min(i, 20) + '">' + aire.sig(g.dbm) + '<div class="cw-nr-n"><strong>' + esc(g.ssid || _('Red oculta')) + '</strong>' + (g.near ? ('<span>' + _('Mismo equipo que «%s»').format(esc(g.near)) + '</span>') : '') + '<span class="cw-mob">' + aire.bandas(bs) + ' · ' + esc(g.seg) + '</span></div>' +
				'<div class="cw-b">' + bs.map(function(b) { return '<span class="cw-chip">' + aire.banda(b) + '</span>'; }).join('') + '</div><div class="cw-c cw-num">' + bs.map(function(b) { return g.b[b].ch; }).join(' ' + _('y') + ' ') + '</div><div class="cw-c">' + esc(g.seg) + '</div><div class="cw-s cw-num">' + g.dbm + ' dBm</div>' +
				'<div class="cw-act">' + (con ? ('<span class="cw-pill cw-ok">' + _('Conectada') + '</span>') : ('<button type="button" class="cw-btn cw-out" data-con="' + g.id + '" aria-label="' + _('Conectar a %s').format(esc(g.ssid || _('la red oculta'))) + '">' + _('Conectar') + '</button>')) + '</div></div>';
		}).join('');
	},

	lista: function() {
		var S = this.S, vistos = {};
		if (!S.gr) return '';
		return '<div class="cw-card cw-scan' + (S.busy ? ' cw-busy' : '') + '"><div class="cw-scan-h"><h3>' + (S.busy ? _('Buscando redes…') : S.gr.length + (S.gr.length === 1 ? (' ' + _('red encontrada')) : (' ' + _('redes encontradas')))) + '</h3><div class="cw-tabs" data-tabs="f">' + [ [ 't', _('Todas') ] ].concat(this.M.radios.map(function(r) { return [ r.b, r.t ]; })).filter(function(x) { var ya = vistos[x[0]]; vistos[x[0]] = true; return !ya; }).map(function(x) { return '<button type="button" class="' + (S.f === x[0] ? 'cw-on' : '') + '" data-v="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div><button type="button" class="cw-btn" data-a="buscar"' + (S.busy ? ' disabled' : '') + '>' + _('Volver a buscar') + '</button></div><div class="cw-scan-bar"><i></i></div>' + (S.busy ? ('<div class="cw-empty">' + _('Tarda unos segundos. Tus equipos siguen conectados.') + '</div>')
				: ((S.gr.length ? ('<div class="cw-nr cw-hd"><span></span><span>' + _('Nombre') + '</span><span>' + _('Banda') + '</span><span>' + _('Canal') + '</span><span>' + _('Seguridad') + '</span><span>' + _('Señal') + '</span><span></span></div><div class="cw-rows cw-in">' + this.filas() + '</div>') : ('<div class="cw-empty">' + _('No ha aparecido ninguna red. Comprueba que las radios estén encendidas.') + '</div>')) + '<div class="cw-scan-f">' + _('¿No aparece la tuya?') + ' <button type="button" class="cw-txtb" data-con="manual">' + _('Escribir el nombre a mano') + '</button></div>')) + '</div>';
	},

	buscar: function(callado) {
		var self = this, S = this.S;
		if (S.busy) return;
		S.busy = true;
		if (!callado) { S.gr = S.gr || []; this.pinta(); this.el('lista').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
		return aire.escanea(this.M).then(function(l) {
			S.busy = false; S.scan = l;
			if (!callado || S.gr) S.gr = self.grupos();
			self.pinta();
		}, function() { S.busy = false; self.pinta(); aire.toast(_('No se ha podido buscar. Prueba otra vez.'), 'err'); });
	},

	/* ============================================================ página */
	el: function(k) { return this.root.querySelector('[data-p=' + k + ']'); },

	pinta: function() {
		var self = this, M = this.M, root = this.root;
		if (!root || !M) return;
		var viv = M.enlaces.filter(function(e) { return e.e !== 'apagado'; }), ok = M.enlaces.filter(function(e) { return e.e === 'ok'; })[0], res = viv.filter(function(e) { return e.e === 'reserva'; })[0];
		var on = M.mias.filter(function(m) { return m.on; }), eq = on.reduce(function(a, m) { return a + m.c; }, 0);
		var cable = M.entrada && M.entrada.modo && M.entrada.modo !== 'wifi';
		var recibe = ok ? _('Recibe de %s').format(ok.ssid) : cable || res ? _('Recibe por el cable') : viv.length ? _('Sin señal de entrada') : _('Sin WiFi de entrada');

		aire.pon(this.el('enlaces'), M.enlaces.map(function(e) { return self.enlace(e); }).join('') ||
			('<div class="cw-card cw-empty">' + _('<strong>Este router no se conecta a ninguna WiFi</strong>Úsalo si quieres recibir Internet por el aire desde otro router.') + '</div>'));
		aire.pon(this.el('lista'), this.lista());
		aire.pon(this.el('yo'), '<span class="cw-v' + (ok ? ' cw-on' : '') + '" style="--col:var(--g-sup)"><i></i></span><hr><div class="cw-me">' + ic('router') + '<div>' + _('<strong>Este router</strong>') + '<span>' + _('%s · emite %s%s').format(esc(recibe), on.length, ' ' + (on.length === 1 ? _('red') : _('redes'))) + '</span></div></div><hr><span class="cw-v' + (on.length ? ' cw-on' : '') + '" style="--col:var(--g-mio)"><i></i></span>');
		aire.pon(this.el('eq'), _('Para tus equipos · %s%s').format(eq, eq === 1 ? (' ' + _('conectado ahora')) : (' ' + _('conectados ahora'))));
		aire.pon(this.el('mias'), !M.mias.length ? ('<div class="cw-empty">' + _('<strong>Este router no emite ninguna red</strong>Crea una para que se conecten tus equipos.') + '</div>') :
			('<table class="cw-t cw-mias"><thead><tr><th>' + _('Nombre') + '</th><th>' + _('Red') + '</th><th>' + _('Banda') + '</th><th>' + _('Equipos') + '</th><th>' + _('Seguridad') + '</th><th></th></tr></thead><tbody>' + M.mias.map(function(m, i) {
				return '<tr class="cw-go' + (m.on ? '' : ' cw-paus') + '" data-mia="' + i + '"><td><span class="cw-nm"><i class="cw-dot' + (m.on ? '' : ' cw-off') + '"></i><button type="button" class="cw-nb">' + esc(m.n) + '</button>' + (m.hid ? ('<span class="cw-chip">' + _('Oculta') + '</span>') : '') + (m.on ? '' : ('<span class="cw-chip">' + _('En pausa') + '</span>')) + '</span><span class="cw-mob2">' + esc(m.red) + ' · ' + aire.bandas(m.b) + ' · ' + m.c + ' ' + (m.c === 1 ? _('equipo') : _('equipos')) + '</span></td><td>' + esc(m.red) + '</td><td>' + m.b.map(function(b) { return '<span class="cw-chip">' + aire.banda(b) + '</span>'; }).join(' ') + '</td><td class="cw-num">' + m.c + '</td><td>' + esc(aire.segTxt(m.enc)) + (m.acl ? (' <span class="cw-chip">' + _('Filtro MAC') + '</span>') : '') + '</td><td class="cw-r"><button type="button" class="cw-txtb" data-pausa="' + i + '">' + (m.on ? _('Pausar') : _('Activar')) + '</button></td></tr>';
			}).join('') + '</tbody></table>'));
		aire.pon(this.el('radios'), M.radios.map(function(r) { return aire.rcard(r, false, 'ver'); }).join(''));
		this.el('bt').hidden = !!this.S.gr;

		/* un enlace que no conecta: se mira una vez qué hay alrededor para poder explicarlo */
		if (!this.mirado && M.enlaces.some(function(e) { return e.e === 'fallo'; })) { this.mirado = true; this.buscar(true); }
	},

	/* ============================================================ asistente de conexión */
	conectar: function(id) {
		var g = id === 'manual' ? { hid: true, b: {}, seg: '' } : this.S.gr.filter(function(x) { return x.id === id; })[0];
		if (!g) return;
		var bs = Object.keys(g.b).sort();
		this.asistente({ ssid: g.hid ? '' : g.ssid, hid: g.hid, near: g.near, b: g.b, band: bs[bs.length - 1], manual: id === 'manual' });
	},
	editar: function(sec) {
		var e = this.M.enlaces.filter(function(x) { return x.sec === sec; })[0], b = {};
		if (!e) return;
		var vis = (this.S.scan || []).filter(function(n) { return n.ssid === e.ssid && n.b === e.radio.b; })[0];
		var emp = /^wpa/.test(e.enc);
		/* la seguridad es siempre la guardada: lo que anuncie ahora una antena con ese nombre no la cambia */
		b[e.radio.b] = Object.assign({ radio: e.radio.id, b: e.radio.b }, vis ? { ch: vis.ch, dbm: vis.dbm } : {}, { seg: [ String(e.enc).replace(/\+.*$/, ''), aire.segTxt(e.enc), emp, e.enc === 'none' || e.enc === 'owe' ] });
		var ca = uci.get('wireless', sec, 'ca_cert') || uci.get('wireless', sec, 'ca_cert_usesystem') === '1', dom = L.toArray(uci.get('wireless', sec, 'domain_suffix_match'))[0] || '';
		this.asistente({ ssid: e.ssid, b: b, band: e.radio.b, sec: e, otra: vis && aire.fuerza(vis.seg[0]) !== aire.fuerza(e.enc) ? vis.seg[1] : null, usuario: emp ? uci.get('wireless', sec, 'identity') || '' : '', dominio: dom, sincert: emp && !ca, propio: !!ca && !dom });
	},

	asistente: function(o) {
		var w = this.w = Object.assign({ clave: '', usuario: '', dominio: '', sincert: false, paso: 0, uso: 'rou', local: null, enc: null }, o);
		var M = this.M;
		if (w.sec ? w.sec.rel : M.reles.length) {
			var act = w.sec || M.enlaces.filter(function(e) { return e.rel && e.e !== 'apagado'; })[0];
			w.uso = 'rep';
			w.local = (act ? act.rel : M.reles[0]).local;
		}
		this.armaPasos();
		this.pintaW();
	},
	armaPasos: function() {
		var w = this.w, bs = Object.keys(w.b), ab = w.b[w.band] && w.b[w.band].seg[3];
		w.pasos = (w.hid ? [ 'nombre' ] : []).concat(ab && bs.length < 2 ? [] : [ 'clave' ], [ 'uso', 'fin' ]);
	},
	barra: function() {
		var w = this.w, T = { nombre: _('Nombre'), clave: _('Contraseña'), uso: _('Uso'), fin: _('Conexión') };
		return '<ol class="cw-stp">' + w.pasos.map(function(x, i) { return '<li class="' + (i < w.paso ? 'cw-d' : i === w.paso ? 'cw-on' : '') + '">' + T[x] + '</li>'; }).join('') + '</ol>';
	},
	radioW: function() {
		var w = this.w, n = w.b[w.band];
		return w.sec ? w.sec.radio : n && n.radio ? this.M.radio(n.radio) : this.M.deBanda(w.band) || this.M.radios[0];
	},
	macW: function() {
		if (this.w.sec && this.w.sec.mac) return this.w.sec.mac;
		var R = this.radioW(), e = R && this.M.enlaces.filter(function(x) { return x.radio.id === R.id && x.mac; })[0];
		return String((e ? e.mac : R && R.mac) || '').toUpperCase();
	},

	/* red del router a la que se une y enlaces que se sustituyen */
	plan: function() {
		var w = this.w, M = this.M, R = this.radioW(), red, rel = M.reles.filter(function(r) { return r.local === w.local; })[0];
		if (w.uso === 'rep' && rel) red = rel.sta;
		else if (w.sec && !w.sec.rel && w.sec.red) red = w.sec.red;
		else {
			var libres = M.enlaces.filter(function(x) { return !x.rel && x.red; }), e = libres.filter(function(x) { return x.radio.id === R.id; })[0] || libres[0];
			red = e ? e.red : M.reles.some(function(r) { return r.sta === 'wwan'; }) ? 'wwan_consola' : 'wwan';
		}
		var quita = M.enlaces.filter(function(x) { return x.e !== 'apagado' && x.ssid !== w.ssid && (x.radio.id === R.id || x.red === red); });
		return { red: red, radio: R, quita: quita, reserva: !!(M.entrada && M.entrada.modo && M.entrada.modo !== 'wifi' && M.entrada.red === red) };
	},

	/* la red ya estaba guardada con una seguridad mejor que la que se ha elegido ahora */
	baja: function() {
		var w = this.w, n = w.b[w.band];
		if (w.sec || !n) return null;
		return this.M.enlaces.filter(function(e) { return e.ssid === w.ssid && aire.fuerza(n.seg[0]) < aire.fuerza(e.enc); })[0] || null;
	},

	sonda: function() {
		var w = this.w, e = w.enc;
		if (e === '…') return nota('', 'search', '', _('Preguntando a las antenas cercanas…'));
		if (e === 'no') return nota('err', 'warn', _('Ninguna antena responde a ese nombre'), _('Revisa mayúsculas y espacios. Si está bien escrito, puede que la otra red esté ignorando a este router: autoriza su dirección y vuelve a comprobar.')) + macBox(this.macW()) + guia() + (w.b[w.band] ? ('<button type="button" class="cw-txtb" data-a="sig">' + _('Seguir de todas formas') + '</button>') : '');
		if (e === 'si') {
			var n = w.b[w.band];
			return nota('info', 'ok', _('La red responde'), _('Canal %s, señal %s (%s dBm).%s').format(n.ch, exp(n.dbm)[0].toLowerCase(), n.dbm, w.near ? (' ' + _('Es del mismo equipo que «%s».').format(esc(w.near))) : ''));
		}
		return '';
	},

	pintaW: function() {
		var self = this, w = this.w, s = w.pasos[w.paso], n = w.b[w.band], bt = Object.keys(w.b).sort(), c = '', f = '';
		var atras = w.paso ? boton(_('Atrás'), 'ant') : boton(_('Cancelar'), 'cerrar');
		if (s === 'fin') return this.correr();
		if (s === 'nombre') {
			c = nota('info', 'hid', w.manual ? _('Escribe el nombre de la red') : _('Esta red no anuncia su nombre'), _('Escríbelo tal cual, con mayúsculas y espacios. El router comprobará que existe antes de seguir.')) + '<div class="cw-fld"><label for="cw-n">' + _('Nombre de la red') + '</label><div class="cw-row"><input class="cw-inp" id="cw-n" maxlength="32" value="' + esc(w.ssid) + '" autocomplete="off" autocapitalize="off" spellcheck="false">' + boton(_('Comprobar'), 'sonda') + '</div></div><div id="cw-son">' + this.sonda() + '</div>';
			f = atras + '<button type="button" class="cw-btn cw-pri" data-a="sig" id="cw-sig"' + (w.enc === 'si' ? '' : ' disabled') + '>' + _('Siguiente') + '</button>';
		}
		else if (s === 'clave') {
			var ab = n.seg[3], wep = !n.seg[0];
			c = (bt.length > 1 ? ('<div class="cw-fld"><span class="cw-l">' + _('Banda') + '</span><div class="cw-opts">' + bt.map(function(b) {
					var x = w.b[b];
					return '<label class="cw-opt"><input type="radio" name="cw-bd" value="' + b + '"' + (w.band === b ? ' checked' : '') + '><span>' + _('<strong>%s</strong>Canal %s · señal %s (%s dBm)').format(b === '2' ? _('2,4 GHz: llega más lejos') : _('%s: más rápida').format(aire.banda(b)), x.ch, exp(x.dbm)[0].toLowerCase(), x.dbm) + '</span></label>';
				}).join('') + '</div></div>') : '') +
				(wep ? nota('err', 'warn', _('Esta red usa WEP'), _('Es un cifrado antiguo e inseguro que este router no admite. Cambia la seguridad en el otro router.')) : ab ? nota('info', 'info', _('Red abierta'), _('No hace falta contraseña.')) :
				((n.seg[2] ? ('<div class="cw-fld"><label for="cw-u">' + _('Usuario') + '</label><input class="cw-inp" id="cw-u" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(w.usuario) + '"><p class="cw-h">' + _('Esta red pide una cuenta, además de la contraseña.') + '</p></div>') : '') + '<div class="cw-fld"><label for="cw-p">' + _('Contraseña') + '</label>' + clave('cw-p', w.sec ? _('Sin cambios') : '') + '<p class="cw-h">' + (w.mala ? ('<span class="cw-x-err">' + _('La anterior no era correcta. Escríbela de nuevo.') + '</span>') : w.sec ? _('Déjala en blanco para usar la que ya está guardada.') : n.seg[2] ? '' : _('Al menos 8 caracteres.')) + '</p></div>' + (n.seg[2] && !w.propio ? ('<div class="cw-fld"' + (w.sincert ? ' hidden' : '') + '><label for="cw-dom">' + _('Dominio del servidor') + '</label><input class="cw-inp" id="cw-dom" maxlength="253" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="radius.ejemplo.com" value="' + esc(w.dominio) + '"><p class="cw-h">' + _('Te lo da quien administra la red. Con él, el router solo entrega tu cuenta al servidor auténtico.') + '</p></div><label class="cw-chk"><input type="checkbox" id="cw-sc"' + (w.sincert ? ' checked' : '') + '><span>' + _('Conectar sin comprobar el servidor') + '</span></label>' + (w.sincert ? nota('warn', 'warn', _('Tu contraseña queda menos protegida'), _('Alguien cerca podría imitar esta red e intentar averiguarla.')) : '')) : ''))) +
				(w.otra ? nota('warn', 'warn', _('Ahora se anuncia de otra forma'), _('Guardaste esta red con %s y cerca hay una con el mismo nombre y seguridad «%s». Puede ser una imitación, así que se usará la guardada. Si la has cambiado tú, búscala en la lista y conéctate de nuevo.').format(esc(aire.segTxt(w.sec.enc)), esc(w.otra))) : '') +
				(w.hid && !w.manual ? ((nota('warn', 'warn', _('Puede que tengas que autorizar este router'), _('Algunas redes ocultas solo admiten equipos de una lista. Si la tuya es así, añade esta dirección en el otro router antes de conectar.')) + macBox(this.macW())) + '<details><summary>' + _('Cómo se añade, paso a paso') + '</summary><div>' + guia() + '</div></details>') : '');
			f = atras + '<button type="button" class="cw-btn cw-pri" data-a="sig" id="cw-sig">' + _('Siguiente') + '</button>';
		}
		else {
			var P = this.plan(), m = P.radio, mv = n && n.ch && m && m.ap.length && m.ch && m.ch !== n.ch;
			var redes = this.M.reles.map(function(r) { return r.local; });
			var baja = this.baja();
			c = (baja ? nota('err', 'warn', _('Esta red es menos segura que la que guardaste'), _('La guardada usa %s y esta es «%s». Puede ser alguien que imita su nombre. Sigue solo si la has cambiado tú.').format(esc(aire.segTxt(baja.enc)), esc(n.seg[1]))) : '') + '<div class="cw-fld"><span class="cw-l">' + _('¿Cómo quieres usar esta conexión?') + '</span><div class="cw-opts"><label class="cw-opt' + (redes.length ? '' : ' cw-dis') + '"><input type="radio" name="cw-uso" value="rep"' + (w.uso === 'rep' ? ' checked' : '') + (redes.length ? '' : ' disabled') + '><span>' + _('<strong>Como repetidor</strong>%s').format(redes.length ? _('Tus equipos entran en la misma red que «%s» y reciben de ella su dirección.').format(esc(w.ssid)) : _('Antes hay que crear un relé entre las dos redes en Ajustes → Redes.')) + '</span></label><label class="cw-opt"><input type="radio" name="cw-uso" value="rou"' + (w.uso === 'rou' ? ' checked' : '') + '><span>' + _('<strong>Como salida a Internet</strong>Tus equipos siguen en tu propia red y salen a Internet por ella.') + '</span></label></div></div>' + (w.uso === 'rep' ? ('<div class="cw-fld"><label for="cw-l">' + _('¿Qué red de este router se une?') + '</label><select class="cw-inp" id="cw-l">' + redes.map(function(r) { return '<option' + (r === w.local ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select></div>') : '') + (P.reserva ? nota('info', 'plug', _('Quedará en reserva'), _('Ahora Internet llega por el cable. El router comprobará que la red lo admite y la usará si el cable falla.')) : '') + (P.quita.length ? nota('warn', 'warn', _('Sustituye a %s').format(P.quita.map(function(x) { return _('«%s»').format(esc(x.ssid)); }).join(' ' + _('y') + ' ')), P.quita.length > 1 ? _('Esas conexiones dejarán de usarse.') : _('Esa conexión dejará de usarse.')) : '') + (mv ? nota('warn', 'warn', _('Tus redes de %s pasarán al canal %s').format(m.t, n.ch), _('Ahora están en el %s. La radio solo usa un canal, así que sigue al de la otra red. Tus equipos se desconectarán unos segundos.').format(m.ch)) : '');
			f = atras + '<button type="button" class="cw-btn cw-pri" data-a="sig">' + (baja ? _('Conectar de todas formas') : _('Conectar')) + '</button>';
		}
		var d = aire.abrir(w.sec ? esc(w.ssid) : w.ssid ? _('Conectar a %s').format(esc(w.ssid)) : w.manual ? _('Conectar a otra red') : _('Conectar a una red oculta'), n ? esc(n.seg[1]) + ' · ' + aire.bandas(bt) : '', c, f, this.barra());
		aire.alCerrar(function() { self.w = null; });
		w.firma = null;
		var p = d.querySelector('#cw-p');
		if (p) p.value = w.clave;
		this.valida();
		var foco = s === 'nombre' ? d.querySelector('#cw-n') : d.querySelector('#cw-u') || p;
		if (foco) foco.focus();
	},
	valida: function() {
		var w = this.w, d = aire.panel(), b = d && d.querySelector('#cw-sig');
		if (!b || w.pasos[w.paso] !== 'clave') return;
		var n = w.b[w.band];
		b.disabled = !n.seg[0] || !(n.seg[3] || (n.seg[2] ? w.usuario && (w.clave || (w.sec && !w.mala)) && (w.propio || w.sincert || dominioOk(w.dominio)) : claveOk(w.clave) || (w.sec && !w.clave && !w.mala)));
	},

	comprobar: function() {
		var self = this, w = this.w, i = aire.panel().querySelector('#cw-n'), ant = w.b;
		w.ssid = i.value;
		if (!w.ssid.trim()) return i.focus();
		w.enc = '…'; this.pintaW();
		L.resolveDefault(callSonda(w.ssid, this.macW()), []).then(function(l) {
			if (self.w !== w || w.enc !== '…') return;
			var b = {};
			l.forEach(function(x) {
				var f = x.freq, k = f >= 5955 ? '6' : f >= 5000 ? '5' : '2', R = self.M.deBanda(k);
				if (!R) return;
				var a = x.claves || '', au = [], v = [];
				if (/PSK/.test(a)) au.push('psk');
				if (/SAE/.test(a)) au.push('sae');
				if (/OWE/.test(a)) au.push('owe');
				if (/802\.1X/.test(a)) au.push('802.1x');
				if (x.wpa) v.push(1);
				if (x.rsn) {
					if (!a) au.push('psk');
					if (!a || /PSK|802\.1X/.test(a)) v.push(2);
					if (/SAE|OWE/.test(a)) v.push(3);
				}
				var ya = b[k], seg = aire.seguridad({ enabled: x.rsn || x.wpa || x.privada, wpa: v, authentication: au });
				if (ya && aire.fuerza(ya.seg[0]) > aire.fuerza(seg[0])) seg = ya.seg;
				b[k] = ya && ya.dbm >= x.signal ? Object.assign(ya, { seg: seg }) : { ssid: w.ssid, ch: aire.canalDe(f), dbm: x.signal, radio: R.id, b: k, seg: seg };
			});
			var bs = Object.keys(b).sort();
			if (bs.length) { w.b = b; w.enc = 'si'; if (bs.indexOf(w.band) < 0) w.band = bs[bs.length - 1]; self.armaPasos(); }
			else { w.b = ant; w.enc = 'no'; if (!w.band) w.band = self.M.radios.length ? self.M.radios[0].b : '2'; }
			self.pintaW();
		});
	},

	/* lanza la prueba en el router y la sigue */
	correr: function() {
		var self = this, w = this.w, P = this.plan(), n = w.b[w.band], id = Date.now().toString(36);
		w.mala = false; w.perdido = 0; w.reserva = P.reserva; w.vivo = id;
		this.pintaRun(w, { estado: 'curso', etapa: 0 });
		aire.alCerrar(function() { self.w = null; if (w.vivo === id) L.resolveDefault(callCancel()); });
		callCon(id, w.ssid, P.radio.id, P.red, w.uso === 'rep' ? w.local || '' : '', w.uso, w.sec ? '' : n.seg[0] || '', n.seg[3] ? '' : w.clave, w.usuario || '', w.sec ? w.sec.sec : '', this.macW(), !!w.forzar, n.seg[2] && !w.propio && !w.sincert ? w.dominio : '', !!(n.seg[2] && !w.propio && w.sincert)).then(function(r) {
			if (!r || !r.ok) { w.vivo = null; self.pintaRun(w, { estado: 'fallo', etapa: 0, causa: 'error', error: r && r.error }); return; }
			var t0 = Date.now(), sigue = function() {
				if (w.vivo !== id || self.w !== w) return;
				Promise.race([ callProg(), aire.espera(4000).then(function() { throw 0; }) ]).then(function(t) {
					w.perdido = 0;
					if (t.id !== id) return;
					if (t.estado !== 'curso') w.vivo = null;
					self.pintaRun(w, t);
					if (t.estado !== 'curso') aire.recarga().then(function() { return self.refresh(); });
				}, function() {
					w.perdido++;
					if (w.perdido > 2) self.pintaRun(w, w.ult);
				}).then(function() {
					if (w.vivo !== id) return;
					if (Date.now() - t0 < 180000) window.setTimeout(sigue, 900);
					else { w.vivo = null; self.pintaRun(w, { estado: 'fallo', etapa: w.ult.etapa, causa: 'error', error: _('El router no ha contestado. Recarga la página para ver cómo ha quedado.') }); }
				});
			};
			sigue();
		}, function(e) { w.vivo = null; self.pintaRun(w, { estado: 'fallo', etapa: 0, causa: 'error', error: e.message }); });
	},

	pintaRun: function(w, t) {
		if (this.w !== w) return;
		var n = w.b[w.band], c = t.causa, mal = t.estado === 'fallo', bien = t.estado === 'bien', k = bien ? 9 : t.etapa, res = t.reserva != null ? t.reserva : w.reserva;
		w.ult = t;
		if (mal && c === 'cancelado') { aire.cerrar(); return; }
		var pasos = [ [ _('Encontrar la red'), t.freq ? _('Canal %s').format(aire.canalDe(t.freq)) : _('Encontrada') ], [ _('Que la red lo admita'), _('Admitido') ], [ _('Comprobar la contraseña'), n && n.seg[3] ? _('No hace falta') : _('Correcta') ] ].concat(res ? [ [ _('Dejarla en reserva'), _('Lista') ] ] : [ [ _('Pedir una dirección'), t.ip || _('Recibida') ], [ _('Salir a Internet'), _('Funciona') ] ]);
		var R = { 'no-aparece': _('No aparece'), mac: _('Rechazado'), clave: _('Incorrecta'), certificado: _('No es de fiar'), direccion: _('No la da'), internet: _('No responde'), error: _('Detenido') };
		var li = pasos.map(function(e, i) {
			var cl = i < k ? 'cw-ok' : i === k ? (mal ? 'cw-bad' : 'cw-on') : '';
			return '<li class="' + cl + '"><span class="cw-st">' + (i < k ? ic('ok') : i === k && mal ? ic('x') : '') + '</span><span>' + e[0] + '</span><small>' + (i < k ? esc(e[1]) : i === k ? (mal ? R[c] || '' : _('En curso')) : '') + '</small></li>';
		}).join('');
		var x = '', f = boton(_('Cancelar'), 'cerrar'), dejar = boton(_('Dejarlo'), 'cerrar'), otra = function(txt) { return boton(txt, 'otra', 'cw-pri'); };
		if (mal) {
			f = dejar + otra(_('Volver a probar'));
			if (c === 'mac') { x = nota('err', 'warn', _('La red no admite a este router'), _('Lo rechazó antes de mirar la contraseña. Casi seguro usa una lista de equipos permitidos: añade esta dirección en el otro router.')) + macBox(this.macW()) + guia(); f = dejar + otra(_('Ya la añadí, reintentar')); }
			else if (c === 'no-aparece' && w.otra) x = nota('err', 'warn', _('La red guardada no aparece'), _('Solo se ve una con el mismo nombre y seguridad «%s», y el router no se ha conectado a ella. Si la has cambiado tú, búscala en la lista y conéctate de nuevo.').format(esc(w.otra)));
			else if (c === 'no-aparece') x = nota('err', 'warn', _('La red no responde a este router'), w.hid ? _('Puede que solo responda a los equipos de su lista. Añade esta dirección en el otro router y vuelve a probar.') : _('La señal se ha perdido o la red solo responde a los equipos de su lista. Si usa filtro MAC, añade esta dirección.')) + macBox(this.macW()) + guia();
			else if (c === 'clave') { x = nota('err', 'warn', _('La contraseña no es correcta'), _('El router ha vuelto a como estaba. Corrígela y prueba otra vez.')); f = dejar + boton(_('Corregir la contraseña'), 'clave', 'cw-pri'); }
			else if (c === 'certificado') { x = nota('err', 'warn', _('No se ha podido comprobar el servidor'), _('No es de «%s» o su certificado no es de una entidad conocida. Puede ser una red que imita a la tuya. No se le ha enviado tu contraseña.').format(esc(w.dominio))); f = dejar + boton(_('Revisar los datos'), 'datos', 'cw-pri'); }
			else if (c === 'direccion') x = nota('err', 'warn', _('La red no le da una dirección'), _('La contraseña es correcta, pero la otra red no le entregó una dirección IP. Comprueba que su servidor DHCP funcione. El router ha vuelto a como estaba.'));
			else if (c === 'internet') { x = nota('err', 'warn', _('Esa red no tiene salida a Internet'), _('El router se conectó bien, pero Internet no responde a través de ella, así que ha vuelto a como estaba.')); f = dejar + boton(_('Conectar de todas formas'), 'forzar', 'cw-pri'); }
			else x = nota('err', 'warn', _('La prueba se ha detenido'), esc(t.error ? _(t.error) : _('El router ha vuelto a como estaba.')));
		}
		else if (bien) {
			x = nota('info', 'ok', res ? _('«%s» queda en reserva').format(esc(w.ssid)) : _('Conectado a %s').format(esc(w.ssid)), res ? _('La red admite al router y la contraseña es correcta. Entrará sola si el cable falla.') : w.uso === 'rep' ? _('La red «%s» ya reparte su Internet.').format(esc(w.local)) : _('Tus equipos ya pueden salir a Internet por ella.'));
			f = boton(_('Hecho'), 'listo', 'cw-pri');
		}
		else if (w.perdido > 2) x = nota('', 'info', _('El router no contesta'), _('Es normal si lo estás usando por esa misma WiFi. Sigue intentándolo y, si algo falla, vuelve solo a como estaba.'));
		w.paso = w.pasos.length - 1;
		var tit = bien ? (res ? _('Guardada') : _('Conectado')) : mal ? _('No se ha podido conectar') : _('Conectando a %s').format(esc(w.ssid)), html = '<ul class="cw-run">' + li + '</ul>' + x, firma = tit + html + f;
		if (w.firma === firma && aire.abierto()) return;
		w.firma = firma;
		aire.abrir(tit, bien || mal ? '' : _('Si algo falla, el router vuelve solo a como estaba'), html, f, this.barra());
	},

	/* ============================================================ redes propias */
	editor: function(i) {
		var self = this, M = this.M, g = i == null ? null : M.mias[i], s0 = g ? (g.secs.filter(function(x) { return x.on; })[0] || g.secs[0]).sec : null;
		var op = function(k) { return s0 ? uci.get('wireless', s0, k) : null; };
		var deSta = {}, redes = [];
		M.enlaces.forEach(function(e) { deSta[e.red] = true; });
		uci.sections('network', 'interface', function(s) {
			var n = s['.name'];
			if (n !== 'loopback' && s.proto !== 'relay' && s.proto !== 'wireguard' && !/^wan6?$/.test(n) && !deSta[n] && String(s.device || '').charAt(0) !== '@') redes.push(n);
		});
		if (g && g.red && redes.indexOf(g.red) < 0) redes.push(g.red);
		var enc = g ? String(op('encryption') || 'none') : 'sae-mixed', segs = NUEVAS.some(function(x) { return x[0] === enc; }) ? NUEVAS : [ [ enc, aire.segTxt(enc) ] ].concat(NUEVAS);
		var bs = M.radios.map(function(r) { return r.b; }).filter(function(x, j, l) { return l.indexOf(x) === j; }), mf = op('macfilter') || '';
		if (mf === 'disable') mf = '';
		var lista0 = L.toArray(op('maclist')).join('\n').toLowerCase(), aisla0 = op('isolate') === '1';
		/* las dos bandas de una misma red pueden tener ajustes distintos: se dice, y solo se cambia lo que se toque */
		var firma = function(x) { return JSON.stringify([ 'encryption', 'key', 'hidden', 'isolate', 'macfilter', 'maclist' ].map(function(k) { return L.toArray(uci.get('wireless', x.sec, k)).join(); })); };
		var dispares = !!g && g.secs.some(function(x) { return firma(x) !== firma(g.secs[0]); });
		var abre = function(x) { return /^(none|owe)?$/.test(uci.get('wireless', x.sec, 'encryption') || ''); }, vivas = g ? g.secs.filter(function(x) { return x.on || !g.on; }) : [], abiertas = vivas.filter(abre), mixta = abiertas.length && abiertas.length < vivas.length;
		var man = !!(g && (mixta || (g.hid || mf || op('isolate') === '1' || enc !== 'sae-mixed')));
		/* la contraseña guardada se puede ver; con una banda abierta no se enseña, porque ahí no es la de todas */
		var clave0 = g && !mixta && /^(psk|sae)/.test(enc) ? String(op('key') || '') : '';
		var d = aire.abrir(g ? esc(g.n) : _('Crear red'), g ? _('Red que emite este router') : _('Tus equipos la verán en cuanto la crees'),
			(mixta ? nota('err', 'warn', _('Esta red está abierta en %s').format(aire.bandas(abiertas.map(function(x) { return x.b; }).sort().filter(function(x, j, l) { return l.indexOf(x) === j; }))), _('Ahí entra cualquiera sin contraseña, aunque en la otra banda haga falta. Para cerrarla, elige una seguridad, escribe una contraseña y guarda.')) : '') + '<div class="cw-fld"><label for="cw-e-n">' + _('Nombre') + '</label><input class="cw-inp" id="cw-e-n" maxlength="32" value="' + esc(g ? g.n : '') + '" autocomplete="off" spellcheck="false"></div><div class="cw-fld" id="cw-e-pf"><label for="cw-e-p">' + _('Contraseña') + '</label>' + clave('cw-e-p', g && enc !== 'none' ? _('Sin cambios') : '') + '<p class="cw-h">' + _('Al menos 8 caracteres.') + '</p></div><div class="cw-fld"><label for="cw-e-r">' + _('Red') + '</label><select class="cw-inp" id="cw-e-r">' + redes.map(function(r) { return '<option' + (g && r === g.red ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select></div><div class="cw-fld"><span class="cw-l">' + _('Banda') + '</span><div class="cw-bds">' + bs.map(function(b) { return '<label class="cw-chk"><input type="checkbox" data-bd="' + b + '"' + (!g || g.b.indexOf(b) >= 0 ? ' checked' : '') + '><span>' + aire.banda(b) + '</span></label>'; }).join('') + '</div></div><div class="cw-fld"><span class="cw-l">' + _('Opciones avanzadas') + '</span><div class="cw-seg" data-tabs="av"><button type="button" class="' + (man ? '' : 'cw-on') + '" data-v="a">' + _('Automáticas') + '</button><button type="button" class="' + (man ? 'cw-on' : '') + '" data-v="m">' + _('Manuales') + '</button></div></div><div id="cw-e-av" class="cw-av"' + (man ? '' : ' hidden') + '>' + (dispares ? nota('info', 'info', _('Cada banda tiene sus ajustes'), _('Se muestran los de %s. Al guardar, lo que cambies se aplicará a todas y el resto quedará igual.').format(aire.banda(g.secs.filter(function(x) { return x.sec === s0; })[0].b))) : '') + '<div class="cw-fld"><label for="cw-e-s">' + _('Seguridad') + '</label><select class="cw-inp" id="cw-e-s">' + segs.map(function(x) { return '<option value="' + esc(x[0]) + '"' + (x[0] === enc ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select></div><label class="cw-chk"><input type="checkbox" id="cw-e-h"' + (g && g.hid ? ' checked' : '') + '><span>' + _('Ocultar el nombre') + '</span></label><p class="cw-h" id="cw-e-hh"' + (g && g.hid ? '' : ' hidden') + '>' + _('No saldrá al buscar redes. Los equipos que ya la usan pueden dejar de encontrarla: en ellos, añádela a mano con el mismo nombre y contraseña.') + '</p><label class="cw-chk"><input type="checkbox" id="cw-e-i"' + (op('isolate') === '1' ? ' checked' : '') + '><span>' + _('Aislar los equipos entre sí') + '</span></label><div class="cw-fld"><label for="cw-e-m">' + _('Filtro MAC') + '</label><select class="cw-inp" id="cw-e-m">' + [ [ '', _('Entra cualquier equipo') ], [ 'allow', _('Solo los equipos de la lista') ], [ 'deny', _('Todos menos los de la lista') ] ].map(function(x) { return '<option value="' + x[0] + '"' + (x[0] === mf ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></div><div class="cw-fld" id="cw-e-lf"' + (mf ? '' : ' hidden') + '><label for="cw-e-l">' + _('Lista de equipos') + '</label><textarea class="cw-inp" id="cw-e-l" rows="5" spellcheck="false" placeholder="' + _('Una dirección MAC por línea') + '">' + esc(L.toArray(op('maclist')).join('\n').toUpperCase()) + '</textarea><p class="cw-h">' + _('Los móviles usan una dirección inventada en cada red. Copia la que aparece en los ajustes de esta WiFi en el propio móvil.') + '</p></div></div><p class="cw-x-err" id="cw-e-x" role="alert"></p>' + (g ? ('<div><button type="button" class="cw-txtb cw-x-err" id="cw-e-del">' + _('Eliminar esta red') + '</button></div>') : ''),
			boton(_('Cancelar'), 'cerrar') + '<button type="button" class="cw-btn cw-pri" id="cw-ok">' + (g ? _('Guardar') : _('Crear red')) + '</button>');
		var q = function(s) { return d.querySelector(s); };
		q('#cw-e-p').value = clave0;
		q('#cw-e-h').onchange = function() { q('#cw-e-hh').hidden = !this.checked; };
		q('#cw-e-m').onchange = function() { q('#cw-e-lf').hidden = !this.value; };
		var conClave = function() { q('#cw-e-pf').hidden = q('#cw-e-s').value === 'none'; };
		q('#cw-e-s').onchange = conClave; conClave();
		if (!g) q('#cw-e-n').focus();
		if (g) q('#cw-e-del').onclick = function() {
			aire.confirma(_('Eliminar «%s»').format(esc(g.n)), _('Los equipos que la usan se desconectarán. Esto no se puede deshacer.'), _('Eliminar'), function() {
				g.secs.forEach(function(x) { uci.remove('wireless', x.sec); });
				aire.aplica(_('Red eliminada')).then(L.bind(self.refresh, self));
			});
		};
		q('#cw-ok').onclick = function() {
			var n = q('#cw-e-n').value, cl = q('#cw-e-p').value, p = cl === clave0 ? '' : cl, se = q('#cw-e-s').value, filtro = q('#cw-e-m').value, quiere = {}, err = '', bytes = new TextEncoder().encode(n).length;
			var macs = q('#cw-e-l').value.split(/[\s,;]+/).filter(Boolean).map(function(m) { var x = m.replace(/[:.-]/g, '').toLowerCase(); return x.length === 12 ? x.match(/../g).join(':') : m.toLowerCase(); }).filter(function(m, j, l) { return l.indexOf(m) === j; });
			d.querySelectorAll('[data-bd]').forEach(function(x) { quiere[x.dataset.bd] = x.checked; });
			/* al cambiar la seguridad, la contraseña guardada solo vale si la tienen todas las bandas */
			var tiene = g && se !== 'none' && (se === enc ? op('key') : g.secs.every(function(x) { return uci.get('wireless', x.sec, 'key'); }));
			if (!n.trim()) err = _('Escribe un nombre.');
			else if (bytes > 32) err = _('El nombre es demasiado largo: caben 32 letras sin acentos.');
			else if (!/^wpa/.test(se) && se !== 'none' && se !== 'owe' && !(p ? claveOk(p) : tiene && (cl || !clave0))) err = _('La contraseña debe tener entre 8 y 63 caracteres.');
			else if (!bs.some(function(b) { return quiere[b]; })) err = _('Elige al menos una banda.');
			else if (filtro && !macs.length) err = _('Escribe al menos una dirección en la lista.');
			else if (filtro && macs.some(function(m) { return !/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(m); })) err = _('Hay una dirección mal escrita en la lista.');
			q('#cw-e-x').textContent = err;
			if (err) return;
			var toca = function(ahora, antes) { return !g || ahora !== antes; };
			var pausada = g && !g.on, base = s0 ? Object.assign({}, uci.get('wireless', s0)) : {}, red = q('#cw-e-r').value, oculta = q('#cw-e-h').checked, aisla = q('#cw-e-i').checked;
			M.radios.forEach(function(R) {
				var x = g ? g.secs.filter(function(y) { return y.radio === R.id; })[0] : null, sid = x && x.sec;
				if (!quiere[R.b]) { if (sid && x.on) uci.set('wireless', sid, 'disabled', '1'); return; }
				if (!sid && M.deBanda(R.b) !== R) return;
				if (!sid) {
					sid = uci.add('wireless', 'wifi-iface');
					Object.keys(base).forEach(function(k) { if (k.charAt(0) !== '.' && [ 'device', 'macaddr', 'bssid', 'ifname', 'disabled', 'consola_pausa' ].indexOf(k) < 0) uci.set('wireless', sid, k, base[k]); });
					uci.set('wireless', sid, 'device', R.id); uci.set('wireless', sid, 'mode', 'ap');
					if (pausada) uci.set('wireless', sid, 'disabled', '1');
				}
				else if (!pausada && !x.on) uci.set('wireless', sid, 'disabled', '0');
				var pon = function(k, v) {
					var a = uci.get('wireless', sid, k);
					if (v == null || v === '') { if (a != null) uci.unset('wireless', sid, k); }
					else if (String(a) !== String(v)) uci.set('wireless', sid, k, v);
				};
				var marca = function(k, v) { if (v !== (uci.get('wireless', sid, k) === '1')) pon(k, v ? '1' : null); };
				if (toca(n, g && g.n)) pon('ssid', n);
				if (toca(red, g && g.red)) pon('network', red);
				/* una contraseña nueva cierra todas las bandas: ninguna puede quedarse abierta sin decirlo */
				if (toca(se, enc) || (p && se !== 'none')) { pon('encryption', se); if (se === 'none' || se === 'owe') pon('key', null); }
				if (p && se !== 'none' && se !== 'owe') pon('key', p);
				if (toca(oculta, !!(g && g.hid))) marca('hidden', oculta);
				if (toca(aisla, aisla0)) marca('isolate', aisla);
				/* el filtro y su lista van siempre juntos, o en una banda quedaría un filtro sin lista */
				if (toca(filtro, mf) || (filtro && toca(macs.join('\n'), lista0))) { pon('macfilter', filtro || null); if (filtro) pon('maclist', macs); }
				if (R.off && !pausada) uci.set('wireless', R.id, 'disabled', '0');
			});
			aire.cerrar();
			aire.aplica(g ? _('Red guardada') : _('Red creada')).then(L.bind(self.refresh, self));
		};
	},

	pausar: function(i) {
		var g = this.M.mias[i], self = this;
		if (g.on) g.secs.forEach(function(x) { if (x.on) { uci.set('wireless', x.sec, 'disabled', '1'); uci.set('wireless', x.sec, 'consola_pausa', '1'); } });
		else {
			var marcadas = g.secs.filter(function(x) { return uci.get('wireless', x.sec, 'consola_pausa') === '1'; });
			var van = marcadas.length ? marcadas : g.secs;
			/* con todas sus radios apagadas no llegaría a emitir: se encienden */
			if (van.every(function(x) { return self.M.radio(x.radio).off; })) van.forEach(function(x) { uci.set('wireless', x.radio, 'disabled', '0'); });
			van.forEach(function(x) { uci.set('wireless', x.sec, 'disabled', '0'); uci.unset('wireless', x.sec, 'consola_pausa'); });
		}
		aire.aplica(g.on ? _('Red en pausa') : _('Red activada')).then(L.bind(self.refresh, self));
	},

	/* ============================================================ clics */
	clic: function(ev) {
		var t = ev.target.closest('button,[data-mia]'), self = this, w = this.w;
		if (!t || t.disabled) return;
		var d = t.dataset, fin = L.bind(this.refresh, this), enl = function(sec) { return self.M.enlaces.filter(function(e) { return e.sec === sec; })[0]; };
		if (d.copy) return aire.copiar(d.copy, t);
		if (d.pausa != null) return this.pausar(+d.pausa);
		if (d.con) return this.conectar(d.con);
		if (d.up) return this.editar(d.up);
		if (d.rc) { window.location = L.url('admin/consola-radios') + '#' + d.rc; return; }
		if (d.recon) return L.resolveDefault(callRecon(d.recon), {}).then(function(r) { aire.toast(r.ok ? _('Volviendo a conectar…') : _('No se ha podido'), r.ok ? 'info' : 'err'); });
		if (d.antena) { uci.unset('wireless', d.antena, 'bssid'); return aire.aplica(_('Buscando la red…')).then(fin); }
		if (d.quita) {
			var e = enl(d.quita);
			return aire.confirma(_('Desconectar de «%s»').format(esc(e.ssid)), e.e === 'ok' ? _('Si este router recibe Internet por esa WiFi, se quedará sin ella. La red quedará guardada.') : _('La red quedará guardada por si quieres volver a usarla.'), _('Desconectar'), function() { uci.set('wireless', d.quita, 'disabled', '1'); aire.aplica(_('Desconectado')).then(fin); });
		}
		if (d.olvida) return aire.confirma(_('Olvidar «%s»').format(esc(enl(d.olvida).ssid)), _('Se borrarán su nombre y su contraseña de este router.'), _('Olvidar'), function() { uci.remove('wireless', d.olvida); aire.aplica(_('Red olvidada')).then(fin); });
		if (d.mia != null) return this.editor(+d.mia);
		if (t.classList.contains('cw-nb')) return this.editor(+t.closest('[data-mia]').dataset.mia);
		switch (d.a) {
		case 'buscar': this.buscar(); return;
		case 'crear': return this.editor(null);
		case 'listo': this.S.gr = null; this.pinta(); return aire.cerrar();
		case 'sig': w.paso++; return this.pintaW();
		case 'ant': w.paso--; return this.pintaW();
		case 'sonda': return this.comprobar();
		case 'otra': return this.correr();
		case 'forzar': w.forzar = true; return this.correr();
		case 'clave': w.paso = Math.max(0, w.pasos.indexOf('clave')); w.clave = ''; w.mala = true; return this.pintaW();
		case 'datos': w.paso = Math.max(0, w.pasos.indexOf('clave')); return this.pintaW();
		case 'ojo':
			var i = t.parentNode.querySelector('input'), ve = i.type === 'password';
			i.type = ve ? 'text' : 'password';
			t.innerHTML = ic(ve ? 'hid' : 'eye'); t.setAttribute('aria-label', ve ? _('Ocultar la contraseña') : _('Mostrar la contraseña'));
			return;
		}
		var g = t.closest('[data-tabs]'), v = d.v;
		if (!g) return;
		g.querySelectorAll('button').forEach(function(b) { b.classList.toggle('cw-on', b === t); });
		if (g.dataset.tabs === 'g') g.parentNode.querySelectorAll('[data-g]').forEach(function(x) { x.hidden = x.dataset.g !== v; });
		if (g.dataset.tabs === 'f') { this.S.f = v; this.pinta(); }
		if (g.dataset.tabs === 'av') aire.panel().querySelector('#cw-e-av').hidden = v !== 'm';
	},
	entra: function(ev) {
		var t = ev.target, w = this.w, d = aire.panel();
		if (!w) return;
		if (t.id === 'cw-p') { w.clave = t.value; this.valida(); }
		if (t.id === 'cw-dom') { w.dominio = t.value.trim(); this.valida(); }
		if (t.id === 'cw-sc') { w.sincert = t.checked; this.pintaW(); aire.panel().querySelector('#cw-sc').focus(); }
		if (t.id === 'cw-u') { w.usuario = t.value; this.valida(); }
		if (t.id === 'cw-n' && t.value !== w.ssid) { w.ssid = t.value; if (w.enc) { w.enc = null; d.querySelector('#cw-son').innerHTML = ''; d.querySelector('#cw-sig').disabled = true; } }
		if (t.name === 'cw-bd' && t.value !== w.band) { w.band = t.value; this.pintaW(); }
		if (t.name === 'cw-uso' && t.value !== w.uso) { w.uso = t.value; if (w.uso === 'rep' && !w.local) w.local = this.M.reles[0].local; this.pintaW(); }
		if (t.id === 'cw-l') { w.local = t.value; this.pintaW(); }
	},
	tecla: function(ev) {
		if (ev.key !== 'Enter' || !this.w) return;
		if (ev.target.id === 'cw-n') { if (this.w.enc === 'si') { this.w.paso++; this.pintaW(); } else this.comprobar(); }
		else if (ev.target.id === 'cw-p' || ev.target.id === 'cw-u' || ev.target.id === 'cw-dom') { var b = aire.panel().querySelector('#cw-sig'); if (b && !b.disabled) b.click(); }
	},

	render: function(m) {
		this.M = m;
		var root = this.root = E('div', { 'class': 'cw cw-entra' });
		root.innerHTML = '<section aria-labelledby="cw-ta"><div class="cw-blk-h"><div class="cw-blk-ic cw-in">' + ic('in') + '</div><div><h2 id="cw-ta">' + _('Conexión a otra WiFi') + '</h2><p>' + _('De dónde recibe la señal este router') + '</p></div><button type="button" class="cw-btn cw-pri" data-a="buscar" data-p="bt">' + _('%sBuscar redes').format(ic('search')) + '</button></div><div data-p="enlaces" class="cw-enl"></div><div data-p="lista"></div></section><div class="cw-sepa" role="separator" data-p="yo"></div><section aria-labelledby="cw-tb"><div class="cw-blk-h"><div class="cw-blk-ic cw-outt">' + ic('out') + '</div><div><h2 id="cw-tb">' + _('Redes que emite este router') + '</h2><p data-p="eq"></p></div><button type="button" class="cw-btn cw-pri" data-a="crear">' + _('%sCrear red').format(ic('plus')) + '</button></div><div class="cw-card cw-tw" data-p="mias"></div><div class="cw-rcs" data-p="radios"></div></section>';
		var clic = L.bind(this.clic, this);
		root.addEventListener('click', clic);
		/* el panel lateral vive fuera de la vista */
		document.addEventListener('click', function(ev) { if (aire.panel() && aire.panel().contains(ev.target)) clic(ev); });
		document.addEventListener('input', L.bind(this.entra, this));
		document.addEventListener('keydown', L.bind(this.tecla, this));
		this.pinta();
		window.setTimeout(function() { root.classList.remove('cw-entra'); }, 1200);
		poll.add(L.bind(this.refresh, this), Math.max(cui.interval(), 5));
		return root;
	}
});

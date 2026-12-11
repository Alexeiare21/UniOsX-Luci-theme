'use strict';
'require baseclass';
'require rpc';
'require uci';
'require request';
'require ui';
'require consola.ui as cui';

/*
 * luci-theme-consola — piezas comunes de Ajustes → WiFi y de Radios:
 * datos de las radios, panel lateral, aviso flotante y tarjeta de cada radio.
 *
 * Todo lo que viene del aire (nombres de redes vecinas) o de los equipos pasa por esc()
 * antes de llegar a la página.
 */

var callWifi   = rpc.declare({ object: 'luci-rpc', method: 'getWirelessDevices', expect: { '': {} } });
var callAssoc  = rpc.declare({ object: 'iwinfo', method: 'assoclist', params: [ 'device' ], expect: { results: [] } });
var callScan   = rpc.declare({ object: 'iwinfo', method: 'scan', params: [ 'device' ], expect: { results: [] }, nobatch: true });
var callFreqs  = rpc.declare({ object: 'iwinfo', method: 'freqlist', params: [ 'device' ], expect: { results: [] } });
var callPot    = rpc.declare({ object: 'iwinfo', method: 'txpowerlist', params: [ 'device' ], expect: { results: [] } });
var callSurvey = rpc.declare({ object: 'iwinfo', method: 'survey', params: [ 'device' ], expect: { results: [] } });
var callDump   = rpc.declare({ object: 'network.interface', method: 'dump', expect: { 'interface': [] } });
var callAplica = rpc.declare({ object: 'uci', method: 'apply', params: [ 'timeout', 'rollback' ], reject: true });
var callConfirma = rpc.declare({ object: 'uci', method: 'confirm', reject: true, nobatch: true });
var callEstado = rpc.declare({ object: 'consola.wifi', method: 'estado', expect: { '': {} } });

var IC = {
	in: '<path d="M3 9a13.5 13.5 0 0118 0"/><path d="M7 12.6a8 8 0 0110 0"/><path d="M12 12.5V21M8.5 17.5L12 21l3.5-3.5"/>',
	out: '<path d="M12 12v9M8.5 21h7"/><circle cx="12" cy="9.5" r="1.8"/><path d="M8 13.5a5.7 5.7 0 010-8M16 5.5a5.7 5.7 0 010 8M5 16a9.6 9.6 0 010-13M19 3a9.6 9.6 0 010 13"/>',
	router: '<rect x="2.5" y="13" width="19" height="7" rx="2"/><path d="M6.5 16.5h.01M10 16.5h.01"/><path d="M8 9.5a5.5 5.5 0 018 0M5.5 7a9 9 0 0113 0"/>',
	search: '<circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/>',
	copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>',
	x: '<path d="M6 6l12 12M18 6L6 18"/>',
	ok: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
	warn: '<path d="M12 3.5L2.5 20h19z"/><path d="M12 10v4.5M12 17.3h.01"/>',
	info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6h.01"/>',
	eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>',
	plug: '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 01-12 0zM12 17v5"/>',
	plus: '<path d="M12 5v14M5 12h14"/>',
	hid: '<path d="M3 3l18 18"/><path d="M10 5.7A10 10 0 0112 5.5c6.400 0 10 6.5 10 6.500a17 17 0 01-3 3.700M6.500 7.600A17 17 0 002 12s3.600 6.500 10 6.500c1.700 0 3.200-.400 4.500-1.100"/>'
};

function esc(s) {
	return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}
function ic(n) {
	return '<svg class="cw-i" viewBox="0 0 24 24" aria-hidden="true">' + IC[n] + '</svg>';
}
/* [ texto, clase, barras ] */
function exp(d) {
	return d >= -60 ? [ _('Excelente'), 'cw-x-ok', 4 ] : d >= -70 ? [ _('Buena'), 'cw-x-good', 3 ] : d >= -78 ? [ _('Regular'), 'cw-x-warn', 2 ] : [ _('Débil'), 'cw-x-err', 1 ];
}
function sig(d) {
	var n = d == null ? 0 : exp(d)[2];
	return '<svg class="cw-sig ' + (d == null ? 'cw-mut' : exp(d)[1]) + '" viewBox="0 0 20 18" aria-hidden="true">' + [ 0, 1, 2, 3 ].map(function(i) {
		return '<rect class="' + (i < n ? 'cw-a' : '') + '" x="' + (i * 5 + .5) + '" y="' + (13 - i * 4) + '" width="3.4" height="' + (4 + i * 4) + '" rx="1"/>';
	}).join('') + '</svg>';
}
function banda(b) { return b === '2' ? _('2,4 GHz') : b + ' GHz'; }
function bandas(l) { return l.map(function(b) { return b === '2' ? (window.C_EN ? '2.4' : '2,4') : b; }).join(' ' + _('y') + ' ') + ' GHz'; }
function ancho(ht) { var m = /(\d+)(\+80)?$/.exec(ht || ''); return m ? (m[2] ? 160 : +m[1]) : 20; }
function tipo(t) { return /\bbe\b/.test(t) ? 'WiFi 7' : /\bax\b/.test(t) ? 'WiFi 6' : /\bac\b/.test(t) ? 'WiFi 5' : /\bn\b/.test(t) ? 'WiFi 4' : '–'; }
function mbps(k) { return k ? (k >= 1e4 ? Math.round(k / 1e3) : (k / 1e3).toFixed(1).replace('.', window.C_EN ? '.' : ',')) : null; }
function canalDe(f) { return f >= 5955 ? (f - 5950) / 5 : f >= 5000 ? (f - 5000) / 5 : f === 2484 ? 14 : (f - 2407) / 5; }

/* [ clave para el cliente en uci, texto, hace falta usuario, abierta ] a partir de lo que anuncia una red */
function seguridad(e) {
	if (!e || !e.enabled) return [ 'none', _('Abierta'), false, true ];
	var w = e.wpa || [], a = e.authentication || [], tiene = function(x) { return a.indexOf(x) >= 0; }, v = function(n) { return w.indexOf(n) >= 0; };
	if (!w.length) return [ null, 'WEP' ];
	if (tiene('owe')) return [ 'owe', _('Abierta cifrada'), false, true ];
	if (tiene('802.1x')) return v(3) ? (v(2) ? [ 'wpa3-mixed', _('WPA2/WPA3 empresa'), true ] : [ 'wpa3', _('WPA3 empresa'), true ]) : [ 'wpa2', _('WPA2 empresa'), true ];
	if (tiene('sae')) return tiene('psk') ? [ 'sae-mixed', 'WPA2/WPA3' ] : [ 'sae', 'WPA3' ];
	return v(2) ? (v(1) ? [ 'psk-mixed', 'WPA/WPA2' ] : [ 'psk2', 'WPA2' ]) : [ 'psk', 'WPA' ];
}
var SEG = { none: _('Abierta'), owe: _('Abierta cifrada'), psk: 'WPA', psk2: 'WPA2', 'psk-mixed': 'WPA/WPA2', sae: 'WPA3', 'sae-mixed': 'WPA2/WPA3', wpa2: _('WPA2 empresa'), wpa3: _('WPA3 empresa'), 'wpa3-mixed': _('WPA2/WPA3 empresa') };
function segTxt(e) { return SEG[String(e || 'none').replace(/\+.*$/, '')] || e; }

/* de menos a más segura, para no bajar nunca sin avisar: cualquiera puede emitir una red con el mismo nombre */
var ORDEN = [ 'none', 'wep', 'owe', 'psk', 'psk-mixed', 'psk2', 'sae-mixed', 'sae', 'wpa', 'wpa-mixed', 'wpa2', 'wpa3-mixed', 'wpa3', 'wpa3-192' ];
function fuerza(e) { var k = e == null ? 'wep' : String(e).replace(/\+.*$/, ''); var i = ORDEN.indexOf(k); return /^wep/.test(k) ? 1 : i < 0 ? 5 : i; }

/* dos antenas del mismo equipo: sus direcciones solo cambian en el primer y el cuarto número */
function mismoEquipo(a, b) {
	var x = a.split(':'), y = b.split(':');
	return x[1] === y[1] && x[2] === y[2] && x[4] === y[4] && Math.abs(parseInt(x[5], 16) - parseInt(y[5], 16)) < 8;
}

var dr, tipEl, alCerrar;

/* El router deshace los cambios si en ESPERA segundos no se le confirma que sigue accesible.
   uci.apply() de LuCI no avisa de si esa confirmación llegó, así que se hace aquí. */
var ESPERA = 30;
function codigo(e) { var m = /ubus code (\d+)/.exec(e && e.message || ''); return m ? +m[1] : null; }
function salir(ev) { ev.preventDefault(); ev.returnValue = ''; }
function pausa(ms) { return new Promise(function(ok) { window.setTimeout(ok, ms); }); }
function descarta(n) {
	return L.resolveDefault(request.request(L.url('admin/uci/revert'), { method: 'post', query: { sid: L.env.sessionid, token: L.env.token } }), null).then(function(r) {
		if (r && r.ok) return true;
		return n > 1 ? pausa(1500).then(function() { return descarta(n - 1); }) : false;
	});
}
/* Aviso con cuenta atrás mientras se aplica un cambio. El tiempo es una previsión: lo que tardaron los
   anteriores en este navegador (15 s la primera vez). Devuelve una función que lo detiene y dice si sigue
   siendo el aviso del último cambio guardado. */
var vuelta = 0, PREV = 'consola-aplica-s';
function cuentaAtras() {
	var n = ++vuelta, s = 15, t0 = Date.now(), nodo = ui.cToast ? ui.cToast(_('Aplicando el cambio…'), 'info', true) : null, tx = nodo && nodo.lastChild;
	try { s = Math.min(45, Math.max(6, +localStorage.getItem(PREV) || 15)); } catch (e) {}
	/* los segundos no se leen en voz alta uno a uno: el aviso es una zona que se anuncia sola */
	var num = document.createElement('b'), barra = document.createElement('i');
	num.setAttribute('aria-hidden', 'true'); num.className = 'c-toast-s'; barra.className = 'c-toast-b';
	if (nodo) { nodo.classList.add('c-toast-cuenta'); tx.appendChild(num); nodo.appendChild(barra); }
	var pinta = function() {
		var q = Math.ceil(s - (Date.now() - t0) / 1e3);
		num.textContent = q > 0 ? (' ' + _('Listo en %s s').format(q)) : (' ' + _('Un momento más'));
		barra.style.transform = 'scaleX(' + Math.min(1, (Date.now() - t0) / 1e3 / s) + ')';
	};
	pinta();
	var reloj = window.setInterval(pinta, 250);
	return function(bien) {
		window.clearInterval(reloj);
		if (bien) { try { localStorage.setItem(PREV, Math.ceil((s + (Date.now() - t0) / 1e3) / 2) + 1); } catch (e) {} }
		return n === vuelta;
	};
}
/* el cambio está aplicado cuando todas las redes encendidas vuelven a emitir. false: no lo han hecho a tiempo */
function emiten(t0, otra) {
	var seg = (Date.now() - t0) / 1e3;
	if (seg < 5) return pausa(5000 - seg * 1e3).then(function() { return emiten(t0); });   /* antes aún se vería lo de antes */
	if (seg > 40) return Promise.resolve(false);
	return Promise.race([ Promise.all([ callWifi(), callEstado() ]), pausa(4000).then(function() { throw new Error('sin respuesta'); }) ]).then(function(x) {
		var w = x[0], vivas = L.toArray(x[1].emiten);
		return Object.keys(w).length > 0 && Object.keys(w).every(function(rn) {
			var r = w[rn], ap = (r.interfaces || []).filter(function(i) { var c = i.config || {}; return c.mode === 'ap' && !c.disabled; });
			return r.disabled || (!r.pending && (!ap.length || (r.up && ap.every(function(i) { return vivas.indexOf(i.ifname) >= 0; }))));
		});
	}).then(null, function() { return false; }).then(function(ok) {
		/* dos veces seguidas: entre una red y la siguiente hay un momento en que parece que ya está */
		if (ok && otra) return true;
		return pausa(1000).then(function() { return emiten(t0, ok); });
	});
}
function confirmar(t0) {
	return Promise.race([ callConfirma(), pausa(4000).then(function() { throw new Error('sin respuesta'); }) ]).then(null, function(e) {
		var c = codigo(e), seg = (Date.now() - t0) / 1e3;
		/* 5: nada que confirmar. Antes del plazo solo puede ser que un intento anterior sí llegó */
		if (c === 5 && seg < ESPERA - 2) return;
		if (c != null || seg > ESPERA) throw e;
		return pausa(700).then(function() { return confirmar(t0); });
	});
}

return baseclass.extend({
	esc: esc, ic: ic, exp: exp, sig: sig, banda: banda, bandas: bandas, seguridad: seguridad, segTxt: segTxt, fuerza: fuerza, mbps: mbps, canalDe: canalDe, mismoEquipo: mismoEquipo,
	callScan: callScan, callFreqs: callFreqs, callPot: callPot, callSurvey: callSurvey,

	espera: function(ms) { return new Promise(function(r) { window.setTimeout(r, ms); }); },
	toast: function(t, k) { if (ui.cToast) ui.cToast(t, k); },

	copiar: function(t, b) {
		var self = this;
		var listo = function() {
			/* con el panel abierto, el aviso de la barra superior quedaría tapado: se dice en el botón */
			var tx = b && b.lastChild;
			if (dr && dr.open && tx && tx.nodeType === 3) { tx.data = _('Copiada'); window.setTimeout(function() { tx.data = _('Copiar'); }, 1600); }
			else self.toast(_('Dirección copiada'));
		};
		/* sin HTTPS el navegador no deja usar el portapapeles: se copia a la antigua */
		if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(listo, listo);
		var i = document.createElement('textarea');
		i.value = t; i.style.cssText = 'position:fixed;opacity:0';
		(dr && dr.open ? dr : document.body).appendChild(i); i.select();
		try { document.execCommand('copy'); listo(); } catch (e) { self.toast(t, 'info'); }
		i.remove();
	},

	/* cambia el contenido solo si es distinto, sin perder el foco */
	pon: function(el, html) {
		if (!el || el._h === html) return false;
		var a = document.activeElement, foco = a && el.contains(a) ? a.tagName + JSON.stringify(a.dataset) : null;
		el.innerHTML = html; el._h = html;
		if (foco) el.querySelectorAll('button,[tabindex]').forEach(function(x) { if (x.tagName + JSON.stringify(x.dataset) === foco) x.focus({ preventScroll: true }); });
		return true;
	},

	/* ------------------------------------------------------------ panel lateral */
	abrir: function(titulo, sub, cuerpo, pie, antes) {
		if (!dr) {
			dr = document.createElement('dialog');
			dr.className = 'cw-dr'; dr.setAttribute('aria-labelledby', 'cw-dr-t');
			var self = this;
			dr.addEventListener('cancel', function(e) { e.preventDefault(); self.cerrar(); });
			dr.addEventListener('mousedown', function(e) { if (e.target === dr) self.cerrar(); });
			dr.addEventListener('click', function(e) { if (e.target.closest('[data-a=cerrar]')) self.cerrar(); });
			document.body.appendChild(dr);
		}
		dr.innerHTML = '<div class="cw-dr-h"><div><h3 id="cw-dr-t">' + titulo + '</h3>' + (sub ? '<span>' + sub + '</span>' : '') + '</div><button type="button" class="cw-dr-x" data-a="cerrar" aria-label="' + _('Cerrar') + '">' + ic('x') + '</button></div>' + (antes || '') + '<div class="cw-dr-b">' + cuerpo + '</div>' + (pie ? '<div class="cw-dr-f">' + pie + '</div>' : '');
		if (!dr.open) dr.showModal();
		return dr;
	},
	cerrar: function() {
		var f = alCerrar; alCerrar = null;
		if (dr && dr.open) dr.close();
		if (f) f();
	},
	alCerrar: function(f) { alCerrar = f; },
	abierto: function() { return !!(dr && dr.open); },
	panel: function() { return dr; },

	confirma: function(titulo, texto, boton, fn) {
		var self = this;
		this.abrir(titulo, '', '<p>' + texto + '</p>', '<button type="button" class="cw-btn" data-a="cerrar">' + _('Cancelar') + '</button><button type="button" class="cw-btn cw-pri" id="cw-si">' + boton + '</button>');
		dr.querySelector('#cw-si').onclick = function() { self.cerrar(); fn(); };
	},

	/* ------------------------------------------------------------ aviso flotante de las gráficas */
	tip: function(e, t, filas) {
		if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'cw-tip'; document.body.appendChild(tipEl); }
		if (!e) { tipEl.classList.remove('cw-on'); return; }
		tipEl.innerHTML = '<h4>' + esc(t) + '</h4>' + filas.map(function(f) {
			return '<div><span>' + (f[2] ? '<i style="background:' + f[2] + '"></i>' : '') + esc(f[0]) + '</span><b>' + esc(f[1]) + '</b></div>';
		}).join('');
		tipEl.classList.add('cw-on');
		var r = tipEl.getBoundingClientRect();
		tipEl.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, e.clientX + 16)) + 'px';
		tipEl.style.top = (e.clientY + 18 + r.height > innerHeight ? e.clientY - r.height - 12 : e.clientY + 18) + 'px';
	},

	/* ------------------------------------------------------------ guardar cambios de configuración */
	aplica: function(txt) {
		var self = this;
		var para = cuentaAtras(), t0, limpia = false;
		window.addEventListener('beforeunload', salir);
		return L.resolveDefault(uci.changes(), null).then(function(ch) {
			limpia = !!ch && !Object.keys(ch).length;
			return uci.save();
		}).then(function() {
			t0 = Date.now();
			return callAplica(ESPERA, true).then(function() {
				return pausa(1000).then(function() { return confirmar(t0); }).then(function() { return true; });
			}, function(e) {
				if (codigo(e) === 5) return false;   /* no había nada que cambiar */
				throw e;
			});
		}).then(function(hecho) {
			/* ya está guardado: se puede salir de la página aunque las redes sigan arrancando */
			window.removeEventListener('beforeunload', salir);
			if (!hecho) { if (para()) self.toast(_('No había nada que cambiar'), 'info'); return self.recarga(); }
			return self.recarga().then(function() { return emiten(t0); }).then(function(ok) {
				if (!para(ok)) return;
				if (ok) self.toast(txt || _('Guardado'));
				else self.toast(_('Guardado, pero alguna red todavía no emite'), 'warn');
			});
		}, function() {
			/* el router vuelve atrás, pero el cambio sigue pendiente en la sesión: se descarta para
			   que no se cuele en el siguiente guardado. Si ya había otros pendientes, no se tocan */
			return (limpia ? descarta(5) : Promise.resolve(false)).then(function(ok) {
				if (para()) self.toast(ok ? _('No se ha podido guardar. El router ha vuelto a como estaba.') : _('No se ha podido guardar. El cambio sigue pendiente: revísalo en los cambios sin guardar.'), 'err');
				window.removeEventListener('beforeunload', salir);
				/* al acabar de esperar a las redes no se recarga: se perdería lo que se esté guardando entretanto */
				return self.recarga();
			});
		});
	},
	recarga: function() {
		uci.unload([ 'wireless', 'network' ]);
		return uci.load([ 'wireless', 'network' ]);
	},

	/* ------------------------------------------------------------ datos */
	carga: function() {
		return Promise.all([ uci.load([ 'wireless', 'network' ]), L.resolveDefault(callEstado(), {}) ]);
	},

	datos: function() {
		var self = this;
		return Promise.all([
			L.resolveDefault(callWifi(), {}),
			L.resolveDefault(cui.hostHints(), {}),
			cui.entrada(),
			L.resolveDefault(callDump(), []),
			L.resolveDefault(callEstado(), {})
		]).then(function(r) {
			var devs = [], w = r[0];
			Object.keys(w).forEach(function(rn) { (w[rn].interfaces || []).forEach(function(i) { if (i.ifname) devs.push(i.ifname); }); });
			return Promise.all(devs.map(function(d) { return L.resolveDefault(callAssoc(d), []); })).then(function(a) {
				var asoc = {};
				devs.forEach(function(d, i) { asoc[d] = a[i] || []; });
				return self.modelo(w, r[1], r[2], r[3], r[4], asoc);
			});
		});
	},

	modelo: function(w, hints, ent, dump, est, asoc) {
		var M = { radios: [], enlaces: [], mias: [], reles: [], entrada: ent, rele: est.rele };
		var nombre = {}, ifs = {};
		Object.keys(hints).forEach(function(m) { if (hints[m].name) nombre[m.toUpperCase()] = hints[m].name; });
		dump.forEach(function(i) { ifs[i.interface] = i; });

		/* relés activos: la red del enlace y la red de los equipos que se unen */
		var deSta = {};
		uci.sections('wireless', 'wifi-iface', function(s) { if (s.mode === 'sta') L.toArray(s.network).forEach(function(n) { deSta[n] = true; }); });
		uci.sections('network', 'interface', function(s) {
			if (s.proto !== 'relay' || s.auto === '0' || s.disabled === '1') return;
			var l = L.toArray(s.network), sta = l.filter(function(n) { return deSta[n]; })[0] || l.filter(function(n) { return uci.get('network', n, 'proto') === 'dhcp'; })[0];
			var loc = l.filter(function(n) { return n !== sta; })[0];
			if (sta && loc) M.reles.push({ sta: sta, local: loc });
		});

		/* radios */
		uci.sections('wireless', 'wifi-device', function(s) {
			var rn = s['.name'], d = w[rn] || {}, b = (s.band || (+s.channel > 14 ? '5g' : '2g')).charAt(0), inf = d.iwinfo || {};
			var R = { id: rn, b: b, t: banda(b), off: s.disabled === '1', ap: [], sta: null, cl: [], phy: inf.phy, htmodes: inf.htmodes || [], std: tipo(inf.hwmodes_text || ''), w: ancho(s.htmode), ch: null, pot: s.txpower ? +s.txpower : null };
			var ret = 0, paq = 0, sum = 0;
			(d.interfaces || []).forEach(function(i) {
				var iw = i.iwinfo || {}, modo = (i.config || {}).mode;
				if (!i.ifname) return;
				R.dev = R.dev || i.ifname;
				if (modo === 'ap') {
					R.ap.push({ dev: i.ifname, ssid: i.config.ssid, bssid: (iw.bssid || '').toUpperCase() });
					R.dev = i.ifname;
					if (iw.channel) { R.ch = iw.channel; R.dbm = iw.txpower; }
					if (iw.htmode) R.w = ancho(iw.htmode);
					(asoc[i.ifname] || []).forEach(function(c) {
						var m = c.mac.toUpperCase(), tx = c.tx || {}, rx = c.rx || {}, p = (tx.packets || 0) + (tx.retries || 0);
						R.cl.push({ mac: m, n: nombre[m] || m, s: c.signal, v: Math.max(tx.rate || 0, rx.rate || 0) / 1e3, re: p ? Math.round(100 * (tx.retries || 0) / p) : 0, red: i.config.ssid, sec: i.section });
						ret += tx.retries || 0; paq += p; sum += c.signal;
					});
				}
				else if (modo === 'sta') {
					R.sta = { dev: i.ifname, sec: i.section };
					if (!R.ch && iw.channel && (asoc[i.ifname] || []).length) R.ch = iw.channel;
				}
			});
			R.re = R.cl.length && paq ? Math.round(100 * ret / paq) + ' %' : '–';
			R.media = R.cl.length ? Math.round(sum / R.cl.length) + ' dBm' : '–';
			R.mac = (est.macs || {})[R.phy] || null;
			R.aire = ((est.aire || {}).radios || {})[rn] || null;
			M.radios.push(R);
		});
		M.radios.sort(function(a, b) { return a.b.localeCompare(b.b); });
		var radio = function(id) { return M.radios.filter(function(r) { return r.id === id; })[0]; };
		M.radio = radio;
		M.deBanda = function(b) { var l = M.radios.filter(function(r) { return r.b === b; }); return l.filter(function(r) { return !r.off; })[0] || l[0]; };

		/* enlaces con otras redes */
		uci.sections('wireless', 'wifi-iface', function(s) {
			if (s.mode !== 'sta') return;
			var R = radio(s.device), red = L.toArray(s.network)[0], act = R && R.sta && R.sta.sec === s['.name'] ? R.sta : null;
			if (!R) return;
			var ap = act ? (asoc[act.dev] || [])[0] : null, i = ifs[red] || {}, ip = (i['ipv4-address'] || [])[0];
			var rel = M.reles.filter(function(x) { return x.sta === red; })[0];
			var apagado = s.disabled === '1' || R.off;
			var res = !apagado && ent && ent.modo !== 'wifi' && ent.red === red;
			M.enlaces.push({
				sec: s['.name'], ssid: s.ssid || '', bssid: (s.bssid || '').toUpperCase(), radio: R, red: red, rel: rel, enc: s.encryption || 'none', dev: act && act.dev,
				mac: (s.macaddr || R.mac || '').toUpperCase(), ap: ap, ip: ip && ip.address,
				e: apagado ? 'apagado' : res ? 'reserva' : ap ? (i.up && ip ? 'ok' : 'sinip') : 'fallo'
			});
		});
		var ord = { ok: 0, sinip: 1, reserva: 2, fallo: 3, apagado: 4 };
		M.enlaces.sort(function(a, b) { return ord[a.e] - ord[b.e]; });

		/* redes propias: las que tienen el mismo nombre y la misma red son una sola, en una o dos bandas */
		var grupos = {};
		uci.sections('wireless', 'wifi-iface', function(s) {
			if ((s.mode || 'ap') !== 'ap') return;
			var R = radio(s.device);
			if (!R) return;
			var red = L.toArray(s.network).join(', '), k = (s.ssid || '') + '\n' + red;
			var g = grupos[k];
			if (!g) { g = grupos[k] = { n: s.ssid || '', red: red, secs: [], c: 0 }; M.mias.push(g); }
			var on = s.disabled !== '1' && !R.off;
			g.secs.push({ sec: s['.name'], b: R.b, radio: R.id, on: on });
			if (on) { g.on = true; g.c += R.cl.filter(function(c) { return c.sec === s['.name']; }).length; }
			/* con ajustes distintos en cada banda cuenta la menos segura: es por donde se puede entrar */
			var enc = s.encryption || 'none';
			if (!g.enc || (on && !g.vista) || (on === !!g.vista && fuerza(enc) < fuerza(g.enc))) g.enc = enc;
			if (on) g.vista = true;
		});
		M.mias.forEach(function(g) {
			/* solo cuentan las bandas que emiten: lo que guarde una apagada no se nota */
			var vivas = g.secs.filter(function(x) { return x.on || !g.on; });
			g.hid = vivas.some(function(x) { return uci.get('wireless', x.sec, 'hidden') === '1'; });
			g.acl = vivas.some(function(x) { var f = uci.get('wireless', x.sec, 'macfilter'); return f && f !== 'disable'; });
			g.b = g.secs.filter(function(x) { return x.on || !g.on; }).map(function(x) { return x.b; }).sort().filter(function(x, i, l) { return l.indexOf(x) === i; });
		});
		M.mias.sort(function(a, b) { return (b.on ? 1 : 0) - (a.on ? 1 : 0); });
		return M;
	},

	/* enlace que marca el canal de una radio */
	manda: function(M, R) { return M.enlaces.filter(function(e) { return e.radio.id === R.id && (e.e === 'ok' || e.e === 'sinip'); })[0]; },

	/* una búsqueda en todas las radios encendidas: [ { ssid, bssid, ch, dbm, b, radio, centro, w, seg } ] */
	escanea: function(M, soloBanda) {
		var mias = {};
		M.radios.forEach(function(r) { r.ap.forEach(function(a) { mias[a.bssid] = true; }); });
		/* de una en una: el router atiende las búsquedas por turno y cada una tarda varios segundos */
		var x = [];
		return M.radios.filter(function(r) { return !r.off && (!soloBanda || r.b === soloBanda); }).reduce(function(p, r) {
			return p.then(function() { return L.resolveDefault(callScan(r.id), []); }).then(function(l) { x.push([ r, l ]); });
		}, Promise.resolve()).then(function() {
			var out = [], vistas = {};
			x.forEach(function(p) {
				(p[1] || []).forEach(function(n) {
					var f = n.mhz || 0, b = f >= 5955 ? '6' : f >= 5000 ? '5' : '2', bs = (n.bssid || '').toUpperCase();
					if (b !== p[0].b || mias[bs] || vistas[bs]) return;
					vistas[bs] = true;
					var h = n.ht_operation || {}, v = n.vht_operation || {}, w = 20, c = n.channel;
					if (v.channel_width >= 80 && v.channel_width <= 320 && v.center_freq_1) { w = v.center_freq_2 && Math.abs(v.center_freq_2 - v.center_freq_1) === 8 ? 160 : v.channel_width; c = w === 160 && v.center_freq_2 ? v.center_freq_2 : v.center_freq_1; }
					else if (h.secondary_channel_offset === 'above') { w = 40; c = n.channel + 2; }
					else if (h.secondary_channel_offset === 'below') { w = 40; c = n.channel - 2; }
					out.push({ ssid: n.ssid || '', bssid: bs, ch: n.channel, dbm: n.signal, b: b, radio: p[0].id, centro: c, w: w, seg: seguridad(n.encryption) });
				});
			});
			return out;
		});
	},

	/* a qué red con nombre acompaña una antena oculta */
	vecina: function(l, n) {
		var v = l.filter(function(x) { return x.ssid && x.b === n.b && x.ch === n.ch && mismoEquipo(x.bssid, n.bssid); })[0];
		return v ? v.ssid : null;
	},

	/* ------------------------------------------------------------ tarjeta de una radio */
	rcard: function(R, on, act) {
		var a = R.aire && R.aire.ahora, t = a ? Math.round(a[0] + a[1] + a[2]) : null;
		var lee = function(i, n) { return '<span><i style="background:var(--g-' + i + ')"></i>' + n + '</span>'; };
		return '<button type="button" class="cw-card cw-rc' + (on ? ' cw-on' : '') + '" data-rc="' + esc(R.id) + '" data-act="' + act + '"' + (act === 'sel' ? ' aria-pressed="' + !!on + '"' : '') + '><span class="cw-rc-t"><strong>' + R.t + '</strong><span>' + (R.off ? _('Apagada') : R.ch ? _('Canal %s · %s MHz').format(R.ch, R.w) : _('No emite ahora')) + '</span><b class="cw-num">' + (t == null ? '' : _('%s %% en uso').format(t)) + '</b></span><span class="cw-ub">' + (a ? [ 'mio', 'sup', 'otro' ].map(function(c, i) { return '<i style="width:' + a[i] + '%;background:var(--g-' + c + ')"></i>'; }).join('') : '') + '</span><span class="cw-lg">' + lee('mio', _('Envía')) + lee('sup', _('Recibe')) + lee('otro', _('Redes vecinas')) + '</span><span class="cw-rc-s"><span>' + _('Equipos') + '<br><b class="cw-num">' + R.cl.length + '</b></span><span>' + _('Reintentos') + '<br><b class="cw-num">' + R.re + '</b></span><span>' + _('Señal media') + '<br><b class="cw-num">' + R.media + '</b></span><span>' + _('Tipo') + '<br><b>' + R.std + '</b></span></span></button>';
	},

	/* ------------------------------------------------------------ editor de una radio */
	editRadio: function(M, R, fin) {
		var self = this, s = uci.get('wireless', R.id) || {}, m = this.manda(M, R);
		Promise.all([ L.resolveDefault(callFreqs(R.dev || R.id), []), L.resolveDefault(callPot(R.dev || R.id), []) ]).then(function(r) {
			var chs = r[0].filter(function(f) { return (f.band ? String(f.band) === R.b : true) && !f.restricted && (f.flags || []).indexOf('no_ir') < 0; }).map(function(f) { return f.channel; });
			/* el canal configurado aparece siempre, aunque ya no esté permitido o no se haya podido leer la lista */
			if (+s.channel && chs.indexOf(+s.channel) < 0) chs.unshift(+s.channel);
			var mx = Math.max.apply(null, r[1].map(function(p) { return p.dbm; }).concat([ 0 ])) || 20;
			var fam = (/^[A-Z]+/.exec(s.htmode || '') || [ 'HT' ])[0], wa = ancho(s.htmode);
			var anchos = [ 20, 40, 80, 160 ].filter(function(x) { return (R.htmodes.indexOf(fam + x) >= 0 && (R.b !== '2' || x <= 40)) || x === wa; });
			var pot = [ [ '', _('Automática') ], [ mx, 'Alta' ], [ mx - 6, _('Media') ], [ mx - 12, _('Baja') ] ], act = s.txpower ? +s.txpower : '';
			if (!pot.some(function(p) { return p[0] === act; })) pot.push([ act, act + ' dBm' ]);
			var seg = function(id, l, v, u) { return '<div class="cw-seg" data-seg="' + id + '" data-v="' + v + '">' + l.map(function(x) { return '<button type="button" class="' + (x[0] === v ? 'cw-on' : '') + '" aria-pressed="' + (x[0] === v) + '" data-v="' + x[0] + '">' + x[1] + (u || '') + '</button>'; }).join('') + '</div>'; };
			var d = self.abrir(_('Radio de %s').format(R.t), _('Este router'),
				(m ? ('<div class="cw-note cw-info">' + ic('info') + '<div>' + _('<strong>El canal lo marca «%s»</strong>Mientras el router esté conectado a esa WiFi, esta radio usa su mismo canal.').format(esc(m.ssid)) + '</div></div>') : '') + '<div class="cw-fld"><span class="cw-l">' + _('Ancho de canal') + '</span>' + seg('w', anchos.map(function(x) { return [ x, x ]; }), wa, ' MHz') + '<p class="cw-h">' + _('Más ancho es más rápido, pero choca con más redes vecinas.') + '</p></div><div class="cw-fld"><label for="cw-r-c">' + _('Canal') + '</label><select class="cw-inp" id="cw-r-c"' + (m ? ' disabled' : '') + '>' + [ 'auto' ].concat(chs).map(function(x) { return '<option value="' + x + '"' + (String(x) === String(s.channel || 'auto') ? ' selected' : '') + '>' + (x === 'auto' ? _('Automático') : x) + '</option>'; }).join('') + '</select></div><div class="cw-fld"><span class="cw-l">' + _('Potencia') + '</span>' + seg('p', pot, act) + '<p class="cw-h">' + _('Al máximo son %s dBm.').format(mx) + '</p></div><label class="cw-chk"><input type="checkbox" id="cw-r-on"' + (R.off ? '' : ' checked') + '><span>' + _('Radio encendida') + '</span></label><div class="cw-note">' + ic('info') + '<div>' + _('Al guardar, los equipos de esta banda se desconectan unos segundos.') + '</div></div>',
				'<button type="button" class="cw-btn" data-a="cerrar">' + _('Cancelar') + '</button><button type="button" class="cw-btn cw-pri" id="cw-ok">' + _('Guardar') + '</button>');
			d.querySelectorAll('[data-seg] button').forEach(function(b) {
				b.onclick = function() {
					var g = b.parentNode; g.dataset.v = b.dataset.v;
					g.querySelectorAll('button').forEach(function(x) { x.classList.toggle('cw-on', x === b); x.setAttribute('aria-pressed', x === b); });
				};
			});
			d.querySelector('#cw-ok').onclick = function() {
				var v = function(k) { return d.querySelector('[data-seg=' + k + ']').dataset.v; };
				var cambia = function(k, n) { if (String(s[k] || '') !== String(n || '')) { if (n === '' || n == null) uci.unset('wireless', R.id, k); else uci.set('wireless', R.id, k, String(n)); } };
				if (+v('w') !== wa) cambia('htmode', fam + v('w'));
				if (!m) cambia('channel', d.querySelector('#cw-r-c').value);
				cambia('txpower', v('p'));
				if (d.querySelector('#cw-r-on').checked === R.off) cambia('disabled', R.off ? '0' : '1');
				self.cerrar();
				self.aplica(_('Radio guardada')).then(fin);
			};
		});
	}
});

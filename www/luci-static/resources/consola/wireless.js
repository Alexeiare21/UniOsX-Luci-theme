'use strict';
'require baseclass';
'require rpc';
'require uci';
'require consola.ui as cui';

/*
 * luci-theme-consola — Ajustes → WiFi (vista estándar de LuCI), reorganizada por banda.
 *
 * No cambia la vista ni la configuración: mueve las filas de la tabla de LuCI a una tarjeta
 * por radio (2,4 GHz / 5 GHz) con tres apartados:
 *   - Redes que emite        (interfaces en modo punto de acceso)
 *   - Enlace con la red superior (interfaces en modo cliente)
 *   - Clientes conectados    (sacados de la tabla «Estaciones asociadas», que se oculta)
 * Las filas siguen dentro del formulario de LuCI, así que sus botones y su actualización
 * cada 5 s funcionan igual. «Desconectar» pulsa el botón original de LuCI.
 */

var callWifi = rpc.declare({ object: 'luci-rpc', method: 'getWirelessDevices', expect: { '': {} } });

var MODE = { Master: _('Punto de acceso'), Client: _('Cliente (enlace)'), 'Ad-Hoc': 'Ad hoc', Monitor: 'Monitor', 'Mesh Point': 'Malla' };

function bandOf(dev) {
	var b = uci.get('wireless', dev, 'band'), ch = +uci.get('wireless', dev, 'channel');
	if (b) return b;
	return ch > 14 ? '5g' : ch > 0 ? '2g' : '';
}
function bandLabel(b) { return b === '2g' ? _('2,4 GHz') : b === '5g' ? '5 GHz' : b === '6g' ? '6 GHz' : b === '60g' ? '60 GHz' : 'Radio'; }

return baseclass.extend({
	__init__: function() {
		var self = this;
		this.ifRadio = {};
		this.names = {};
		Promise.all([
			uci.load('wireless'),
			L.resolveDefault(callWifi(), {}),
			L.resolveDefault(cui.clientNames(), {})
		]).then(function(r) {
			var w = r[1] || {};
			Object.keys(w).forEach(function(radio) {
				(w[radio].interfaces || []).forEach(function(i) { if (i.ifname) self.ifRadio[i.ifname] = radio; });
			});
			self.names = r[2] || {};
			self.scan();
			new MutationObserver(function() { self.scan(); }).observe(document.getElementById('view') || document.body, { childList: true, subtree: true, characterData: true });
		}).catch(function() {});
	},

	/* --- reorganiza la tabla de radios e interfaces -------------------------------------- */
	scan: function() {
		if (this.busy) return;
		this.busy = true;
		try {
			var sect = document.getElementById('cbi-wireless-wifi-device');
			if (sect) {
				var table = sect.querySelector('table.cbi-section-table:not(.c-wl-t)');
				if (table && table.querySelector('tr.cbi-section-table-row[data-sid]')) this.build(sect, table);
				this.relabel(sect);
			}
			this.clients();
		} finally { this.busy = false; }
	},

	build: function(sect, table) {
		var old = sect.querySelector('.c-wl');
		if (old) old.remove();
		var cards = {}, order = [], root = E('div', { 'class': 'c-wl' });

		var sub = function(card, key, title, hint) {
			if (card.subs[key]) return card.subs[key];
			var t = E('table', { 'class': 'table cbi-section-table c-wl-t' });
			var count = E('span', { 'class': 'c-wl-n' }, [ '0' ]);
			var el = E('div', { 'class': 'c-wl-sub c-wl-' + key }, [
				E('div', { 'class': 'c-wl-subhead' }, [ E('strong', {}, [ title ]), count, hint ? E('span', { 'class': 'c-wl-hint' }, [ hint ]) : '' ]),
				t
			]);
			card.subs[key] = { el: el, table: t, count: count, n: 0 };
			return card.subs[key];
		};

		var rows = Array.prototype.slice.call(table.querySelectorAll('tr.cbi-section-table-row[data-sid]'));
		rows.forEach(function(tr) {
			var sid = tr.dataset.sid, type = uci.get('wireless', sid, '.type');
			if (type === 'wifi-device') {
				var band = bandOf(sid);
				var card = cards[sid] = {
					el: E('section', { 'class': 'c-wl-card', 'data-radio': sid }), subs: {},
					radioTable: E('table', { 'class': 'table cbi-section-table c-wl-t c-wl-radio' })
				};
				card.radioTable.appendChild(tr);
				card.el.appendChild(E('div', { 'class': 'c-wl-head' }, [
					E('span', { 'class': 'c-wl-band c-wl-band-' + (band || 'x') }, [ bandLabel(band) ]),
					E('span', { 'class': 'c-wl-dev' }, [ sid ])
				]));
				card.el.appendChild(card.radioTable);
				order.push(sid);
			}
			else {
				var dev = uci.get('wireless', sid, 'device'), mode = uci.get('wireless', sid, 'mode') || 'ap';
				var c = cards[dev];
				if (!c) { table.appendChild(tr); return; }
				var s = mode === 'sta'
					? sub(c, 'sta', _('Enlace con la red superior'), _('Este router se conecta como cliente a otra red WiFi para obtener conexión'))
					: sub(c, 'ap', _('Redes que emite'), _('SSID que ven los equipos en esta banda'));
				s.table.appendChild(tr);
				s.n++;
				s.count.textContent = String(s.n);
			}
		});

		order.forEach(function(sid) {
			var c = cards[sid];
			[ 'ap', 'sta' ].forEach(function(k) { if (c.subs[k]) c.el.appendChild(c.subs[k].el); });
			if (!c.subs.ap) {
				var empty = sub(c, 'ap', _('Redes que emite'));
				empty.table.appendChild(E('tr', { 'class': 'tr' }, [ E('td', { 'class': 'td c-wl-empty' }, [ _('Esta radio no emite ninguna red. Usa «Añadir» para crear una.') ]) ]));
				c.el.appendChild(empty.el);
			}
			var cl = sub(c, 'cl', _('Clientes conectados'), _('Equipos conectados ahora a las redes de esta banda'));
			cl.table.appendChild(E('tr', { 'class': 'tr' }, [ E('td', { 'class': 'td c-wl-empty' }, [ E('em', { 'class': 'spinning' }, [ _('Cargando…') ]) ]) ]));
			c.el.appendChild(cl.el);
			root.appendChild(c.el);
		});

		/* filas que no pertenecen a ninguna radio conocida se quedan en la tabla original */
		table.classList.add('c-wl-src');
		table.hidden = !table.querySelector('tr.cbi-section-table-row[data-sid]');
		table.parentNode.insertBefore(root, table);
		this.cards = cards;
		this.lastAssoc = null;
	},

	relabel: function(sect) {
		sect.querySelectorAll('.c-wl [data-name="_stat"] span.nowrap').forEach(function(sp) {
			var b = sp.firstChild, t = sp.lastChild;
			if (!b || b === t || t.nodeType !== 3) return;
			var v = t.data.trim();
			if (MODE[v]) t.data = MODE[v];
		});
	},

	/* --- clientes por radio, a partir de «Estaciones asociadas» -------------------------- */
	clients: function() {
		var src = document.getElementById('wifi_assoclist_table');
		if (!src || !this.cards) return;
		var box = src.closest('.cbi-section');
		if (box && !box.classList.contains('c-wl-hidden')) box.classList.add('c-wl-hidden');

		var rows = Array.prototype.slice.call(src.querySelectorAll('.tr:not(.table-titles)'));
		var sig = rows.map(function(r) { return r.innerText; }).join('\n');
		if (sig === this.lastAssoc) return;
		this.lastAssoc = sig;

		var self = this, per = {};
		Object.keys(this.cards).forEach(function(k) { per[k] = []; });
		var loading = rows.length === 1 && rows[0].querySelector('.spinning');
		if (loading) return;

		rows.forEach(function(r) {
			var td = r.children;
			if (td.length < 5) return;
			var net = td[0].innerText, m = /\(([^()]+)\)\s*$/.exec(net), ifn = m ? m[1] : null;
			if (!ifn || /-sta\d*$/.test(ifn)) return;              /* el enlace superior no es un cliente */
			var radio = self.ifRadio[ifn] || (/^(phy\d+)/.exec(ifn) || [])[1];
			if (!per[radio]) {
				/* phyN → radioN si no hay correspondencia directa */
				var n = (/^phy(\d+)/.exec(ifn) || [])[1];
				radio = per['radio' + n] ? 'radio' + n : null;
			}
			if (!radio) return;
			var ssid = (/"([^"]*)"/.exec(net) || [])[1] || ifn;
			var mac = td[1].innerText.trim().toUpperCase(), host = td[2].innerText.trim();
			var s = /(-?\d+)\s*\/\s*(-?\d+)\s*dBm/.exec(td[3].innerText), dbm = s ? +s[1] : null;
			var rates = td[4].innerText.split('\n').map(function(x) { return x.split(',')[0].trim(); }).filter(Boolean);
			per[radio].push({ ssid: ssid, mac: mac, host: host, dbm: dbm, noise: s ? +s[2] : null, rx: rates[0], tx: rates[1], btn: r.querySelector('button') });
		});

		Object.keys(per).forEach(function(radio) {
			var card = self.cards[radio], s = card && card.subs.cl;
			if (!s) return;
			var list = per[radio].sort(function(a, b) { return (b.dbm || -999) - (a.dbm || -999); });
			s.count.textContent = String(list.length);
			s.table.innerHTML = '';
			if (!list.length) {
				s.table.appendChild(E('tr', { 'class': 'tr' }, [ E('td', { 'class': 'td c-wl-empty' }, [ _('No hay equipos conectados en esta banda.') ]) ]));
				return;
			}
			s.table.appendChild(E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, [ _('Equipo') ]), E('th', { 'class': 'th' }, [ _('Red') ]), E('th', { 'class': 'th' }, [ _('Señal') ]),
				E('th', { 'class': 'th hide-xs' }, [ _('Velocidad ↓ / ↑') ]), E('th', { 'class': 'th cbi-section-actions' }, [ '' ])
			]));
			list.forEach(function(c) {
				var name = self.names[c.mac] || (/^[0-9.:a-f?]+$/i.test(c.host) ? null : c.host);
				var exp = cui.experience(c.dbm);
				var kick = E('button', { 'class': 'btn cbi-button cbi-button-negative', 'type': 'button' }, [ _('Desconectar') ]);
				kick.disabled = !c.btn || c.btn.disabled;
				kick.addEventListener('click', function() { if (c.btn) c.btn.click(); kick.disabled = true; kick.classList.add('spinning'); });
				s.table.appendChild(E('tr', { 'class': 'tr c-wl-client' }, [
					E('td', { 'class': 'td', 'data-title': _('Equipo') }, [
						E('a', { 'class': 'c-wl-cname', 'href': L.url('admin/consola-clients') }, [ name || c.mac ]),
						E('div', { 'class': 'c-wl-cmeta' }, [ name ? c.mac : '', name && c.host && c.host !== '?' && c.host !== name ? ' · ' + c.host : (!name && c.host && c.host !== '?' ? c.host : '') ])
					]),
					E('td', { 'class': 'td', 'data-title': _('Red') }, [ c.ssid ]),
					E('td', { 'class': 'td', 'data-title': _('Señal') }, [
						c.dbm != null ? E('span', {}, [ c.dbm + ' dBm ' ]) : '–',
						exp ? E('span', { 'class': 'c-exp c-exp-' + exp[1] }, [ exp[0] ]) : ''
					]),
					E('td', { 'class': 'td hide-xs', 'data-title': _('Velocidad') }, [ (c.rx || '–') + ' / ' + (c.tx || '–') ]),
					E('td', { 'class': 'td cbi-section-actions' }, [ kick ])
				]));
			});
		});
	}
});

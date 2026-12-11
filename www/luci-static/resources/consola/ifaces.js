'use strict';
'require baseclass';
'require uci';

/*
 * luci-theme-consola — mejoras de Ajustes → Redes → Interfaces (vista estándar de LuCI)
 *
 * No cambia la vista ni la configuración: etiqueta cada fila con su papel y una línea
 * que explica para qué sirve. Las interfaces auxiliares (relés de relayd, enlaces WiFi
 * cliente que usan esos relés, wan6) pasan a un grupo aparte al final; el CSS del tema
 * convierte la tabla en tarjetas.
 */

function list(v) { return v == null ? [] : Array.isArray(v) ? v : String(v).split(/\s+/).filter(Boolean); }

function model() {
	var secs = uci.sections('network', 'interface') || [];
	var wifi = uci.sections('wireless', 'wifi-iface') || [];
	var wanDev = uci.get('network', 'wan', 'device');
	var info = {}, relayOf = {}, staOf = {}, apOf = {};

	wifi.forEach(function(w) {
		if (w.disabled === '1') return;
		list(w.network).forEach(function(n) {
			if (w.mode === 'sta') staOf[n] = w.ssid;
			else if (w.mode === 'ap') (apOf[n] = apOf[n] || []).indexOf(w.ssid) < 0 && apOf[n].push(w.ssid);
		});
	});
	secs.forEach(function(s) {
		if (s.proto !== 'relay') return;
		var nets = list(s.network), up = nets.filter(function(n) { return staOf[n]; })[0];
		nets.forEach(function(n) { relayOf[n] = { relay: s['.name'], up: up, local: nets.filter(function(x) { return x !== up; }) }; });
	});

	secs.forEach(function(s) {
		var n = s['.name'], r = relayOf[n], vm = /\.(\d+)$/.exec(s.device || ''), bits = [];
		if (s.proto === 'relay') {
			var rl = relayOf[list(s.network)[0]] || {};
			info[n] = { aux: true, text: _('Relé: une %s con el enlace %s%s').format((rl.local || []).join(', '), rl.up || '?', s.gateway ? (' ' + _('· puerta de enlace %s').format(s.gateway)) : '') };
			return;
		}
		if (r && r.up === n) {
			info[n] = { aux: true, text: _('Enlace WiFi cliente hacia «%s» · lo usa %s para extender %s').format(staOf[n], r.relay, r.local.join(', ')) };
			return;
		}
		if (n !== 'wan' && wanDev && s.device === wanDev) {
			info[n] = { aux: true, text: _('Misma conexión que wan, para %s').format(s.proto === 'dhcpv6' ? 'IPv6' : s.proto) };
			return;
		}
		if (staOf[n]) bits.push(_('Enlace WiFi cliente hacia «%s»').format(staOf[n]));
		if (vm) bits.push('VLAN ' + vm[1]);
		if (r) bits.push(_('Extendida por relé desde «%s»').format(staOf[r.up] || r.up));
		if (apOf[n]) bits.push('WiFi: ' + apOf[n].join(', '));
		if (n === 'wan') bits.push(_('Puerto de Internet por cable'));
		else if (s.gateway) bits.push(_('Gestión del router · puerta de enlace %s').format(s.gateway));
		info[n] = { aux: false, text: bits.join(' · ') };
	});
	return info;
}

return baseclass.extend({
	__init__: function() {
		var self = this;
		Promise.all([ uci.load('network'), uci.load('wireless') ]).then(function() {
			self.info = model();
			self.scan();
			new MutationObserver(function() { self.scan(); }).observe(document.getElementById('view') || document.body, { childList: true, subtree: true });
		}).catch(function() {});
	},

	scan: function() {
		var sect = document.getElementById('cbi-network-interface');
		var table = sect && sect.querySelector('.cbi-section-table');
		if (!table || !this.info) return;
		var info = this.info, aux = 0, host = table.querySelector('tbody') || table;

		table.querySelectorAll('tr.cbi-section-table-row[data-sid]').forEach(function(tr) {
			var i = info[tr.dataset.sid];
			if (!i) return;
			if (i.aux) aux++;
			if (tr.dataset.cRole) return;
			tr.dataset.cRole = i.aux ? 'aux' : 'main';
			var cell = tr.querySelector('td[data-name="_ifacebox"]');
			if (cell && i.text) cell.appendChild(E('div', { 'class': 'c-if-role' }, [ i.text ]));
		});

		sect.classList.add('c-ifgrid');
		var head = host.querySelector('.c-if-group');
		if (aux && !head)
			host.appendChild(E('div', { 'class': 'c-if-group' }, [
				E('strong', {}, [ _('Interfaces auxiliares') ]),
				E('span', {}, [ _('Relés, enlaces WiFi cliente y conexiones IPv6 que dan servicio a las redes de arriba. Normalmente no hace falta tocarlas.') ])
			]));
		else if (!aux && head)
			head.remove();
	}
});

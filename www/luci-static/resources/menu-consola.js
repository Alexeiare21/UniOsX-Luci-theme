'use strict';
'require baseclass';
'require ui';

/*
 * luci-theme-consola — navegación
 *
 * Construye, a partir del árbol de menú de LuCI (admin/menu):
 *   - el riel de iconos de 50 px (arriba: vistas de monitorización; abajo: Ajustes y Registro)
 *   - el menú secundario de Ajustes (220 px), agrupado según DISENO-TEMA.md §4
 *   - el control segmentado de subpáginas encima del contenido
 *   - el título centrado de la barra superior
 *
 * Cada entrada declara sus subpáginas como [título, ruta bajo admin/]. Una subpágina
 * solo aparece si su nodo existe en el árbol (paquete instalado y ACL concedida);
 * una entrada sin subpáginas disponibles no se dibuja. Las páginas de LuCI que no
 * cubre ningún mapa caen en el grupo "Otros" de Ajustes, para no perder ninguna.
 */

var ICONS = {
	panel:    '<path d="M12 14l4-4"/><path d="M3.34 19a10 10 0 1117.32 0"/>',
	topo:     '<rect x="9" y="2" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="16" y="16" width="6" height="6" rx="1"/><path d="M12 8v4M5 16v-2a2 2 0 012-2h10a2 2 0 012 2v2"/>',
	devices:  '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/>',
	clients:  '<rect x="2" y="4" width="15" height="11" rx="2"/><path d="M7 19h5M9.5 15v4"/><rect x="16" y="10" width="6" height="11" rx="1.5"/>',
	ports:    '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 16v-3h1.5v-2h5v2H16v3z"/>',
	radios:   '<path d="M2 12h3l3-7 4 14 3-7h7"/>',
	traffic:  '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
	settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/>',
	log:      '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
	wifi:     '<path d="M5 12.55a11 11 0 0114 0"/><path d="M1.42 9a16 16 0 0121.16 0"/><path d="M8.53 16.11a6 6 0 016.95 0"/><circle cx="12" cy="20" r=".6" fill="currentColor"/>',
	globe:    '<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5a14.5 14.5 0 010 19M12 2.5a14.5 14.5 0 000 19"/>',
	internet: '<path d="M4 15a8 8 0 0116 0"/><path d="M12 15l3-4"/><circle cx="12" cy="15" r="1.2"/><path d="M3 19h18"/>',
	lock:     '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
	shield:   '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
	route:    '<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19H16a3.5 3.5 0 000-7H8a3.5 3.5 0 010-7h7.5"/>',
	profiles: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><path d="M17.25 3l4 7h-8z"/><circle cx="6.75" cy="17.25" r="3.75"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="3.75"/>',
	cpu:      '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
	pkg:      '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
	archive:  '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 001 1h12a1 1 0 001-1V9M10 13h4"/>',
	key:      '<circle cx="8" cy="15" r="4"/><path d="M10.85 12.15L19 4M18 5l2 2M15 8l2 2"/>',
	palette:  '<path d="M12 22a10 10 0 110-20c5.5 0 10 4 10 9a5 5 0 01-5 5h-2a2 2 0 00-1.5 3.3A1.6 1.6 0 0112 22z"/><circle cx="7.5" cy="10.5" r="1.2" fill="currentColor"/><circle cx="12" cy="7" r="1.2" fill="currentColor"/><circle cx="16.5" cy="10.5" r="1.2" fill="currentColor"/>',
	plug:     '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 01-12 0zM12 17v5"/>',
	more:     '<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>'
};

/* Riel de iconos: parte superior (monitorización) */
var RAIL_TOP = [
	{ id: 'panel',        title: _('Panel'),        icon: 'panel',   tabs: [ [ _('Panel'), 'consola-dashboard' ] ] },
	{ id: 'topologia',    title: _('Topología'),    icon: 'topo',    tabs: [ [ _('Topología'), 'consola-topology' ] ] },
	{ id: 'dispositivos', title: _('Dispositivos'), icon: 'devices', tabs: [ [ _('Dispositivos'), 'consola-devices' ], [ _('Estado del router'), 'status/overview' ] ] },
	{ id: 'clientes',     title: _('Clientes'),     icon: 'clients', tabs: [ [ _('Clientes'), 'consola-clients' ] ] },
	{ id: 'puertos',      title: _('Puertos'),      icon: 'ports',   tabs: [ [ _('Puertos'), 'consola-ports' ], [ 'Switch', 'network/switch' ] ] },
	/* covers: páginas de LuCI que esta entrada sustituye y que no deben aparecer en «Otros» */
	{ id: 'radios',       title: 'Radios',       icon: 'radios',  tabs: [ [ 'Radios', 'consola-radios' ] ], covers: [ 'status/channel_analysis' ] },
	{ id: 'trafico',      title: _('Tráfico'),      icon: 'traffic', tabs: [ [ _('Ancho de banda'), 'status/realtime/bandwidth' ], [ _('Señal WiFi'), 'status/realtime/wireless' ], [ _('Conexiones'), 'status/realtime/connections' ], [ _('Carga'), 'status/realtime/load' ], [ _('Cortafuegos'), 'status/nftables' ], [ _('Cortafuegos (iptables)'), 'status/iptables' ] ] }
];

/* Riel de iconos: parte inferior */
var RAIL_BOTTOM = [
	{ id: 'ajustes',  title: _('Ajustes'),  icon: 'settings', settings: true },
	{ id: 'registro', title: _('Registro'), icon: 'log', tabs: [ [ _('Sistema'), 'status/logs/syslog' ], [ 'Kernel', 'status/logs/dmesg' ], [ _('Procesos'), 'status/processes' ] ] }
];

/* Menú secundario de Ajustes */
var SETTINGS = [
	{ group: _('Red'), items: [
		{ id: 'internet', title: 'Internet', icon: 'internet', tabs: [ [ 'Internet', 'network/internet' ] ] },
		{ id: 'wifi',  title: 'WiFi',  icon: 'wifi',  tabs: [ [ 'WiFi', 'network/consola-wifi' ], [ _('Avanzado'), 'network/wireless' ] ] },
		{ id: 'redes', title: _('Redes'), icon: 'globe', tabs: [ [ 'Interfaces', 'network/network' ], [ 'DHCP', 'network/dhcp' ], [ 'DNS', 'network/dns' ], [ 'Switch', 'network/switch' ] ] }
	] },
	{ group: _('Seguridad y rutas'), items: [
		{ id: 'vpn',       title: 'VPN',          icon: 'lock',   node: 'vpn', tabs: [ [ _('Estado WireGuard'), 'status/wireguard' ] ] },
		{ id: 'seguridad', title: _('Seguridad'),    icon: 'shield', tabs: [ [ _('Zonas'), 'network/firewall/consola' ], [ _('Zonas (avanzado)'), 'network/firewall/zones' ], [ _('Reenvío de puertos'), 'network/firewall/forwards' ], [ _('Reglas de tráfico'), 'network/firewall/rules' ], [ 'NAT', 'network/firewall/snats' ], [ _('Conjuntos IP'), 'network/firewall/ipsets' ], [ _('Reglas personalizadas'), 'network/firewall/custom' ] ] },
		{ id: 'rutas',     title: _('Enrutamiento'), icon: 'route',  tabs: [ [ _('Rutas estáticas'), 'network/routes' ], [ _('Rutas por directiva'), 'services/pbr' ], [ _('Tabla de rutas'), 'status/routes' ], [ _('Diagnóstico'), 'network/diagnostics' ] ] },
		{ id: 'perfiles',  title: _('Perfiles'),     icon: 'profiles', tabs: [ [ _('Límite de velocidad'), 'network/consola-velocidad' ] ] }
	] },
	{ group: _('Servicios'), expand: 'services', items: [] },
	{ group: _('Sistema'), items: [
		{ id: 'sistema',  title: _('Sistema'),           icon: 'cpu',     tabs: [ [ 'General', 'system/system' ], [ _('Arranque'), 'system/startup' ], [ _('Tareas programadas'), 'system/crontab' ], [ 'LED', 'system/leds' ], [ _('Puntos de montaje'), 'system/mounts' ] ] },
		{ id: 'software', title: 'Software',          icon: 'pkg',     tabs: [ [ _('Paquetes'), 'system/package-manager' ], [ _('Actualización asistida'), 'system/attendedsysupgrade/overview' ], [ _('Configuración'), 'system/attendedsysupgrade/configuration' ] ] },
		{ id: 'firmware', title: _('Copias y firmware'), icon: 'archive', tabs: [ [ _('Copia y firmware'), 'system/flash' ], [ _('Reiniciar'), 'system/reboot' ] ] }
	] },
	{ group: _('Administración'), items: [
		{ id: 'acceso',     title: _('Acceso'),     icon: 'key',     tabs: [ [ _('Contraseña'), 'system/admin/password' ], [ 'SSH', 'system/admin/dropbear' ], [ _('Claves SSH'), 'system/admin/sshkeys' ], [ 'HTTP(S)', 'system/admin/uhttpd' ], [ _('Claves del repositorio'), 'system/admin/repokeys' ] ] },
		{ id: 'apariencia', title: _('Apariencia'), icon: 'palette', tabs: [ [ _('Tema'), 'system/consola' ], [ 'UniWRT', 'system/uniwrt' ] ] }
	] }
];

/* rutas que nunca son páginas navegables */
var HIDDEN = /^(logout|menu|translations|ubus|uci)(\/|$)/;

/*
 * Avisos breves («Guardado.», «Desconectado…»): una píldora en el centro de la barra superior que se
 * va sola, en lugar del banner fijo de LuCI. ui.cToast(texto, 'ok' | 'warn' | 'err' | 'info', fijo).
 * Con «fijo» se queda hasta que lo sustituya otro aviso; devuelve el nodo, para ir cambiando su texto.
 * Los avisos 'info' y 'warning' cortos y sin botones que piden las páginas pasan por aquí;
 * los errores ('danger') y los avisos largos o con botones siguen siendo banners.
 */
var toastBox = null;
function toast(msg, kind, fijo) {
	if (!toastBox) {
		toastBox = E('div', { 'class': 'c-toasts', 'role': 'status', 'aria-live': 'polite' });
		document.body.appendChild(toastBox);
	}
	kind = kind || 'ok';
	var ico = { ok: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', warn: '<path d="M12 7.5v6M12 17h.01"/>', err: '<path d="M8 8l8 8M16 8l-8 8"/>', info: '<path d="M12 11v6M12 7.5h.01"/>' }[kind] || '';
	var t = E('div', { 'class': 'c-toast ' + kind }, [ E('span', { 'class': 'c-toast-ico', 'aria-hidden': 'true' }), E('span', {}, [ String(msg) ]) ]);
	t.firstChild.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' + ico + '</svg>';
	/* uno a la vez: el nuevo sustituye al anterior */
	while (toastBox.firstChild) toastBox.removeChild(toastBox.firstChild);
	toastBox.appendChild(t);
	document.body.classList.add('c-toasting');
	var gone = function() { t.classList.remove('show'); window.setTimeout(function() { if (!t.parentNode) return; t.parentNode.removeChild(t); if (!toastBox.firstChild) document.body.classList.remove('c-toasting'); }, 250); };
	window.requestAnimationFrame(function() { t.classList.add('show'); });
	if (fijo) return t;
	t.addEventListener('click', gone);
	window.setTimeout(gone, kind === 'err' ? 6000 : kind === 'warn' ? 4500 : 2800);
	return t;
}

if (!ui.cToast) {
	ui.cToast = toast;
	var addNote = ui.addNotification;
	ui.addNotification = function(title, children /*, ...clases */) {
		var cls = [].slice.call(arguments, 2).join(' ');
		var box = E('div', {}, children);
		var txt = (box.textContent || '').replace(/\s+/g, ' ').trim();
		var plain = !title && txt && txt.length <= 160 && !box.querySelector('button, input, select, textarea, a, pre, ul');
		var kind = /\bwarning\b/.test(cls) ? 'warn' : (!cls || /\b(info|success)\b/.test(cls)) ? 'ok' : null;
		if (plain && kind) { toast(txt, kind); return E('div'); }
		return addNote.apply(ui, arguments);
	};
}

return baseclass.extend({
	__init__: function() {
		ui.menu.load().then(L.bind(this.render, this));
	},

	/* hijos reales de un nodo. ui.menu.getChildren() sustituye los hijos de un
	   alias por los de su destino, lo que oculta p. ej. status/realtime/*. */
	kids: function(node) {
		var out = [];
		for (var k in (node && node.children) || {}) {
			var c = node.children[k];
			if (!c || !c.satisfied) continue;
			c.name = k;
			out.push(c);
		}
		return out.sort(function(a, b) { return (a.order || 0) - (b.order || 0); });
	},

	svg: function(name, cls) {
		var markup = '<svg xmlns="http://www.w3.org/2000/svg" class="' + (cls || 'c-ico') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[name] || ICONS.more) + '</svg>';
		var doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
		return document.importNode(doc.documentElement, true);
	},

	/* árbol → { 'network/wireless': node, ... } con todas las rutas bajo admin/ */
	index: function(root) {
		var map = {}, list = [], self = this;
		(function walk(node, prefix) {
			var kids = self.kids(node);
			for (var i = 0; i < kids.length; i++) {
				var path = prefix ? prefix + '/' + kids[i].name : kids[i].name;
				if (HIDDEN.test(path)) continue;
				map[path] = kids[i];
				list.push(path);
				walk(kids[i], path);
			}
		})(root, '');
		this.nodes = map;
		this.paths = list;
	},

	/* deja solo las subpáginas cuyo nodo existe; devuelve null si no queda ninguna */
	resolve: function(item) {
		var tabs = [];
		for (var i = 0; i < (item.tabs || []).length; i++)
			if (this.nodes[item.tabs[i][1]])
				tabs.push({ title: item.tabs[i][0], path: item.tabs[i][1] });
		if (!tabs.length) return null;
		return Object.assign({}, item, { tabs: tabs });
	},

	/* subpáginas de un nodo cualquiera (VPN, servicios, sobrantes) */
	childTabs: function(path) {
		var node = this.nodes[path];
		if (!node) return [];
		var kids = this.kids(node), tabs = [];
		for (var i = 0; i < kids.length; i++)
			if (kids[i].title)
				tabs.push({ title: _(kids[i].title), path: path + '/' + kids[i].name });
		if (!tabs.length && node.title)
			tabs.push({ title: _(node.title), path: path });
		return tabs;
	},

	build: function() {
		var self = this;
		var pick = function(list) { return list.map(L.bind(self.resolve, self)).filter(Boolean); };

		this.railTop = pick(RAIL_TOP);
		this.railBottom = RAIL_BOTTOM.map(function(it) { return it.settings ? Object.assign({}, it) : self.resolve(it); }).filter(Boolean);

		/* rutas que ya tienen sitio fijo en algún mapa (p. ej. services/pbr en Enrutamiento):
		   no se repiten en los grupos que se rellenan solos */
		var fixed = {};
		RAIL_TOP.concat(RAIL_BOTTOM).concat([].concat.apply([], SETTINGS.map(function(gr) { return gr.items; })))
			.forEach(function(it) { (it.tabs || []).forEach(function(t) { fixed[t[1]] = true; }); });

		this.groups = [];
		for (var g = 0; g < SETTINGS.length; g++) {
			var grp = SETTINGS[g], items = [];

			if (grp.expand) {
				var parent = this.nodes[grp.expand];
				var kids = parent ? self.kids(parent) : [];
				for (var k = 0; k < kids.length; k++) {
					var p = grp.expand + '/' + kids[k].name;
					if (fixed[p]) continue;
					var ct = this.childTabs(p);
					if (ct.length) items.push({ id: 'svc-' + kids[k].name, title: _(kids[k].title || kids[k].name), icon: 'plug', tabs: ct });
				}
			}

			for (var i = 0; i < grp.items.length; i++) {
				var it = grp.items[i];
				if (it.node) {
					/* subpáginas del nodo + las fijas que declare la entrada (si existen) */
					var nt = this.childTabs(it.node), extra = (this.resolve(it) || {}).tabs || [];
					nt = nt.concat(extra.filter(function(t) { return !nt.some(function(x) { return x.path === t.path; }); }));
					if (nt.length) items.push(Object.assign({}, it, { tabs: nt }));
				}
				else {
					var r = this.resolve(it);
					if (r) items.push(r);
				}
			}

			if (items.length) this.groups.push({ group: grp.group, items: items });
		}

		/* páginas que ningún mapa cubre → grupo "Otros" */
		var covered = [];
		var collect = function(items) { items.forEach(function(it) { (it.tabs || []).forEach(function(t) { covered.push(t.path); }); covered.push.apply(covered, it.covers || []); }); };
		collect(this.railTop); collect(this.railBottom);
		this.groups.forEach(function(gr) { collect(gr.items); });

		var isCovered = function(path) {
			for (var i = 0; i < covered.length; i++) {
				var c = covered[i];
				if (path === c || path.indexOf(c + '/') === 0 || c.indexOf(path + '/') === 0) return true;
			}
			return false;
		};

		var extra = [];
		for (var n = 0; n < this.paths.length; n++) {
			var path = this.paths[n], node = this.nodes[path];
			if (!node.title || isCovered(path)) continue;
			if (self.kids(node).length) continue;              /* solo hojas */
			if (/^(status|system|network|services|vpn)$/.test(path)) continue;
			covered.push(path);
			extra.push({ id: 'x-' + path.replace(/\W/g, '-'), title: _(node.title), icon: 'more', tabs: [ { title: _(node.title), path: path } ] });
		}
		if (extra.length) this.groups.push({ group: _('Otros'), items: extra });

		this.settingsItems = [];
		this.groups.forEach(function(gr) { self.settingsItems = self.settingsItems.concat(gr.items); });
	},

	/* entrada y subpágina activas: la ruta de subpágina más larga que contiene la actual */
	locate: function() {
		var cur = (L.env.dispatchpath || []).slice(1).join('/');
		var req = (L.env.requestpath || []).slice(1).join('/');
		var best = null, bestLen = -1;
		var scan = function(items, area) {
			items.forEach(function(it) {
				(it.tabs || []).forEach(function(t) {
					[ cur, req ].forEach(function(p) {
						if ((p === t.path || p.indexOf(t.path + '/') === 0) && t.path.length > bestLen) {
							best = { item: it, tab: t, area: area };
							bestLen = t.path.length;
						}
					});
				});
			});
		};
		scan(this.railTop, 'rail');
		scan(this.railBottom.filter(function(it) { return !it.settings; }), 'rail');
		scan(this.settingsItems, 'settings');
		return best;
	},

	href: function(item) {
		if (item.settings) {
			var first = this.settingsItems[0];
			return first ? L.url('admin', first.tabs[0].path) : L.url('admin');
		}
		return L.url('admin', item.tabs[0].path);
	},

	railLink: function(item, active) {
		var a = E('a', {
			'class': 'c-rail-item' + (active ? ' active' : ''),
			'href': this.href(item),
			'data-tip': item.title,
			'aria-label': item.title
		});
		a.appendChild(this.svg(item.icon));
		return a;
	},

	render: function(tree) {
		var admin = tree && tree.children && tree.children.admin;
		if (!admin) return;

		this.index(admin);
		this.build();

		var here = this.locate();
		var inSettings = here ? here.area === 'settings' : document.body.classList.contains('c-has-side');
		document.body.classList.toggle('c-has-side', inSettings);

		/* riel */
		var top = document.getElementById('c-rail-top'), bottom = document.getElementById('c-rail-bottom');
		if (top && bottom) {
			top.innerHTML = ''; bottom.innerHTML = '';
			for (var i = 0; i < this.railTop.length; i++)
				top.appendChild(this.railLink(this.railTop[i], here && here.item === this.railTop[i]));
			for (var j = 0; j < this.railBottom.length; j++) {
				var it = this.railBottom[j];
				bottom.appendChild(this.railLink(it, it.settings ? inSettings : (here && here.item === it)));
			}
		}

		this.renderSide(here);
		this.renderTabs(here);

		var title = document.getElementById('c-title');
		if (title && here) {
			title.textContent = here.area === 'settings' ? _('Ajustes · %s').format(here.item.title) : here.item.title;
			var host = document.querySelector('.c-site-name');
			document.title = here.item.title + (host ? ' · ' + host.textContent : '');
		}
	},

	renderSide: function(here) {
		var nav = document.getElementById('c-side-nav');
		if (!nav) return;
		nav.innerHTML = '';

		for (var g = 0; g < this.groups.length; g++) {
			var grp = this.groups[g];
			var box = E('div', { 'class': 'c-side-group', 'data-group': grp.group });
			for (var i = 0; i < grp.items.length; i++) {
				var it = grp.items[i];
				var a = E('a', {
					'class': 'c-side-item' + (here && here.item === it ? ' active' : ''),
					'href': L.url('admin', it.tabs[0].path),
					'data-search': (it.title + ' ' + it.tabs.map(function(t) { return t.title; }).join(' ')).toLowerCase()
				}, [ E('span', {}, [ it.title ]) ]);
				a.insertBefore(this.svg(it.icon, 'c-ico c-ico-sm'), a.firstChild);
				box.appendChild(a);
			}
			nav.appendChild(box);
		}

		var filter = document.getElementById('c-side-filter');
		if (filter && !filter.dataset.bound) {
			filter.dataset.bound = '1';
			filter.addEventListener('input', function() {
				var q = filter.value.trim().toLowerCase();
				nav.querySelectorAll('.c-side-group').forEach(function(box) {
					var any = false;
					box.querySelectorAll('.c-side-item').forEach(function(a) {
						var hit = !q || a.dataset.search.indexOf(q) >= 0;
						a.hidden = !hit;
						any = any || hit;
					});
					box.hidden = !any;
				});
			});
			filter.addEventListener('keydown', function(ev) {
				if (ev.key !== 'Enter') return;
				var first = nav.querySelector('.c-side-item:not([hidden])');
				if (first) window.location.href = first.href;
			});
		}
	},

	renderTabs: function(here) {
		var bar = document.getElementById('c-tabs');
		if (!bar) return;
		bar.innerHTML = '';
		if (!here || here.item.tabs.length < 2) return;

		var seg = E('div', { 'class': 'c-seg', 'role': 'tablist' });
		for (var i = 0; i < here.item.tabs.length; i++) {
			var t = here.item.tabs[i];
			seg.appendChild(E('a', {
				'class': 'c-seg-opt' + (t === here.tab ? ' active' : ''),
				'href': L.url('admin', t.path),
				'role': 'tab',
				'aria-selected': t === here.tab ? 'true' : 'false'
			}, [ t.title ]));
		}
		bar.appendChild(seg);
		document.body.classList.add('c-has-tabs');
	}
});

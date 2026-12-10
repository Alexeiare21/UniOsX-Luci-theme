'use strict';
'require view';
'require form';
'require uci';

/*
 * luci-theme-consola — Ajustes → Apariencia → Tema
 *
 * Preferencias del tema, guardadas en /etc/config/luci (sección 'consola') para no
 * necesitar permisos nuevos, y el selector del tema activo (luci.main.mediaurlbase).
 * header.ut las lee en cada página; el acento se previsualiza al momento.
 */

var DEFAULT_ACCENT = '#4797ff';

var SWATCHES = [
	[ '#4797ff', 'Azul' ],
	[ '#22b8cf', 'Cian' ],
	[ '#3cc46b', 'Verde' ],
	[ '#a374ff', 'Violeta' ],
	[ '#ff8a3d', 'Naranja' ],
	[ '#f0508c', 'Rosa' ]
];

function previewAccent(hex) {
	var ok = /^#[0-9a-fA-F]{6}$/.test(hex || '');
	var html = document.documentElement;
	if (!ok) return;
	hex = hex.toLowerCase();
	html.style.setProperty('--c-accent-base', hex);
	var st = document.getElementById('c-accent-preview');
	if (!st) { st = E('style', { 'id': 'c-accent-preview' }); document.head.appendChild(st); }
	if (hex === DEFAULT_ACCENT) {
		html.removeAttribute('data-accent');
		st.textContent = '';
	}
	else {
		html.setAttribute('data-accent', '');
		st.textContent = 'html[data-accent]:not([data-theme="light"]){--c-primary:color-mix(in srgb,' + hex + ' 84%,#000);--c-primary-down:color-mix(in srgb,' + hex + ' 68%,#000)}';
	}
}

function previewMode(mode) {
	var html = document.documentElement;
	var light = mode === 'light' || (mode === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
	html.setAttribute('data-mode', mode);
	html.setAttribute('data-theme', light ? 'light' : 'dark');
}

/* cómo poner la consola en la pantalla de inicio del móvil, para usarla como una app */
function appCard() {
	var installed = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
	var body = E('div');
	var guides = {
		iphone: [ 'iPhone y iPad', [
			[ 'Abre ', E('b', {}, [ location.origin ]), ' en ', E('b', {}, [ 'Safari' ]), '.' ],
			[ 'Toca ', E('b', {}, [ 'Compartir' ]), ' (en algunas versiones está dentro del menú «…»).' ],
			[ 'Elige ', E('b', {}, [ 'Añadir a pantalla de inicio' ]), ' o ', E('b', {}, [ 'Agregar a inicio' ]), '.' ],
			[ 'Si aparece ', E('b', {}, [ 'Abrir como app web' ]), ', déjalo activado, y toca ', E('b', {}, [ 'Añadir' ]), '.' ]
		], null ],
		android: [ 'Android', [
			[ 'Abre ', E('b', {}, [ location.origin ]), ' en ', E('b', {}, [ 'Chrome' ]), '.' ],
			[ 'Abre el menú ', E('b', {}, [ '⋮' ]), ' y elige ', E('b', {}, [ 'Añadir a pantalla de inicio' ]), '.' ]
		], location.protocol === 'https:' ? null : 'Con una dirección http, Android crea un acceso directo que se abre dentro de Chrome.' ]
	};
	var tabs = Object.keys(guides).map(function(k) {
		var b = E('button', { 'type': 'button', 'class': 'c-seg-opt' }, [ guides[k][0] ]);
		b.addEventListener('click', function() { show(k); });
		b.dataset.k = k;
		return b;
	});
	function show(k) {
		tabs.forEach(function(b) {
			b.classList.toggle('active', b.dataset.k === k);
			b.setAttribute('aria-pressed', b.dataset.k === k ? 'true' : 'false');
		});
		L.dom.content(body, [
			E('ol', { 'class': 'c-appsteps' }, guides[k][1].map(function(s) { return E('li', {}, s); })),
			guides[k][2] ? E('p', { 'class': 'c-muted' }, [ guides[k][2] ]) : ''
		]);
	}
	show(/Android/i.test(navigator.userAgent) ? 'android' : 'iphone');

	return E('div', { 'class': 'cbi-section' }, [
		E('h3', {}, [ 'App en el móvil' ]),
		E('div', { 'class': 'c-appcard' }, [
			E('img', { 'class': 'c-appcard-ico', 'src': L.env.media + '/img/icono-180.png', 'alt': '' }),
			E('h4', {}, [ installed ? 'Ya estás usando la consola como app' : 'Pon la consola en la pantalla de inicio' ]),
			E('p', {}, [ installed
				? 'Funciona mientras el móvil esté en una red desde la que se llega a este router.'
				: 'Tendrá su propio icono y se abrirá a pantalla completa. No hay que instalar nada ni caduca, y funciona mientras el móvil esté en una red desde la que se llega a este router.' ]),
			installed ? '' : E('div', { 'class': 'c-seg', 'role': 'group', 'aria-label': 'Tipo de móvil' }, tabs),
			installed ? '' : body
		])
	]);
}

return view.extend({
	load: function() {
		return uci.load('luci').then(function() {
			if (!uci.get('luci', 'consola'))
				uci.add('luci', 'internal', 'consola');
		});
	},

	render: function() {
		var m, s, o;

		m = new form.Map('luci', 'Apariencia',
			'Ajusta el aspecto de la consola. El modo y el color se previsualizan al momento; «Guardar y aplicar» los guarda para todas las páginas.');

		/* ------------------------------------------------ tema activo */
		s = m.section(form.NamedSection, 'main', 'core', 'Tema de la interfaz');
		s.anonymous = true;

		o = s.option(form.ListValue, 'mediaurlbase', 'Tema',
			'Cambia el aspecto de toda la interfaz web. Si eliges otro tema, esta página pasará a verse con él; podrás volver desde Sistema → Sistema → Idioma y estilo.');
		var themes = uci.get('luci', 'themes') || {};
		Object.keys(themes).filter(function(k) { return k.charAt(0) !== '.'; }).sort(function(a, b) {
			return a === 'Consola' ? -1 : b === 'Consola' ? 1 : a.localeCompare(b);
		}).forEach(function(k) {
			o.value(themes[k], k === 'Consola' ? 'Consola (este tema)' : k);
		});
		o.rmempty = false;

		/* ------------------------------------------------ modo */
		s = m.section(form.NamedSection, 'consola', 'internal', 'Modo');
		s.anonymous = true;

		o = s.option(form.ListValue, 'mode', 'Modo de color',
			'«Automático» sigue la preferencia clara u oscura del sistema operativo de cada equipo desde el que entres.');
		o.value('dark', 'Oscuro');
		o.value('light', 'Claro');
		o.value('auto', 'Automático (según el sistema)');
		o.default = 'dark';
		o.onchange = function(ev, section_id, value) { previewMode(value); };

		/* ------------------------------------------------ color */
		s = m.section(form.NamedSection, 'consola', 'internal', 'Color de acento',
			'Se usa en enlaces, elementos activos, selecciones y botones principales.');
		s.anonymous = true;

		o = s.option(form.Value, 'accent', 'Acento');
		o.default = DEFAULT_ACCENT;
		o.placeholder = DEFAULT_ACCENT;
		o.validate = function(id, v) {
			return (!v || /^#[0-9a-fA-F]{6}$/.test(v)) ? true : 'Indica un color con el formato #RRGGBB';
		};
		o.renderWidget = function(section_id, option_index, cfgvalue) {
			var el = form.Value.prototype.renderWidget.apply(this, arguments);
			var input = el.querySelector('input');
			if (!input) return el;
			input.type = 'color';
			input.classList.add('c-color-input');
			if (!input.value) input.value = DEFAULT_ACCENT;

			var mark = function() {
				row.querySelectorAll('.c-swatch').forEach(function(b) {
					b.classList.toggle('active', b.dataset.color === input.value.toLowerCase());
				});
			};
			var pick = function(hex) {
				input.value = hex;
				previewAccent(hex);
				mark();
				input.dispatchEvent(new Event('blur'));      /* avisa al formulario del cambio */
			};
			var row = E('div', { 'class': 'c-swatches', 'role': 'radiogroup', 'aria-label': 'Colores predefinidos' }, SWATCHES.map(function(sw) {
				var b = E('button', {
					'type': 'button', 'class': 'c-swatch', 'data-color': sw[0],
					'title': sw[1], 'aria-label': sw[1], 'style': 'background:' + sw[0]
				});
				b.addEventListener('click', function() { pick(sw[0]); });
				return b;
			}));
			input.addEventListener('input', function() { previewAccent(input.value); mark(); });
			input.addEventListener('change', function() { input.dispatchEvent(new Event('blur')); });

			var reset = E('button', { 'type': 'button', 'class': 'btn cbi-button c-swatch-reset' }, [ 'Restablecer' ]);
			reset.addEventListener('click', function() { pick(DEFAULT_ACCENT); });

			mark();
			return E('div', { 'class': 'c-accent-pick' }, [ row, E('div', { 'class': 'c-accent-custom' }, [ el, E('span', { 'class': 'c-muted' }, [ 'Personalizado' ]), reset ]) ]);
		};

		/* ------------------------------------------------ disposición */
		s = m.section(form.NamedSection, 'consola', 'internal', 'Disposición');
		s.anonymous = true;

		o = s.option(form.ListValue, 'density', 'Densidad',
			'«Compacta» reduce el espacio vertical de tablas, listas y formularios para ver más filas a la vez.');
		o.value('normal', 'Normal');
		o.value('compact', 'Compacta');
		o.default = 'normal';

		o = s.option(form.ListValue, 'motion', 'Animaciones',
			'«Reducidas» quita las transiciones del menú, los paneles y los botones.');
		o.value('auto', 'Normales');
		o.value('reduced', 'Reducidas');
		o.default = 'auto';

		/* ------------------------------------------------ datos en vivo */
		s = m.section(form.NamedSection, 'consola', 'internal', 'Datos en vivo');
		s.anonymous = true;

		o = s.option(form.ListValue, 'refresh', 'Actualizar cada',
			'Cada cuánto piden datos al router las vistas Dispositivos, Clientes y Puertos mientras están abiertas. Un intervalo mayor descarga al router.');
		o.value('3', '3 segundos');
		o.value('5', '5 segundos');
		o.value('10', '10 segundos');
		o.value('30', '30 segundos');
		o.default = '5';

		return m.render().then(function(node) {
			node.appendChild(appCard());
			return node;
		});
	}
});

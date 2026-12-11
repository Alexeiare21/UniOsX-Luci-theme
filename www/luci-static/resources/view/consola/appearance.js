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
	[ '#4797ff', _('Azul') ],
	[ '#22b8cf', _('Cian') ],
	[ '#3cc46b', _('Verde') ],
	[ '#a374ff', _('Violeta') ],
	[ '#ff8a3d', _('Naranja') ],
	[ '#f0508c', _('Rosa') ]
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
		iphone: [ _('iPhone y iPad'), [
			[ _('Abre') + ' ', E('b', {}, [ location.origin ]), ' ' + _('en') + ' ', E('b', {}, [ 'Safari' ]), '.' ],
			[ _('Toca') + ' ', E('b', {}, [ _('Compartir') ]), ' ' + _('(en algunas versiones está dentro del menú «…»).') ],
			[ _('Elige') + ' ', E('b', {}, [ _('Añadir a pantalla de inicio') ]), ' ' + _('o') + ' ', E('b', {}, [ _('Agregar a inicio') ]), '.' ],
			[ _('Si aparece') + ' ', E('b', {}, [ _('Abrir como app web') ]), _(', déjalo activado, y toca') + ' ', E('b', {}, [ _('Añadir') ]), '.' ]
		], null ],
		android: [ 'Android', [
			[ _('Abre') + ' ', E('b', {}, [ location.origin ]), ' ' + _('en') + ' ', E('b', {}, [ 'Chrome' ]), '.' ],
			[ _('Abre el menú') + ' ', E('b', {}, [ '⋮' ]), ' ' + _('y elige') + ' ', E('b', {}, [ _('Añadir a pantalla de inicio') ]), '.' ]
		], location.protocol === 'https:' ? null : _('Con una dirección http, Android crea un acceso directo que se abre dentro de Chrome.') ]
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
		E('h3', {}, [ _('App en el móvil') ]),
		E('div', { 'class': 'c-appcard' }, [
			E('img', { 'class': 'c-appcard-ico', 'src': L.env.media + '/img/icono-180.png', 'alt': '' }),
			E('h4', {}, [ installed ? _('Ya estás usando la consola como app') : _('Pon la consola en la pantalla de inicio') ]),
			E('p', {}, [ installed
				? _('Funciona mientras el móvil esté en una red desde la que se llega a este router.')
				: _('Tendrá su propio icono y se abrirá a pantalla completa. No hay que instalar nada ni caduca, y funciona mientras el móvil esté en una red desde la que se llega a este router.') ]),
			installed ? '' : E('div', { 'class': 'c-seg', 'role': 'group', 'aria-label': _('Tipo de móvil') }, tabs),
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

		m = new form.Map('luci', _('Apariencia'),
			_('Ajusta el aspecto de la consola. El modo y el color se previsualizan al momento; «Guardar y aplicar» los guarda para todas las páginas.'));

		/* ------------------------------------------------ tema activo */
		s = m.section(form.NamedSection, 'main', 'core', _('Tema de la interfaz'));
		s.anonymous = true;

		o = s.option(form.ListValue, 'mediaurlbase', _('Tema'),
			_('Cambia el aspecto de toda la interfaz web. Si eliges otro tema, esta página pasará a verse con él; podrás volver desde Sistema → Sistema → Idioma y estilo.'));
		var themes = uci.get('luci', 'themes') || {};
		Object.keys(themes).filter(function(k) { return k.charAt(0) !== '.'; }).sort(function(a, b) {
			return a === 'Consola' ? -1 : b === 'Consola' ? 1 : a.localeCompare(b);
		}).forEach(function(k) {
			o.value(themes[k], k === 'Consola' ? _('Consola (este tema)') : k);
		});
		o.rmempty = false;

		/* idioma: el mismo ajuste que Sistema → Sistema → Idioma y estilo */
		o = s.option(form.ListValue, 'lang', _('Idioma'),
			_('La consola está en español y en inglés. Los textos propios de LuCI necesitan además su paquete de idioma (luci-i18n).'));
		var langs = Object.assign({}, uci.get('luci', 'languages'), { es: 'Español', en: 'English' });
		o.value('auto', _('Automático (según el navegador)'));
		Object.keys(langs).filter(function(k) { return k.charAt(0) !== '.'; }).forEach(function(k) { o.value(k, langs[k]); });
		o.default = 'auto';
		o.rmempty = false;

		/* ------------------------------------------------ modo */
		s = m.section(form.NamedSection, 'consola', 'internal', _('Modo'));
		s.anonymous = true;

		o = s.option(form.ListValue, 'mode', _('Modo de color'),
			_('«Automático» sigue la preferencia clara u oscura del sistema operativo de cada equipo desde el que entres.'));
		o.value('dark', _('Oscuro'));
		o.value('light', _('Claro'));
		o.value('auto', _('Automático (según el sistema)'));
		o.default = 'dark';
		o.onchange = function(ev, section_id, value) { previewMode(value); };

		/* ------------------------------------------------ color */
		s = m.section(form.NamedSection, 'consola', 'internal', _('Color de acento'),
			_('Se usa en enlaces, elementos activos, selecciones y botones principales.'));
		s.anonymous = true;

		o = s.option(form.Value, 'accent', _('Acento'));
		o.default = DEFAULT_ACCENT;
		o.placeholder = DEFAULT_ACCENT;
		o.validate = function(id, v) {
			return (!v || /^#[0-9a-fA-F]{6}$/.test(v)) ? true : _('Indica un color con el formato #RRGGBB');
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
			var row = E('div', { 'class': 'c-swatches', 'role': 'radiogroup', 'aria-label': _('Colores predefinidos') }, SWATCHES.map(function(sw) {
				var b = E('button', {
					'type': 'button', 'class': 'c-swatch', 'data-color': sw[0],
					'title': sw[1], 'aria-label': sw[1], 'style': 'background:' + sw[0]
				});
				b.addEventListener('click', function() { pick(sw[0]); });
				return b;
			}));
			input.addEventListener('input', function() { previewAccent(input.value); mark(); });
			input.addEventListener('change', function() { input.dispatchEvent(new Event('blur')); });

			var reset = E('button', { 'type': 'button', 'class': 'btn cbi-button c-swatch-reset' }, [ _('Restablecer') ]);
			reset.addEventListener('click', function() { pick(DEFAULT_ACCENT); });

			mark();
			return E('div', { 'class': 'c-accent-pick' }, [ row, E('div', { 'class': 'c-accent-custom' }, [ el, E('span', { 'class': 'c-muted' }, [ _('Personalizado') ]), reset ]) ]);
		};

		/* ------------------------------------------------ disposición */
		s = m.section(form.NamedSection, 'consola', 'internal', _('Disposición'));
		s.anonymous = true;

		o = s.option(form.ListValue, 'density', _('Densidad'),
			_('«Compacta» reduce el espacio vertical de tablas, listas y formularios para ver más filas a la vez.'));
		o.value('normal', 'Normal');
		o.value('compact', _('Compacta'));
		o.default = 'normal';

		o = s.option(form.ListValue, 'motion', _('Animaciones'),
			_('«Reducidas» quita las transiciones del menú, los paneles y los botones.'));
		o.value('auto', _('Normales'));
		o.value('reduced', _('Reducidas'));
		o.default = 'auto';

		/* ------------------------------------------------ datos en vivo */
		s = m.section(form.NamedSection, 'consola', 'internal', _('Datos en vivo'));
		s.anonymous = true;

		o = s.option(form.ListValue, 'refresh', _('Actualizar cada'),
			_('Cada cuánto piden datos al router las vistas Dispositivos, Clientes y Puertos mientras están abiertas. Un intervalo mayor descarga al router.'));
		o.value('3', _('3 segundos'));
		o.value('5', _('5 segundos'));
		o.value('10', _('10 segundos'));
		o.value('30', _('30 segundos'));
		o.default = '5';

		return m.render().then(function(node) {
			node.appendChild(appCard());
			return node;
		});
	}
});

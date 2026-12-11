'use strict';
'require baseclass';

/*
 * luci-theme-consola — piezas comunes de las ayudas en lenguaje sencillo
 * (consola.ifhelp para Redes/WiFi y consola.vpnhelp para VPN y rutas por directiva).
 *
 *   subtitle(row, texto)          subtítulo bajo el título de un campo de LuCI
 *   choiceField(row, MAPA, sub)   recuadro con la opción elegida + guía «¿Cuál elijo?»
 *   intro(clase, título, partes)  recuadro de introducción (texto, listas de pasos…)
 *   chips(field, items, onPick)   fila de botones pequeños para añadir valores a un campo
 *   rowName(row)                  nombre del campo (data-name o, en páginas Lua, el final del id)
 *
 * MAPA: { valor: { name, tag, what, when } }. Las opciones del <select> que no estén en el
 * mapa se quedan sin explicación pero siguen funcionando.
 */

return baseclass.extend({
	subtitle: function(row, text) {
		if (!row || !text || row.querySelector('.c-ifh-sub')) return;
		var title = row.querySelector('.cbi-value-title');
		if (title) title.appendChild(E('span', { 'class': 'c-ifh-sub' }, [ text ]));
	},

	rowName: function(row, names) {
		if (row.dataset.name) return row.dataset.name;
		var id = row.id || '';
		for (var i = 0; i < (names || []).length; i++)
			if (id.slice(-(names[i].length + 1)) === '-' + names[i]) return names[i];
		return null;
	},

	choiceField: function(row, MAP, sub) {
		if (!row || row.dataset.cIfh) return;
		var sel = row.querySelector('select');
		var field = row.querySelector('.cbi-value-field');
		if (!sel || !field) return;
		row.dataset.cIfh = '1';
		this.subtitle(row, sub);

		var map = typeof MAP === 'function' ? MAP : function(v) { return MAP[v]; };
		var box = E('div', { 'class': 'c-ifh-box' });
		var guide = E('details', { 'class': 'c-ifh-guide' }, [ E('summary', {}, [ _('¿Cuál elijo? Ver todas las opciones') ]) ]);
		var list = E('div', { 'class': 'c-ifh-list' });
		guide.appendChild(list);

		var paint = function() {
			var p = map(sel.value, sel.options[sel.selectedIndex]);
			box.innerHTML = '';
			list.querySelectorAll('[data-v]').forEach(function(b) { b.classList.toggle('active', b.dataset.v === sel.value); });
			if (!p) { box.hidden = true; return; }
			box.hidden = false;
			box.appendChild(E('div', { 'class': 'c-ifh-box-head' }, [ E('strong', {}, [ p.name ]), p.tag ? E('span', { 'class': 'c-ifh-tag' }, [ p.tag ]) : '' ]));
			if (p.what) box.appendChild(E('p', {}, [ p.what ]));
			if (p.when) box.appendChild(E('p', { 'class': 'c-ifh-when' }, [ p.when ]));
			if (p.warn) box.appendChild(E('p', { 'class': 'c-ifh-warn' }, [ p.warn ]));
		};

		Array.prototype.forEach.call(sel.options, function(o) {
			var p = map(o.value, o);
			if (!p) return;
			var item = E('button', { 'type': 'button', 'class': 'c-ifh-item', 'data-v': o.value }, [
				E('span', { 'class': 'c-ifh-item-head' }, [ E('strong', {}, [ p.name || o.text ]), p.tag ? E('span', { 'class': 'c-ifh-tag' }, [ p.tag ]) : '' ]),
				E('span', {}, [ p.what || '' ])
			]);
			item.addEventListener('click', function() {
				if (sel.disabled) return;
				sel.value = o.value;
				sel.dispatchEvent(new Event('change', { bubbles: true }));
				paint();
			});
			list.appendChild(item);
		});

		sel.addEventListener('change', paint);
		field.appendChild(box);
		if (list.children.length > 1) field.appendChild(guide);
		paint();
	},

	/* partes: cadenas (párrafos), { steps: [[título, texto], …] }, { warn: texto }, { note: texto } o nodos */
	intro: function(cls, title, parts) {
		var box = E('div', { 'class': 'c-ifh-intro ' + (cls || '') });
		if (title) box.appendChild(E('strong', {}, [ title ]));
		(parts || []).forEach(function(p) {
			if (typeof p === 'string') box.appendChild(E('span', {}, [ p ]));
			else if (p && p.steps) box.appendChild(E('ol', { 'class': 'c-ifh-steps' }, p.steps.map(function(s) {
				return E('li', {}, [ E('b', {}, [ s[1] ? s[0] + ':' : s[0] ]), s[1] ? E('span', {}, [ s[1] ]) : '' ]);
			})));
			else if (p && p.cols) box.appendChild(E('div', { 'class': 'c-ifh-cols' }, p.cols.map(function(c) {
				return E('div', { 'class': 'c-ifh-col' }, [ E('b', {}, [ c[0] ]), E('ol', { 'class': 'c-ifh-steps' }, c[1].map(function(t) { return E('li', {}, [ t ]); })) ]);
			})));
			else if (p && p.warn) box.appendChild(E('p', { 'class': 'c-ifh-warn' }, [ p.warn ]));
			else if (p && p.note) box.appendChild(E('p', { 'class': 'c-ifh-when' }, [ p.note ]));
			else if (p) box.appendChild(p);
		});
		return box;
	},

	/* items: [{ label, value, hint }]; onPick(value) */
	chips: function(title, items, onPick) {
		var wrap = E('div', { 'class': 'c-ifh-chips' }, [ E('span', { 'class': 'c-ifh-chips-t' }, [ title ]) ]);
		items.forEach(function(it) {
			var b = E('button', { 'type': 'button', 'class': 'c-ifh-chip', 'title': it.hint || it.value }, [ it.label ]);
			b.addEventListener('click', function() { onPick(it.value, it); });
			wrap.appendChild(b);
		});
		return wrap;
	},

	/* añade un valor a un campo de texto con valores separados por espacios */
	appendToken: function(input, value) {
		if (!input || !value) return;
		var parts = input.value.split(/\s+/).filter(Boolean);
		if (parts.indexOf(value) < 0) parts.push(value);
		input.value = parts.join(' ');
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new Event('change', { bubbles: true }));
		input.dispatchEvent(new Event('blur', { bubbles: true }));
	}
});

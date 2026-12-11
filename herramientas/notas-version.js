#!/usr/bin/env node
// Notas de una versión para su página en Releases, sacadas de CHANGELOG.md.
//
//   node herramientas/notas-version.js 1.0.23          → imprime los cambios de esa versión
//   node herramientas/notas-version.js 1.0.23 --check  → solo comprueba que la entrada existe
//   node herramientas/notas-version.js 1.0.23 --base https://raw.githubusercontent.com/<repo>/v1.0.23/
//
// Busca el encabezado «## X.Y.Z — …» o un rango «## A – X.Y.Z · …» que termine en esa versión,
// y devuelve todo lo que hay debajo hasta la siguiente entrada o la línea «---».
//
// Las capturas se enlazan en CHANGELOG.md con rutas relativas (docs/capturas/…), que funcionan en el
// repositorio; para la página de Releases se convierten en direcciones completas con --base
// (por defecto, la rama main del repositorio).
'use strict';

const fs = require('fs');
const path = require('path');

const BASE = 'https://raw.githubusercontent.com/Alexeiare21/luci-theme-consola/main/';
const RE_SRC = /(\bsrc=")(?!https?:|\/)([^"]+)"/g;
const RE_LINK = /(\]\()(?!https?:|#|\/)([^)\s]+)\)/g;

function notas(ver, texto) {
	const lineas = texto.replace(/\r\n/g, '\n').split('\n');
	const esc = ver.replace(/\./g, '\\.');
	const cab = new RegExp('^## (?:\\S+ [–-] )?' + esc + '(?:\\s|$)');
	const ini = lineas.findIndex(l => cab.test(l));
	if (ini < 0) return null;
	let fin = lineas.length;
	for (let i = ini + 1; i < lineas.length; i++)
		if (/^## /.test(lineas[i]) || /^---\s*$/.test(lineas[i])) { fin = i; break; }
	const titulo = lineas[ini].replace(/^## /, '');
	const cuerpo = lineas.slice(ini + 1, fin).join('\n').trim();
	return cuerpo ? { titulo, cuerpo } : null;
}

// docs/… → dirección completa, en <img src="…">, en ![](…) y en enlaces [](…)
function absolutas(md, base) {
	if (!base.endsWith('/')) base += '/';
	const abs = p => base + p.replace(/^\.\//, '');
	return md
		.replace(RE_SRC, (m, a, p) => a + abs(p) + '"')
		.replace(RE_LINK, (m, a, p) => a + abs(p) + ')');
}

// rutas locales que usa la entrada (para comprobar que los archivos existen)
function rutas(md) {
	const out = [];
	for (const re of [RE_SRC, RE_LINK])
		for (const m of md.matchAll(re)) out.push(m[2].replace(/^\.\//, ''));
	return out;
}

module.exports = notas;
module.exports.absolutas = absolutas;
module.exports.rutas = rutas;

if (require.main === module) {
	const ver = process.argv[2];
	if (!/^\d+\.\d+\.\d+$/.test(ver || '')) {
		console.error('uso: node herramientas/notas-version.js X.Y.Z [--check] [--base URL]');
		process.exit(2);
	}
	const r = notas(ver, fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8'));
	if (!r) {
		console.error(`CHANGELOG.md no tiene una entrada para la versión ${ver}`);
		process.exit(1);
	}
	if (!process.argv.includes('--check')) {
		const i = process.argv.indexOf('--base');
		const base = i > 0 && process.argv[i + 1] ? process.argv[i + 1] : BASE;
		process.stdout.write(`## Novedades · ${r.titulo}\n\n${absolutas(r.cuerpo, base)}\n`);
	}
}

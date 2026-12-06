#!/usr/bin/env node
// Notas de una versión para su página en Releases, sacadas de CHANGELOG.md.
//
//   node herramientas/notas-version.js 1.0.23          → imprime los cambios de esa versión
//   node herramientas/notas-version.js 1.0.23 --check  → solo comprueba que la entrada existe
//
// Busca el encabezado «## X.Y.Z — …» o un rango «## A – X.Y.Z · …» que termine en esa versión,
// y devuelve todo lo que hay debajo hasta la siguiente entrada o la línea «---».
'use strict';

const fs = require('fs');
const path = require('path');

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

module.exports = notas;

if (require.main === module) {
	const ver = process.argv[2];
	if (!/^\d+\.\d+\.\d+$/.test(ver || '')) {
		console.error('uso: node herramientas/notas-version.js X.Y.Z [--check]');
		process.exit(2);
	}
	const r = notas(ver, fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8'));
	if (!r) {
		console.error(`CHANGELOG.md no tiene una entrada para la versión ${ver}`);
		process.exit(1);
	}
	if (!process.argv.includes('--check'))
		process.stdout.write(`## Novedades · ${r.titulo}\n\n${r.cuerpo}\n`);
}

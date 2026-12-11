// Comprobaciones rápidas antes de publicar (las ejecuta GitHub Actions en cada subida):
//   node herramientas/comprobar.js
// 1. sintaxis de todos los .js de LuCI (se cargan como cuerpo de función, por eso admiten «return»)
// 2. que todos los .json se puedan leer
// 3. que todos los textos tengan su traducción en po/en.po (node herramientas/idiomas.js)
// 4. que www/.../cascade.css esté generado con la versión actual de src/*.css (node build.js)
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..');
let fallos = 0;

function recorrer(dir, fn) {
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		if (e.name.startsWith('.') || e.name === 'node_modules') continue;
		const p = path.join(dir, e.name);
		e.isDirectory() ? recorrer(p, fn) : fn(p);
	}
}

recorrer(path.join(raiz, 'www'), p => {
	if (p.endsWith('.js')) {
		try { new Function(fs.readFileSync(p, 'utf8')); }
		catch (e) { fallos++; console.error('JS  ✗', path.relative(raiz, p), '→', e.message); }
	}
});
recorrer(path.join(raiz, 'usr'), p => {
	if (p.endsWith('.json')) {
		try { JSON.parse(fs.readFileSync(p, 'utf8')); }
		catch (e) { fallos++; console.error('JSON ✗', path.relative(raiz, p), '→', e.message); }
	}
});
for (const f of ['oui.json', 'manifest.json']) {
	try { JSON.parse(fs.readFileSync(path.join(raiz, 'www/luci-static/consola', f), 'utf8')); }
	catch (e) { fallos++; console.error('JSON ✗', f, '→', e.message); }
}

const css = path.join(raiz, 'www/luci-static/consola/css/cascade.css');
const antes = fs.readFileSync(css, 'utf8');
require('child_process').execFileSync(process.execPath, [path.join(raiz, 'build.js')], { stdio: 'ignore' });
if (fs.readFileSync(css, 'utf8') !== antes) {
	fallos++;
	console.error('CSS ✗ cascade.css no estaba al día: ejecuta «node build.js» y vuelve a subir');
}

for (const m of require('./idiomas.js')()) { fallos++; console.error('Idiomas ✗', m); }

const ver = fs.readFileSync(path.join(raiz, 'usr/share/ucode/luci/template/themes/consola/version'), 'utf8').trim();
if (!/^\d+\.\d+\.\d+$/.test(ver)) { fallos++; console.error('Versión ✗', JSON.stringify(ver)); }

// cada versión publica sus cambios en Releases a partir de CHANGELOG.md
const notas = require('./notas-version.js');
const entrada = notas(ver, fs.readFileSync(path.join(raiz, 'CHANGELOG.md'), 'utf8'));
if (!entrada) {
	fallos++;
	console.error(`CHANGELOG ✗ falta la entrada «## ${ver} — …» con los cambios de esta versión`);
} else {
	// las capturas y enlaces locales de la entrada tienen que estar en el repositorio
	for (const r of notas.rutas(entrada.cuerpo))
		if (!fs.existsSync(path.join(raiz, r))) { fallos++; console.error(`CHANGELOG ✗ ${ver} enlaza ${r}, que no existe`); }
}

console.log(fallos ? `${fallos} problema(s)` : `todo correcto (versión ${ver})`);
process.exit(fallos ? 1 : 0);

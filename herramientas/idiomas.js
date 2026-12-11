// Traducción al inglés: de po/en.po (español → inglés) a www/luci-static/consola/i18n/en.js
//   node herramientas/idiomas.js
// Los textos se escriben en español en el código, con _('…'). LuCI busca cada uno en window.TR por
// su huella (función sfh de cbi.js); en.js añade ahí los que falten. La usa también comprobar.js.
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..');
const PO = path.join(raiz, 'po/en.po'), JS = path.join(raiz, 'www/luci-static/consola/i18n/en.js');

/* huella de LuCI (modules/luci-base/htdocs/luci-static/resources/cbi.js, Apache-2.0) */
function s8(bytes,off){const n=bytes[off];return(n>0x7F)?(n-256)>>>0:n;}
function u16(bytes,off){return((bytes[off+1]<<8)+bytes[off])>>>0;}
function sfh(s){if(s===null||s.length===0)
return null;const bytes=[];for(let i=0;i<s.length;i++){let ch=s.charCodeAt(i);if(ch>=0xD800&&ch<=0xDBFF&&i+1<s.length){const next=s.charCodeAt(i+1);if(next>=0xDC00&&next<=0xDFFF){ch=0x10000+((ch-0xD800)<<10)+(next-0xDC00);i++;}}
if(ch<=0x7F)
bytes.push(ch);else if(ch<=0x7FF)
bytes.push(((ch>>>6)&0x1F)|0xC0,(ch&0x3F)|0x80);else if(ch<=0xFFFF)
bytes.push(((ch>>>12)&0x0F)|0xE0,((ch>>>6)&0x3F)|0x80,(ch&0x3F)|0x80);else if(ch<=0x10FFFF)
bytes.push(((ch>>>18)&0x07)|0xF0,((ch>>>12)&0x3F)|0x80,((ch>>6)&0x3F)|0x80,(ch&0x3F)|0x80);}
if(!bytes.length)
return null;let hash=(bytes.length>>>0);let len=(bytes.length>>>2);let off=0,tmp;while(len--){hash+=u16(bytes,off);tmp=((u16(bytes,off+2)<<11)^hash)>>>0;hash=((hash<<16)^tmp)>>>0;hash+=hash>>>11;off+=4;}
switch((bytes.length&3)>>>0){case 3:hash+=u16(bytes,off);hash=(hash^(hash<<16))>>>0;hash=(hash^(s8(bytes,off+2)<<18))>>>0;hash+=hash>>>11;break;case 2:hash+=u16(bytes,off);hash=(hash^(hash<<11))>>>0;hash+=hash>>>17;break;case 1:hash+=s8(bytes,off);hash=(hash^(hash<<10))>>>0;hash+=hash>>>1;break;}
hash=(hash^(hash<<3))>>>0;hash+=hash>>>5;hash=(hash^(hash<<4))>>>0;hash+=hash>>>17;hash=(hash^(hash<<25))>>>0;hash+=hash>>>6;return(0x100000000+hash).toString(16).slice(1);}

const limpia = s => s.trim().replace(/[ \t\n]+/g, ' ');

function leePo(txt) {
	const d = new Map();
	let id = null, campo = null, o = {};
	const cierra = () => { if (o.msgid) d.set(o.msgid, o.msgstr || ''); o = {}; };
	for (const l of txt.split(/\r?\n/)) {
		const m = /^(?:(msgid|msgstr) )?(".*")$/.exec(l);
		if (!m) continue;
		if (m[1]) { if (m[1] === 'msgid') cierra(); campo = m[1]; o[campo] = ''; }
		o[campo] += JSON.parse(m[2]);
	}
	cierra();
	return d;
}

/* textos que el código pasa por _(): { texto: [archivos] } */
function delCodigo() {
	const r = new Map(), base = path.join(raiz, 'www/luci-static/resources');
	(function mira(dir) {
		for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
			const p = path.join(dir, e.name);
			if (e.isDirectory()) mira(p);
			else if (p.endsWith('.js') && /consola/.test(path.relative(base, p)))
				for (const m of fs.readFileSync(p, 'utf8').matchAll(/(?<![\w$.])_\(\s*('(?:[^'\\]|\\.)*')/g)) {
					const t = new Function('return ' + m[1])();
					if (!r.has(t)) r.set(t, []);
					r.get(t).push(path.relative(raiz, p).replace(/\\/g, '/'));
				}
		}
	})(base);
	/* textos que llegan del router y se traducen al mostrarlos */
	for (const t of fs.readFileSync(path.join(raiz, 'po/otros.txt'), 'utf8').split(/\r?\n/))
		if (t && t[0] !== '#' && !r.has(t)) r.set(t, [ 'po/otros.txt' ]);
	return r;
}

function genera(po) {
	const t = {};
	for (const [ es, en ] of po) if (en) t[sfh(limpia(es))] = en;
	return '/* Generado con «node herramientas/idiomas.js» a partir de po/en.po: no editar a mano. */\n' +
		'(function(t){var d=window.TR=window.TR||{};for(var k in t)if(!d[k])d[k]=t[k];window.C_EN=true})(' +
		JSON.stringify(t).replace(/","/g, '",\n"') + ');\n';
}

/* devuelve la lista de problemas; escribe = true regenera en.js */
module.exports = function(escribe) {
	const po = leePo(fs.readFileSync(PO, 'utf8')), cod = delCodigo(), mal = [];
	const huecos = s => (s.match(/%[sd]/g) || []).length;
	for (const [ t, f ] of cod) if (!po.get(t)) mal.push(`falta traducir «${t}» (${f[0]})`);
	for (const [ t, en ] of po) {
		if (!cod.has(t)) mal.push(`sobra «${t}»: ya no se usa`);
		else if (huecos(t) !== huecos(en)) mal.push(`«${t}» no lleva los mismos %s que su traducción`);
	}
	const js = genera(po);
	if (escribe) { fs.mkdirSync(path.dirname(JS), { recursive: true }); fs.writeFileSync(JS, js); }
	else if (!fs.existsSync(JS) || fs.readFileSync(JS, 'utf8').replace(/\r\n/g, '\n') !== js) mal.push('en.js no está al día: ejecuta «node herramientas/idiomas.js» y vuelve a subir');
	return mal;
};
module.exports.delCodigo = delCodigo;

if (require.main === module) {
	const mal = module.exports(true);
	mal.forEach(m => console.error('✗', m));
	console.log(mal.length ? `${mal.length} problema(s)` : 'en.js generado');
	process.exit(mal.length ? 1 : 0);
}

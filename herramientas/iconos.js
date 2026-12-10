// Genera los iconos PNG de la app (pantalla de inicio del móvil) con la misma marca que consola.svg:
//   node herramientas/iconos.js
// iOS no admite SVG como icono y recorta él las esquinas, por eso el fondo llega hasta el borde.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const dir = path.join(__dirname, '..', 'www/luci-static/consola/img');
const FONDO = [0x14, 0x14, 0x15], MARCA = [0x47, 0x97, 0xff];
const R = 8.5 / 32, ANCHO = 2.6 / 32, PUNTO = 3 / 32;      // medidas de consola.svg

const tabla = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = 0xffffffff; for (const x of b) c = tabla[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function trozo(tipo, datos) {
	const t = Buffer.concat([Buffer.from(tipo), datos]), l = Buffer.alloc(4), c = Buffer.alloc(4);
	l.writeUInt32BE(datos.length); c.writeUInt32BE(crc(t));
	return Buffer.concat([l, t, c]);
}
function png(n) {
	const filas = Buffer.alloc(n * (n * 3 + 1)), px = 1 / n;
	for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
		const d = Math.hypot((x + .5) / n - .5, (y + .5) / n - .5);
		// cuánto del píxel cubre la marca (borde suavizado)
		const cubre = b => Math.max(0, Math.min(1, .5 - b / px));
		const a = Math.max(cubre(Math.abs(d - R) - ANCHO / 2), cubre(d - PUNTO));
		for (let i = 0; i < 3; i++) filas[y * (n * 3 + 1) + 1 + x * 3 + i] = Math.round(FONDO[i] + (MARCA[i] - FONDO[i]) * a);
	}
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr[8] = 8; ihdr[9] = 2;
	return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), trozo('IHDR', ihdr), trozo('IDAT', zlib.deflateSync(filas, { level: 9 })), trozo('IEND', Buffer.alloc(0))]);
}
for (const n of [180, 192, 512]) {
	fs.writeFileSync(path.join(dir, `icono-${n}.png`), png(n));
	console.log(`icono-${n}.png`);
}

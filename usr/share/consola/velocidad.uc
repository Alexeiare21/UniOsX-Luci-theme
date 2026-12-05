// luci-theme-consola — límites de velocidad por perfil (Ajustes → Perfiles → Límite de velocidad)
//
//   ucode /usr/share/consola/velocidad.uc aplicar   genera las reglas y recarga el cortafuegos
//   ucode /usr/share/consola/velocidad.uc estado    contadores y clientes medidos (JSON)
//
// Ajustes en /etc/config/consola:
//
//   config velocidad 'velocidad'
//       option activo '1'                  # 0 = ningún límite, aunque haya perfiles
//
//   config velperfil 'vp_plan4'
//       option id '2'                      # número fijo del perfil (marca de conexión)
//       option nombre 'Plan 4 Mbps'
//       option bajada '4000'               # kbit/s; vacío = sin límite de bajada
//       option subida '2000'               # kbit/s; vacío = sin límite de subida
//       list red 'lan'                     # se aplica a todos los equipos de estas redes…
//       list mac 'AA:BB:CC:DD:EE:FF'       # …y a estos equipos, estén en la red que estén
//
// El perfil 'vp_ilimitado' (id 1) no tiene velocidades: sus equipos y redes quedan libres.
// Prioridad, como en las consolas de red: el perfil asignado al equipo manda sobre el de su red.
//
// Cómo se aplica (nftables, dentro de la tabla inet fw4 mediante /etc/nftables.d):
//   1. Cada paquete que un equipo envía marca su conexión con el id de su perfil (por MAC);
//      si el equipo no tiene perfil, la conexión toma el de la red por la que entra.
//   2. Por cada perfil, un conjunto dinámico mide a cada equipo por separado (por su IP):
//      lo que pasa de la velocidad del perfil se descarta, y TCP se ajusta solo.
//   Bajada = sentido de respuesta de la conexión; subida = sentido original.
// Solo afecta al tráfico que el router encamina (no al que va a un mismo puente).

'use strict';

import { cursor } from 'uci';
import { connect } from 'ubus';
import { readfile, writefile, unlink, rename, stat, popen } from 'fs';

const FILE = '/etc/nftables.d/30-consola-velocidad.nft';
const MARK = 0x5c000000;
const CHAIN = 'consola_velocidad';

function arr(v) { return v == null ? [] : type(v) == 'array' ? v : split(trim('' + v), /\s+/); }
function hex(n) { return sprintf('0x%08x', n); }
function q(s) { return '"' + replace('' + s, /["\\]/g, '') + '"'; }

function run(cmd) {
	let p = popen(cmd + ' 2>&1');
	let out = p ? p.read('all') : '';
	let code = p ? p.close() : -1;
	return { code, out: trim(out ?? '') };
}

// red de OpenWrt → dispositivos por los que entran sus equipos
function devicesOf(nets) {
	let out = {}, dump = null;
	let bus = connect();
	if (bus) {
		dump = bus.call('network.interface', 'dump');
		bus.disconnect();
	}
	let byName = {};
	for (let i in (dump?.interface ?? []))
		byName[i.interface] = i;

	let u = cursor();
	for (let n in nets) {
		let st = byName[n], d = st?.l3_device ?? st?.device;
		if (!d) {
			d = u.get('network', n, 'device');
			if (!d) d = 'br-' + n;
		}
		out[n] = d;
	}
	return out;
}

function profiles() {
	let u = cursor(), list = [], used = {};
	u.foreach('consola', 'velperfil', function(s) {
		let id = +(s.id ?? 0);
		if (s['.name'] == 'vp_ilimitado') id = 1;
		if (!id || id > 0xffff || used[id]) return;
		used[id] = true;
		let rate = function(v) { v = +(v ?? 0); return v > 0 ? v : 0; };
		push(list, {
			sid: s['.name'], id: id, nombre: s.nombre ?? s['.name'],
			bajada: s['.name'] == 'vp_ilimitado' ? 0 : rate(s.bajada),
			subida: s['.name'] == 'vp_ilimitado' ? 0 : rate(s.subida),
			red: arr(s.red), mac: map(arr(s.mac), m => lc(m))
		});
	});
	return list;
}

function activo() {
	return cursor().get('consola', 'velocidad', 'activo') != '0';
}

// kbit/s → bytes/s para «limit rate over»; ráfaga de 2 s (mínimo 30 KB) para no castigar TCP
function limitExpr(kbps) {
	let bps = kbps * 125;
	let burst = bps * 2;
	if (burst < 30000) burst = 30000;
	return sprintf('limit rate over %d bytes/second burst %d bytes', bps, burst);
}

function build() {
	let list = profiles();
	if (!activo())
		return null;

	let limited = filter(list, p => p.bajada || p.subida);
	let macs = [], nets = {}, netOrder = [];
	for (let p in list) {
		for (let m in p.mac)
			if (match(m, /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/))
				push(macs, sprintf('%s : %s', m, hex(MARK | p.id)));
		for (let n in p.red)
			if (!nets[n]) { nets[n] = p.id; push(netOrder, n); }
	}
	// sin ningún perfil con velocidad no hace falta tocar el tráfico
	if (!length(limited) || (!length(macs) && !length(netOrder)))
		return null;

	let devs = devicesOf(netOrder);
	let L = [
		'# Generado por el tema Consola: Ajustes → Perfiles → Límite de velocidad.',
		'# No lo edites a mano: se reescribe cada vez que se guarda la página.',
		''
	];

	for (let p in limited)
		for (let fam in [ [ '', 'ipv4_addr' ], [ '6', 'ipv6_addr' ] ])
			for (let dir in [ 'd', 'u' ])
				push(L, sprintf('set cvel%s_%s%d { type %s; size 4096; flags dynamic, timeout; timeout 2m; }', fam[0], dir, p.id, fam[1]));

	if (length(macs))
		push(L, sprintf('map cvel_mac { type ether_addr : mark; elements = { %s } }', join(', ', macs)));

	push(L, '', sprintf('chain %s {', CHAIN), '\ttype filter hook forward priority filter - 5; policy accept;');

	// 1. clasificar: primero por equipo, después por red de entrada
	if (length(macs))
		push(L, '\tct mark set ether saddr map @cvel_mac comment "cvel:equipo"');
	for (let n in netOrder)
		push(L, sprintf('\tiifname %s ct mark and 0xffff0000 != %s ct mark set %s comment "cvel:red:%s"',
			q(devs[n]), hex(MARK), hex(MARK | nets[n]), n));

	// 2. medir y recortar cada perfil con velocidad
	for (let p in limited) {
		let m = hex(MARK | p.id);
		if (p.bajada) {
			push(L, sprintf('\tct mark %s ct direction reply update @cvel_d%d { ip daddr %s } counter drop comment "cvel:%s:bajada"', m, p.id, limitExpr(p.bajada), p.sid));
			push(L, sprintf('\tct mark %s ct direction reply update @cvel6_d%d { ip6 daddr %s } counter drop comment "cvel:%s:bajada6"', m, p.id, limitExpr(p.bajada), p.sid));
		}
		if (p.subida) {
			push(L, sprintf('\tct mark %s ct direction original update @cvel_u%d { ip saddr %s } counter drop comment "cvel:%s:subida"', m, p.id, limitExpr(p.subida), p.sid));
			push(L, sprintf('\tct mark %s ct direction original update @cvel6_u%d { ip6 saddr %s } counter drop comment "cvel:%s:subida6"', m, p.id, limitExpr(p.subida), p.sid));
		}
	}
	push(L, '}', '');
	return join('\n', L);
}

// fw4 reload vacía la tabla pero no borra cadenas ni conjuntos ajenos: se quitan los nuestros
// que ya no estén en el fichero nuevo (perfiles borrados o límites apagados)
function purgar(text) {
	if (text == null)
		run(`nft delete chain inet fw4 ${CHAIN}`);
	let p = popen("nft list table inet fw4 2>/dev/null");
	let raw = p ? p.read("all") : "";
	if (p) p.close();
	for (let m in match(raw ?? "", /\t(set|map) (cvel[a-z0-9_]*) \{/g)) {
		if (text != null && index(text, m[1] + " " + m[2] + " {") >= 0)
			continue;
		run(`nft delete ${m[1]} inet fw4 ${m[2]}`);
	}
}

function aplicar() {
	let text = build();
	let prev = readfile(FILE);

	if (text == null) {
		if (prev == null) {
			purgar(null);
			return { ok: true, activo: false, cambiado: false };
		}
		unlink(FILE);
		let r = run('fw4 -q reload');
		if (r.code == 0) purgar(null);
		return { ok: r.code == 0, activo: false, cambiado: true, error: r.code ? r.out : null };
	}

	if (prev == text)
		return { ok: true, activo: true, cambiado: false };

	writefile(FILE + '.tmp', text);
	if (prev != null) rename(FILE, FILE + '.bak');
	rename(FILE + '.tmp', FILE);

	let chk = run('fw4 -q check');
	if (chk.code != 0) {
		// reglas no válidas: se vuelve a lo anterior sin tocar el cortafuegos en marcha
		unlink(FILE);
		if (prev != null) rename(FILE + '.bak', FILE);
		return { ok: false, error: chk.out || 'fw4 check falló' };
	}
	unlink(FILE + '.bak');

	let r = run('fw4 -q reload');
	if (r.code == 0) purgar(text);
	return { ok: r.code == 0, activo: true, cambiado: true, error: r.code ? r.out : null };
}

// contadores por perfil y equipos que se están midiendo ahora mismo
function estado() {
	let res = { activo: activo(), aplicado: stat(FILE) != null, perfiles: {} };
	let p = popen(`nft -j list chain inet fw4 ${CHAIN} 2>/dev/null`);
	let raw = p ? p.read('all') : null;
	if (p) p.close();
	let data = raw ? json(raw) : null;

	for (let item in (data?.nftables ?? [])) {
		let r = item.rule;
		if (!r || type(r.comment) != 'string') continue;
		let m = match(r.comment, /^cvel:([^:]+):(bajada|subida)6?$/);
		if (!m) continue;
		let c = null;
		for (let e in (r.expr ?? [])) if (e.counter) { c = e.counter; break; }
		let acc = res.perfiles[m[1]] ??= { bajada: 0, subida: 0, equipos: 0 };
		if (c) acc[m[2]] += +c.packets;
	}

	for (let pr in profiles()) {
		if (!pr.bajada && !pr.subida) continue;
		let seen = {};
		for (let set in [ 'cvel_d', 'cvel_u', 'cvel6_d', 'cvel6_u' ]) {
			let s = popen(`nft -j list set inet fw4 ${set}${pr.id} 2>/dev/null`);
			let sr = s ? s.read('all') : null;
			if (s) s.close();
			let sd = sr ? json(sr) : null;
			for (let it in (sd?.nftables ?? []))
				for (let el in (it.set?.elem ?? [])) {
					let v = el?.elem?.val ?? el;
					if (type(v) == 'string') seen[v] = true;
				}
		}
		let acc = res.perfiles[pr.sid] ??= { bajada: 0, subida: 0, equipos: 0 };
		acc.equipos = length(keys(seen));
	}
	return res;
}

let cmd = ARGV[0] ?? 'aplicar';
if (cmd == 'aplicar')
	print(aplicar(), '\n');
else if (cmd == 'estado')
	print(estado(), '\n');
else if (cmd == 'reglas')
	print(build() ?? '# (sin límites activos)\n');
else {
	warn('uso: ucode velocidad.uc aplicar|estado|reglas\n');
	exit(1);
}

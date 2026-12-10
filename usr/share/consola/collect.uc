// luci-theme-consola — colector de clientes (servicio consola-stats)
//
// Cada 30 s anota qué equipos están conectados a este router y por dónde:
//   - estaciones WiFi de sus puntos de acceso (iwinfo assoclist);
//   - equipos por cable en sus puertos (tabla del puente), salvo el puerto de la red superior;
//   - equipos vistos a través de la red superior (tabla ARP), sin tráfico propio.
// Guarda, por equipo: primera y última vez visto, IP, nombre por DNS inverso (a la puerta
// de enlace), uso por horas de las últimas 24 h, señal por horas y las últimas conexiones.
// Aplica también los bloqueos WiFi de /etc/config/consola (client.blocked=1) con la lista
// de bloqueos de hostapd. El resultado queda en /tmp/consola/clients.json para la vista Clientes.

import { readfile, writefile, rename, mkdir, popen, stat, lsdir } from 'fs';
import { connect } from 'ubus';
import { cursor } from 'uci';
import * as uloop from 'uloop';

const OUT = '/tmp/consola/clients.json', SAVE = '/etc/consola/clients.json';
const STEP = 30, KEEP = 7 * 86400, HOURS = 24, MAX_EV = 20, SAVE_EVERY = 6 * 3600, MAX_FAILS = 3;

let bus = connect();
let state = null;
for (let f in [ OUT, SAVE ]) {
	let s = readfile(f);
	if (s) { try { state = json(s); } catch (e) {} }
	if (state) break;
}
if (type(state) != 'object' || type(state.clients) != 'object') state = { clients: {} };
for (let m, c in state.clients) c.on = false;   // tras reiniciar, nadie está "en línea" hasta verlo
let savedAt = time();

function num(v) { return +(trim(readfile(v) || '0')) || 0; }

function hex2(n) { return substr(sprintf('%02X', n), -2); }

// --- puente: MAC -> puerto (sin las direcciones propias)
function learned() {
	let where = {};
	for (let br in (lsdir('/sys/class/net') || [])) {
		let fdb = readfile('/sys/class/net/' + br + '/brforward');
		if (fdb == null) continue;
		let ports = {};
		for (let p in (lsdir('/sys/class/net/' + br + '/brif') || []))
			ports[hex(trim(readfile('/sys/class/net/' + br + '/brif/' + p + '/port_no') || '0'))] = p;
		for (let o = 0; o + 16 <= length(fdb); o += 16) {
			if (ord(fdb, o + 7) == 1) continue;
			let mac = join(':', map([ 0, 1, 2, 3, 4, 5 ], (i) => hex2(ord(fdb, o + i))));
			let pn = ord(fdb, o + 6) | (ord(fdb, o + 12) << 8);
			if (ports[pn]) where[mac] = ports[pn];
		}
	}
	return where;
}

// --- ARP: MAC -> { ip, dev }
function arp() {
	let out = {};
	for (let l in split(readfile('/proc/net/arp') || '', '\n')) {
		let f = split(trim(l), /\s+/);
		if (length(f) < 6 || f[0] == 'IP' || f[2] == '0x0' || f[3] == '00:00:00:00:00:00') continue;
		let m = uc(f[3]);
		out.__ips ??= {};
		out.__ips[f[0]] = m;
		let own = match(f[0], /^169\.254\./);   // dirección que se pone el equipo solo: vale cualquier otra antes
		if (!out[m] || (out[m].own && !own)) out[m] = { ip: f[0], dev: f[5], own: own };   // la puerta de enlace tiene la misma MAC en varias subredes
	}
	return out;
}

function defaultGw() {
	for (let l in split(readfile('/proc/net/route') || '', '\n')) {
		let f = split(trim(l), /\s+/);
		if (f[1] == '00000000' && f[2] != '00000000' && f[2] != 'Gateway') {
			let g = hex(f[2]);
			return sprintf('%d.%d.%d.%d', g & 255, (g >> 8) & 255, (g >> 16) & 255, (g >> 24) & 255);
		}
	}
	return null;
}

// --- puntos de acceso de este router
function aps() {
	let list = [], st = bus.call('network.wireless', 'status') || {};
	for (let rn, r in st) {
		let band = r.config?.band || ((+r.config?.channel || 0) > 14 ? '5g' : '2g');
		for (let i in (r.interfaces || [])) {
			if (!i.ifname || i.config?.mode != 'ap') continue;
			list[length(list)] = { ifname: i.ifname, ssid: i.config.ssid, net: (i.config.network || [])[0], band: band };
		}
	}
	return list;
}

function rdns(ip, server) {
	let p = popen('nslookup ' + ip + ' ' + server + ' 2>/dev/null');
	if (!p) return null;
	let out = p.read('all'); p.close();
	let m = match(out || '', /name = ([^ \t\r\n]+)/);
	if (!m) return null;
	let n = replace(m[1], /\.$/, '');
	n = replace(n, /\.(localdomain|lan|local|home)$/, '');
	return length(n) ? n : null;
}

function blocked() {
	let u = cursor(), out = [];
	u.foreach('consola', 'client', (s) => { if (s.blocked == '1' && s.mac) push(out, uc(s.mac)); });
	return out;
}

function hourOf(t) { return t - t % 3600; }

function addHour(c, key, field, val) {
	c[field] ??= {};
	let k = '' + hourOf(time());
	c[field][k] ??= [ 0, 0 ];
	c[field][k][0] += val[0];
	c[field][k][1] += val[1];
}

function prune(c, field, now) {
	if (!c[field]) return;
	for (let k in keys(c[field])) if (+k < hourOf(now) - (HOURS - 1) * 3600) delete c[field][k];
}

function event(c, ev) {
	c.ev ??= [];
	push(c.ev, ev);
	while (length(c.ev) > MAX_EV) shift(c.ev);
}

function tick() {
	let now = time(), seen = {};
	let fdb = learned(), neigh = arp(), gw = defaultGw();

	let gwMac = gw ? neigh.__ips?.[gw] : null;
	delete neigh.__ips;
	let uplink = gwMac ? fdb[gwMac] : null;

	// WiFi
	let apl = aps(), ban = blocked();
	for (let ap in apl) {
		for (let m in ban)
			bus.call('hostapd.' + ap.ifname, 'del_client', { addr: lc(m), reason: 5, deauth: true, ban_time: 90000 });
		let r = bus.call('iwinfo', 'assoclist', { device: ap.ifname }) || {};
		for (let s in (r.results || [])) {
			let m = uc(s.mac);
			seen[m] = { kind: 'wifi', where: ap.ifname, ssid: ap.ssid, net: ap.net, band: ap.band,
				signal: s.signal, rx: s.rx?.bytes || 0, tx: s.tx?.bytes || 0, ctime: s.connected_time };
		}
	}

	// por cable: puertos físicos (no radios, no el de la red superior)
	let perPort = {};
	for (let m, p in fdb) {
		if (seen[m] || match(p, /^(phy|wlan)/) || p == uplink) continue;
		perPort[p] ??= [];
		push(perPort[p], m);
	}
	for (let p, macs in perPort) {
		let rx = num('/sys/class/net/' + p + '/statistics/rx_bytes'), tx = num('/sys/class/net/' + p + '/statistics/tx_bytes');
		for (let m in macs)
			seen[m] = { kind: 'wired', where: p, speed: num('/sys/class/net/' + p + '/speed'),
				solo: length(macs) == 1, rx: rx, tx: tx };
	}

	// red superior: lo que se ve por ARP y no está en los puertos de este router
	for (let m, a in neigh) {
		if (seen[m]) continue;
		seen[m] = { kind: 'up', where: fdb[m] || a.dev, gw: m == gwMac };
	}

	for (let m, s in seen) {
		let c = state.clients[m] ??= { first: now };
		let a = neigh[m];
		if (a) { c.ip = a.ip; c.dev = a.dev; }
		let place = s.kind == 'wifi' ? s.ssid + ' (' + s.where + ')' : s.where;
		if (!c.on || c.where != s.where) {
			if (c.on) event(c, { t: now, off: true, at: c.place, d: c.sd || 0, u: c.su || 0 });
			event(c, { t: now, at: place, kind: s.kind });
			c.since = s.kind == 'wifi' && s.ctime ? now - s.ctime : now;
			c.sd = 0; c.su = 0; c.lb = null;
		}
		c.on = true; c.last = now; c.kind = s.kind; c.where = s.where; c.place = place;
		c.ssid = s.ssid; c.net = s.net; c.band = s.band; c.speed = s.speed; c.gw = s.gw || null;

		// uso: en WiFi lo de la estación; por cable, el del puerto si solo hay un equipo
		if (s.kind == 'wifi' || (s.kind == 'wired' && s.solo)) {
			let lb = c.lb, d = 0, u = 0;
			if (lb && s.tx >= lb[0] && s.rx >= lb[1]) {
				d = s.kind == 'wifi' ? s.tx - lb[0] : s.tx - lb[0];   // router -> equipo = bajada
				u = s.rx - lb[1];
			}
			c.lb = [ s.tx, s.rx ];
			if (d || u) {
				addHour(c, null, 'h', [ d, u ]);
				c.sd = (c.sd || 0) + d; c.su = (c.su || 0) + u;
				c.tot = [ (c.tot?.[0] || 0) + d, (c.tot?.[1] || 0) + u ];
			}
		}
		else c.lb = null;

		if (s.kind == 'wifi' && s.signal) addHour(c, null, 'sig', [ s.signal, 1 ]);
		addHour(c, null, 'p', [ 1, 0 ]);   // presencia por horas (muestras)
		if (m == gwMac && gw) c.ip = gw;
		prune(c, 'h', now); prune(c, 'sig', now); prune(c, 'p', now);
	}

	// desconexiones y limpieza
	for (let m in keys(state.clients)) {
		let c = state.clients[m];
		if (c.on && !seen[m]) {
			c.on = false;
			event(c, { t: c.last, off: true, at: c.place, d: c.sd || 0, u: c.su || 0 });
		}
		if (!c.on && now - (c.last || 0) > KEEP) delete state.clients[m];
		else if (!seen[m]) { prune(c, 'h', now); prune(c, 'sig', now); prune(c, 'p', now); }
	}

	// nombres por DNS inverso a la puerta de enlace (unos pocos por vuelta)
	if (gw) {
		let n = 0;
		for (let m, c in state.clients) {
			if (n >= 4 || !c.ip || !c.on) continue;
			if (c.rdnsIp == c.ip && now - (c.rdnsAt || 0) < 3600) continue;
			c.rdns = rdns(c.ip, gw); c.rdnsIp = c.ip; c.rdnsAt = now; n++;
		}
	}

	state.updated = now; state.step = STEP; state.gw = gw; state.uplink = uplink;
	mkdir('/tmp/consola');
	writefile(OUT + '.new', sprintf('%J', state));
	rename(OUT + '.new', OUT);

	// copia en la flash cada pocas horas, para no perder el historial al reiniciar
	if (now - savedAt >= SAVE_EVERY) save();
}

function save() {
	mkdir('/etc/consola');
	writefile(SAVE + '.new', sprintf('%J', state));
	rename(SAVE + '.new', SAVE);
	savedAt = time();
}

uloop.init();
let timer, fails = 0;
timer = uloop.timer(1000, function() {
	try { tick(); fails = 0; }
	catch (e) {
		let at = e.stacktrace?.[0];
		warn('consola-stats: ' + e.message + (at ? ' (' + at.function + ', línea ' + at.line + ')' : '') + '\n');
		// varios fallos seguidos: se cierra para que procd lo arranque de cero
		if (++fails >= MAX_FAILS) { warn('consola-stats: demasiados fallos seguidos, se reinicia\n'); exit(1); }
	}
	timer.set(STEP * 1000);
});
if (type(uloop.signal) == 'function')
	uloop.signal('SIGTERM', function() { save(); uloop.end(); });
uloop.run();

// luci-theme-consola — prueba una red WiFi y la deja como enlace del router (la lanza consola.wifi)
//
// Los cambios se prueban sin guardarlos: se quedan en /tmp/.uci, que netifd ya tiene en cuenta.
// Si todo funciona se guardan; si algo falla (o se va la luz) el router vuelve a como estaba.
// Cada paso queda anotado en /tmp/consola/wifi.json para el asistente de Ajustes → WiFi.

import { readfile, writefile, rename, unlink, popen, stat } from 'fs';
import { connect } from 'ubus';
import { cursor } from 'uci';

const DIR = '/tmp/consola', PETICION = DIR + '/wifi-peticion.json', OUT = DIR + '/wifi.json', CANCELA = DIR + '/wifi-cancela';
const ESPERA_RED = 45, ESPERA_IP = 30;
const CERTS = '/etc/ssl/certs/ca-certificates.crt';
const ASIENTO = 8;   // segundos que netifd tarda, como mucho, en empezar a aplicar los cambios

let p = json(readfile(PETICION));
unlink(PETICION);

let bus = connect(), u = cursor();
let e = { id: p.id, estado: 'curso', etapa: 0, desde: time(), pid: +split(readfile('/proc/self/stat'), ' ')[0] };
let cortafuegos = false, sid = null;

function guarda() { writefile(OUT + '.new', sprintf('%J', e)); rename(OUT + '.new', OUT); }
function nota(t) { system([ 'logger', '-t', 'consola-wifi', t ]); }
function recarga() {
	system('ubus call network reload >/dev/null 2>&1');
	if (cortafuegos) system('/etc/init.d/firewall reload >/dev/null 2>&1');
}
function lista(v) { return type(v) == 'array' ? v : length(v) ? split(v, /\s+/) : []; }
function pausa() { system('sleep 1'); if (stat(CANCELA)) die('cancelado'); }

function deshacer(causa) {
	for (let c in [ 'wireless', 'network', 'firewall' ]) system('uci -q revert ' + c);
	recarga();
	// si la radio llegó a seguir el canal de la otra red, hay que encenderla de nuevo para que vuelva al suyo
	if (e.etapa) system(`sleep 2; wifi up ${p.radio} >/dev/null 2>&1`);
	unlink(CANCELA);
	e.estado = 'fallo'; e.causa = causa;
	guarda();
	nota('no se ha podido conectar (' + causa + '): todo vuelve a como estaba');
	exit(0);
}

function ifname() {
	for (let i in (bus.call('network.wireless', 'status')?.[p.radio]?.interfaces ?? []))
		if (i.section == sid) return i.ifname;
	return null;
}
function wpa(ifn) {
	let o = {}, r = bus.call('wpa_supplicant.' + ifn, 'control', { command: 'STATUS' });
	for (let l in split(r?.result ?? '', '\n')) { let k = split(l, '=', 2); if (length(k) == 2) o[k[0]] = k[1]; }
	return o;
}
// lo que wpa_supplicant ha contado de esta prueba en el registro del sistema
function registro(marca, ifn) {
	let h = popen('logread -l 400 2>/dev/null'), out = [], si = false;
	if (!h) return out;
	for (let l = h.read('line'); length(l); l = h.read('line')) {
		if (index(l, marca) >= 0) si = true;
		else if (si && index(l, 'wpa_supplicant') >= 0 && index(l, ifn + ':') >= 0) push(out, l);
	}
	h.close();
	return out;
}

// zona del cortafuegos de una red: 'fuera' (la de Internet), 'dentro' (cualquier otra) o null
function zonaDe(red) {
	let r = null;
	u.foreach('firewall', 'zone', z => {
		if (red in lista(z.network)) r = (z.name == 'wan' || (z.masq == '1' && z.input != 'ACCEPT')) && r != 'dentro' ? 'fuera' : 'dentro';
	});
	return r;
}

// una WiFi ajena no puede entrar por una red de los equipos de casa: tendría paso libre al router y
// a ellos. Si la red pedida es una de esas, se usa otra. Un enlace que ya estaba ahí no se toca
function redSegura() {
	if (zonaDe(p.red) != 'dentro') return;
	if (length(p.seccion) && u.get('wireless', p.seccion, 'ssid') == p.ssid && p.red in lista(u.get('wireless', p.seccion, 'network'))) return;
	let ocupadas = {};
	u.foreach('wireless', 'wifi-iface', s => { if (s.disabled != '1') for (let x in lista(s.network)) ocupadas[x] = true; });
	u.foreach('network', 'interface', s => { if (s.proto == 'relay') for (let x in lista(s.network)) ocupadas[x] = true; });
	let n = 'wwan';
	for (let i = 1; ocupadas[n] || zonaDe(n) == 'dentro' || (u.get('network', n) && u.get('network', n, 'proto') != 'dhcp'); i++) n = 'wwan_consola' + (i > 1 ? i : '');
	p.red = n;
}

function prepara(reserva) {
	let sust = [];
	if (length(p.seccion) && u.get('wireless', p.seccion, 'mode') == 'sta') sid = p.seccion;
	else if (!length(p.seguridad)) die('Ese enlace ya no existe. Recarga la página.');
	// solo se reutiliza el enlace de esa misma red: los demás quedan guardados, apagados
	u.foreach('wireless', 'wifi-iface', s => {
		if (!sid && s.mode == 'sta' && s.device == p.radio && s.ssid == p.ssid) sid = s['.name'];
	});
	if (!sid) { sid = 'consola_enlace'; for (let i = 2; u.get('wireless', sid); i++) sid = 'consola_enlace' + i; u.set('wireless', sid, 'wifi-iface'); }

	// una radio solo mantiene un enlace, y una red del router solo puede llegar por uno
	u.foreach('wireless', 'wifi-iface', s => {
		if (s['.name'] != sid && s.mode == 'sta' && s.disabled != '1' && (s.device == p.radio || p.red in lista(s.network)))
			push(sust, s['.name']);
	});
	for (let s in sust) u.set('wireless', s, 'disabled', '1');

	let pon = (k, v) => length(v) ? u.set('wireless', sid, k, v) : u.delete('wireless', sid, k);
	let igual = u.get('wireless', sid, 'ssid') == p.ssid && u.get('wireless', sid, 'mode') == 'sta';
	pon('mode', 'sta'); pon('device', p.radio); pon('ssid', p.ssid); pon('disabled', '0');
	if (reserva) pon('network', null);
	else if (join(' ', lista(u.get('wireless', sid, 'network'))) != p.red) pon('network', p.red);
	pon('bssid', null);
	if (length(p.mac)) pon('macaddr', lc(p.mac));
	if (length(p.seguridad)) pon('encryption', p.seguridad);
	let empresa = match(u.get('wireless', sid, 'encryption') ?? '', /^wpa/) != null;
	if (length(p.clave) || !igual) {
		pon('key', empresa ? null : p.clave);
		pon('eap_type', empresa ? 'peap' : null); pon('auth', empresa ? 'EAP-MSCHAPV2' : null);
		pon('identity', empresa ? p.usuario : null); pon('password', empresa ? p.clave : null);
	}
	else if (empresa && length(p.usuario)) pon('identity', p.usuario);
	// en una red de empresa, antes de enviar la cuenta se comprueba que el servidor es el auténtico
	if (empresa && length(p.dominio)) {
		if (!stat(CERTS)) die('Falta el paquete «ca-bundle», que hace falta para comprobar el servidor de esa red.');
		pon('ca_cert', CERTS); pon('ca_cert_usesystem', null); pon('domain_suffix_match', [ p.dominio ]);
	}
	else if (!empresa || p.sincert) for (let k in [ 'ca_cert', 'ca_cert_usesystem', 'domain_suffix_match' ]) pon(k, null);
	else if (!u.get('wireless', sid, 'ca_cert') && u.get('wireless', sid, 'ca_cert_usesystem') != '1' && !(igual && length(p.seccion)))
		die('Falta el dominio del servidor de esa red.');
	if (u.get('wireless', p.radio, 'disabled') == '1') u.set('wireless', p.radio, 'disabled', '0');
	u.save('wireless');

	if (!u.get('network', p.red)) {
		u.set('network', p.red, 'interface'); u.set('network', p.red, 'proto', 'dhcp');
		u.save('network');
	}
	if (p.uso == 'rou') {
		// con la misma prioridad que otra salida, una borraría la ruta de la otra
		if (u.get('network', p.red, 'metric') == null) {
			let usadas = map(bus.call('network.interface', 'dump')?.interface ?? [], i => i.interface == p.red ? -1 : i.metric), m = 20;
			while (m in usadas) m += 5;
			u.set('network', p.red, 'metric', '' + m); u.save('network');
		}
		let zona = null, tiene = false;
		u.foreach('firewall', 'zone', z => {
			if (p.red in lista(z.network)) tiene = true;
			if (z.name == 'wan' || (!zona && z.masq == '1' && z.input != 'ACCEPT')) zona = z['.name'];
		});
		if (!tiene && zona) {
			u.set('firewall', zona, 'network', [ ...lista(u.get('firewall', zona, 'network')), p.red ]);
			u.save('firewall'); cortafuegos = true;
		}
	}
}

// pasos 1 a 3: encontrar la red, que la admita y que la contraseña valga
function asociar(marca) {
	let t0 = time(), ifn = null, rechazos = 0, admitida = false, nueva = false, falso = false;
	while (time() - t0 < ESPERA_RED) {
		pausa();
		let n = ifname();
		if (!n) continue;
		if (n != ifn) {
			ifn = n;
			bus.call('wpa_supplicant.' + ifn, 'control', { command: 'PMKSA_FLUSH' });
		}
		let w = wpa(ifn), log = registro(marca, ifn), vista = false, mala = false;
		rechazos = 0;
		for (let l in log) {
			let f = match(l, /Trying to (authenticate|associate) with.*freq=([0-9]+)/);
			if (f) { vista = true; e.freq = +f[2]; }
			if (match(l, /Trying to (authenticate|associate) with/)) vista = true;
			if (index(l, 'Associated with') >= 0) admitida = true;
			if (index(l, 'CTRL-EVENT-CONNECTED') >= 0) nueva = true;
			if (match(l, /CTRL-EVENT-(AUTH|ASSOC)-REJECT/)) {
				if (+(match(l, /status_code=([0-9]+)/)?.[1] ?? 0) == 15) mala = true;
				else rechazos++;
			}
			if (match(l, /EAP-TLS-CERT-ERROR|certificate verification fail/i)) falso = true;
			if (match(l, /WRONG_KEY|pre-shared key may be incorrect|EAP-FAILURE/)) mala = true;
		}
		// recién aplicado, «conectado» puede ser todavía la conexión de antes
		if (w.wpa_state == 'COMPLETED' && !nueva && time() - t0 < ASIENTO) continue;
		if (w.wpa_state == 'COMPLETED') {
			if (w.freq) e.freq = +w.freq;
			e.etapa = 3; guarda();
			return ifn;
		}
		if (w.wpa_state in [ 'AUTHENTICATING', 'ASSOCIATING', 'ASSOCIATED', '4WAY_HANDSHAKE', 'GROUP_HANDSHAKE' ]) vista = true;
		if (w.wpa_state in [ 'ASSOCIATED', '4WAY_HANDSHAKE', 'GROUP_HANDSHAKE' ]) admitida = true;
		if (admitida) vista = true;
		let et = admitida ? 2 : vista ? 1 : 0;
		if (et > e.etapa) { e.etapa = et; guarda(); }
		if (falso) { e.etapa = 2; deshacer('certificado'); }
		if (mala) { e.etapa = 2; deshacer('clave'); }
		if (rechazos >= 2 && !admitida) { e.etapa = 1; deshacer('mac'); }
	}
	deshacer(e.etapa == 0 ? 'no-aparece' : e.etapa == 1 ? 'mac' : 'clave');
}

// en modo repetidor, el relé y las rutas propias del enlace siguen a la red nueva
function ajusta(ip, gw) {
	let tablas = [], toca = false;
	u.foreach('network', 'interface', s => {
		if (s.proto != 'relay' || !(p.red in lista(s.network))) return;
		if (s.table) push(tablas, s.table);
		if (s.gateway && s.gateway != gw) { u.set('network', s['.name'], 'gateway', gw); toca = true; }
	});
	u.foreach('network', 'route', s => {
		if (s.interface != p.red) return;
		if (s.table) push(tablas, s.table);
		if (s.target == '0.0.0.0/0' && s.gateway && s.gateway != gw) { u.set('network', s['.name'], 'gateway', gw); toca = true; }
	});
	u.foreach('network', 'rule', s => {
		if (s.src && s.lookup in tablas && s.src != ip + '/32') { u.set('network', s['.name'], 'src', ip + '/32'); toca = true; }
	});
	if (toca) u.save('network');
	return toca;
}

function responde(dev) {
	for (let h in [ '1.1.1.1', '8.8.8.8' ])
		if (system(`ping -c1 -W2 -I ${dev} ${h} >/dev/null 2>&1`) == 0) return true;
	return false;
}

function probar() {
	// con Internet por el cable (consola-entrada) este enlace está apartado: se comprueba que
	// conecta y se deja en reserva, sin pedir dirección para no chocar con la del cable
	if (p.uso == 'rou') redSegura();
	let ent = null;
	try { ent = json(readfile(DIR + '/entrada.json') ?? 'null'); } catch (x) {}
	let reserva = ent != null && ent.modo != 'wifi' && ent.red == p.red;
	e.reserva = reserva;
	guarda();

	let marca = 'prueba ' + p.id;
	prepara(reserva);
	nota(marca);
	recarga();
	let t1 = time(), ifn = asociar(marca);

	if (reserva) {
		u.set('wireless', sid, 'network', p.red);
		u.save('wireless');
	}
	else {
		let t0 = time(), ip, gw, dev;
		while (!ip) {
			if (time() - t0 > ESPERA_IP) deshacer('direccion');
			pausa();
			let s = bus.call('network.interface.' + p.red, 'status');
			if (!s?.up) continue;
			// la dirección es de antes: solo vale si nada ha cambiado y el enlace sigue en pie
			if (s.uptime > time() - t1 + 1 && (time() - t1 < ASIENTO || wpa(ifn).wpa_state != 'COMPLETED')) continue;
			ip = s['ipv4-address']?.[0]?.address; dev = s.l3_device;
			for (let r in [ ...(s.route ?? []), ...(s.inactive?.route ?? []) ]) if (r.target == '0.0.0.0' && !r.mask) gw = r.nexthop;
			if (!gw && s.data?.dhcpserver) gw = s.data.dhcpserver;
		}
		e.etapa = 4; e.ip = ip; guarda();
		if (p.uso == 'rep' && gw && ajusta(ip, gw)) recarga();
		let bien = false;
		for (let i = 0; i < 5 && !bien; i++) { bien = responde(dev); pausa(); }
		if (!bien && !p.forzar) deshacer('internet');
	}

	for (let c in [ 'wireless', 'network', 'firewall' ]) u.commit(c);
	if (reserva) recarga();
	e.estado = 'bien'; e.etapa = 5;
	guarda();
	nota('conectado: enlace guardado');
}

try { probar(); }
catch (x) {
	if (x.message == 'cancelado') deshacer('cancelado');
	e.error = x.message; warn('consola-wifi: ' + x.message + '\n' + (x.stacktrace?.[0]?.context ?? '') + '\n');
	deshacer('error');
}

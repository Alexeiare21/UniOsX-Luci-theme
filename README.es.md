<div align="center">

<img src="docs/logo.svg" width="112" alt="Logotipo de Consola">

# Consola · tema para LuCI

**Tema oscuro y claro para LuCI, la interfaz web de OpenWrt, inspirado en el estilo de consola de UniFi OS: una consola de red moderna con ayudas en español para quien no es experto.**

Panel en vivo · topología · clientes con historial · VPN · zonas de seguridad · modo oscuro, claro y automático · un solo paquete para cualquier router

[![Comprobar](https://github.com/Alexeiare21/luci-theme-consola/actions/workflows/comprobar.yml/badge.svg)](https://github.com/Alexeiare21/luci-theme-consola/actions/workflows/comprobar.yml)
[![Versión](https://img.shields.io/github/v/release/Alexeiare21/luci-theme-consola?color=4797ff&label=versi%C3%B3n)](https://github.com/Alexeiare21/luci-theme-consola/releases/latest)
[![Descargas](https://img.shields.io/github/downloads/Alexeiare21/luci-theme-consola/total?color=4797ff&label=descargas)](https://github.com/Alexeiare21/luci-theme-consola/releases)
[![Estrellas](https://img.shields.io/github/stars/Alexeiare21/luci-theme-consola?color=4797ff&label=estrellas)](https://github.com/Alexeiare21/luci-theme-consola/stargazers)
[![Licencia](https://img.shields.io/github/license/Alexeiare21/luci-theme-consola?color=blue&label=licencia)](./LICENSE)
![OpenWrt](https://img.shields.io/badge/OpenWrt-25.12%2B-orange)
![Idioma](https://img.shields.io/badge/idioma-espa%C3%B1ol-red)

[English](README.md) · **Español**

[Capturas](#capturas) · [Instalar](#instalación) · [Configurar](#configuración) · [Tecnologías](#tecnologías) · [Preguntas](#preguntas-frecuentes) · [Compilar](#compilar-desde-el-código) · [Cambios](CHANGELOG.md) · [Descargas](https://github.com/Alexeiare21/luci-theme-consola/releases/latest)

<br>

<img src="docs/capturas/panel-oscuro.png" width="100%" alt="Panel del tema Consola en modo oscuro">

</div>

### Instalación rápida

Por SSH en un router con **OpenWrt 25.12 o posterior**:

```sh
wget -T 20 -O /tmp/consola.apk https://github.com/Alexeiare21/luci-theme-consola/releases/latest/download/luci-theme-consola.apk && apk add --allow-untrusted /tmp/consola.apk
```

> 🧩 **Basado en [UniWRT Portal](https://github.com/ox1d3x3/uniwrt-luci)** de [ox1d3x3](https://github.com/ox1d3x3) (Apache-2.0).
> Consola partió de su capa de estilos para los controles de LuCI y de su diseño de panel y mapa de red. Sobre esa base añade
> vistas nuevas (clientes con historial, puertos, topología, VPN, zonas de seguridad…) y ayudas en español en los formularios.
> Detalles en [Créditos](#créditos).

---

## Capturas

<table>
  <tr>
    <td width="50%"><img src="docs/capturas/panel-claro.png" alt="Panel en modo claro"></td>
    <td width="50%"><img src="docs/capturas/topologia.png" alt="Topología de la red"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Panel en modo claro</b>: el tema sigue al sistema o al modo que elijas</sub></td>
    <td align="center"><sub><b>Topología</b>: mapa con zoom y tráfico en tiempo real en el sentido de cada conexión</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/clientes.png" alt="Lista de clientes"></td>
    <td width="50%"><img src="docs/capturas/dispositivos.png" alt="Dispositivos de red"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Clientes</b>: fabricante, señal, consumo de 24 h e historial de cada equipo</sub></td>
    <td align="center"><sub><b>Dispositivos</b>: el router y los equipos de red que tiene alrededor</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/acceso.png" alt="Pantalla de acceso"></td>
    <td width="50%"><img src="docs/capturas/internet.png" alt="Estado de Internet"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Acceso</b>: pantalla de inicio de sesión del tema</sub></td>
    <td align="center"><sub><b>Internet</b>: conexión, ping y DNS en vivo</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/zonas.png" alt="Zonas de seguridad"></td>
    <td width="50%"><img src="docs/capturas/reglas.png" alt="Reglas de tráfico con contador"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Zonas de seguridad</b>: qué red puede hablar con cuál, de un vistazo</sub></td>
    <td align="center"><sub><b>Reglas de tráfico</b>: filtros, flujos por zona y coincidencias en vivo</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/regla-dialogo.png" alt="Diálogo de regla con resumen"></td>
    <td width="50%"><img src="docs/capturas/vpn.png" alt="Resumen de VPN"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Editar regla</b>: resumen en una frase, grupos y horarios predefinidos</sub></td>
    <td align="center"><sub><b>VPN</b>: WireGuard y OpenVPN en un solo sitio, con asistentes</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/interfaces.png" alt="Interfaces en tarjetas"></td>
    <td width="50%"><img src="docs/capturas/wifi.png" alt="WiFi agrupado por radio"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Interfaces</b> en tarjetas, con el papel de cada red</sub></td>
    <td align="center"><sub><b>WiFi → Avanzado</b>, por banda: redes que emite, enlace y clientes</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/perfiles.png" alt="Perfiles de velocidad"></td>
    <td width="50%"><img src="docs/capturas/perfil-aplicar-a.png" alt="Aplicar un perfil a redes y equipos"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Perfiles de velocidad</b>: límites de bajada y subida por red o por equipo</sub></td>
    <td align="center"><sub><b>Aplicar a</b>: redes enteras o equipos concretos, con búsqueda</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/topologia-ajustes.png" alt="Ajustes de un equipo en la Topología"></td>
    <td width="50%"><img src="docs/capturas/topologia-acciones.png" alt="Reglas y acciones de un equipo"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Ajustes del equipo</b>: nombre, nota, icono, límite de velocidad e IP fija</sub></td>
    <td align="center"><sub><b>Reglas y acciones</b>: crear una regla para ese equipo, reconectar, bloquear o eliminar</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/dialogo-botones.png" alt="Botones de guardar fijos en los diálogos"></td>
    <td width="50%"><img src="docs/capturas/aviso-guardado.png" alt="Aviso de guardado en la barra superior"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Diálogos</b>: Guardar y Descartar siempre a la vista</sub></td>
    <td align="center"><sub><b>Avisos</b>: «Guardado» como píldora en la barra superior, que se va sola</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/internet-cable.png" alt="Internet por el cable con el WiFi de reserva"></td>
    <td width="50%"><img src="docs/capturas/puertos.png" alt="Puertos en tarjetas"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Internet automático</b>: pasa del WiFi al cable del puerto WAN y vuelve solo</sub></td>
    <td align="center"><sub><b>Puertos</b>: velocidad, equipo, VLAN y tráfico de cada puerto</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/capturas/app-movil.png" width="45%" alt="Guía para instalar la consola como app"></td>
    <td width="50%" align="center"><img src="docs/capturas/clientes-movil.png" width="45%" alt="Clientes en tarjetas en el móvil"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>App en el móvil</b>: en la pantalla de inicio del iPhone, el iPad o Android</sub></td>
    <td align="center"><sub><b>Clientes en el móvil</b>: una tarjeta por equipo</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/apariencia.png" alt="Ajustes de apariencia"></td>
    <td width="50%" align="center"><img src="docs/capturas/movil.png" width="45%" alt="Panel en el móvil"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Apariencia</b>: modo, color de acento, densidad y animaciones</sub></td>
    <td align="center"><sub><b>En el móvil</b>: misma consola, adaptada a pantalla pequeña</sub></td>
  </tr>
</table>

<sub>Capturas de una máquina virtual de demostración (OpenWrt 25.12.6, x86-64) con radios WiFi simuladas. Los equipos, redes WiFi, direcciones y MAC son inventados: no corresponden a ninguna red real.</sub>

## Funciones

### Vistas nuevas
- **Panel**: procesador, memoria, almacenamiento y temperatura en la barra superior; Internet y router junto al tráfico en vivo; redes en el orden de la conexión, una tarjeta por radio y clientes. Es la página de inicio.
- **Topología**:
  - mapa de la red con el router, los puntos de acceso y los equipos, y el puerto o WiFi de cada uno;
  - zoom, arrastre, vista horizontal o vertical, ramas plegables y botones para ver una sola red;
  - tráfico en tiempo real: las líneas se mueven en el sentido de la conexión, con la velocidad bajo cada equipo;
  - panel de cada equipo con Resumen, Estadísticas y Ajustes (nombre, nota, icono, límite de velocidad, IP fija, reglas, reconectar, bloquear y eliminar).
- **Clientes**:
  - fabricante (tabla OUI local), señal, velocidad, consumo de 24 h y eventos de conexión;
  - nombres y notas propios;
  - bloqueo de clientes WiFi que se mantiene aunque el equipo se reconecte.
- **Dispositivos** y **Puertos**: el router, sus enlaces y qué equipo hay detrás de cada puerto.
- **Internet**: estado de la conexión con pruebas de ping y DNS.
- **WiFi**: de qué red recibe el router y qué redes emite, por separado. Buscar y conectarse a otra red con un asistente que vuelve atrás si falla, y crear, editar, pausar u ocultar las propias.
- **Radios**: uso de cada banda en 24 h, canal y potencia de cada radio, y las redes de alrededor sobre el espectro.
- **Entrada de Internet automática** (apagada de fábrica): en un router que extiende una red por WiFi con `relayd`, pasa Internet al cable del puerto WAN al conectarlo y vuelve al WiFi al quitarlo. Cómo activarla: [registro de cambios](CHANGELOG.md).
- **App en el móvil**: se añade a la pantalla de inicio del iPhone, el iPad o Android y se abre con su propio icono.
- **VPN → Resumen**: servidores y clientes de WireGuard y OpenVPN, con asistentes para crearlos.
- **Zonas de seguridad**:
  - tarjetas por zona y matriz de tráfico entre zonas;
  - asistente **Crear zona** (Invitados, IoT, Servidores, VPN) y **Eliminar zona**.
- **Apariencia**: modo, acento, densidad, animaciones y frecuencia de actualización.

### Páginas de OpenWrt mejoradas
- **Interfaces** en tarjetas, separando la red principal de las auxiliares (relés, enlaces WiFi cliente, wan6).
- **WiFi → Avanzado**, agrupado por radio: redes que emite, enlace con la red superior y clientes conectados.
- **Reglas de tráfico**:
  - filtros y chips de flujo por zona;
  - reglas integradas marcadas;
  - columna de **coincidencias en vivo** leída de nftables.
- **Ayudas en español** en los diálogos de interfaz, WiFi, WireGuard, OpenVPN, rutas por directiva, reglas, reenvío de puertos, NAT, conjuntos IP y zonas:
  - subtítulos por campo;
  - guías «¿Cuál elijo?»;
  - resumen en una frase de lo que hace cada regla.

### Diseño
- Barra lateral de iconos y menú reorganizado por tareas (Panel, Topología, Dispositivos, Clientes, Puertos, Ajustes).
- Modo oscuro, claro y automático, con color de acento configurable.
- Todo se sirve desde el router: sin fuentes web, CDN, analítica ni comprobaciones de actualización.

## Instalación

| | Paquete `.apk` (recomendado) | Archivo `.tar.gz` | Firmware con el tema |
|---|---|---|---|
| **Para** | Cualquier router con OpenWrt 25.12+ | OpenWrt con LuCI en ucode sin `apk` (no probado en todas las versiones) | Instalar OpenWrt desde cero con el tema |
| **Actualizar** | `apk add` del nuevo `.apk` | Repetir `sh instalar.sh` | Instalar el `.apk` nuevo |
| **Desinstalar** | `apk del luci-theme-consola` | `sh instalar.sh --desinstalar` | `apk del luci-theme-consola` |

### Paquete `.apk`

```sh
wget -T 20 -O /tmp/consola.apk https://github.com/Alexeiare21/luci-theme-consola/releases/latest/download/luci-theme-consola.apk
apk add --allow-untrusted /tmp/consola.apk
```

Sin consola: descarga el `.apk` desde [Releases](https://github.com/Alexeiare21/luci-theme-consola/releases/latest)
y súbelo en LuCI → **Sistema → Software → Subir paquete…**

`--allow-untrusted` es necesario porque el paquete no está firmado con la clave de OpenWrt (solo lo están los
oficiales). Puedes comprobar el archivo con `sha256sums.txt` de cada versión.

Dependencias, que `apk` instala solas: `luci-base rpcd rpcd-mod-ucode rpcd-mod-file ucode-mod-fs nftables-json`.

### Archivo `.tar.gz`

```sh
cd /tmp && tar -xzf luci-theme-consola-*.tar.gz && cd luci-theme-consola-*/
sh instalar.sh                # instalar
sh instalar.sh --desinstalar  # quitar
```

### Firmware con el tema incluido

OpenWrt limpio, sin ninguna configuración (192.168.1.1, sin contraseña, WiFi apagado), que arranca con el tema activo y en español.

- **Linksys EA7300 v1**: imágenes listas en [Releases](https://github.com/Alexeiare21/luci-theme-consola/releases/latest).
  Usa `factory.bin` desde el firmware original y `sysupgrade.bin` desde OpenWrt.
- **Cualquier otro router**: busca su *target* y *perfil* en el [Firmware Selector](https://firmware-selector.openwrt.org) y elige:
  - **en GitHub**: haz un *fork*, entra en **Actions → Construir firmware → Run workflow** y descarga el resultado
    (unos 2–5 minutos) en la sección «Artifacts» de esa ejecución;
  - **en tu PC** (Linux o WSL): `bash empaquetar/construir-firmware.sh 25.12.6 <target> <perfil> ./salida luci-theme-consola-*.apk`

> ⚠️ Comprueba que el modelo **y la versión de hardware** coinciden (por ejemplo EA7300 **v1** ≠ v2) y sigue la
> página del modelo en [openwrt.org/toh](https://openwrt.org/toh/start). Instalar firmware es responsabilidad de quien lo hace.

### Activar el tema

El paquete lo activa al instalarse. Para cambiar de tema: LuCI → **Sistema → Sistema → Idioma y estilo**, o por SSH:

```sh
uci set luci.main.mediaurlbase='/luci-static/consola' && uci commit luci
```

## Configuración

Desde **Ajustes → Sistema → Apariencia**, o con `uci` en la sección `luci.consola`:

| Opción | Valores | Por defecto | Qué hace |
|---|---|---|---|
| `mode` | `dark` · `light` · `auto` | `dark` | Modo de color; `auto` sigue al sistema operativo |
| `accent` | `#RRGGBB` | `#4797ff` | Color de acento |
| `density` | `normal` · `compact` | `normal` | Espaciado de listas y tarjetas |
| `motion` | `auto` · `reduced` | `auto` | Animaciones normales o reducidas |
| `refresh` | `3` · `5` · `10` · `30` | `5` | Segundos entre actualizaciones de las vistas en vivo |

```sh
uci set luci.consola.mode='auto'
uci commit luci
```

Los nombres, notas y bloqueos de clientes se guardan en `/etc/config/consola`.

## Tecnologías

| Pieza | Para qué se usa |
|---|---|
| **LuCI** (JavaScript del lado del navegador: `view`, `rpc`, `uci`, `poll`, `network`) | Vistas nuevas y mejoras de las páginas de OpenWrt, sin recargar la página |
| **ucode** | Plantillas del tema (`header`, `footer`, inicio de sesión), plugin rpcd y colector de clientes |
| **rpcd + ubus** | Plugins `consola.fw` (contadores del cortafuegos) y `consola.wifi` (conexión a otras redes) y acceso controlado con ACL |
| **UCI** | Configuración: `luci.consola` (apariencia) y `/etc/config/consola` (clientes) |
| **nftables / fw4** (salida JSON) | Coincidencias en vivo de cada regla de tráfico |
| **hostapd / iwinfo** | Clientes WiFi, señal y bloqueo |
| **procd** | Servicio `consola-stats`, que lleva el historial de clientes y de las radios y vuelve a encender las redes que OpenWrt deja apagadas, y `consola-entrada` (apagado de fábrica), que pasa Internet del WiFi al cable del puerto WAN y al revés |
| **CSS** con variables (*custom properties*) y `color-mix()` | Modo oscuro/claro y color de acento sin duplicar estilos |
| **Node.js** (`build.js`) | Une `src/*.css` en el `cascade.css` final |
| **apk-tools 3** e **Image Builder** de OpenWrt | Paquete `.apk` y firmware a medida |
| **GitHub Actions** | Comprobaciones, publicación de versiones y firmware para cualquier router |
| Lista **OUI del IEEE** (vía `manuf` de Wireshark) | Fabricante de cada equipo, guardado en el router |

## Compatibilidad

| | |
|---|---|
| **OpenWrt** | 25.12 y posteriores (`apk`). Versiones anteriores con LuCI en ucode: archivo `.tar.gz`, sin garantía |
| **Paquete** | `.apk`, independiente de la arquitectura (`noarch`): sirve para MIPS, ARM, x86… |
| **Requisitos** | `luci-base` con plantillas ucode, `rpcd-mod-ucode`, `nftables-json` (los instala `apk`) |
| **Espacio** | Unos 2 MB |
| **Navegadores** | Chrome, Edge, Firefox y Safari actuales, de escritorio y móvil |
| **Probado en** | Linksys EA7300 v1 (ramips/mt7621) y x86-64 en máquina virtual |

## Preguntas frecuentes

<details>
<summary><b>Attended Sysupgrade falla con «Impossible package selection: missing (luci-theme-consola)»</b></summary>
<br>

Attended Sysupgrade pide a los servidores de OpenWrt una imagen con todos los paquetes instalados, y esos
servidores solo conocen los paquetes oficiales. Quita el tema de esa petición y vuelve a instalarlo después:

```sh
owut upgrade --remove luci-theme-consola
# tras reiniciar:
apk add --allow-untrusted /tmp/consola.apk
```

En la página de LuCI: activa el modo avanzado (`uci set attendedsysupgrade.client.advanced_mode='1' && uci commit attendedsysupgrade`),
quita `luci-theme-consola` de la lista de paquetes y actualiza conservando la configuración.
También puedes generar el firmware nuevo con el tema ya dentro desde **Actions → Construir firmware**.
</details>

<details>
<summary><b>LuCI se ve sin estilos tras actualizar el firmware</b></summary>
<br>

Una actualización de firmware borra los paquetes instalados a mano, pero conserva `/etc/config`, así que LuCI
sigue apuntando a un tema que ya no está. Vuelve a instalar el `.apk`, o vuelve al tema de serie:

```sh
uci set luci.main.mediaurlbase='/luci-static/bootstrap' && uci commit luci
```
</details>

<details>
<summary><b>El comando de instalación da «Connection timed out»</b></summary>
<br>

El router no llega a GitHub. Comprueba que tiene Internet y DNS (`ping -c 3 github.com`) y la hora correcta (`date`).
Sin descargar nada en el router: baja el `.apk` en el PC desde [Releases](https://github.com/Alexeiare21/luci-theme-consola/releases/latest)
y súbelo en **Sistema → Software → Subir paquete…**, o cópialo con `scp` a `/tmp`.
</details>

<details>
<summary><b>La página se ve rara tras actualizar el tema</b></summary>
<br>

El navegador usa la hoja de estilos anterior. Recarga una vez sin caché: <kbd>Ctrl</kbd>+<kbd>Mayús</kbd>+<kbd>R</kbd>.
</details>

<details>
<summary><b>Una entrada del menú no aparece o no cambia</b></summary>
<br>

LuCI guarda el menú en caché. Bórrala y vuelve a iniciar sesión:

```sh
rm -f /tmp/luci-indexcache* && rm -rf /tmp/luci-modulecache/
```
</details>

<details>
<summary><b>¿El tema cambia la configuración de mi red?</b></summary>
<br>

No. Instalarlo solo cambia el tema activo de LuCI (y el idioma a español si LuCI está en «automático» y el paquete de español está instalado) y crea `/etc/config/consola` (vacío). Nada cambia
hasta que tú lo guardas, con los botones de siempre de LuCI o los de las páginas del tema (Guardar, Conectar…).
</details>

## Compilar desde el código

```
src/*.css              estilos por capas  →  node build.js  →  www/luci-static/consola/css/cascade.css
www/luci-static/       vistas (view/consola/*.js), ayudas (consola/*.js), menú, logotipo, tabla OUI
usr/share/             plantillas ucode, menú de LuCI, ACL, plugin rpcd, colector de clientes
etc/init.d/            servicios consola-stats y consola-entrada
empaquetar/            .apk, .tar.gz y firmware (Image Builder oficial)
herramientas/          comprobaciones automáticas
```

| Tarea | Comando |
|---|---|
| Comprobar antes de subir | `node herramientas/comprobar.js` |
| Probar en un router propio (copia por SSH) | `sh deploy.sh 192.168.1.1` |
| Generar `.apk` y `.tar.gz` (Linux/WSL) | `sh empaquetar/empaquetar.sh "$(bash empaquetar/herramienta-apk.sh)" salida` |
| Generar firmware (Linux/WSL) | `bash empaquetar/construir-firmware.sh 25.12.6 <target> <perfil> salida salida/luci-theme-consola-*-r1.apk` |

### Publicar una versión

1. Sube el número en `usr/share/ucode/luci/template/themes/consola/version`.
2. Anota los cambios en [CHANGELOG.md](CHANGELOG.md).
3. `git commit -am "Versión X.Y.Z" && git tag vX.Y.Z && git push && git push --tags`.
   GitHub Actions publica la versión con los paquetes.

## Cambios

Todo el trabajo, versión a versión, está en **[CHANGELOG.md](CHANGELOG.md)**. Las descargas de cada versión, en
[Releases](https://github.com/Alexeiare21/luci-theme-consola/releases).

## Créditos

- **[UniWRT Portal](https://github.com/ox1d3x3/uniwrt-luci)** de [ox1d3x3](https://github.com/ox1d3x3), con licencia Apache-2.0.
  Es el proyecto del que parte Consola: su capa de estilos para los controles de LuCI (`src/widgets.css`), los estilos de
  sus vistas de panel y mapa de red (`src/views.css`) y nombres de variables de color de `src/base.css`, todo modificado.
  Si buscas un tema en inglés compatible con OpenWrt 23.05 y 24.10, échale un vistazo.
- **[OpenWrt](https://openwrt.org)** y **[LuCI](https://github.com/openwrt/luci)**: el sistema y la interfaz sobre los que funciona el tema.
- Tabla de fabricantes: lista pública de prefijos MAC del IEEE, a través del archivo `manuf` de [Wireshark](https://www.wireshark.org).

Detalles legales en [NOTICE](NOTICE).

---

<div align="center">

Hecho por [Alexeiare21](https://github.com/Alexeiare21) · Licencia [Apache 2.0](./LICENSE)

Proyecto independiente, sin relación con OpenWrt ni con ningún fabricante de equipos de red.<br>
El diseño se inspira en el estilo visual de UniFi OS, pero no usa logotipos, iconos ni código de Ubiquiti.<br>
Ubiquiti, UniFi y UniFi OS son marcas de Ubiquiti Inc.; este proyecto no está afiliado, patrocinado ni respaldado por Ubiquiti.

Si te resulta útil, una ⭐ ayuda a que otros lo encuentren.

</div>

# UniOsX — tema de consola para LuCI (OpenWrt)

Tema oscuro/claro para **LuCI**, la interfaz web de **OpenWrt**, con aspecto de consola de red
moderna y ayudas en español pensadas para quien no es experto en redes.

Funciona en **cualquier router que ejecute OpenWrt 25.12 o posterior**: el paquete es `noarch`
(solo HTML, CSS, JavaScript y ucode), no depende del procesador ni del modelo.

> Nombre del paquete en OpenWrt: **`luci-theme-consola`**.

## Qué añade

| Sección | Qué hace |
|---|---|
| **Panel** | Estado del router, Internet, recursos, tráfico en vivo, redes, radios y clientes de un vistazo. |
| **Topología** | Mapa de la red: router, puntos de acceso, equipos y por qué puerto o WiFi está cada uno. |
| **Dispositivos / Clientes / Puertos** | Listas con fabricante, señal, consumo de 24 h, historial, nombres y notas, y bloqueo de clientes WiFi. |
| **Internet** | Estado de la conexión con pruebas de ping y DNS. |
| **VPN** | Resumen de WireGuard y OpenVPN, con asistentes para crear servidor o cliente. |
| **Zonas de seguridad** | Vista por zonas del cortafuegos: crear zona (Invitados, IoT, Servidores…), matriz de tráfico entre zonas, reglas con resumen en lenguaje sencillo y contador de coincidencias en vivo. |
| **Ayudas en formularios** | Subtítulos y guías «¿Cuál elijo?» en interfaces, WiFi, VPN, reglas, reenvío de puertos y NAT. |
| **Apariencia** | Modo oscuro, claro o automático, color de acento, densidad y animaciones. |

## Requisitos

- OpenWrt **25.12 o posterior** con LuCI (el gestor de paquetes es `apk`).
- Espacio libre: unos 2 MB.
- Dependencias, que `apk` instala solas: `luci-base rpcd rpcd-mod-ucode rpcd-mod-file ucode-mod-fs nftables-json`.

## Instalación

### Opción A — paquete `.apk` (recomendada, cualquier router con OpenWrt 25.12+)

Por SSH en el router:

```sh
wget -O /tmp/consola.apk https://github.com/Alexeiare21/UniOsX-Luci-theme/releases/latest/download/luci-theme-consola.apk
apk add --allow-untrusted /tmp/consola.apk
```

O sin consola: descarga el `.apk` desde [Releases](https://github.com/Alexeiare21/UniOsX-Luci-theme/releases)
y súbelo en LuCI → **Sistema → Software → Subir paquete…**

Al terminar, recarga la página: el tema queda activo. Si tienes el paquete de idioma
`luci-i18n-base-es`, LuCI queda en español.

`--allow-untrusted` hace falta porque el paquete no está firmado con la clave de OpenWrt
(solo los paquetes oficiales lo están). Puedes comprobar el archivo con `sha256sums.txt` de la versión.

### Opción B — archivo `.tar.gz` con instalador (OpenWrt sin `apk`)

Para routers con versiones anteriores de OpenWrt que tengan LuCI con ucode (no probado en
todas las versiones):

```sh
cd /tmp && tar -xzf luci-theme-consola-*.tar.gz && cd luci-theme-consola-*/
sh instalar.sh              # instalar
sh instalar.sh --desinstalar
```

### Opción C — firmware con el tema ya incluido

Un OpenWrt limpio (como recién instalado, sin ninguna configuración) que arranca ya con el tema y en español.

- **Linksys EA7300 v1**: imágenes listas en [Releases](https://github.com/Alexeiare21/UniOsX-Luci-theme/releases)
  (`factory.bin` para instalar desde el firmware original, `sysupgrade.bin` desde OpenWrt).
- **Cualquier otro router**: busca su *target* y *perfil* en el
  [Firmware Selector de OpenWrt](https://firmware-selector.openwrt.org) y genera la imagen:
  - **en GitHub** (sin instalar nada): haz un *fork* de este repositorio, entra en
    **Actions → Construir firmware → Run workflow**, escribe versión, target y perfil, y descarga
    el resultado al terminar (unos 2–5 minutos) en la sección «Artifacts» de esa ejecución;
  - **en tu PC** (Linux o WSL): `bash empaquetar/construir-firmware.sh 25.12.6 ramips/mt7621 linksys_ea7300-v1 ./salida luci-theme-consola-*.apk`

Tras instalar el firmware: entra en http://192.168.1.1, pon una contraseña de root, activa el WiFi
y elige tu zona horaria.

> ⚠️ Instalar firmware es responsabilidad de quien lo hace. Comprueba que el modelo **y la versión de
> hardware** coinciden (por ejemplo EA7300 **v1** ≠ v2) y sigue la página del modelo en
> [openwrt.org/toh](https://openwrt.org/toh/start).

## Desinstalar

```sh
apk del luci-theme-consola
```

LuCI vuelve al tema Bootstrap. Los nombres y notas de clientes se guardan en `/etc/config/consola`.

## Desarrollo

```
src/*.css              estilos por capas → node build.js → www/luci-static/consola/css/cascade.css
www/luci-static/       vistas (view/consola/*.js), ayudas (consola/*.js), menú, iconos
usr/share/             plantillas ucode del tema, menú de LuCI, permisos (ACL), plugin rpcd, colector
etc/init.d/            servicio consola-stats (historial de clientes cada 30 s)
empaquetar/            generar .apk, .tar.gz y firmware
herramientas/          comprobaciones automáticas
```

- Probar en un router propio: `sh deploy.sh 192.168.1.1` (genera el CSS y copia el tema por SSH).
- Comprobar antes de subir: `node herramientas/comprobar.js`.
- Generar los paquetes: `sh empaquetar/empaquetar.sh "$(bash empaquetar/herramienta-apk.sh)" salida`.

### Publicar una versión nueva

1. Sube el número en `usr/share/ucode/luci/template/themes/consola/version` (p. ej. `1.0.22`).
2. Crea el commit y la etiqueta, y súbelos:
   ```sh
   git commit -am "Versión 1.0.22"
   git tag v1.0.22
   git push && git push --tags
   ```
3. GitHub Actions crea la versión en **Releases** con el `.apk` y el `.tar.gz`.

## Licencia y créditos

[Apache License 2.0](LICENSE). Parte de los estilos deriva de
[luci-theme-uniwrt](https://github.com/ox1d3x3/uniwrt-luci) (Apache-2.0); los detalles están en [NOTICE](NOTICE).
La tabla de fabricantes se generó a partir de la lista pública de prefijos MAC del IEEE (vía el archivo `manuf` de Wireshark).

Proyecto independiente, sin relación con OpenWrt ni con ningún fabricante de equipos de red.

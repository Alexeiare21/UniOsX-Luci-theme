# Registro de cambios

Todas las versiones del tema **Consola** (`luci-theme-consola`). Las descargas de cada versión publicada
están en [Releases](https://github.com/Alexeiare21/luci-theme-consola/releases).

Formato: lo más reciente primero. Cada entrada agrupa las versiones de desarrollo que forman una misma mejora.

---

## Próxima versión (sin publicar)

_Nada todavía._

---

## 1.0.36 — 11 dic 2026 · En inglés

**Resumen**: la consola también está en **inglés**.

**In English**: Consola is now available in English. It follows LuCI's language; change it in **Settings → Appearance → Language**.

- **Idioma**: el tema sale en español o en inglés según el idioma de LuCI. Se elige en **Ajustes → Apariencia → Idioma**. En español no cambia nada; en cualquier otro idioma, las páginas del tema se ven en inglés.
- **Al instalar ya no se cambia el idioma**: con el idioma en automático manda el del navegador.
- **Para colaborar**: las traducciones están en `po/en.po`.

---

## 1.0.35 — 11 dic 2026 · WiFi y Radios

**Resumen**: páginas nuevas de **WiFi** y de **Radios**; las redes del router ya no se quedan apagadas al guardar un cambio de WiFi; y varias mejoras de seguridad al conectarse a otras redes. Reúne las versiones de desarrollo 1.0.31 a 1.0.35. **Conviene actualizar** si tu router recibe Internet por WiFi.

**Nuevo: página WiFi** (Ajustes → WiFi)

- **Dos bloques separados**: arriba, la WiFi de la que recibe el router; abajo, las redes que emite. La página WiFi de LuCI sigue en la pestaña «Avanzado».
- **Conectar a otra red**: «Buscar redes» muestra las de alrededor y cada una tiene su botón «Conectar», con un asistente que pide la contraseña (y el usuario en las redes de empresa). El router prueba la conexión y, si falla, vuelve solo a como estaba y dice por qué.
- **Redes ocultas y filtro MAC**: si la otra red no responde, el asistente enseña la dirección MAC que hay que autorizar y explica cómo hacerlo.
- **Redes que emite el router**: crear, editar, pausar y eliminar, en una o en las dos bandas.
- **Ver la contraseña**: el botón del ojo enseña la contraseña guardada de cada red.
- **Filtro MAC**: las direcciones se pueden escribir con dos puntos, guiones, puntos o sin separadores, y se descartan las repetidas.

**Nuevo: página Radios** (icono de la barra lateral)

- **Rendimiento**: cuánto se usa cada banda, con historial de 24 horas.
- **Radios**: canal, ancho, potencia, equipos conectados y reintentos, con los ajustes de cada radio.
- **Entorno**: las redes de alrededor sobre el espectro y la ocupación de cada canal.

**Nuevo: cuenta atrás al guardar**

- En WiFi y Radios, el aviso dice cuántos segundos faltan («Listo en 12 s»). No se va hasta que las redes vuelven a emitir de verdad; si alguna no vuelve, lo dice. El tiempo es aproximado y se ajusta con cada cambio.

**Errores corregidos de versiones anteriores**

- **Redes apagadas al guardar**: con el router conectado a otra WiFi, al añadir o cambiar una red propia de esa misma banda, OpenWrt podía dejarla sin emitir aunque apareciera como activa. Por eso un equipo recién autorizado no podía entrar, o una red parecía no ocultarse bien. Ahora el servicio `consola-stats` lo detecta y la enciende en unos 10 segundos, sin cortar Internet ni las demás redes.
- **Historial de clientes**: la copia que se guarda cada 6 horas fallaba y reiniciaba el servicio. Ahora se guarda y se conserva aunque se vaya la luz.

**Seguridad**

- **Antenas que imitan tu red**: al conectar a una red guardada no se acepta una seguridad peor que la suya, aunque la anuncie una antena con el mismo nombre.
- **WiFi de empresa**: se comprueba que el servidor sea el auténtico antes de entregar el usuario y la contraseña. Se puede desactivar, con un aviso.
- **WiFi ajena**: la red a la que se conecta el router entra siempre por la zona de Internet, nunca por la de tus equipos.
- **Bandas sin contraseña**: si una red tiene una banda abierta y otra protegida, sale un aviso, y al poner contraseña se protegen todas.
- **Equipos vetados**: la lista se guarda en todas las bandas de la red.
- **Permisos**: un usuario de LuCI con permisos limitados necesita uno propio para usar estas páginas, y los datos de las radios se filtran para que no puedan ejecutar código en el navegador.

**Detectado y corregido al revisar las páginas nuevas**

Antes de publicar se revisaron el código (10 fallos) y la seguridad (7 fallos, incluidos en el apartado anterior). Entre los del código:

- «Guardado» sale solo cuando el router confirma el cambio; si falla, se deshace.
- Conectarse a una red nueva ya no borra la que estaba guardada en esa radio.
- Editar una red de dos bandas cambia solo lo que tocas, sin copiar los ajustes de una banda a la otra.
- Guardar un ajuste de una radio no cambia su canal.
- «Activar» una red enciende también su radio si estaba apagada.
- La casilla «Ocultar el nombre» ya no cuenta las bandas apagadas.
- En un router sin WiFi, estas páginas no aparecen en el menú.

**Después de actualizar**: recarga la página sin caché (<kbd>Ctrl</kbd>+<kbd>F5</kbd>). Si WiFi o Radios no aparecen en el menú, cierra sesión y vuelve a entrar. El historial de Radios empieza a contar desde ese momento.

**Probado** en una máquina virtual con radios simuladas y, en parte, en un Linksys EA7300 v1.

**Limitación conocida**: con una radio ya conectada a otra WiFi, buscar una red oculta puede tardar demasiado y decir que no existe. Si pasa, vuelve a intentarlo.

**Para actualizar**, desde la consola del router:

```sh
wget -T 20 -O /tmp/consola.apk https://github.com/Alexeiare21/luci-theme-consola/releases/latest/download/luci-theme-consola.apk && apk add --allow-untrusted /tmp/consola.apk
```

---

## 1.0.30 — 10 dic 2026 · Corrección del paquete .apk

**Resumen**: corrige un fallo leve de seguridad del paquete `.apk` y hace que las actualizaciones se completen solas. Si instalaste Consola con el `.apk`, **conviene actualizar**. El tema se ve y funciona igual que en la 1.0.29.

- **Corregido (seguridad)**: al instalar el `.apk`, los archivos y carpetas del tema quedaban a nombre del usuario `nobody` en lugar de `root`. Un programa del router que funcionara como `nobody` y tuviera un fallo de seguridad podría haberlos modificado, y algunos se ejecutan con todos los permisos. Afecta a los `.apk` desde la 1.0.22 hasta la 1.0.29.
- **Al actualizar se corrigen también las instalaciones anteriores**: no hace falta desinstalar nada, y se conservan la configuración y el tema elegido.
- **No afecta** al firmware para el EA7300 ni a quien instaló el `.tar.gz`.
- **Corregido**: al *actualizar* el `.apk` no se ejecutaba el paso final, así que no se registraba el servicio de la entrada de Internet automática ni se reiniciaba el del historial de tráfico, y el menú podía tardar en cambiar. Ahora se hace solo.
- Al generar el paquete se comprueba que todo sea de `root`; si no lo es, no se publica.

**Para actualizar**, desde la consola del router:

```sh
wget -T 20 -O /tmp/consola.apk https://github.com/Alexeiare21/luci-theme-consola/releases/latest/download/luci-theme-consola.apk && apk add --allow-untrusted /tmp/consola.apk
```

---

## 1.0.29 — 10 dic 2026 · Panel nuevo, Internet automático y app en el móvil

**Resumen**: Panel reorganizado para ver más sin bajar; entrada de Internet que pasa sola del WiFi al cable y vuelve; Consola como app en el iPhone, el iPad y Android; y Puertos y Clientes en tarjetas. Reúne las versiones de desarrollo 1.0.25 a 1.0.29.

**Panel reorganizado**

<p>
  <img src="docs/capturas/panel-oscuro.png" width="100%" alt="Panel nuevo: recursos en la barra superior, Internet y Router en una tarjeta y el tráfico al lado">
</p>
<p>
  <img src="docs/capturas/panel-claro.png" width="72%" alt="Panel nuevo en modo claro">
  <img src="docs/capturas/movil.png" width="24%" alt="Panel nuevo en el móvil">
</p>

- **Recursos en la barra superior**, junto al título: procesador, memoria, almacenamiento y temperatura de las radios. Al pasar el ratón se ven los detalles y al pulsar se abre Estado.
- **Internet y Router en una sola tarjeta**, con **Tráfico hacia Internet** al lado, del mismo tamaño. Internet dice también por dónde sale (WiFi o cable).
- Todo se recoloca solo en ventanas estrechas, con el panel lateral abierto y en el móvil.

*La sección Redes sigue el orden de la conexión*
- Primero **Internet**, con la entrada que se usa de verdad (puerto WAN, WiFi u otro puerto); después los **puertos LAN** con la red de cada uno, las **redes activas** y, en una sola línea, las que no tienen conexión.
- Corregido: una red desactivada a propósito salía como fallo («Sin enlace», «WiFi · undefined») y su enlace WiFi aparecía como otra red.
- Corregido: una red cuyos puertos no tienen cable salía como «Activa».
- Corregido: con varias salidas, el Panel tomaba como puerta de enlace la primera de la lista en vez de la que se usa.

**Nuevo: entrada de Internet automática (WiFi ⇄ cable)**

<p>
  <img src="docs/capturas/internet-cable.png" width="100%" alt="Panel con Internet por el cable del puerto WAN y el WiFi de reserva">
</p>

Para routers que extienden una red por WiFi con un relé (`relayd`). Al conectar un cable al puerto WAN, el router mira qué trae y cambia solo; al quitarlo, o si deja de responder, vuelve al WiFi.

- **La misma red del enlace WiFi**, con o sin etiqueta VLAN: los equipos conservan su dirección. El corte es de 2 a 3 segundos al pasar al cable y de 10 a 12 al volver al WiFi.
- **Otra red con Internet** (un módem, otro router): este router pasa a repartir las direcciones y solo deja a los equipos salir a Internet, no a la otra red.
- **Un cable que no sirve**: se queda en el WiFi y lo vuelve a probar cada cierto tiempo.
- El Panel, Internet y Topología muestran por dónde se sale y qué queda de reserva. Cuando hay varias salidas, toman la ruta que se usa de verdad.
- No cambia la configuración de red guardada: tras un reinicio empieza por WiFi y vuelve a mirar el cable.
- **Viene apagada.** Se activa por SSH:

```sh
uci set consola.entrada=entrada
uci set consola.entrada.activo=1
uci commit consola
/etc/init.d/consola-entrada start
```

- Para volver al WiFi y apagarla: `/etc/init.d/consola-entrada stop`, y `uci set consola.entrada.activo=0; uci commit consola`.
- Ten en cuenta: si el enlace WiFi comparte radio con tu red, esa red se reinicia unos segundos en cada cambio. El cambio con la misma red está probado en un router real (Linksys EA7300); el caso de «otra red», solo en una máquina virtual.

**Nuevo: Consola como app en el móvil**

<p>
  <img src="docs/capturas/app-movil.png" width="32%" alt="Guía para poner la consola en la pantalla de inicio del móvil">
</p>

Se añade a la pantalla de inicio del iPhone, el iPad o Android y se abre con su propio icono.

- **Icono y modo app**: en iPhone y iPad se abre a pantalla completa, sin las barras del navegador.
- **Respeta la muesca y la barra inferior** del iPhone, en vertical y en horizontal: cabecera, menú, panel lateral, diálogos, Topología y botones de guardar.
- **Guía de instalación** en Ajustes → Apariencia → App en el móvil, con los pasos para iPhone/iPad y para Android.
- **Más cómodo con el dedo**: los elementos del menú miden 44 px y Safari ya no amplía la página al tocar un campo. En la pantalla de acceso, el teclado ya no pone mayúscula en el usuario.
- Corregido: el botón del menú salía descolocado en el móvil.

**Puertos y Clientes, más compactos**

<p>
  <img src="docs/capturas/puertos.png" width="100%" alt="Puertos en tarjetas">
</p>
<p>
  <img src="docs/capturas/puertos-movil.png" width="32%" alt="Puertos en el móvil">
  <img src="docs/capturas/clientes-movil.png" width="32%" alt="Clientes en tarjetas en el móvil">
</p>

- **Puertos** pasa de tabla a tarjetas, en el móvil y en el escritorio: la velocidad va al lado del nombre, los datos en columnas y los puertos sin enlace ocupan una sola línea.
- **Clientes** se ve en tarjetas cuando no hay sitio para la tabla (móvil, tableta o con el panel abierto), con el estado al lado del nombre y sin los campos vacíos. En la tabla, la Experiencia va ahora junto al nombre.
- Corregido: algunos equipos aparecían con una dirección 169.254.x.x aunque tenían otra de la red.

**Otros cambios**
- El servicio que guarda el historial de clientes se reinicia solo si falla varias veces seguidas, y anota en el registro dónde falló.

<sub>Capturas de una máquina virtual de demostración, con datos inventados.</sub>

---

## 1.0.24 — 9 dic 2026 · Topología nueva

**Nuevo: Topología rediseñada**, con zoom, tráfico en tiempo real y un panel con todos los ajustes de cada equipo. Además, los botones de guardar quedan siempre a la vista y los avisos de «Guardado» son discretos y se van solos.

<p>
  <img src="docs/capturas/topologia.png" width="100%" alt="Topología en horizontal con el tráfico en tiempo real">
</p>
<p>
  <img src="docs/capturas/topologia-vertical.png" width="66%" alt="Topología en vertical">
  <img src="docs/capturas/topologia-movil.png" width="24%" alt="Topología en el móvil">
</p>

*Mapa*
- Lienzo con **zoom** (rueda del ratón, pellizco en el móvil, botones **+ / −**) y **arrastre**. El botón de diana, o la tecla 0, **encuadra toda la red**; + y − y las flechas también funcionan con el teclado.
- **Vista horizontal o vertical**. Si no eliges ninguna, en pantallas más altas que anchas (móvil, tableta en vertical) se usa la vertical.
- En el móvil, el primer encuadre se centra en el router a un tamaño que se lee, en lugar de encoger toda la red.
- Más espacio entre equipos, como en las consolas de red: las líneas que llegan a un mismo equipo entran separadas y los nombres de red y la señal (dBm) ya no se pisan con las líneas.
- **Ramas plegables**: el botón en la salida de cada red WiFi o switch oculta o muestra sus equipos.
- **Botones de red** (Lan, Invitados, IoT…): atenúan los equipos de las demás redes para ver solo los de una.
- El botón **+** crea una red nueva desde el propio mapa.
- Leyenda de líneas: cable, WiFi y «a través de la red».
- Iconos de equipo deducidos del nombre, también en español (móvil, portátil, tablet, televisor, enchufe, cámara, impresora…).
- Arreglado: a veces el mapa no se dibujaba al entrar. Ahora reintenta solo y, si no puede, lo dice en lugar de quedarse en blanco.

*Tráfico en tiempo real*
- Con el botón ▶ activado, **todas las líneas en uso se mueven sin pararse** en el sentido del tráfico: hacia el equipo cuando baja y hacia Internet cuando sube. Cuanto más tráfico, más rápido y más gruesa la línea.
- La velocidad de bajada (↓) y de subida (↑) aparece bajo cada equipo, red y router.
- Se queda activado hasta que lo apagas (se recuerda en el navegador). Se detiene con la pestaña oculta, mientras arrastras y con «reducir movimiento» del sistema.

*Panel de un equipo: Resumen, Estadísticas y Ajustes*

<p>
  <img src="docs/capturas/topologia-ajustes.png" width="49%" alt="Ajustes de un equipo en la Topología">
  <img src="docs/capturas/topologia-icono.png" width="49%" alt="Selector de icono desplegable">
</p>
<p>
  <img src="docs/capturas/topologia-acciones.png" width="49%" alt="Reglas de tráfico y acciones del equipo">
</p>

- Un clic en un equipo abre su panel con tres pestañas: **Resumen**, **Estadísticas** (historial de tráfico) y **Ajustes**, que ahora lleva un **engranaje** como icono.
- **Ajustes** reúne todo lo del equipo en un solo sitio:
  - **Nombre** y **Nota** (antes la nota solo estaba en Clientes).
  - **Icono** en un **desplegable**: muestra el elegido y abre la lista con su dibujo; también funciona con el teclado.
  - **Límite de velocidad**: según su red, ilimitado o uno de tus perfiles.
  - **Configuración de IP**: si este router reparte las direcciones de esa red, **Dirección IP fija** y **Registro DNS local** (los demás equipos lo encuentran por su nombre). Si las reparte otro equipo, lo indica.
  - **Reglas de tráfico**: las reglas que ya afectan a ese equipo y **Crear regla**, que abre el formulario con el nombre y la MAC del equipo ya puestos.
  - **Reconectar**, **Bloquear** y **Eliminar** (olvida nombre, nota, icono, bloqueo y límite). Bloquear y Eliminar piden confirmación.
- El botón **Guardar** del panel se queda fijo abajo mientras editas.
- El «Mapa UniWRT» deja de tener pestaña: la Topología cubre lo mismo con menos carga para el router.

**Botones de guardar siempre a la vista**

<p>
  <img src="docs/capturas/dialogo-botones.png" width="100%" alt="Diálogo con los botones Descartar y Guardar fijos abajo">
</p>

- En **todos los diálogos** (editar WiFi, redes, reglas, reenvíos, zonas, perfiles…) los botones **Guardar / Descartar** quedan fijos abajo y el contenido se desliza por detrás. Si cambias algo de arriba, como el nombre, guardas sin bajar hasta el final. También en el móvil.

**Avisos de «Guardado» discretos**

<p>
  <img src="docs/capturas/aviso-guardado.png" width="100%" alt="Aviso «Guardado» como píldora verde en la barra superior">
</p>

- «Guardado.» y los demás avisos breves salen como una **píldora verde** en el centro de la barra superior (en el sitio del título, que vuelve después) y **se van solos** a los 3 segundos. Ya no queda un banner fijo encima de la página.
- Los avisos de cuidado salen en ámbar y duran un poco más. Los errores siguen como banner, con «Descartar», para que no se pierdan.
- En el móvil el aviso ocupa la barra superior un momento, sin tapar nada de la página.

**Otros cambios**
- Perfiles de velocidad en el móvil: sin la doble línea sobre el primer perfil.
- Cada versión publica en Releases sus cambios y las capturas de lo nuevo, sacados de este registro.

**Cómo funciona por dentro**
- `view/consola/topology.js` dibuja el mapa en SVG y reutiliza los elementos en cada lectura. Solo reconstruye el dibujo si cambia la red, y lee los datos del router como mucho cada 5 segundos, una lectura a la vez.
- El tráfico usa animaciones CSS (`stroke-dashoffset`) en lugar de JavaScript, así que no carga el procesador del router ni el del navegador.
- La IP fija se guarda como sección `host` de `/etc/config/dhcp` y el resto del equipo en `/etc/config/consola`.
- `menu-consola.js` sustituye los avisos breves de LuCI (`ui.addNotification` con tipo info o warning, sin botones) por la píldora, y ofrece `ui.cToast()` a las vistas.
- `consola/fwhelp.js` acepta `#c-add=<origen>:<destino>:mac=<MAC>` para abrir una regla nueva ya limitada a un equipo.

---

## 1.0.23 — 5 dic 2026 · Perfiles de velocidad

**Nuevo: Ajustes → Perfiles → Límite de velocidad**

Limita la velocidad de bajada y de subida de cada equipo desde el propio router, por redes enteras o por equipos concretos, sin tocar el WiFi ni otros equipos de la red.

<p>
  <img src="docs/capturas/perfiles.png" width="49%" alt="Lista de perfiles de velocidad">
  <img src="docs/capturas/perfil-aplicar-a.png" width="49%" alt="Perfil con el selector «Aplicar a» abierto">
</p>
<p align="center">
  <img src="docs/capturas/perfiles-movil.png" width="30%" alt="Perfiles de velocidad en el móvil">
</p>

*Menú*
- Nueva sección **Perfiles** en Ajustes (grupo «Seguridad y rutas»), con su propio icono.

*Lista de perfiles*
- Cada perfil muestra su nombre, su límite de bajada (↓) y de subida (↑) y a qué se aplica (redes y número de equipos).
- La columna **Ahora** muestra cuántos equipos se están limitando en este momento y se actualiza cada 10 segundos.
- Interruptor general **Límites de velocidad activos**: los pausa todos al instante sin perder los perfiles.
- **Crear nuevo** abre un perfil vacío.
- **Administrar** muestra casillas para elegir perfiles y borrarlos con **Eliminar** (pide confirmación). **Hecho** vuelve a la lista.
- Un clic en un perfil, o Intro con el teclado, abre su formulario.

*Formulario del perfil*
- **Nombre**, **Límite de bajada** y **Límite de subida**, cada uno con una ayuda (i) y un aviso de error junto al campo.
- Velocidades en Mbps o Kbps, de 0,002 a 1000 Mbps. Admiten coma decimal (0,5) y se ajustan con las flechas del campo o con ↑/↓ del teclado. Si un campo queda vacío, ese sentido no tiene límite.
- El nombre es obligatorio y no se puede repetir.
- Un perfil nuevo se guarda con **Agregar**. En uno existente, **Aplicar cambios** y **Cancelar** solo aparecen cuando hay algo que guardar.

*Aplicar a*
- Selector con búsqueda que muestra las **redes** del router y los **dispositivos** conocidos, con los conectados primero.
- Indica si una red o un equipo ya está en otro perfil (en «…») y, al elegirlo aquí, lo cambia de perfil: cada red o equipo solo puede estar en uno.
- **Añadir por MAC** sirve para equipos que no están conectados ahora.
- El perfil de un equipo manda sobre el de su red. Así se puede limitar una red de invitados y dejar fuera a equipos concretos.
- El perfil fijo **Ilimitado** sirve para esas excepciones: sus equipos y redes nunca se limitan, y no se puede borrar.

*Aplicación inmediata*
- Los cambios se guardan y se aplican al momento, sin pasar por la barra de cambios pendientes de LuCI, y un aviso confirma cada acción.
- El límite es **por equipo**: con un perfil de 4 Mbps, dos equipos pueden usar 4 Mbps cada uno.

*Tableta y móvil*
- En tableta se ven la lista y el formulario completos.
- En el móvil cada perfil se ve como una tarjeta de dos líneas, y el selector de «Aplicar a» se abre como hoja inferior, con Guardar siempre a la vista.

**Cómo funciona por dentro**
- `usr/share/consola/velocidad.uc` lee los perfiles de `/etc/config/consola` y genera reglas de nftables en `/etc/nftables.d/30-consola-velocidad.nft`, dentro de la tabla de fw4.
  - Cada conexión se marca con el perfil de su equipo (por MAC) o, si no tiene, con el de la red por la que entra.
  - Un conjunto dinámico por perfil mide a cada equipo por su IP (IPv4 e IPv6) y descarta lo que pasa del límite.
- Antes de recargar el cortafuegos, las reglas se validan con `fw4 check`. Si fallan, se mantienen las anteriores y la página muestra el error.
- Al apagar los límites o borrar un perfil se eliminan también su cadena y sus conjuntos de nftables, sin dejar restos.
- El plugin rpcd `consola.fw` añade `velocidad_estado` (lectura) y `velocidad_aplicar` (escritura), con sus permisos en la ACL del tema.
- Solo limita el tráfico que el router encamina, no el que circula entre equipos de un mismo puente.

**Desinstalación**
- Al quitar el paquete (`apk del` o `instalar.sh --desinstalar`) se borran las reglas generadas y se recarga el cortafuegos, así que ningún equipo queda limitado.

---

## 1.0.22 — 5 dic 2026 · Primera versión publicada

**Publicación**
- Repositorio en GitHub con README, licencia Apache-2.0 y créditos (NOTICE).
- Paquete **`.apk`** para cualquier router con OpenWrt 25.12+ (`noarch`) y **`.tar.gz`** con `instalar.sh`.
- Firmware OpenWrt 25.12.6 limpio con el tema incluido para **Linksys EA7300 v1**.
- GitHub Actions:
  - **Comprobar**: revisa JavaScript, JSON, el CSS generado y la sintaxis de los scripts en cada subida;
  - **Publicar versión**: una etiqueta `vX.Y.Z` crea la versión en Releases con los paquetes;
  - **Construir firmware**: botón para generar un firmware con el tema para cualquier modelo (target y perfil del Firmware Selector).

**Cambios**
- Las ayudas ya no dan por hecha una red concreta:
  - los nombres de las redes en relé y la IP del router se leen del propio router;
  - los avisos de relé solo aparecen si existe alguna red en relé.
- `deploy.sh` recibe la IP del router como parámetro (por defecto `192.168.1.1`).
- `empaquetar.sh` admite una carpeta de salida relativa.

## 1.0.19 – 1.0.21 · Zonas de seguridad, fase 4: ayudas en todo el cortafuegos

- Ayudas en **Reenvío de puertos**, **NAT**, **Conjuntos IP** y **Zonas (avanzado)**: introducción, subtítulos por campo y guías «¿Cuál elijo?».
- Reenvío de puertos avisa si Internet no entra por la WAN de este router, porque entonces el reenvío no recibiría nada.
- Resumen en lenguaje sencillo en los diálogos de reenvío y NAT, y selector de equipos por nombre.
- Zonas (avanzado): explicación de las políticas por defecto y de la descarga de flujos (*offloading*).

## 1.0.16 – 1.0.18 · Zonas de seguridad, fase 3: Reglas de tráfico

- Barra de filtros (todas, permitir, bloquear, integradas, personalizadas, desactivadas) y chips de flujo origen → destino por zona.
- Etiqueta con candado para las reglas integradas de OpenWrt, con su explicación.
- Columna **Coincidencias** en vivo: paquetes y bytes de cada regla, actualizada cada 10 s, desde un plugin rpcd en ucode (`consola.fw`) que lee los contadores de nftables.
- Diálogo de regla:
  - resumen de una frase que cambia mientras editas;
  - grupos Origen / Destino / Acción;
  - chips de equipos con nombre;
  - horarios predefinidos (noches, horario escolar, fines de semana), con aviso si el reloj del router está en UTC.

## 1.0.13 – 1.0.15 · Zonas de seguridad, fase 2: crear y eliminar zonas

- Asistente **Crear zona** con plantillas: Invitados, IoT, Servidores, VPN y Personalizada. Solo ofrece redes que el router enruta (nunca la WAN ni redes en relé).
- **Eliminar zona**, que borra también las reglas, reenvíos y permisos entre zonas que la usan.
- Nombres legibles para las zonas (lan → LAN, iot → IoT…).

## 1.0.12 · Zonas de seguridad, fase 1: vista por zonas

- Nueva pestaña **Zonas** en el cortafuegos: una tarjeta por zona con sus redes y una matriz de qué zona puede hablar con cuál.
- Accesos directos para crear una regla entre dos zonas ya rellenada.
- La página original de OpenWrt pasa a llamarse «Zonas (avanzado)».

## 1.0.2 – 1.0.11 · VPN

- **VPN → Resumen**: servidores y clientes de WireGuard y OpenVPN en un solo sitio, con asistentes para crear cada uno.
- Ayudas de **WireGuard**:
  - guía «¿servidor o cliente?» y subtítulos por campo;
  - ayuda en el diálogo de cada par (clave pública, IP del túnel, código QR);
  - una dirección con `#c-add=` abre el formulario ya rellenado.
- Ayudas de **OpenVPN**: plantillas, carga del `.ovpn` y pasos para cliente y servidor.
- **Rutas por directiva** (pbr) en Ajustes → Enrutamiento:
  - guía de fuente, destino, interfaz y alternativa;
  - chips de redes y equipos;
  - aviso sobre redes en relé.
- «Estado WireGuard» movido a la sección VPN.
- Solo WireGuard y OpenVPN: se quitaron L2TP e IPsec por antiguos (1.0.7).
- Correcciones del resumen: servidores a medio configurar y nombres sugeridos que no chocan con los existentes (1.0.9 – 1.0.11).

## 1.0.0 – 1.0.1 · Ayudas en el diálogo WiFi

- Subtítulos en Editar/Añadir red WiFi, incluidas las variantes del modo cliente.
- Guías **Modo** (punto de acceso, cliente, malla…) y **Cifrado** (WPA3, mixto, WPA2…) con recomendación.
- Notas que distinguen los ajustes de la radio (afectan a toda la banda) de los de esta red.

## 0.9.4 – 0.9.9 · Ayudas en los diálogos de interfaz

- Subtítulos en lenguaje sencillo para los campos de Añadir/Editar interfaz, por protocolo y por DHCP.
- Guía **«¿Cuál elijo?»** para Protocolo: estática, DHCP, PPPoE, puente de relé, WireGuard…
- Pistas en Dispositivo, y aviso de los caracteres válidos en Nombre con una sugerencia.
- Corrección: el tema mantiene `.hidden { display: none }`, porque sin ella aparecían filas fantasma de LuCI.

## 0.9.2 – 0.9.3 · WiFi agrupado por radio

- Ajustes → WiFi muestra una tarjeta por banda (2,4 / 5 GHz) con **Redes que emite**, **Enlace con la red superior** y **Clientes conectados**.
- La tabla original de estaciones queda oculta, pero sus botones Desconectar siguen funcionando desde las tarjetas.

## 0.9.1 · Español

- Paquetes de idioma español de LuCI y títulos del menú del tema en español.

## 0.8.8 – 0.9.0 · Panel en filas iguales

- Panel en filas de tres tarjetas del mismo tamaño:
  - Router, Internet y Recursos;
  - gráfico de tráfico;
  - Redes;
  - una tarjeta por radio y Clientes.
- Corrección de la primera carga de los clientes WiFi en el Panel.

## 0.8.4 – 0.8.7 · Clientes v2

- Servicio **consola-stats**: cada 30 s anota los equipos conectados, por dónde se conectan, su consumo de 24 h y sus eventos (conexión, desconexión, cambio de punto de acceso).
- Nombres por DNS inverso, y nombres y notas propios.
- Bloqueo de clientes WiFi, que se mantiene aunque el equipo se reconecte.
- Ficha del cliente con pestañas Resumen / Actividad / Ajustes.
- Indicador de desplazamiento en las vistas largas.

## 0.8.0 – 0.8.3 · Panel e Interfaces

- **Panel** nuevo como página de inicio: estado del router, Internet, recursos, tráfico en vivo, redes, radios y clientes.
- Ajustes → Redes → Interfaces en **tarjetas**: red principal y auxiliares (relés, enlaces WiFi cliente, wan6) separadas, cada una con su papel.
- Revisión del modo claro.

## Antes de 0.8.0 · 4 dic 2026 · Base del tema

- Diseño de consola de red: tokens de color y espaciado, barra lateral de iconos, menú reorganizado (Panel, Topología, Dispositivos, Clientes, Puertos, Ajustes).
- **Clientes**, **Dispositivos** y **Puertos**: listas con fabricante (tabla OUI local), señal, velocidad de enlace y puerto de cada equipo.
- **Topología**: mapa de la red con el router, los puntos de acceso y los equipos.
- **Internet**: estado de la conexión con pruebas de ping y DNS.
- **Apariencia**: modo oscuro, claro o automático, color de acento, densidad y animaciones.
- Modo claro completo.
- Partes de los estilos derivan de [UniWRT Portal](https://github.com/ox1d3x3/uniwrt-luci) (ver NOTICE).

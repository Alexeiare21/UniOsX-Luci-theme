# Registro de cambios

Todas las versiones del tema **Consola** (`luci-theme-consola`). Las descargas de cada versión publicada
están en [Releases](https://github.com/Alexeiare21/UniOsX-Luci-theme/releases).

Formato: lo más reciente primero. Cada entrada agrupa las versiones de desarrollo que forman una misma mejora.

---

## Próxima versión (sin publicar)

- Perfiles de velocidad en el móvil: sin la doble línea sobre el primer perfil.
- Cada versión publica en Releases sus cambios y las capturas de lo nuevo, sacados de este registro.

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

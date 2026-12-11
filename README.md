<div align="center">

<img src="docs/logo.svg" width="112" alt="Consola logo">

# Consola · theme for LuCI

**A dark and light theme with a live dashboard for LuCI, the OpenWrt web interface. Its look is inspired by UniFi OS.**

Live dashboard · network map · clients with history · WiFi and radios · VPN · firewall zones · one package for any router

[![Checks](https://github.com/Alexeiare21/luci-theme-consola/actions/workflows/comprobar.yml/badge.svg)](https://github.com/Alexeiare21/luci-theme-consola/actions/workflows/comprobar.yml)
[![Release](https://img.shields.io/github/v/release/Alexeiare21/luci-theme-consola?color=4797ff&label=release)](https://github.com/Alexeiare21/luci-theme-consola/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/Alexeiare21/luci-theme-consola/total?color=4797ff&label=downloads)](https://github.com/Alexeiare21/luci-theme-consola/releases)
[![Stars](https://img.shields.io/github/stars/Alexeiare21/luci-theme-consola?color=4797ff&label=stars)](https://github.com/Alexeiare21/luci-theme-consola/stargazers)
[![License](https://img.shields.io/github/license/Alexeiare21/luci-theme-consola?color=blue&label=license)](./LICENSE)
![OpenWrt](https://img.shields.io/badge/OpenWrt-25.12%2B-orange)

**English** · [Español](README.es.md)

[Features](#features) · [Screenshots](#screenshots) · [Install](#install) · [Configure](#configure) · [FAQ](#faq) · [Build](#build-from-source) · [Download](https://github.com/Alexeiare21/luci-theme-consola/releases/latest)

<br>

<img src="docs/capturas/panel-oscuro.png" width="100%" alt="Consola dashboard in dark mode: Internet status, router and live traffic">

</div>

> [!NOTE]
> **The interface is in Spanish only for now.** The theme's own pages and help texts are not translated yet; LuCI's standard pages follow the language you choose. The changelog is also in Spanish. If you would like to help with an English version, [open an issue](https://github.com/Alexeiare21/luci-theme-consola/issues).

## Quick install

Over SSH, on a router with **OpenWrt 25.12 or later**:

```sh
wget -T 20 -O /tmp/consola.apk https://github.com/Alexeiare21/luci-theme-consola/releases/latest/download/luci-theme-consola.apk && apk add --allow-untrusted /tmp/consola.apk
```

Then reload LuCI in your browser. Not convinced? `apk del luci-theme-consola` takes you back to the default theme.

## Features

### New pages
- **Dashboard**: CPU, memory, storage and temperature in the top bar; Internet, router and live traffic side by side; your networks, radios and clients below. It is the home page.
- **Network map**: the router, its access points and every device, with the port or WiFi each one uses. Zoom, drag, collapse branches, and watch traffic move along each link in real time.
- **Clients**: manufacturer, signal, speed, 24-hour usage and connection history. Give devices a name and a note, or block them on WiFi.
- **WiFi**: the network your router receives from and the ones it broadcasts, kept apart. A wizard connects to another network and rolls back by itself if it fails.
- **Radios**: how busy each band is over 24 hours, channel and power settings, and the networks around you drawn on the spectrum.
- **Firewall zones**: cards and a matrix showing which network can talk to which, with a wizard to create zones for guests, IoT, servers or VPN.
- **VPN**: WireGuard and OpenVPN servers and clients in one place, with wizards.
- **Speed profiles**: download and upload limits per network or per device.
- **Ports, devices and Internet**: what is plugged into each port, and live ping and DNS tests.
- **Automatic uplink** (off by default): on a router that extends a WiFi network with `relayd`, Internet moves to the WAN cable when you plug it in and back to WiFi when you unplug it.

### Better OpenWrt pages
- **Interfaces** as cards, with the main network separated from the helper ones.
- **Traffic rules** with filters, zone flow and **live hit counters** read from nftables.
- **Rule dialogs** that sum up in one sentence what each rule does.

### Design
- Icon sidebar and a menu organized by task.
- Dark, light and automatic modes, with your own accent color.
- Works on phones, and can be added to the home screen as an app.
- Everything is served by the router: no web fonts, CDN, analytics or update checks.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/capturas/topologia.png" alt="Network map"></td>
    <td width="50%"><img src="docs/capturas/panel-claro.png" alt="Dashboard in light mode"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Network map</b> with live traffic on each link</sub></td>
    <td align="center"><sub><b>Light mode</b>, or automatic to follow your system</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/clientes.png" alt="Client list"></td>
    <td width="50%"><img src="docs/capturas/topologia-ajustes.png" alt="Settings of a device"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Clients</b>: manufacturer, signal, usage and history</sub></td>
    <td align="center"><sub><b>Device settings</b>: name, icon, speed limit and fixed IP</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/zonas.png" alt="Firewall zones"></td>
    <td width="50%"><img src="docs/capturas/reglas.png" alt="Traffic rules with counters"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Firewall zones</b>: which network can reach which</sub></td>
    <td align="center"><sub><b>Traffic rules</b> with live hit counters</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/vpn.png" alt="VPN overview"></td>
    <td width="50%"><img src="docs/capturas/perfiles.png" alt="Speed profiles"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>VPN</b>: WireGuard and OpenVPN in one place</sub></td>
    <td align="center"><sub><b>Speed profiles</b> per network or device</sub></td>
  </tr>
</table>

<details>
<summary><b>More screenshots</b></summary>
<br>
<table>
  <tr>
    <td width="50%"><img src="docs/capturas/puertos.png" alt="Ports"></td>
    <td width="50%"><img src="docs/capturas/interfaces.png" alt="Interfaces as cards"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Ports</b>: speed, device, VLAN and traffic</sub></td>
    <td align="center"><sub><b>Interfaces</b> as cards</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/internet-cable.png" alt="Internet over the WAN cable with WiFi as backup"></td>
    <td width="50%"><img src="docs/capturas/regla-dialogo.png" alt="Rule dialog"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Automatic uplink</b>: from WiFi to cable and back</sub></td>
    <td align="center"><sub><b>Rule dialog</b> with a one-sentence summary</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/capturas/apariencia.png" alt="Appearance settings"></td>
    <td width="50%"><img src="docs/capturas/acceso.png" alt="Login page"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Appearance</b>: mode, accent, density and motion</sub></td>
    <td align="center"><sub><b>Login</b> page</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/capturas/movil.png" width="45%" alt="Dashboard on a phone"></td>
    <td width="50%" align="center"><img src="docs/capturas/clientes-movil.png" width="45%" alt="Clients on a phone"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Dashboard</b> on a phone</sub></td>
    <td align="center"><sub><b>Clients</b> on a phone</sub></td>
  </tr>
</table>
</details>

<sub>Taken on a demo virtual machine (OpenWrt 25.12.6, x86-64) with simulated WiFi radios. Every device, network, address and MAC is made up.</sub>

## Install

| | `.apk` package (recommended) | `.tar.gz` archive | Firmware with the theme |
|---|---|---|---|
| **For** | Any router with OpenWrt 25.12+ | OpenWrt with ucode-based LuCI and no `apk` (not tested on every version) | A fresh OpenWrt install with the theme included |
| **Update** | `apk add` the new `.apk` | Run `sh instalar.sh` again | Install the new `.apk` |
| **Remove** | `apk del luci-theme-consola` | `sh instalar.sh --desinstalar` | `apk del luci-theme-consola` |

### `.apk` package

Use the [quick install](#quick-install) command. Without a terminal: download the `.apk` from [Releases](https://github.com/Alexeiare21/luci-theme-consola/releases/latest) and upload it in LuCI under **System → Software → Upload Package…**

`--allow-untrusted` is needed because the package is not signed with OpenWrt's key; only official packages are. You can check the file against the `sha256sums.txt` of each release.

### `.tar.gz` archive

```sh
cd /tmp && tar -xzf luci-theme-consola-*.tar.gz && cd luci-theme-consola-*/
sh instalar.sh                # install
sh instalar.sh --desinstalar  # remove
```

### Firmware with the theme included

Clean OpenWrt with no configuration (192.168.1.1, no password, WiFi off). It starts with the theme active and **LuCI in Spanish**.

- **Linksys EA7300 v1**: ready-made images in [Releases](https://github.com/Alexeiare21/luci-theme-consola/releases/latest). Use `factory.bin` from the stock firmware and `sysupgrade.bin` from OpenWrt.
- **Any other router**: find its target and profile in the [Firmware Selector](https://firmware-selector.openwrt.org), fork this repository and run **Actions → Construir firmware → Run workflow**. The images appear under “Artifacts” in about 2–5 minutes.

> [!WARNING]
> Check that both the model **and the hardware version** match (an EA7300 **v1** is not a v2), and follow your model's page on [openwrt.org/toh](https://openwrt.org/toh/start). You flash firmware at your own risk.

## Configure

In the theme: **Ajustes → Sistema → Apariencia** (Settings → System → Appearance). Over SSH, in the `luci.consola` section:

| Option | Values | Default | What it does |
|---|---|---|---|
| `mode` | `dark` · `light` · `auto` | `dark` | Color mode; `auto` follows your system |
| `accent` | `#RRGGBB` | `#4797ff` | Accent color |
| `density` | `normal` · `compact` | `normal` | Spacing of lists and cards |
| `motion` | `auto` · `reduced` | `auto` | Normal or reduced animations |
| `refresh` | `3` · `5` · `10` · `30` | `5` | Seconds between updates on live pages |

```sh
uci set luci.consola.mode='auto' && uci commit luci
```

## Compatibility

| | |
|---|---|
| **OpenWrt** | 25.12 and later |
| **Architecture** | Any (`noarch` package): MIPS, ARM, x86… |
| **Dependencies** | `luci-base rpcd rpcd-mod-ucode rpcd-mod-file ucode-mod-fs nftables-json`, installed automatically |
| **Space** | About 2 MB |
| **Browsers** | Current Chrome, Edge, Firefox and Safari, desktop and mobile |
| **Tested on** | Linksys EA7300 v1 (ramips/mt7621) and an x86-64 virtual machine |

## FAQ

<details>
<summary><b>Does the theme change my network settings?</b></summary>
<br>

No. Installing it changes the active LuCI theme and creates an empty `/etc/config/consola`. It also switches LuCI to Spanish, but only if LuCI's language is set to “auto” and the Spanish language pack is installed. Nothing else changes until you save something yourself.
</details>

<details>
<summary><b>How do I go back to the default theme?</b></summary>
<br>

Choose another one in **System → System → Language and Style**, or over SSH:

```sh
uci set luci.main.mediaurlbase='/luci-static/bootstrap' && uci commit luci
```
</details>

<details>
<summary><b>Attended Sysupgrade fails with “Impossible package selection: missing (luci-theme-consola)”</b></summary>
<br>

Attended Sysupgrade asks OpenWrt's servers for an image with all your packages, and they only know the official ones. Leave the theme out and install it again afterwards:

```sh
owut upgrade --remove luci-theme-consola
# after the reboot, use the quick install command again
```
</details>

<details>
<summary><b>LuCI has no styles after a firmware upgrade</b></summary>
<br>

A firmware upgrade removes packages you installed by hand but keeps `/etc/config`, so LuCI points to a theme that is gone. Install the `.apk` again, or go back to the default theme as shown above.
</details>

<details>
<summary><b>The install command says “Connection timed out”</b></summary>
<br>

The router cannot reach GitHub. Check that it has Internet and DNS (`ping -c 3 github.com`) and the right time (`date`). You can also download the `.apk` on your computer and upload it in **System → Software → Upload Package…**
</details>

<details>
<summary><b>A page looks odd, or a menu entry is missing, after an update</b></summary>
<br>

Reload without the cache (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>R</kbd>). If a menu entry is still missing, clear LuCI's cache and log in again:

```sh
rm -f /tmp/luci-indexcache* && rm -rf /tmp/luci-modulecache/
```
</details>

## Build from source

```
src/*.css              layered styles  →  node build.js  →  www/luci-static/consola/css/cascade.css
www/luci-static/       pages (view/consola/*.js), help texts (consola/*.js), menu, logo, OUI table
usr/share/             ucode templates, LuCI menu, ACL, rpcd plugins, client collector
etc/init.d/            consola-stats and consola-entrada services
empaquetar/            .apk, .tar.gz and firmware (official Image Builder)
herramientas/          automatic checks
```

| Task | Command |
|---|---|
| Run the checks | `node herramientas/comprobar.js` |
| Try it on your own router (copies over SSH) | `sh deploy.sh 192.168.1.1` |
| Build `.apk` and `.tar.gz` (Linux/WSL) | `sh empaquetar/empaquetar.sh "$(bash empaquetar/herramienta-apk.sh)" salida` |
| Build firmware (Linux/WSL) | `bash empaquetar/construir-firmware.sh 25.12.6 <target> <profile> salida salida/luci-theme-consola-*-r1.apk` |

The [changelog](CHANGELOG.md) lists every version (in Spanish).

## Credits

- **[UniWRT Portal](https://github.com/ox1d3x3/uniwrt-luci)** by [ox1d3x3](https://github.com/ox1d3x3), Apache-2.0. Consola started from its style layer for LuCI controls and its dashboard and network map design, and has modified them since. Also worth a look if you need a theme in English or support for OpenWrt 23.05 and 24.10.
- **[OpenWrt](https://openwrt.org)** and **[LuCI](https://github.com/openwrt/luci)**, the system and interface this theme runs on.
- Manufacturer table: the IEEE public list of MAC prefixes, through [Wireshark](https://www.wireshark.org)'s `manuf` file.

Legal details are in [NOTICE](NOTICE).

---

<div align="center">

Made by [Alexeiare21](https://github.com/Alexeiare21) · [Apache 2.0](./LICENSE) license

An independent project, not affiliated with OpenWrt or any network equipment maker.<br>
The design is inspired by the look of UniFi OS, but uses no Ubiquiti logos, icons or code.<br>
Ubiquiti, UniFi and UniFi OS are trademarks of Ubiquiti Inc.; this project is not affiliated with, sponsored or endorsed by Ubiquiti.

If you find it useful, a ⭐ helps others find it.

</div>

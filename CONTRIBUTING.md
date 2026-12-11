# Contributing · Cómo colaborar

[English](#english) · [Español](#español)

## English

Thank you for your interest in Consola. You can write in English or Spanish.

- **Questions and ideas**: use [Discussions](https://github.com/Alexeiare21/luci-theme-consola/discussions).
- **Bugs**: [open an issue](https://github.com/Alexeiare21/luci-theme-consola/issues/new/choose) with your router model, OpenWrt version and theme version. Never post passwords, WiFi keys, public IP addresses or configuration backups.
- **Translations**: the theme's texts are in Spanish inside the source files, and most of them do not go through a translation system yet. Please open a discussion before you start, so we can agree on how to do it.

### Changing the code

1. Fork the repository and create a branch.
2. Edit the styles in `src/` and run `node build.js`. Do not edit `cascade.css` by hand.
3. Run `node herramientas/comprobar.js`.
4. Try it on your own router with `sh deploy.sh <router-ip>`.
5. Open a pull request that says what changes and how you tested it. Add a screenshot if it is visible, with made-up data.

Please keep the theme free of external requests (fonts, CDN, analytics) and of other brands' logos, icons or code. Contributions are published under the [Apache 2.0](LICENSE) license.

## Español

Gracias por tu interés en Consola. Puedes escribir en español o en inglés.

- **Preguntas e ideas**: en [Discussions](https://github.com/Alexeiare21/luci-theme-consola/discussions).
- **Errores**: [abre un aviso](https://github.com/Alexeiare21/luci-theme-consola/issues/new/choose) con el modelo del router, la versión de OpenWrt y la del tema. Nunca pongas contraseñas, claves WiFi, direcciones IP públicas ni copias de la configuración.
- **Traducciones**: los textos del tema están en español dentro del código, y la mayoría no pasan todavía por un sistema de traducción. Abre una conversación antes de empezar, para acordar cómo hacerlo.

### Cambiar el código

1. Haz un *fork* y crea una rama.
2. Edita los estilos en `src/` y ejecuta `node build.js`. No edites `cascade.css` a mano.
3. Ejecuta `node herramientas/comprobar.js`.
4. Pruébalo en tu router con `sh deploy.sh <ip-del-router>`.
5. Abre una *pull request* que diga qué cambia y cómo lo has probado. Si se ve, añade una captura con datos inventados.

El tema no debe pedir nada a Internet (fuentes, CDN, analítica) ni usar logotipos, iconos o código de otras marcas. Las colaboraciones se publican con la licencia [Apache 2.0](LICENSE).

// Genera www/luci-static/consola/css/cascade.css a partir de src/
const fs = require('fs'), path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const out = ['base.css', 'widgets.css', 'views.css', 'skin.css', 'views-consola.css', 'views-wifi.css'].map(src).join('\n\n');
const dest = path.join(__dirname, 'www/luci-static/consola/css/cascade.css');
fs.writeFileSync(dest, out);
console.log('cascade.css', out.length, 'bytes,', out.split('\n').length, 'líneas');

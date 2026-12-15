// Переносит кыргызский словарь сайта (server/pb_public/app/js/i18n.js) в приложение: lib/i18n_ky.dart.
// Запуск из папки mobile: node tool/gen_i18n.mjs
import fs from 'fs';
const src = fs.readFileSync('../server/pb_public/app/js/i18n.js', 'utf8');
const ky = src.slice(src.indexOf('const KY = {') + 11, src.indexOf('\n};', src.indexOf('const KY = {')) + 2);
const KY = new Function('return ' + ky)();
const q = s => "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\$/g, '\\$') + "'";
let out = '// Создано tool/gen_i18n.mjs из словаря сайта. Не править руками.\n// ignore_for_file: prefer_single_quotes\n\nconst Map<String, String> kyDict = {\n';
for (const [k, v] of Object.entries(KY)) out += '  ' + q(k) + ': ' + q(v) + ',\n';
out += '};\n';
fs.writeFileSync('lib/i18n_ky.dart', out);
console.log(Object.keys(KY).length + ' фраз');

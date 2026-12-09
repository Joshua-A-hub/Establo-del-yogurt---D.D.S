'use strict';
// S27: mide líneas y profundidad de los métodos indicados. Uso: node scripts/medir_metodos.js <archivo> <regex de nombres>
// Líneas = desde la cabecera del método hasta su llave de cierre. Profundidad = llaves anidadas dentro del método.
const fs = require('fs');
const [, , ruta, patron = '.'] = process.argv;
const l = fs.readFileSync(ruta, 'utf8').split('\n');
const re = new RegExp(patron);
for (let i = 0; i < l.length; i++) {
  const m = l[i].match(/^  (async )?(_?[a-zA-Z]+)\(.*\) \{\s*$/);
  if (!m || ['constructor', 'if', 'for', 'while', 'switch'].includes(m[2]) || !re.test(m[2])) continue;
  let d = 0, max = 0, j = i;
  for (; j < l.length; j++) { for (const c of l[j].replace(/'[^']*'|`[^`]*`|"[^"]*"/g, '')) { if (c === '{') { d++; max = Math.max(max, d); } if (c === '}') d--; } if (d === 0) break; }
  console.log(`${m[2]}: ${j - i + 1} líneas, profundidad ${max - 1}`);
}

'use strict';
const crypto = require('node:crypto');

/** JSON con las claves ordenadas: el mismo contenido da siempre el mismo texto, sin importar el orden de las claves. */
function canonico(valor) {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(',')}]`;
  if (valor && typeof valor === 'object') {
    return `{${Object.keys(valor).filter((k) => valor[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonico(valor[k])}`).join(',')}}`;
  }
  return JSON.stringify(valor === undefined ? null : valor);
}

/** Huella SHA-256 del contenido de una solicitud (S26: detecta una Idempotency-Key reutilizada con otros datos). */
function huellaDe(valor) {
  return crypto.createHash('sha256').update(canonico(valor)).digest('hex');
}

module.exports = { huellaDe, canonico };

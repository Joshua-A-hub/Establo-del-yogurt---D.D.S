'use strict';
/** Validación de documentos de identidad peruanos. */

function esDNI(v) { return /^\d{8}$/.test(String(v)); }

/** RUC: 11 dígitos, prefijo 10/15/16/17/20 y dígito verificador (módulo 11). */
function esRUC(v) {
  const s = String(v);
  if (!/^\d{11}$/.test(s) || !/^(10|15|16|17|20)/.test(s)) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((a, p, i) => a + p * Number(s[i]), 0);
  const d = 11 - (suma % 11);
  return (d === 10 ? 0 : d === 11 ? 1 : d) === Number(s[10]);
}

module.exports = { esDNI, esRUC };

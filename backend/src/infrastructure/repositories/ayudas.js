'use strict';
/** Utilidades de los repositorios: UPDATE dinámico con lista blanca de columnas y escape de LIKE. */
function actualizacion(tabla, id, cambios, columnas) {
  const sets = []; const valores = [];
  for (const [campo, columna] of Object.entries(columnas)) {
    if (Object.prototype.hasOwnProperty.call(cambios, campo)) { valores.push(cambios[campo]); sets.push(`${columna} = $${valores.length}`); }
  }
  if (!sets.length) return null;
  valores.push(id);
  return { texto: `UPDATE ${tabla} SET ${sets.join(', ')} WHERE id = $${valores.length} RETURNING id`, valores };
}
const escaparLike = (t) => t.replace(/[\\%_]/g, (c) => `\\${c}`);
const esDuplicado = (e) => e && e.code === '23505';
module.exports = { actualizacion, escaparLike, esDuplicado };

'use strict';

/** Consulta de la auditoría (solo lectura). El rol de la aplicación no puede modificarla ni borrarla. */
class PostgresAuditoriaRepository {
  constructor(pool) { this.pool = pool; }

  async listar({ tabla, operacion, usuarioId, registroId, desde, hasta, antesDe, limite = 50 } = {}) {
    const val = []; const cond = [];
    const agregar = (v, sql) => { val.push(v); cond.push(sql.replace('?', `$${val.length}`)); };
    if (tabla) agregar(tabla, 'a.tabla = ?');
    if (operacion) agregar(operacion, 'a.operacion = ?::operacion_auditoria');
    if (usuarioId) agregar(usuarioId, 'a.usuario_id = ?');
    if (registroId) agregar(String(registroId), 'a.registro_id = ?');
    if (desde) agregar(desde, "a.fecha_hora >= (?::date)::timestamp AT TIME ZONE 'America/Lima'");
    if (hasta) agregar(hasta, "a.fecha_hora < ((?::date) + 1)::timestamp AT TIME ZONE 'America/Lima'");
    if (antesDe) agregar(antesDe, 'a.id < ?');
    val.push(limite);
    return (await this.pool.query(
      `SELECT a.id, a.fecha_hora, a.tabla, a.registro_id, a.operacion, u.nombre_usuario, r.nombre AS rol, a.datos - 'clave_hash' AS datos
         FROM auditoria a LEFT JOIN usuario u ON u.id = a.usuario_id LEFT JOIN rol r ON r.id = a.rol_id
        ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''}
        ORDER BY a.id DESC LIMIT $${val.length}`, val)).rows;
  }
}
module.exports = PostgresAuditoriaRepository;

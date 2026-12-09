'use strict';
const AppError = require('../../core/domain/errors/AppError');

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * IIdempotencia sobre PostgreSQL (S26). La llave primaria (usuario_id, clave) es lo que
 * garantiza la unicidad aun con solicitudes simultáneas o varias instancias:
 *   1. INSERT ... ON CONFLICT DO NOTHING toma la clave (estado EN_CURSO).
 *   2. Quien la tomó ejecuta la operación y guarda la respuesta (COMPLETADA); si falla, libera la clave.
 *   3. Quien llega después: con otra huella es conflicto (409); con la misma huella espera a que
 *      termine y repite la respuesta; si no termina a tiempo responde 409 OPERACION_EN_CURSO.
 * La clave se toma en su propia transacción, distinta de la de la venta.
 */
class PostgresIdempotenciaStore {
  constructor(pool, { ttlMs = 15 * 60 * 1000, esperaMs = 5000, pasoMs = 100 } = {}) {
    Object.assign(this, { pool, ttlMs, esperaMs, pasoMs });
  }

  async ejecutar(usuarioId, clave, huella, operacion, _reintento = false) {
    if (!clave) return { resultado: await operacion(), repetida: false };
    await this.pool.query('DELETE FROM idempotencia WHERE expira_en < now()');
    const toma = await this.pool.query(
      `INSERT INTO idempotencia (usuario_id, clave, huella, estado, expira_en)
       VALUES ($1, $2, $3, 'EN_CURSO', now() + make_interval(secs => $4))
       ON CONFLICT (usuario_id, clave) DO NOTHING RETURNING 1`,
      [usuarioId, clave, huella, this.ttlMs / 1000],
    );
    if (toma.rowCount === 1) return this._ejecutarYGuardar(usuarioId, clave, operacion);
    return this._esperarRespuesta(usuarioId, clave, huella, operacion, _reintento);
  }

  async _ejecutarYGuardar(usuarioId, clave, operacion) {
    let resultado;
    try { resultado = await operacion(); } catch (e) {
      await this.pool.query('DELETE FROM idempotencia WHERE usuario_id = $1 AND clave = $2', [usuarioId, clave]); // si falló, se puede reintentar
      throw e;
    }
    await this.pool.query(
      "UPDATE idempotencia SET estado = 'COMPLETADA', respuesta = $3::jsonb WHERE usuario_id = $1 AND clave = $2",
      [usuarioId, clave, JSON.stringify(resultado)],
    );
    return { resultado, repetida: false };
  }

  async _esperarRespuesta(usuarioId, clave, huella, operacion, reintento) {
    const limite = Date.now() + this.esperaMs;
    for (;;) {
      const { rows } = await this.pool.query('SELECT huella, estado, respuesta FROM idempotencia WHERE usuario_id = $1 AND clave = $2', [usuarioId, clave]);
      if (!rows.length) { // quien la tomó falló y la liberó: se intenta tomarla de nuevo (una sola vez)
        if (reintento) throw new AppError('OPERACION_EN_CURSO', { campo: 'Idempotency-Key' });
        return this.ejecutar(usuarioId, clave, huella, operacion, true);
      }
      const fila = rows[0];
      if (fila.huella.trim() !== huella) throw new AppError('OPERACION_DUPLICADA', { campo: 'Idempotency-Key' });
      if (fila.estado === 'COMPLETADA') return { resultado: fila.respuesta, repetida: true };
      if (Date.now() >= limite) throw new AppError('OPERACION_EN_CURSO', { campo: 'Idempotency-Key', extra: { reintentarEnSegundos: 2 } });
      await dormir(this.pasoMs);
    }
  }
}
module.exports = PostgresIdempotenciaStore;

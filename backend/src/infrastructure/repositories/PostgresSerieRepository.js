'use strict';

/** Series de comprobantes y su correlativo (RN-23). */
class PostgresSerieRepository {
  constructor(pool, uow) { this.pool = pool; this.uow = uow; }
  get db() { return this.uow ? this.uow.conexion() : this.pool; }

  /**
   * Toma el siguiente correlativo de la serie activa del tipo. El UPDATE bloquea la fila hasta
   * el fin de la transacción (`prefijo`: FC o BC para elegir entre las series de notas de crédito): dos emisiones simultáneas no repiten número, y si la venta se
   * revierte el número también (sin saltos). Devuelve null si no hay serie activa.
   */
  async siguienteCorrelativo(tipo, prefijo = null) {
    const { rows } = await this.db.query(
      `UPDATE serie_comprobante SET ultimo_correlativo = ultimo_correlativo + 1
        WHERE id = (SELECT id FROM serie_comprobante WHERE tipo_comprobante = $1 AND activa AND ($2::text IS NULL OR serie LIKE $2::text || '%') ORDER BY id LIMIT 1 FOR UPDATE)
        RETURNING id, serie, ultimo_correlativo AS correlativo`, [tipo, prefijo]);
    return rows[0] ? { id: Number(rows[0].id), serie: rows[0].serie.trim(), correlativo: rows[0].correlativo } : null;
  }
  async listar() { return (await this.db.query('SELECT * FROM serie_comprobante ORDER BY tipo_comprobante, serie')).rows; }
  async buscarPorId(id) { return (await this.db.query('SELECT * FROM serie_comprobante WHERE id = $1', [id])).rows[0] || null; }
  async buscarPorSerie(serie) { return (await this.db.query('SELECT * FROM serie_comprobante WHERE serie = $1', [serie])).rows[0] || null; }
  async crear({ tipoComprobante, serie }) {
    return (await this.db.query('INSERT INTO serie_comprobante (tipo_comprobante, serie) VALUES ($1, $2) RETURNING *', [tipoComprobante, serie])).rows[0];
  }
  async cambiarActiva(id, activa) { return (await this.db.query('UPDATE serie_comprobante SET activa = $2 WHERE id = $1 RETURNING *', [id, activa])).rows[0]; }
  async contarActivas(tipo) { return Number((await this.db.query('SELECT count(*) FROM serie_comprobante WHERE tipo_comprobante = $1 AND activa', [tipo])).rows[0].count); }
}
module.exports = PostgresSerieRepository;

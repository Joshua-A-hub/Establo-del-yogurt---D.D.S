'use strict';

const SELECT = `
  SELECT l.*, p.codigo AS producto_codigo, p.nombre AS producto_nombre, p.presentacion AS producto_presentacion, u.nombre AS usuario_nombre
    FROM lote_produccion l JOIN producto p ON p.id = l.producto_id JOIN usuario u ON u.id = l.usuario_id`;

/** Lotes de producción con sus consumos de insumos (RN-18, RN-19). */
class PostgresLoteRepository {
  constructor(pool, uow) { this.pool = pool; this.uow = uow; }
  get db() { return this.uow ? this.uow.conexion() : this.pool; }

  /** lote: { productoId, usuarioId, cantidadProducida, fechaElaboracion, fechaVencimiento, observaciones, consumos: [{ insumoId, cantidadUsada: Cantidad }] } */
  async guardar(l) {
    const { rows } = await this.db.query(
      `INSERT INTO lote_produccion (producto_id, usuario_id, cantidad_producida, fecha_elaboracion, fecha_vencimiento, observaciones)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [l.productoId, l.usuarioId, l.cantidadProducida, l.fechaElaboracion, l.fechaVencimiento, l.observaciones ?? null]);
    const id = Number(rows[0].id);
    const val = []; const filas = [];
    for (const c of l.consumos) {
      val.push(id, c.insumoId, c.cantidadUsada.aTexto());
      filas.push(`($${val.length - 2},$${val.length - 1},$${val.length})`);
    }
    await this.db.query(`INSERT INTO consumo_insumo (lote_id, insumo_id, cantidad_usada) VALUES ${filas.join(',')}`, val);
    return id;
  }
  async buscarPorId(id) {
    const l = (await this.db.query(`${SELECT} WHERE l.id = $1`, [id])).rows[0];
    if (!l) return null;
    l.consumos = (await this.db.query(
      `SELECT c.*, i.nombre, i.unidad_medida FROM consumo_insumo c JOIN insumo i ON i.id = c.insumo_id WHERE c.lote_id = $1 ORDER BY i.nombre`, [id])).rows;
    return l;
  }
  async listar({ productoId, desde, hasta, limite = 50 } = {}) {
    const val = []; const cond = [];
    const agregar = (v, sql) => { val.push(v); cond.push(sql.replace('?', `$${val.length}`)); };
    if (productoId) agregar(productoId, 'l.producto_id = ?');
    if (desde) agregar(desde, 'l.fecha_elaboracion >= ?::date');
    if (hasta) agregar(hasta, 'l.fecha_elaboracion <= ?::date');
    val.push(limite);
    return (await this.db.query(`${SELECT} ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY l.fecha_elaboracion DESC, l.id DESC LIMIT $${val.length}`, val)).rows;
  }
  /** Lo único que se corrige de un lote ya registrado: sus observaciones. */
  async actualizarObservaciones(id, observaciones) {
    await this.db.query('UPDATE lote_produccion SET observaciones = $2 WHERE id = $1', [id, observaciones]);
  }
}
module.exports = PostgresLoteRepository;

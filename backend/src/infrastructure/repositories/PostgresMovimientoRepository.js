'use strict';

/**
 * Kardex de productos. Es de solo inserción (RN-28): el rol de la aplicación no
 * tiene UPDATE sobre la tabla. Cambiar el stock y registrar el movimiento ocurre
 * en una sola sentencia: si el saldo quedaría negativo no se hace ninguna de las dos.
 */
class PostgresMovimientoRepository {
  constructor(pool, uow) { this.pool = pool; this.uow = uow; }
  get db() { return this.uow ? this.uow.conexion() : this.pool; }

  /** Devuelve { id, saldo } o null si el stock no alcanza. */
  async aplicarAProducto({ tipo, productoId, cantidad, ventaId = null, loteId = null, usuarioId, observacion = null }) {
    const { rows } = await this.db.query(
      `WITH cambio AS (
         UPDATE producto SET stock = stock + $2
          WHERE id = $1 AND stock + $2 >= 0 RETURNING stock)
       INSERT INTO movimiento_inventario (tipo, producto_id, cantidad, saldo, venta_id, lote_id, usuario_id, observacion)
       SELECT $3::tipo_movimiento, $1::bigint, $2::integer, cambio.stock, $4::bigint, $5::bigint, $6::bigint, $7::varchar FROM cambio
       RETURNING id, saldo`,
      [productoId, cantidad, tipo, ventaId, loteId, usuarioId, observacion]);
    return rows[0] ? { id: Number(rows[0].id), saldo: Number(rows[0].saldo) } : null;
  }

  /** Igual que aplicarAProducto pero para un insumo (cantidad decimal como texto "-2.500"). */
  async aplicarAInsumo({ tipo, insumoId, cantidad, loteId = null, usuarioId, observacion = null }) {
    const { rows } = await this.db.query(
      `WITH cambio AS (
         UPDATE insumo SET stock = stock + $2::numeric
          WHERE id = $1 AND stock + $2::numeric >= 0 RETURNING stock)
       INSERT INTO movimiento_inventario (tipo, insumo_id, cantidad, saldo, lote_id, usuario_id, observacion)
       SELECT $3::tipo_movimiento, $1::bigint, $2::numeric, cambio.stock, $4::bigint, $5::bigint, $6::varchar FROM cambio
       RETURNING id, saldo`,
      [insumoId, cantidad, tipo, loteId, usuarioId, observacion]);
    return rows[0] ? { id: Number(rows[0].id), saldo: String(rows[0].saldo) } : null;
  }

  async listarDeProducto(productoId, filtros = {}) { return this._listar('m.producto_id', productoId, filtros); }
  async listarDeInsumo(insumoId, filtros = {}) { return this._listar('m.insumo_id', insumoId, filtros); }

  async _listar(columna, itemId, { desde, hasta, limite = 200 } = {}) {
    const val = [itemId]; const cond = [`${columna} = $1`];
    if (desde) { val.push(desde); cond.push(`m.fecha_hora >= ($${val.length}::date)::timestamp AT TIME ZONE 'America/Lima'`); }
    if (hasta) { val.push(hasta); cond.push(`m.fecha_hora < (($${val.length}::date) + 1)::timestamp AT TIME ZONE 'America/Lima'`); }
    val.push(limite);
    const { rows } = await this.db.query(
      `SELECT m.*, u.nombre AS usuario_nombre FROM movimiento_inventario m JOIN usuario u ON u.id = m.usuario_id
        WHERE ${cond.join(' AND ')} ORDER BY m.fecha_hora DESC, m.id DESC LIMIT $${val.length}`, val);
    return rows;
  }
}
module.exports = PostgresMovimientoRepository;

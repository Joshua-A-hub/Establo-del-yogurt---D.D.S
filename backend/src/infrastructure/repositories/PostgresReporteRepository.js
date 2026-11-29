'use strict';

const RANGO = "v.fecha_hora >= ($1::date)::timestamp AT TIME ZONE 'America/Lima' AND v.fecha_hora < (($2::date) + 1)::timestamp AT TIME ZONE 'America/Lima'";

/** Consultas agregadas del dashboard (CU-09). Solo lectura; las ventas anuladas no cuentan (RN-17). */
class PostgresReporteRepository {
  constructor(pool) { this.pool = pool; }

  /** Condiciones comunes: periodo, venta REGISTRADA y filtros opcionales por canal y producto. */
  _filtro({ desde, hasta, canal, productoId }) {
    const val = [desde, hasta]; const cond = [RANGO, "v.estado = 'REGISTRADA'"];
    if (canal) { val.push(canal); cond.push(`v.canal = $${val.length}`); }
    let union = 'JOIN detalle_venta d ON d.venta_id = v.id';
    if (productoId) { val.push(productoId); union += ` AND d.producto_id = $${val.length}`; }
    return { val, donde: cond.join(' AND '), union };
  }

  /** Total y número de ventas. Con filtro por producto cuenta solo las líneas de ese producto. */
  async totales(f) {
    const { val, donde, union } = this._filtro(f);
    const sql = f.productoId
      ? `SELECT COUNT(DISTINCT v.id) AS ventas, COALESCE(SUM(d.subtotal), 0) AS total FROM venta v ${union} WHERE ${donde}`
      : `SELECT COUNT(*) AS ventas, COALESCE(SUM(v.total), 0) AS total FROM venta v WHERE ${donde}`;
    const r = (await this.pool.query(sql, val)).rows[0];
    return { ventas: Number(r.ventas), total: r.total };
  }

  async porCanal(f) {
    const { val, donde, union } = this._filtro(f);
    const sql = f.productoId
      ? `SELECT v.canal, COUNT(DISTINCT v.id) AS ventas, COALESCE(SUM(d.subtotal), 0) AS total FROM venta v ${union} WHERE ${donde} GROUP BY v.canal`
      : `SELECT v.canal, COUNT(*) AS ventas, COALESCE(SUM(v.total), 0) AS total FROM venta v WHERE ${donde} GROUP BY v.canal`;
    return (await this.pool.query(sql, val)).rows.map((r) => ({ canal: r.canal, ventas: Number(r.ventas), total: r.total }));
  }

  /** Más vendidos por unidades (el servicio de envío no es un producto vendido). */
  async masVendidos(f, limite = 5) {
    const { val, donde, union } = this._filtro(f);
    val.push(limite);
    return (await this.pool.query(
      `SELECT p.id, p.nombre, p.presentacion, SUM(d.cantidad) AS unidades, SUM(d.subtotal) AS importe
         FROM venta v ${union} JOIN producto p ON p.id = d.producto_id
        WHERE ${donde} AND p.controla_stock
        GROUP BY p.id, p.nombre, p.presentacion
        ORDER BY unidades DESC, importe DESC, p.id LIMIT $${val.length}`, val)).rows
      .map((r) => ({ productoId: Number(r.id), nombre: r.nombre, presentacion: r.presentacion, unidades: Number(r.unidades), importe: r.importe }));
  }
}
module.exports = PostgresReporteRepository;

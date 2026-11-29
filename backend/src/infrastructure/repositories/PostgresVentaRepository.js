'use strict';

const SELECT_VENTA = `
  SELECT v.*, c.nombre AS cliente_nombre, u.nombre AS usuario_nombre
    FROM venta v
    LEFT JOIN cliente c ON c.id = v.cliente_id
    JOIN usuario u ON u.id = v.usuario_id`;

/** Ventas con sus líneas y su entrega. Las ventas no se borran: se anulan (RN-16). */
class PostgresVentaRepository {
  constructor(pool, uow) { this.pool = pool; this.uow = uow; }
  get db() { return this.uow ? this.uow.conexion() : this.pool; }

  /** Guarda venta, líneas y entrega (si hay). Devuelve el id de la venta. */
  async guardar(v) {
    const { rows } = await this.db.query(
      `INSERT INTO venta (canal, metodo_pago, total, redondeo, cliente_id, usuario_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [v.canal, v.metodoPago, v.total.aTexto(), (v.redondeo || Dinero.cero()).aTexto(), v.clienteId, v.usuarioId]);
    const id = rows[0].id;
    const val = []; const filas = [];
    for (const l of v.lineas) {
      val.push(id, l.productoId, l.cantidad, l.precioAplicado.aTexto(), l.afectacionIgv, l.subtotal.aTexto());
      const n = val.length;
      filas.push(`($${n - 5},$${n - 4},$${n - 3},$${n - 2},$${n - 1},$${n})`);
    }
    await this.db.query(
      `INSERT INTO detalle_venta (venta_id, producto_id, cantidad, precio_aplicado, afectacion_igv, subtotal) VALUES ${filas.join(',')}`, val);
    if (v.entrega) {
      await this.db.query(
        `INSERT INTO entrega (venta_id, direccion, referencia, hora_programada, costo_envio) VALUES ($1,$2,$3,$4,$5)`,
        [id, v.entrega.direccion, v.entrega.referencia, v.entrega.horaProgramada, v.entrega.costoEnvio.aTexto()]);
    }
    return Number(id);
  }

  async buscarPorId(id) {
    const { rows } = await this.db.query(`${SELECT_VENTA} WHERE v.id = $1`, [id]);
    if (!rows[0]) return null;
    const venta = rows[0];
    venta.lineas = (await this.db.query(
      `SELECT d.*, p.codigo, p.nombre, p.presentacion FROM detalle_venta d JOIN producto p ON p.id = d.producto_id
        WHERE d.venta_id = $1 ORDER BY (p.codigo = 'ENVIO'), p.nombre, p.presentacion`, [id])).rows;
    venta.entrega = (await this.db.query('SELECT * FROM entrega WHERE venta_id = $1', [id])).rows[0] || null;
    return venta;
  }

  /** Filtros: canal, estado, estadoEntrega, desde/hasta (fechas AAAA-MM-DD, hora de Lima), limite. */
  async listar({ canal, estado, estadoEntrega, desde, hasta, limite = 50 } = {}) {
    const val = []; const cond = [];
    const agregar = (valor, sql) => { val.push(valor); cond.push(sql.replace('?', `$${val.length}`)); };
    if (canal) agregar(canal, 'v.canal = ?');
    if (estado) agregar(estado, 'v.estado = ?');
    if (estadoEntrega) agregar(estadoEntrega, 'e.estado = ?');
    if (desde) agregar(desde, "v.fecha_hora >= (?::date)::timestamp AT TIME ZONE 'America/Lima'");
    if (hasta) agregar(hasta, "v.fecha_hora < ((?::date) + 1)::timestamp AT TIME ZONE 'America/Lima'");
    val.push(limite);
    const { rows } = await this.db.query(
      `SELECT v.*, c.nombre AS cliente_nombre, e.estado AS estado_entrega
         FROM venta v LEFT JOIN cliente c ON c.id = v.cliente_id LEFT JOIN entrega e ON e.venta_id = v.id
        ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''}
        ORDER BY v.fecha_hora DESC, v.id DESC LIMIT $${val.length}`, val);
    return rows;
  }

  /** Bloquea la entrega de la venta (FOR UPDATE) para cambiar su estado sin carreras. */
  async bloquearEntrega(ventaId) {
    const { rows } = await this.db.query(
      `SELECT e.*, v.estado AS estado_venta FROM entrega e JOIN venta v ON v.id = e.venta_id
        WHERE e.venta_id = $1 FOR UPDATE OF e`, [ventaId]);
    return rows[0] || null;
  }

  /** Bloquea la fila de la venta hasta el fin de la transacción (anulaciones y emisión de comprobantes). */
  async bloquearVenta(id) {
    return (await this.db.query('SELECT * FROM venta WHERE id = $1 FOR UPDATE', [id])).rows[0] || null;
  }
  async marcarAnulada(id) { await this.db.query("UPDATE venta SET estado = 'ANULADA' WHERE id = $1", [id]); }
  /** Líneas que descontaron stock, con cuántas unidades devuelve cada una al anular (RN-16, RN-30). */
  async lineasDeStock(ventaId) {
    return (await this.db.query(
      `SELECT d.producto_id::int AS producto_id, d.cantidad, p.unidades_por_venta FROM detalle_venta d JOIN producto p ON p.id = d.producto_id
        WHERE d.venta_id = $1 AND p.controla_stock ORDER BY d.producto_id`, [ventaId])).rows;
  }

  async actualizarEstadoEntrega(ventaId, estado) {
    await this.db.query('UPDATE entrega SET estado = $2 WHERE venta_id = $1', [ventaId, estado]);
  }
}
module.exports = PostgresVentaRepository;

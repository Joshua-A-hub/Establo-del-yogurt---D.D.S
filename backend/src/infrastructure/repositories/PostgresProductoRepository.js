'use strict';
const { actualizacion, escaparLike } = require('./ayudas');

const SELECT = `SELECT p.*, c.nombre AS categoria FROM producto p JOIN categoria c ON c.id = p.categoria_id`;
const COLS = {
  codigo: 'codigo', nombre: 'nombre', presentacion: 'presentacion', categoriaId: 'categoria_id',
  precioUnitario: 'precio_unitario', precioMayorista: 'precio_mayorista', afectacionIgv: 'afectacion_igv',
  unidadesPorVenta: 'unidades_por_venta', stockMinimo: 'stock_minimo', activo: 'activo',
};

/** El stock no se modifica aquí: solo cambia con movimientos de kardex (RN-28). */
class PostgresProductoRepository {
  constructor(pool, uow) { this.pool = pool; this.uow = uow; }
  /** Dentro de una transacción usa su conexión; fuera, el pool. */
  get db() { return this.uow ? this.uow.conexion() : this.pool; }
  async listar({ categoriaId, q, incluirInactivos = false } = {}) {
    const cond = []; const val = [];
    if (!incluirInactivos) cond.push('p.activo');
    if (categoriaId) { val.push(categoriaId); cond.push(`p.categoria_id = $${val.length}`); }
    if (q) { val.push(`%${escaparLike(q)}%`); cond.push(`(p.nombre ILIKE $${val.length} OR p.codigo ILIKE $${val.length} OR p.presentacion ILIKE $${val.length})`); }
    const { rows } = await this.db.query(`${SELECT} ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY p.nombre, p.presentacion`, val);
    return rows;
  }
  async buscarPorId(id) { return (await this.db.query(`${SELECT} WHERE p.id = $1`, [id])).rows[0] || null; }
  async buscarPorCodigo(codigo) { return (await this.db.query(`${SELECT} WHERE p.codigo = $1`, [codigo])).rows[0] || null; }
  /**
   * Bloquea las filas (SELECT ... FOR UPDATE) hasta el fin de la transacción, de modo que
   * dos ventas simultáneas no descuenten el mismo stock. Se bloquean en orden de id para
   * evitar bloqueos cruzados entre transacciones (deadlock).
   */
  async bloquearPorIds(ids) {
    const { rows } = await this.db.query(`${SELECT} WHERE p.id = ANY($1::bigint[]) ORDER BY p.id FOR UPDATE OF p`, [ids]);
    return rows;
  }
  async crear(d) {
    const { rows } = await this.db.query(
      `INSERT INTO producto (codigo, nombre, presentacion, categoria_id, precio_unitario, precio_mayorista,
                             afectacion_igv, unidades_por_venta, stock_minimo, controla_stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [d.codigo, d.nombre, d.presentacion, d.categoriaId, d.precioUnitario, d.precioMayorista ?? null,
       d.afectacionIgv, d.unidadesPorVenta, d.stockMinimo, d.controlaStock !== false]);
    return this.buscarPorId(rows[0].id);
  }
  async actualizar(id, cambios) {
    const q = actualizacion('producto', id, cambios, COLS);
    if (q) await this.db.query(q.texto, q.valores);
    return this.buscarPorId(id);
  }
}
module.exports = PostgresProductoRepository;

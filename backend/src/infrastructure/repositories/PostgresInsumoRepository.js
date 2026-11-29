'use strict';
const { actualizacion, escaparLike } = require('./ayudas');

const COLS = { nombre: 'nombre', unidadMedida: 'unidad_medida', stockMinimo: 'stock_minimo', activo: 'activo' };

/** Insumos (materia prima). El stock solo cambia con movimientos de kardex (RN-28), nunca aquí. */
class PostgresInsumoRepository {
  constructor(pool, uow) { this.pool = pool; this.uow = uow; }
  get db() { return this.uow ? this.uow.conexion() : this.pool; }

  async listar({ q, incluirInactivos = false } = {}) {
    const val = []; const cond = [];
    if (!incluirInactivos) cond.push('activo');
    if (q) { val.push(`%${escaparLike(q)}%`); cond.push(`nombre ILIKE $${val.length}`); }
    return (await this.db.query(`SELECT * FROM insumo ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY nombre`, val)).rows;
  }
  async buscarPorId(id) { return (await this.db.query('SELECT * FROM insumo WHERE id = $1', [id])).rows[0] || null; }
  async buscarPorNombre(nombre, unidad) {
    return (await this.db.query('SELECT * FROM insumo WHERE lower(nombre) = lower($1) AND lower(unidad_medida) = lower($2)', [nombre, unidad])).rows[0] || null;
  }
  async bloquearPorIds(ids) {
    return (await this.db.query('SELECT * FROM insumo WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [ids])).rows;
  }
  async crear(d) {
    return (await this.db.query('INSERT INTO insumo (nombre, unidad_medida, stock_minimo) VALUES ($1,$2,$3) RETURNING *', [d.nombre, d.unidadMedida, d.stockMinimo])).rows[0];
  }
  async actualizar(id, cambios) {
    const q = actualizacion('insumo', id, cambios, COLS);
    if (q) await this.db.query(q.texto, q.valores);
    return this.buscarPorId(id);
  }
}
module.exports = PostgresInsumoRepository;

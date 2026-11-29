'use strict';
const { actualizacion, escaparLike } = require('./ayudas');
const COLS = {
  tipo: 'tipo', tipoDocumento: 'tipo_documento', numeroDocumento: 'numero_documento', nombre: 'nombre',
  telefono: 'telefono', direccion: 'direccion', correo: 'correo', activo: 'activo',
};

class PostgresClienteRepository {
  constructor(pool) { this.pool = pool; }
  async buscar({ telefono, documento, q, incluirInactivos = false } = {}) {
    const cond = []; const val = [];
    if (!incluirInactivos) cond.push('activo');
    if (telefono) { val.push(telefono); cond.push(`telefono = $${val.length}`); }
    if (documento) { val.push(documento); cond.push(`numero_documento = $${val.length}`); }
    if (q) { val.push(`%${escaparLike(q)}%`); cond.push(`(nombre ILIKE $${val.length} OR numero_documento ILIKE $${val.length} OR telefono ILIKE $${val.length})`); }
    const { rows } = await this.pool.query(`SELECT * FROM cliente ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY nombre LIMIT 200`, val);
    return rows;
  }
  async buscarPorId(id) { return (await this.pool.query('SELECT * FROM cliente WHERE id = $1', [id])).rows[0] || null; }
  async buscarPorDocumento(tipo, numero) {
    return (await this.pool.query('SELECT * FROM cliente WHERE tipo_documento = $1 AND numero_documento = $2', [tipo, numero])).rows[0] || null;
  }
  async crear(d) {
    return (await this.pool.query(
      `INSERT INTO cliente (tipo, tipo_documento, numero_documento, nombre, telefono, direccion, correo)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [d.tipo, d.tipoDocumento, d.numeroDocumento ?? null, d.nombre, d.telefono ?? null, d.direccion ?? null, d.correo ?? null])).rows[0];
  }
  async actualizar(id, cambios) {
    const q = actualizacion('cliente', id, cambios, COLS);
    if (q) await this.pool.query(q.texto, q.valores);
    return this.buscarPorId(id);
  }
}
module.exports = PostgresClienteRepository;

'use strict';
const { actualizacion } = require('./ayudas');
const COLS = { nombre: 'nombre', descripcion: 'descripcion', activo: 'activo' };

class PostgresCategoriaRepository {
  constructor(pool) { this.pool = pool; }
  async listar({ incluirInactivas = false } = {}) {
    const { rows } = await this.pool.query(`SELECT * FROM categoria ${incluirInactivas ? '' : 'WHERE activo'} ORDER BY nombre`);
    return rows;
  }
  async buscarPorId(id) { return (await this.pool.query('SELECT * FROM categoria WHERE id = $1', [id])).rows[0] || null; }
  async buscarPorNombre(nombre) { return (await this.pool.query('SELECT * FROM categoria WHERE lower(nombre) = lower($1)', [nombre])).rows[0] || null; }
  async crear({ nombre, descripcion }) {
    return (await this.pool.query('INSERT INTO categoria (nombre, descripcion) VALUES ($1, $2) RETURNING *', [nombre, descripcion ?? null])).rows[0];
  }
  async actualizar(id, cambios) {
    const q = actualizacion('categoria', id, cambios, COLS);
    if (q) await this.pool.query(q.texto, q.valores);
    return this.buscarPorId(id);
  }
  async contarProductosActivos(id) {
    return Number((await this.pool.query('SELECT count(*) n FROM producto WHERE categoria_id = $1 AND activo', [id])).rows[0].n);
  }
}
module.exports = PostgresCategoriaRepository;

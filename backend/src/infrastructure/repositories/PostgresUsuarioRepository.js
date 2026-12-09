'use strict';
const Usuario = require('../../core/domain/entities/Usuario');
const { escaparLike, esDuplicado } = require('./ayudas');
const { RegistroDuplicadoError } = require('../../core/domain/errors/errores');

const COLUMNAS = `u.id, u.nombre, u.nombre_usuario, u.activo, u.version_sesion, u.clave_hash, r.nombre AS rol`;
const aEntidad = (f) => new Usuario({
  id: f.id, nombre: f.nombre, nombreUsuario: f.nombre_usuario, rol: f.rol, activo: f.activo, versionSesion: f.version_sesion,
});

/** Repositorio de usuarios en PostgreSQL. Todas las consultas llevan parámetros (RNF-04). */
class PostgresUsuarioRepository {
  constructor(pool, uow = null) { this.pool = pool; this.uow = uow; }
  /** Dentro de una transacción (para que la auditoría sepa quién actúa) usa su conexión. */
  get db() { return this.uow ? this.uow.conexion() : this.pool; }

  async buscarPorNombreUsuario(nombreUsuario) {
    const { rows } = await this.db.query(
      `SELECT ${COLUMNAS} FROM usuario u JOIN rol r ON r.id = u.rol_id WHERE lower(u.nombre_usuario) = lower($1)`,
      [nombreUsuario]);
    return rows[0] ? { usuario: aEntidad(rows[0]), claveHash: rows[0].clave_hash } : null;
  }

  async buscarPorId(id) {
    const { rows } = await this.db.query(
      `SELECT ${COLUMNAS} FROM usuario u JOIN rol r ON r.id = u.rol_id WHERE u.id = $1`, [id]);
    return rows[0] ? aEntidad(rows[0]) : null;
  }

  async incrementarVersionSesion(id) {
    await this.db.query('UPDATE usuario SET version_sesion = version_sesion + 1 WHERE id = $1', [id]);
  }

  async crear({ nombre, nombreUsuario, claveHash, rol }) {
    let rows;
    try {
      ({ rows } = await this.db.query(
        `INSERT INTO usuario (nombre, nombre_usuario, clave_hash, rol_id)
         SELECT $1, $2, $3, r.id FROM rol r WHERE r.nombre = $4 RETURNING id`,
        [nombre, nombreUsuario, claveHash, rol]));
    } catch (e) { if (esDuplicado(e)) throw new RegistroDuplicadoError(); throw e; } // el detalle de PostgreSQL no sale de infraestructura
    return this.buscarPorId(rows[0].id);
  }

  async bloquearPorId(id) {
    const { rows } = await this.db.query(
      `SELECT ${COLUMNAS} FROM usuario u JOIN rol r ON r.id = u.rol_id WHERE u.id = $1 FOR UPDATE OF u`, [id]);
    return rows[0] ? aEntidad(rows[0]) : null;
  }

  async listar({ q, rol, activo } = {}) {
    const val = []; const cond = [];
    if (q) { val.push(`%${escaparLike(q)}%`); cond.push(`(u.nombre ILIKE $${val.length} OR u.nombre_usuario ILIKE $${val.length})`); }
    if (rol) { val.push(rol); cond.push(`r.nombre = $${val.length}`); }
    if (activo !== undefined) { val.push(activo); cond.push(`u.activo = $${val.length}`); }
    const { rows } = await this.db.query(
      `SELECT ${COLUMNAS} FROM usuario u JOIN rol r ON r.id = u.rol_id ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY u.nombre_usuario`, val);
    return rows.map(aEntidad);
  }

  /** Cambia nombre, rol y estado. `cerrarSesiones` sube la versión de sesión en la misma sentencia (RN-29). */
  async actualizar(id, { nombre, rol, activo, cerrarSesiones }) {
    await this.db.query(
      `UPDATE usuario SET nombre = $2, rol_id = (SELECT id FROM rol WHERE nombre = $3), activo = $4,
              version_sesion = version_sesion + $5 WHERE id = $1`,
      [id, nombre, rol, activo, cerrarSesiones ? 1 : 0]);
    return this.buscarPorId(id);
  }

  /** Restablece la clave y cierra las sesiones abiertas del usuario (RN-29). */
  async cambiarClave(id, claveHash) {
    await this.db.query('UPDATE usuario SET clave_hash = $2, version_sesion = version_sesion + 1 WHERE id = $1', [id, claveHash]);
  }

  async existeRol(rol) {
    const { rows } = await this.db.query(
      `SELECT 1 FROM usuario u JOIN rol r ON r.id = u.rol_id WHERE r.nombre = $1 AND u.activo LIMIT 1`, [rol]);
    return rows.length > 0;
  }
}
module.exports = PostgresUsuarioRepository;

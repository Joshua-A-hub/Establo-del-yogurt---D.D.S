'use strict';
const { NoEncontradoError, ReglaNegocioError, errorCampo } = require('../../domain/errors/errores');
const { esDuplicado } = require('../../../infrastructure/repositories/ayudas');

const CLAVE_MIN = 8;
const CLAVE_MAX = 72; // bcrypt solo usa los primeros 72 bytes: más largo daría una falsa sensación de seguridad

/** CU-13: gestión de usuarios (solo administrador). Los cambios que afectan el acceso cierran las sesiones abiertas (RN-29). */
class UsuarioService {
  constructor({ usuarios, hasher, uow }) { Object.assign(this, { usuarios, hasher, uow }); }

  _validarClave(clave) {
    if (typeof clave !== 'string' || clave.length < CLAVE_MIN) throw errorCampo('clave', `La clave debe tener al menos ${CLAVE_MIN} caracteres.`, 'Escriba una clave más larga.');
    if (Buffer.byteLength(clave) > CLAVE_MAX) throw errorCampo('clave', `La clave admite hasta ${CLAVE_MAX} caracteres.`, 'Escriba una clave más corta.');
    if (!/[A-Za-z]/.test(clave) || !/\d/.test(clave)) throw errorCampo('clave', 'La clave debe combinar letras y números.', 'Por ejemplo: Yogur2026.');
  }

  async listar(filtros = {}) { return (await this.usuarios.listar(filtros)).map((u) => u.aAdmin()); }
  async obtener(id) {
    const u = await this.usuarios.buscarPorId(id);
    if (!u) throw new NoEncontradoError('el usuario');
    return u.aAdmin();
  }

  async crear({ nombre, nombreUsuario, clave, rol }, actor) {
    this._validarClave(clave);
    const repetido = () => new ReglaNegocioError(`El nombre de usuario ${nombreUsuario} ya está en uso.`, 'Elija otro nombre de usuario.', 'nombreUsuario'); // A1
    if (await this.usuarios.buscarPorNombreUsuario(nombreUsuario)) throw repetido();
    const claveHash = await this.hasher.cifrar(clave); // fuera de la transacción: bcrypt es lento a propósito
    try {
      const u = await this.uow.ejecutar(() => this.usuarios.crear({ nombre, nombreUsuario, claveHash, rol }), { usuarioId: actor.id });
      return u.aAdmin();
    } catch (e) { if (esDuplicado(e)) throw repetido(); throw e; }
  }

  /** PUT: nombre, rol y estado. El nombre de usuario no cambia (es la identidad en la auditoría). */
  async actualizar(id, { nombre, rol, activo }, actor) {
    return this.uow.ejecutar(async () => {
      const actual = await this.usuarios.bloquearPorId(id);
      if (!actual) throw new NoEncontradoError('el usuario');
      const nuevoRol = rol ?? actual.rol; const nuevoActivo = activo ?? actual.activo;
      if (Number(id) === Number(actor.id) && (nuevoRol !== actual.rol || !nuevoActivo)) {
        throw new ReglaNegocioError('No puede cambiar su propio rol ni desactivarse.', 'Pida a otro administrador que lo haga.', 'rol');
      }
      const cerrarSesiones = nuevoRol !== actual.rol || (actual.activo && !nuevoActivo); // RN-29
      const u = await this.usuarios.actualizar(id, { nombre: nombre ?? actual.nombre, rol: nuevoRol, activo: nuevoActivo, cerrarSesiones });
      return u.aAdmin();
    }, { usuarioId: actor.id });
  }

  /** Restablece la clave de otro usuario (o la propia) y cierra sus sesiones (RN-29). */
  async restablecerClave(id, clave, actor) {
    this._validarClave(clave);
    const claveHash = await this.hasher.cifrar(clave);
    await this.uow.ejecutar(async () => {
      if (!(await this.usuarios.bloquearPorId(id))) throw new NoEncontradoError('el usuario');
      await this.usuarios.cambiarClave(id, claveHash);
    }, { usuarioId: actor.id });
    return { id: Number(id), sesionesCerradas: true };
  }
}
module.exports = UsuarioService;

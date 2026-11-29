'use strict';
/** Usuario del sistema con su rol (ADMINISTRADOR, VENDEDOR o PRODUCCION). */
class Usuario {
  constructor({ id, nombre, nombreUsuario, rol, activo, versionSesion }) {
    this.id = Number(id);
    this.nombre = nombre;
    this.nombreUsuario = nombreUsuario;
    this.rol = rol;
    this.activo = activo;
    this.versionSesion = versionSesion;
  }
  /** Datos que pueden salir por la API (nunca la clave). */
  /** Vista para la gestión de usuarios (CU-13): incluye el estado. */
  aAdmin() { return { id: this.id, nombre: this.nombre, nombreUsuario: this.nombreUsuario, rol: this.rol, activo: this.activo }; }
  aPublico() { return { id: this.id, nombre: this.nombre, nombreUsuario: this.nombreUsuario, rol: this.rol }; }
}
module.exports = Usuario;

'use strict';
const Usuario = require('../../backend/src/core/domain/entities/Usuario');

/** Repositorio falso: permite probar AuthService y la API sin base de datos (RNF-12). */
class UsuarioRepositoryEnMemoria {
  constructor() { this.filas = []; this.sig = 1; }
  async crear({ nombre, nombreUsuario, claveHash, rol }) {
    const f = { id: this.sig++, nombre, nombreUsuario, claveHash, rol, activo: true, versionSesion: 0 };
    this.filas.push(f); return new Usuario(f);
  }
  async buscarPorNombreUsuario(n) {
    const f = this.filas.find((x) => x.nombreUsuario.toLowerCase() === String(n).toLowerCase());
    return f ? { usuario: new Usuario(f), claveHash: f.claveHash } : null;
  }
  async buscarPorId(id) { const f = this.filas.find((x) => x.id === id); return f ? new Usuario(f) : null; }
  async incrementarVersionSesion(id) { this.filas.find((x) => x.id === id).versionSesion += 1; }
  async existeRol(rol) { return this.filas.some((x) => x.rol === rol && x.activo); }
  desactivar(id) { this.filas.find((x) => x.id === id).activo = false; }
}
module.exports = UsuarioRepositoryEnMemoria;

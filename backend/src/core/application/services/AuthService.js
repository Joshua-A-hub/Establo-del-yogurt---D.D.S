'use strict';
const { CredencialesInvalidasError, NoAutenticadoError, SesionExpiradaError, SinPermisoError } = require('../../domain/errors/errores');

/**
 * Casos de uso de acceso (CU-01). No guarda estado: el usuario llega en cada
 * solicitud desde el token. Depende de contratos, no de PostgreSQL ni de JWT.
 */
class AuthService {
  constructor({ usuarios, hasher, tokens }) {
    this.usuarios = usuarios;
    this.hasher = hasher;
    this.tokens = tokens;
    this.hashFalso = null; // para igualar el tiempo cuando el usuario no existe
  }

  async iniciarSesion(nombreUsuario, clave) {
    const hallado = await this.usuarios.buscarPorNombreUsuario(nombreUsuario);
    if (!hallado) {
      // Se compara contra un hash falso: la respuesta tarda igual exista o no el usuario.
      this.hashFalso = this.hashFalso || (await this.hasher.cifrar('clave-inexistente'));
      await this.hasher.verificar(clave, this.hashFalso);
      throw new CredencialesInvalidasError();
    }
    const { usuario, claveHash } = hallado;
    const coincide = await this.hasher.verificar(clave, claveHash);
    if (!coincide || !usuario.activo) throw new CredencialesInvalidasError();
    return { usuario, token: this.tokens.generar(usuario) };
  }

  /** Cierra sesión: los tokens anteriores dejan de valer (RN-29). */
  async cerrarSesion(usuarioId) {
    await this.usuarios.incrementarVersionSesion(usuarioId);
  }

  /** Valida un token en cada solicitud: firma, vigencia, usuario activo y versión de sesión (RN-29). */
  async autenticar(token) {
    const datos = this.tokens.verificar(token);
    const usuario = await this.usuarios.buscarPorId(datos.sub);
    if (!usuario || !usuario.activo || usuario.versionSesion !== datos.ver) throw new SesionExpiradaError();
    return usuario;
  }

  tieneRol(usuario, ...roles) { return roles.includes(usuario.rol); }
  exigirRol(usuario, ...roles) { if (!this.tieneRol(usuario, ...roles)) throw new SinPermisoError(); }
}
AuthService.NoAutenticadoError = NoAutenticadoError;
module.exports = AuthService;

'use strict';
const jwt = require('jsonwebtoken');
const { SesionExpiradaError, NoAutenticadoError } = require('../../core/domain/errors/errores');

/**
 * Adaptador de ITokenService con JWT firmado (HS256). El token lleva el id del
 * usuario (sub), su rol y su versión de sesión (ver), según RN-29.
 */
class JwtService {
  constructor({ secreto, expiraHoras = 8 }) {
    if (!secreto || secreto.length < 32) throw new Error('JWT_SECRET debe tener al menos 32 caracteres.');
    this.secreto = secreto;
    this.expiraHoras = expiraHoras;
  }
  generar(usuario) {
    return jwt.sign({ rol: usuario.rol, ver: usuario.versionSesion }, this.secreto, {
      algorithm: 'HS256', subject: String(usuario.id), expiresIn: `${this.expiraHoras}h`,
    });
  }
  verificar(token) {
    try {
      const d = jwt.verify(token, this.secreto, { algorithms: ['HS256'] });
      return { sub: Number(d.sub), rol: d.rol, ver: d.ver };
    } catch (e) {
      throw e.name === 'TokenExpiredError' ? new SesionExpiradaError() : new NoAutenticadoError();
    }
  }
}
module.exports = JwtService;

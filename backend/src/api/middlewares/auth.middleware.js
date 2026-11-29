'use strict';
const { NoAutenticadoError, SinPermisoError } = require('../../core/domain/errors/errores');

/** Exige un token vigente: deja el usuario en req.usuario (RNF-02). */
function autenticar(authService) {
  return async (req, res, next) => {
    try {
      const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
      if (!m) throw new NoAutenticadoError();
      req.usuario = await authService.autenticar(m[1]);
      next();
    } catch (e) { next(e); }
  };
}

/** Exige que el rol del usuario esté entre los permitidos (después de autenticar). */
function exigirRol(...roles) {
  return (req, res, next) => (req.usuario && roles.includes(req.usuario.rol) ? next() : next(new SinPermisoError()));
}

module.exports = { autenticar, exigirRol };

'use strict';
const { Router } = require('express');
const { validar } = require('../middlewares/validacion.middleware');
const { autenticar } = require('../middlewares/auth.middleware');
const { CredencialesInvalidasError } = require('../../core/domain/errors/errores');

const esquemaLogin = {
  nombreUsuario: { tipo: 'texto', obligatorio: true, etiqueta: 'su usuario', max: 40 },
  clave: { tipo: 'texto', obligatorio: true, etiqueta: 'su contraseña', max: 200 },
};

/** CU-01: POST /api/auth/login (público), POST /api/auth/logout, GET /api/auth/yo. */
function authRoutes({ authService, limitador }) {
  const router = Router();

  router.post('/auth/login', validar(esquemaLogin), async (req, res, next) => {
    const ip = req.ip;
    try {
      limitador.verificar(ip, req.datos.nombreUsuario);
      const { usuario, token } = await authService.iniciarSesion(req.datos.nombreUsuario, req.datos.clave);
      limitador.exito(ip, req.datos.nombreUsuario);
      res.json({ token, usuario: usuario.aPublico() });
    } catch (e) {
      if (e instanceof CredencialesInvalidasError) limitador.fallo(ip, req.datos && req.datos.nombreUsuario);
      next(e);
    }
  });

  router.post('/auth/logout', autenticar(authService), async (req, res, next) => {
    try { await authService.cerrarSesion(req.usuario.id); res.status(204).end(); } catch (e) { next(e); }
  });

  router.get('/auth/yo', autenticar(authService), (req, res) => res.json({ usuario: req.usuario.aPublico() }));

  return router;
}
module.exports = authRoutes;

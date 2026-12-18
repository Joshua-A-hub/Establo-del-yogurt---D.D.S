'use strict';
const { Router } = require('express');
const { autenticar, exigirRol } = require('../middlewares/auth.middleware');

const envolver = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };

/**
 * S31: consultas que ayudan a llenar formularios. GET /api/consultas/ruc/:ruc devuelve los datos del
 * contribuyente (nombre o razón social, dirección, estado y condición) sin guardar nada.
 * Lo usan el administrador y el vendedor, que son quienes crean clientes.
 */
function consultasRoutes({ authService, consultaService }) {
  const router = Router();
  const auth = autenticar(authService);
  router.get('/consultas/ruc/:ruc', auth, exigirRol('ADMINISTRADOR', 'VENDEDOR'), envolver(async (req, res) => {
    res.json(await consultaService.consultarRuc(req.params.ruc));
  }));
  return router;
}
module.exports = consultasRoutes;

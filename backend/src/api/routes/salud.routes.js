'use strict';
const { Router } = require('express');
const AppError = require('../../core/domain/errors/AppError');

/**
 * GET /api/salud: indica si la API y la base de datos responden.
 * Lo usa Docker para saber que la aplicación está lista.
 */
function saludRoutes({ pool }) {
  const router = Router();
  router.get('/salud', async (req, res, next) => {
    try {
      await pool.query('SELECT 1');
      res.json({ estado: 'ok', baseDeDatos: 'ok' });
    } catch (e) {
      next(new AppError('SERVICIO_NO_DISPONIBLE'));
    }
  });
  return router;
}

module.exports = saludRoutes;

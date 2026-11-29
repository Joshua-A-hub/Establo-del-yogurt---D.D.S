'use strict';
const { Router } = require('express');
const { autenticar, exigirRol } = require('../middlewares/auth.middleware');
const { validar, validarObjeto } = require('../middlewares/validacion.middleware');
const { errorCampo } = require('../../core/domain/errors/errores');

const ADMIN = 'ADMINISTRADOR'; const VENDEDOR = 'VENDEDOR';
const envolver = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };
function idDe(req) {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw errorCampo('id', 'El identificador no es válido.', 'Revise la dirección e intente de nuevo.');
  return id;
}
const FECHA = { tipo: 'texto', patron: /^\d{4}-\d{2}-\d{2}$/, ayuda: 'Use el formato AAAA-MM-DD.' };

/** Comprobantes y series de la Tabla 30 (CU-11). Las notas de crédito pasan por VentaService porque pueden anular la venta. */
function comprobantesRoutes({ authService, facturacionService, serieService, ventaService }) {
  const router = Router();
  const auth = autenticar(authService);
  const lectura = [auth, exigirRol(ADMIN, VENDEDOR)];

  router.get('/comprobantes', ...lectura, envolver(async (req, res) => {
    const f = validarObjeto(req.query, {
      tipo: { tipo: 'enumerado', valores: ['FACTURA', 'BOLETA', 'NOTA_CREDITO'], etiqueta: 'el tipo' },
      estado: { tipo: 'enumerado', valores: ['PENDIENTE', 'ACEPTADO', 'RECHAZADO'], etiqueta: 'el estado' },
      desde: { ...FECHA, etiqueta: 'la fecha inicial' }, hasta: { ...FECHA, etiqueta: 'la fecha final' },
    });
    let limite = 50; let ventaId;
    if (req.query.limite !== undefined) {
      limite = Number(req.query.limite);
      if (!Number.isInteger(limite) || limite < 1 || limite > 200) throw errorCampo('limite', 'El límite debe estar entre 1 y 200.', 'Escriba un número entero entre 1 y 200.');
    }
    if (req.query.venta !== undefined) {
      ventaId = Number(req.query.venta);
      if (!Number.isSafeInteger(ventaId) || ventaId < 1) throw errorCampo('venta', 'La venta indicada no es válida.', 'Escriba el número de la venta.');
    }
    res.json({ comprobantes: await facturacionService.listar({ ...f, ventaId, limite }) });
  }));

  // Estas dos rutas fijas van antes que /:id
  router.post('/comprobantes/reenvio', ...lectura, envolver(async (req, res) => { res.json(await facturacionService.reenviarPendientes()); }));
  router.get('/comprobantes/:id', ...lectura, envolver(async (req, res) => { res.json(await facturacionService.obtener(idDe(req))); }));
  router.get('/comprobantes/:id/pdf', ...lectura, envolver(async (req, res) => {
    const pdf = await facturacionService.generarPdf(idDe(req));
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="comprobante-${req.params.id}.pdf"` }).send(pdf);
  }));
  router.post('/comprobantes/:id/reenvio', ...lectura, envolver(async (req, res) => {
    res.json(await facturacionService.enviar(idDe(req), { usuarioId: req.usuario.id }));
  }));
  router.post('/comprobantes/:id/nota-credito', ...lectura,
    validar({ motivo: { tipo: 'enumerado', obligatorio: true, valores: ['ANULACION_OPERACION', 'ERROR_EN_RUC', 'DEVOLUCION_TOTAL'], etiqueta: 'el motivo' } }),
    envolver(async (req, res) => { res.status(201).json(await ventaService.emitirNotaCredito(idDe(req), req.datos.motivo, req.usuario)); }));

  // ---- Series: consultar, administrador y vendedor; crear y activar, administrador
  router.get('/series', ...lectura, envolver(async (req, res) => { res.json({ series: await serieService.listar() }); }));
  router.get('/series/:id', ...lectura, envolver(async (req, res) => { res.json(await serieService.obtener(idDe(req))); }));
  router.post('/series', auth, exigirRol(ADMIN),
    validar({
      tipoComprobante: { tipo: 'enumerado', obligatorio: true, valores: ['FACTURA', 'BOLETA', 'NOTA_CREDITO'], etiqueta: 'el tipo de comprobante' },
      serie: { tipo: 'texto', obligatorio: true, min: 4, max: 4, etiqueta: 'la serie' },
    }),
    envolver(async (req, res) => { res.status(201).json(await serieService.crear(req.datos, req.usuario)); }));
  router.patch('/series/:id', auth, exigirRol(ADMIN), validar({ activa: { tipo: 'booleano', obligatorio: true, etiqueta: 'el estado de la serie' } }),
    envolver(async (req, res) => { res.json(await serieService.cambiarActiva(idDe(req), req.datos.activa, req.usuario)); }));

  return router;
}
module.exports = comprobantesRoutes;

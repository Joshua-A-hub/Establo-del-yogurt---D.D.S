'use strict';
const { Router } = require('express');
const { autenticar, exigirRol } = require('../middlewares/auth.middleware');
const { validar, validarObjeto } = require('../middlewares/validacion.middleware');
const Idempotencia = require('../middlewares/idempotencia');
const { huellaDe } = require('../../core/application/huella');
const { errorCampo } = require('../../core/domain/errors/errores');
const RegistrarVentaRequest = require('../dto/RegistrarVentaRequest');

const ADMIN = 'ADMINISTRADOR'; const VENDEDOR = 'VENDEDOR'; const PRODUCCION = 'PRODUCCION';
const envolver = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };

function idDe(req) {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw errorCampo('id', 'El identificador no es válido.', 'Revise la dirección e intente de nuevo.');
  return id;
}

/** Rutas de ventas de la Tabla 30 (CU-02, CU-03, CU-04, CU-10). */
function ventasRoutes({ authService, ventaService, idempotencia = new Idempotencia() }) {
  const router = Router();
  const auth = autenticar(authService);

  router.post('/ventas', auth, exigirRol(VENDEDOR), envolver(async (req, res) => {
    const comando = RegistrarVentaRequest.desde(req.body).aComando(); // nivel 1: forma y límites (422)
    const clave = req.get('Idempotency-Key');
    if (clave && !/^[A-Za-z0-9_-]{8,80}$/.test(clave)) throw errorCampo('Idempotency-Key', 'La clave de la operación no es válida.', 'Use entre 8 y 80 letras, números, guiones.');
    const { resultado, repetida } = await idempotencia.ejecutar(req.usuario.id, clave, huellaDe(comando), () => ventaService.registrarVenta(comando, req.usuario));
    if (repetida) res.set('Idempotent-Replay', 'true');
    res.status(repetida ? 200 : 201).json(resultado);
  }));

  router.get('/ventas', auth, exigirRol(ADMIN, VENDEDOR, PRODUCCION), envolver(async (req, res) => {
    const f = validarObjeto(req.query, {
      canal: { tipo: 'enumerado', valores: ['LOCAL', 'DELIVERY', 'MAYORISTA'], etiqueta: 'el canal' },
      estado: { tipo: 'enumerado', valores: ['REGISTRADA', 'ANULADA'], etiqueta: 'el estado' },
      entrega: { tipo: 'enumerado', valores: ['PENDIENTE', 'EN_CAMINO', 'ENTREGADA', 'CANCELADA'], etiqueta: 'el estado de entrega' },
      desde: { tipo: 'texto', patron: /^\d{4}-\d{2}-\d{2}$/, etiqueta: 'la fecha inicial', ayuda: 'Use el formato AAAA-MM-DD.' },
      hasta: { tipo: 'texto', patron: /^\d{4}-\d{2}-\d{2}$/, etiqueta: 'la fecha final', ayuda: 'Use el formato AAAA-MM-DD.' },
    });
    let limite = 50;
    if (req.query.limite !== undefined) {
      limite = Number(req.query.limite);
      if (!Number.isInteger(limite) || limite < 1 || limite > 200) throw errorCampo('limite', 'El límite debe estar entre 1 y 200.', 'Escriba un número entero entre 1 y 200.');
    }
    res.json({ ventas: await ventaService.listar({ canal: f.canal, estado: f.estado, estadoEntrega: f.entrega, desde: f.desde, hasta: f.hasta, limite }) });
  }));

  router.get('/ventas/:id', auth, exigirRol(ADMIN, VENDEDOR, PRODUCCION), envolver(async (req, res) => {
    res.json(await ventaService.obtener(idDe(req)));
  }));

  router.patch('/ventas/:id/entrega', auth, exigirRol(VENDEDOR),
    validar({ estado: { tipo: 'enumerado', obligatorio: true, valores: ['EN_CAMINO', 'ENTREGADA', 'CANCELADA'], etiqueta: 'el nuevo estado' } }),
    envolver(async (req, res) => { res.json(await ventaService.actualizarEstadoEntrega(idDe(req), req.datos.estado, req.usuario)); }));

  // CU-10: cancelar un pedido delivery (anula la venta, devuelve el stock y emite la nota de crédito)
  router.post('/ventas/:id/cancelacion', auth, exigirRol(VENDEDOR), envolver(async (req, res) => {
    res.json(await ventaService.cancelarPedido(idDe(req), req.usuario));
  }));

  // RN-25: emitir un comprobante nuevo cuando el anterior fue rechazado o corregido con una nota
  router.post('/ventas/:id/comprobante', auth, exigirRol(VENDEDOR),
    validar({ tipoComprobante: { tipo: 'enumerado', obligatorio: true, valores: ['BOLETA', 'FACTURA'], etiqueta: 'el tipo de comprobante' } }),
    envolver(async (req, res) => { res.status(201).json(await ventaService.emitirComprobante(idDe(req), req.datos.tipoComprobante, req.usuario)); }));

  return router;
}
module.exports = ventasRoutes;

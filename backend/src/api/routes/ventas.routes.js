'use strict';
const { Router } = require('express');
const { autenticar, exigirRol } = require('../middlewares/auth.middleware');
const { validar, validarObjeto } = require('../middlewares/validacion.middleware');
const Idempotencia = require('../middlewares/idempotencia');
const { ValidacionError, errorCampo } = require('../../core/domain/errors/errores');

const ADMIN = 'ADMINISTRADOR'; const VENDEDOR = 'VENDEDOR'; const PRODUCCION = 'PRODUCCION';
const envolver = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };
const MAX_LINEAS = 50;

const esquemaVenta = {
  canal: { tipo: 'enumerado', obligatorio: true, valores: ['LOCAL', 'DELIVERY', 'MAYORISTA'], etiqueta: 'el canal de venta' },
  clienteId: { tipo: 'entero', min: 1, etiqueta: 'el cliente' },
  metodoPago: { tipo: 'enumerado', obligatorio: true, valores: ['EFECTIVO', 'YAPE', 'PLIN'], etiqueta: 'el método de pago' },
  tipoComprobante: { tipo: 'enumerado', valores: ['BOLETA', 'FACTURA'], etiqueta: 'el tipo de comprobante' },
};
const esquemaItem = {
  productoId: { tipo: 'entero', obligatorio: true, min: 1, etiqueta: 'el producto' },
  cantidad: { tipo: 'entero', obligatorio: true, min: 1, max: 9999, etiqueta: 'la cantidad', ayuda: 'Escriba un número entero entre 1 y 9999.' },
};
const esquemaEntrega = {
  direccion: { tipo: 'texto', min: 3, max: 150, etiqueta: 'la dirección de entrega' },
  referencia: { tipo: 'texto', max: 120, etiqueta: 'la referencia' },
  horaProgramada: { tipo: 'texto', max: 40, etiqueta: 'la hora programada' },
  costoEnvio: { tipo: 'dinero', etiqueta: 'el costo de envío' },
};

/** Valida el cuerpo de POST /ventas (con listas y objeto anidado) y devuelve TODOS los errores a la vez. */
function validarCuerpoVenta(cuerpo) {
  const detalles = [];
  const origen = cuerpo && typeof cuerpo === 'object' ? cuerpo : {};
  const intentar = (fn, prefijo = '') => {
    try { return fn(); } catch (e) {
      if (!(e instanceof ValidacionError)) throw e;
      detalles.push(...e.detalles.map((d) => ({ ...d, campo: prefijo + d.campo })));
      return undefined;
    }
  };
  const datos = intentar(() => validarObjeto(origen, esquemaVenta)) || {};
  let items = [];
  if (!Array.isArray(origen.items) || origen.items.length === 0) {
    detalles.push({ campo: 'items', codigo: 'CAMPO_OBLIGATORIO', mensaje: 'Agregue al menos un producto a la venta.', accion: 'Elija un producto y su cantidad.' });
  } else if (origen.items.length > MAX_LINEAS) {
    detalles.push({ campo: 'items', codigo: 'VALOR_INVALIDO', mensaje: `Una venta admite hasta ${MAX_LINEAS} productos distintos.`, accion: 'Divida la venta en dos.' });
  } else {
    items = origen.items.map((it, n) => intentar(() => validarObjeto(it, esquemaItem), `items[${n}].`)).filter(Boolean);
  }
  let entrega;
  if (origen.entrega !== undefined && origen.entrega !== null) {
    if (typeof origen.entrega !== 'object' || Array.isArray(origen.entrega)) detalles.push({ campo: 'entrega', codigo: 'VALOR_INVALIDO', mensaje: 'Los datos de entrega no son válidos.', accion: 'Revise la dirección, referencia y hora.' });
    else entrega = intentar(() => validarObjeto(origen.entrega, esquemaEntrega), 'entrega.');
  }
  if (detalles.length) throw new ValidacionError(detalles);
  return { ...datos, items, ...(entrega ? { entrega } : {}) };
}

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
    const datos = validarCuerpoVenta(req.body);
    const clave = req.get('Idempotency-Key');
    if (clave && !/^[A-Za-z0-9_-]{8,80}$/.test(clave)) throw errorCampo('Idempotency-Key', 'La clave de la operación no es válida.', 'Use entre 8 y 80 letras, números, guiones.');
    const { resultado, repetida } = await idempotencia.ejecutar(req.usuario.id, clave, () => ventaService.registrarVenta(datos, req.usuario));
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

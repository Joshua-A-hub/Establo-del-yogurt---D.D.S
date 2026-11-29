'use strict';
const { Router } = require('express');
const { autenticar, exigirRol } = require('../middlewares/auth.middleware');
const { validar, validarObjeto } = require('../middlewares/validacion.middleware');
const { ValidacionError, errorCampo } = require('../../core/domain/errors/errores');

const ADMIN = 'ADMINISTRADOR'; const PRODUCCION = 'PRODUCCION'; const VENDEDOR = 'VENDEDOR';
const envolver = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const idDe = (req) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw errorCampo('id', 'El identificador no es válido.', 'Revise la dirección e intente de nuevo.');
  return id;
};
const limiteDe = (q, por = 100) => {
  if (q.limite === undefined) return por;
  const n = Number(q.limite);
  if (!Number.isInteger(n) || n < 1 || n > 500) throw errorCampo('limite', 'El límite debe estar entre 1 y 500.', 'Escriba un número entero entre 1 y 500.');
  return n;
};
const enteroOpc = (v, campo) => {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw errorCampo(campo, 'El identificador no es válido.', 'Escriba un número entero positivo.');
  return n;
};

const esquemaInsumo = {
  nombre: { tipo: 'texto', obligatorio: true, min: 2, max: 60, etiqueta: 'el nombre del insumo' },
  unidadMedida: { tipo: 'texto', obligatorio: true, min: 1, max: 20, etiqueta: 'la unidad de medida', ayuda: 'Por ejemplo: litro, kg, unidad.' },
};
const esquemaFechas = {
  desde: { tipo: 'texto', patron: FECHA, etiqueta: 'la fecha inicial', ayuda: 'Use el formato AAAA-MM-DD.' },
  hasta: { tipo: 'texto', patron: FECHA, etiqueta: 'la fecha final', ayuda: 'Use el formato AAAA-MM-DD.' },
};

/** Valida un cuerpo con listas (consumos) devolviendo todos los errores a la vez. */
function validarLote(cuerpo) {
  const origen = cuerpo && typeof cuerpo === 'object' ? cuerpo : {};
  const detalles = [];
  const intentar = (fn, pre = '') => {
    try { return fn(); } catch (e) {
      if (!(e instanceof ValidacionError)) throw e;
      detalles.push(...e.detalles.map((d) => ({ ...d, campo: pre + d.campo }))); return undefined;
    }
  };
  const datos = intentar(() => validarObjeto(origen, {
    productoId: { tipo: 'entero', obligatorio: true, min: 1, etiqueta: 'el producto' },
    cantidadProducida: { tipo: 'entero', obligatorio: true, min: 1, max: 100000, etiqueta: 'la cantidad producida', ayuda: 'Escriba un número entero mayor que cero.' },
    fechaElaboracion: { tipo: 'texto', patron: FECHA, etiqueta: 'la fecha de elaboración', ayuda: 'Use el formato AAAA-MM-DD.' },
    fechaVencimiento: { tipo: 'texto', obligatorio: true, patron: FECHA, etiqueta: 'la fecha de vencimiento', ayuda: 'Use el formato AAAA-MM-DD.' },
    observaciones: { tipo: 'texto', max: 200, etiqueta: 'las observaciones' },
  })) || {};
  let consumos = [];
  if (!Array.isArray(origen.consumos) || !origen.consumos.length) {
    detalles.push({ campo: 'consumos', codigo: 'CAMPO_OBLIGATORIO', mensaje: 'Agregue al menos un insumo consumido.', accion: 'Elija el insumo y la cantidad usada.' });
  } else if (origen.consumos.length > 30) {
    detalles.push({ campo: 'consumos', codigo: 'VALOR_INVALIDO', mensaje: 'Un lote admite hasta 30 insumos.', accion: 'Reduzca la lista.' });
  } else {
    consumos = origen.consumos.map((c, n) => {
      const r = intentar(() => validarObjeto(c, { insumoId: { tipo: 'entero', obligatorio: true, min: 1, etiqueta: 'el insumo' } }), `consumos[${n}].`);
      if (r && (typeof c.cantidadUsada !== 'string' && typeof c.cantidadUsada !== 'number')) {
        detalles.push({ campo: `consumos[${n}].cantidadUsada`, codigo: 'CAMPO_OBLIGATORIO', mensaje: 'Indique la cantidad usada.', accion: 'Escriba una cantidad, por ejemplo 2.5.' });
      }
      return r ? { insumoId: r.insumoId, cantidadUsada: c.cantidadUsada } : null;
    }).filter(Boolean);
  }
  if (detalles.length) throw new ValidacionError(detalles);
  return { ...datos, consumos };
}

/** Rutas de producción e inventario (Tabla 30: CU-07, CU-08, CU-12). Roles según RN-22. */
function inventarioRoutes({ authService, insumoService, loteService, inventarioService }) {
  const router = Router();
  const auth = autenticar(authService);

  // ---- insumos ----
  router.get('/insumos', auth, exigirRol(ADMIN, PRODUCCION), envolver(async (req, res) => {
    res.json({ insumos: await insumoService.listar({ q: req.query.q, incluirInactivos: req.query.inactivos === '1' }) });
  }));
  router.get('/insumos/:id', auth, exigirRol(ADMIN, PRODUCCION), envolver(async (req, res) => { res.json(await insumoService.obtener(idDe(req))); }));
  const esquemaConMinimo = { ...esquemaInsumo, stockMinimo: { tipo: 'texto', max: 14, etiqueta: 'el stock mínimo' } };
  const normalizar = (b) => (b && typeof b.stockMinimo === 'number' ? { ...b, stockMinimo: String(b.stockMinimo) } : b);
  router.post('/insumos', auth, exigirRol(ADMIN, PRODUCCION), envolver(async (req, res) => {
    const d = validarObjeto(normalizar(req.body), esquemaConMinimo);
    res.status(201).json(await insumoService.crear(d));
  }));
  router.put('/insumos/:id', auth, exigirRol(ADMIN, PRODUCCION), envolver(async (req, res) => {
    const d = validarObjeto(normalizar(req.body), { ...esquemaConMinimo, activo: { tipo: 'booleano', etiqueta: 'el estado' } });
    res.json(await insumoService.actualizar(idDe(req), d));
  }));
  router.delete('/insumos/:id', auth, exigirRol(ADMIN, PRODUCCION), envolver(async (req, res) => { res.json(await insumoService.desactivar(idDe(req))); }));

  // ---- lotes de producción (CU-07) ----
  router.post('/lotes', auth, exigirRol(PRODUCCION), envolver(async (req, res) => {
    res.status(201).json(await loteService.registrarLote(validarLote(req.body), req.usuario));
  }));
  router.get('/lotes', auth, exigirRol(ADMIN, PRODUCCION), envolver(async (req, res) => {
    const f = validarObjeto(req.query, esquemaFechas);
    res.json({ lotes: await loteService.listar({ productoId: enteroOpc(req.query.producto, 'producto'), desde: f.desde, hasta: f.hasta, limite: limiteDe(req.query, 50) }) });
  }));
  router.get('/lotes/:id', auth, exigirRol(ADMIN, PRODUCCION), envolver(async (req, res) => { res.json(await loteService.obtener(idDe(req))); }));
  router.patch('/lotes/:id', auth, exigirRol(PRODUCCION),
    validar({ observaciones: { tipo: 'texto', max: 200, etiqueta: 'las observaciones' } }),
    envolver(async (req, res) => { res.json(await loteService.actualizarObservaciones(idDe(req), req.datos.observaciones, req.usuario)); }));

  // ---- inventario (CU-08, CU-12) ----
  router.get('/inventario/productos', auth, exigirRol(ADMIN, VENDEDOR, PRODUCCION), envolver(async (req, res) => {
    res.json({ productos: await inventarioService.productosConStock({ categoriaId: enteroOpc(req.query.categoria, 'categoria'), q: req.query.q, soloAlerta: req.query.alerta === '1' }) });
  }));
  router.get('/inventario/insumos', auth, exigirRol(ADMIN, PRODUCCION), envolver(async (req, res) => {
    res.json({ insumos: await inventarioService.insumosConStock({ q: req.query.q, soloAlerta: req.query.alerta === '1' }) });
  }));
  router.get('/inventario/kardex', auth, exigirRol(ADMIN, PRODUCCION), envolver(async (req, res) => {
    const f = validarObjeto(req.query, esquemaFechas);
    res.json(await inventarioService.obtenerKardex({ productoId: enteroOpc(req.query.producto, 'producto'), insumoId: enteroOpc(req.query.insumo, 'insumo'), desde: f.desde, hasta: f.hasta, limite: limiteDe(req.query) }));
  }));
  router.post('/inventario/movimientos', auth, exigirRol(ADMIN), envolver(async (req, res) => {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const d = validarObjeto({ ...b, cantidad: typeof b.cantidad === 'number' ? String(b.cantidad) : b.cantidad }, {
      tipo: { tipo: 'enumerado', obligatorio: true, valores: ['COMPRA', 'AJUSTE'], etiqueta: 'el tipo de movimiento' },
      productoId: { tipo: 'entero', min: 1, etiqueta: 'el producto' },
      insumoId: { tipo: 'entero', min: 1, etiqueta: 'el insumo' },
      cantidad: { tipo: 'texto', obligatorio: true, max: 15, etiqueta: 'la cantidad' },
      observacion: { tipo: 'texto', max: 200, etiqueta: 'la observación' },
    });
    res.status(201).json(await inventarioService.registrarMovimientoManual(d, req.usuario));
  }));

  return router;
}
module.exports = inventarioRoutes;

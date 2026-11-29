'use strict';
const { Router } = require('express');
const { validar } = require('../middlewares/validacion.middleware');
const { autenticar, exigirRol } = require('../middlewares/auth.middleware');
const { validarObjeto } = require('../middlewares/validacion.middleware');
const { errorCampo } = require('../../core/domain/errors/errores');

const ADMIN = 'ADMINISTRADOR'; const VENDEDOR = 'VENDEDOR';
const envolver = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };

/** Convierte el parámetro :id de la ruta a número o responde con un error claro. */
function idDe(req) {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw errorCampo('id', 'El identificador no es válido.', 'Revise la dirección e intente de nuevo.');
  return id;
}
const soloAdmin = (req) => req.usuario.rol === ADMIN;

const esquemaCategoria = {
  nombre: { tipo: 'texto', obligatorio: true, etiqueta: 'el nombre de la categoría', min: 2, max: 60 },
  descripcion: { tipo: 'texto', etiqueta: 'la descripción', max: 200 },
  activo: { tipo: 'booleano', etiqueta: 'el estado' },
};

const esquemaProducto = {
  codigo: { tipo: 'texto', obligatorio: true, etiqueta: 'el código', min: 2, max: 20, patron: /^[A-Za-z0-9-]+$/, ayuda: 'Use solo letras, números y guiones, por ejemplo YOG-FRE-500.' },
  nombre: { tipo: 'texto', obligatorio: true, etiqueta: 'el nombre del producto', min: 2, max: 80 },
  presentacion: { tipo: 'texto', obligatorio: true, etiqueta: 'la presentación', min: 1, max: 40 },
  categoriaId: { tipo: 'entero', obligatorio: true, etiqueta: 'la categoría', min: 1 },
  precioUnitario: { tipo: 'dinero', obligatorio: true, positivo: true, etiqueta: 'el precio unitario' },
  precioMayorista: { tipo: 'dinero', positivo: true, etiqueta: 'el precio mayorista' },
  afectacionIgv: { tipo: 'enumerado', valores: ['GRAVADO', 'EXONERADO', 'INAFECTO'], etiqueta: 'la afectación del IGV' },
  unidadesPorVenta: { tipo: 'entero', min: 1, max: 100, etiqueta: 'las unidades por venta' },
  stockMinimo: { tipo: 'entero', min: 0, etiqueta: 'el stock mínimo' },
  activo: { tipo: 'booleano', etiqueta: 'el estado' },
};

const esquemaCliente = {
  tipo: { tipo: 'enumerado', valores: ['FINAL', 'DISTRIBUIDOR'], etiqueta: 'el tipo de cliente' },
  tipoDocumento: { tipo: 'enumerado', valores: ['DNI', 'RUC', 'CE', 'SIN_DOC'], etiqueta: 'el tipo de documento' },
  numeroDocumento: { tipo: 'texto', etiqueta: 'el número de documento', max: 15 },
  nombre: { tipo: 'texto', obligatorio: true, etiqueta: 'el nombre o razón social', min: 2, max: 150 },
  telefono: { tipo: 'texto', etiqueta: 'el teléfono', patron: /^[0-9]{6,15}$/, ayuda: 'Escriba entre 6 y 15 dígitos, sin espacios.' },
  direccion: { tipo: 'texto', etiqueta: 'la dirección', max: 150 },
  correo: { tipo: 'texto', etiqueta: 'el correo', max: 100, patron: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, ayuda: 'Use el formato nombre@dominio.com.' },
  activo: { tipo: 'booleano', etiqueta: 'el estado' },
};

/** Rutas de la Tabla 30: categorías, productos y clientes, con los roles autorizados. */
function catalogoRoutes({ authService, categoriaService, productoService, clienteService }) {
  const router = Router();
  const auth = autenticar(authService);

  // ---- Categorías: leer todos los roles; modificar, administrador
  router.get('/categorias', auth, envolver(async (req, res) => {
    res.json({ categorias: await categoriaService.listar({ incluirInactivas: soloAdmin(req) && req.query.inactivas === '1' }) });
  }));
  router.post('/categorias', auth, exigirRol(ADMIN), validar(esquemaCategoria), envolver(async (req, res) => {
    res.status(201).json(await categoriaService.crear(req.datos));
  }));
  router.put('/categorias/:id', auth, exigirRol(ADMIN), validar(esquemaCategoria), envolver(async (req, res) => {
    res.json(await categoriaService.actualizar(idDe(req), req.datos));
  }));
  router.delete('/categorias/:id', auth, exigirRol(ADMIN), envolver(async (req, res) => {
    res.json(await categoriaService.desactivar(idDe(req)));
  }));

  // ---- Productos: leer todos los roles; modificar, administrador
  router.get('/productos', auth, envolver(async (req, res) => {
    const cat = req.query.categoria ? Number(req.query.categoria) : undefined;
    if (req.query.categoria && !Number.isSafeInteger(cat)) throw errorCampo('categoria', 'La categoría indicada no es válida.', 'Elija una categoría de la lista.');
    res.json({ productos: await productoService.listar({ categoriaId: cat, q: req.query.q ? String(req.query.q).trim() : undefined, incluirInactivos: soloAdmin(req) && req.query.inactivos === '1' }) });
  }));
  router.get('/productos/:id', auth, envolver(async (req, res) => { res.json(await productoService.obtener(idDe(req))); }));
  router.post('/productos', auth, exigirRol(ADMIN), validar(esquemaProducto), envolver(async (req, res) => {
    res.status(201).json(await productoService.crear(req.datos, req.usuario));
  }));
  router.put('/productos/:id', auth, exigirRol(ADMIN), validar(esquemaProducto), envolver(async (req, res) => {
    res.json(await productoService.actualizar(idDe(req), req.datos, req.usuario));
  }));
  router.delete('/productos/:id', auth, exigirRol(ADMIN), envolver(async (req, res) => {
    res.json(await productoService.desactivar(idDe(req), req.usuario));
  }));

  // ---- Clientes: administrador y vendedor; eliminar (desactivar), solo administrador
  const clientes = [auth, exigirRol(ADMIN, VENDEDOR)];
  router.get('/clientes', ...clientes, envolver(async (req, res) => {
    const f = validarObjeto(req.query, {
      telefono: { tipo: 'texto', max: 15 }, documento: { tipo: 'texto', max: 15 }, q: { tipo: 'texto', max: 80 },
    });
    res.json({ clientes: await clienteService.buscar({ ...f, incluirInactivos: soloAdmin(req) && req.query.inactivos === '1' }) });
  }));
  router.get('/clientes/:id', ...clientes, envolver(async (req, res) => { res.json(await clienteService.obtener(idDe(req))); }));
  router.post('/clientes', ...clientes, validar(esquemaCliente), envolver(async (req, res) => {
    res.status(201).json(await clienteService.crear(req.datos));
  }));
  router.put('/clientes/:id', ...clientes, validar(esquemaCliente), envolver(async (req, res) => {
    res.json(await clienteService.actualizar(idDe(req), req.datos));
  }));
  router.delete('/clientes/:id', auth, exigirRol(ADMIN), envolver(async (req, res) => {
    res.json(await clienteService.desactivar(idDe(req)));
  }));

  return router;
}
module.exports = catalogoRoutes;

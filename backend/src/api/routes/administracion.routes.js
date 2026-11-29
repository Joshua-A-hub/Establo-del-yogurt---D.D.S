'use strict';
const { Router } = require('express');
const { autenticar, exigirRol } = require('../middlewares/auth.middleware');
const { validar, validarObjeto } = require('../middlewares/validacion.middleware');
const { errorCampo } = require('../../core/domain/errors/errores');

const ADMIN = 'ADMINISTRADOR'; const PRODUCCION = 'PRODUCCION';
const ROLES = ['ADMINISTRADOR', 'VENDEDOR', 'PRODUCCION'];
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const envolver = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };
const idDe = (v, campo = 'id') => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw errorCampo(campo, 'El identificador no es válido.', 'Escriba un número entero positivo.');
  return n;
};

const esquemaUsuario = {
  nombre: { tipo: 'texto', obligatorio: true, min: 2, max: 80, etiqueta: 'el nombre' },
  rol: { tipo: 'enumerado', obligatorio: true, valores: ROLES, etiqueta: 'el rol' },
};

/** Usuarios (CU-13), dashboard (CU-08, CU-09) y auditoría (informe 4.7.3). Tabla 30. */
function administracionRoutes({ authService, usuarioService, dashboardService, auditoriaService }) {
  const router = Router();
  const auth = autenticar(authService);

  if (usuarioService) {
    router.get('/usuarios', auth, exigirRol(ADMIN), envolver(async (req, res) => {
      const f = validarObjeto(req.query, { rol: { tipo: 'enumerado', valores: ROLES, etiqueta: 'el rol' }, activo: { tipo: 'enumerado', valores: ['1', '0'], etiqueta: 'el estado' } });
      res.json({ usuarios: await usuarioService.listar({ q: req.query.q, rol: f.rol, activo: f.activo === undefined ? undefined : f.activo === '1' }) });
    }));
    router.get('/usuarios/:id', auth, exigirRol(ADMIN), envolver(async (req, res) => { res.json(await usuarioService.obtener(idDe(req.params.id))); }));
    router.post('/usuarios', auth, exigirRol(ADMIN),
      validar({
        ...esquemaUsuario,
        nombreUsuario: { tipo: 'texto', obligatorio: true, patron: /^[A-Za-z0-9._-]{3,40}$/, etiqueta: 'el nombre de usuario', ayuda: 'Use de 3 a 40 letras, números, punto, guion o guion bajo, sin espacios.' },
        clave: { tipo: 'texto', obligatorio: true, max: 200, etiqueta: 'la clave inicial' },
      }),
      envolver(async (req, res) => { res.status(201).json(await usuarioService.crear(req.datos, req.usuario)); }));
    router.put('/usuarios/:id', auth, exigirRol(ADMIN),
      validar({ ...esquemaUsuario, activo: { tipo: 'booleano', etiqueta: 'el estado' } }),
      envolver(async (req, res) => { res.json(await usuarioService.actualizar(idDe(req.params.id), req.datos, req.usuario)); }));
    router.post('/usuarios/:id/clave', auth, exigirRol(ADMIN),
      validar({ clave: { tipo: 'texto', obligatorio: true, max: 200, etiqueta: 'la nueva clave' } }),
      envolver(async (req, res) => { res.json(await usuarioService.restablecerClave(idDe(req.params.id), req.datos.clave, req.usuario)); }));
  }

  if (dashboardService) {
    router.get('/dashboard/resumen', auth, exigirRol(ADMIN), envolver(async (req, res) => {
      const f = validarObjeto(req.query, {
        periodo: { tipo: 'enumerado', valores: ['dia', 'semana', 'mes'], etiqueta: 'el periodo' },
        fecha: { tipo: 'texto', patron: FECHA, etiqueta: 'la fecha', ayuda: 'Use el formato AAAA-MM-DD.' },
        canal: { tipo: 'enumerado', valores: ['LOCAL', 'DELIVERY', 'MAYORISTA'], etiqueta: 'el canal' },
      });
      res.json(await dashboardService.resumen({ ...f, productoId: req.query.producto === undefined ? undefined : idDe(req.query.producto, 'producto') }));
    }));
    router.get('/dashboard/alertas-stock', auth, exigirRol(ADMIN, PRODUCCION), envolver(async (req, res) => { res.json(await dashboardService.alertasStock()); }));
  }

  if (auditoriaService) {
    router.get('/auditoria', auth, exigirRol(ADMIN), envolver(async (req, res) => {
      const f = validarObjeto(req.query, {
        tabla: { tipo: 'texto', max: 40, patron: /^[a-z_]+$/, etiqueta: 'la tabla' },
        operacion: { tipo: 'enumerado', valores: ['INSERT', 'UPDATE', 'DELETE'], etiqueta: 'la operación' },
        desde: { tipo: 'texto', patron: FECHA, etiqueta: 'la fecha inicial', ayuda: 'Use el formato AAAA-MM-DD.' },
        hasta: { tipo: 'texto', patron: FECHA, etiqueta: 'la fecha final', ayuda: 'Use el formato AAAA-MM-DD.' },
      });
      let limite = 50;
      if (req.query.limite !== undefined) {
        limite = Number(req.query.limite);
        if (!Number.isInteger(limite) || limite < 1 || limite > 200) throw errorCampo('limite', 'El límite debe estar entre 1 y 200.', 'Escriba un número entero entre 1 y 200.');
      }
      const op = (v, c) => (v === undefined ? undefined : idDe(v, c));
      res.json({ eventos: await auditoriaService.listar({ ...f, usuarioId: op(req.query.usuario, 'usuario'), antesDe: op(req.query.antesDe, 'antesDe'), registroId: req.query.registro, limite }) });
    }));
  }
  return router;
}
module.exports = administracionRoutes;

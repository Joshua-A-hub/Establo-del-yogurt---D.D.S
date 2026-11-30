'use strict';
const crypto = require('node:crypto');
const AppError = require('../../core/domain/errors/AppError');
const { describir } = require('../../core/domain/errors/catalogo');

/** Asigna un identificador a cada solicitud para ubicarla en el registro. */
function idOperacion(req, res, next) {
  req.idOperacion = crypto.randomUUID();
  res.setHeader('X-Id-Operacion', req.idOperacion);
  next();
}

function noEncontrado(req, res, next) {
  next(new AppError('RUTA_NO_ENCONTRADA'));
}

/**
 * Convierte cualquier error en la respuesta única de la API:
 *   { error: { codigo, mensaje, accion, campo?, detalles?, idOperacion } }
 * Los fallos inesperados se registran completos en el servidor, pero el
 * usuario solo recibe un mensaje claro y tranquilizador (sin "Error 500").
 */
function manejadorErrores(log = console) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    let error = err;
    if (err && err.type === 'entity.parse.failed') error = new AppError('JSON_INVALIDO');
    if (!(error instanceof AppError) && err && err.code === '23505') { // choque de unicidad entre dos solicitudes simultáneas
      const c = String(err.constraint || '');
      error = c.includes('producto') ? new AppError('CODIGO_DUPLICADO', { campo: 'codigo', params: { codigo: 'indicado' } })
        : c.includes('categoria') ? new AppError('CATEGORIA_DUPLICADA', { campo: 'nombre', params: { nombre: 'indicada' } })
        : c.includes('cliente') ? new AppError('DOCUMENTO_REGISTRADO', { campo: 'numeroDocumento', params: { nombre: 'otro cliente' } })
        : err;
    }
    if (!(error instanceof AppError)) {
      log.error(`[${req.idOperacion}]`, err);
      error = new AppError('ERROR_INTERNO');
    }
    const d = describir(error.codigo, error.params);
    const cuerpo = {
      codigo: error.codigo,
      mensaje: d.mensaje,
      accion: d.accion,
      idOperacion: req.idOperacion,
    };
    if (error.campo) cuerpo.campo = error.campo;
    if (error.params) cuerpo.params = error.params; // para traducir el mensaje en el navegador (S22)
    if (error.extra) Object.assign(cuerpo, error.extra);
    if (error.extra && error.extra.reintentarEnSegundos) res.setHeader('Retry-After', String(error.extra.reintentarEnSegundos));
    if (error.detalles) {
      cuerpo.detalles = error.detalles;
      cuerpo.mensaje = error.detalles.length === 1 ? error.detalles[0].mensaje : cuerpo.mensaje;
      cuerpo.accion = error.detalles.length === 1 ? error.detalles[0].accion : cuerpo.accion;
    }
    res.status(error.estado).json({ error: cuerpo });
  };
}

module.exports = { idOperacion, noEncontrado, manejadorErrores };

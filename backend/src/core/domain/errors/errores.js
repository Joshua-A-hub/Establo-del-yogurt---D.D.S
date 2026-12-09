'use strict';
const AppError = require('./AppError');

/** Errores específicos del negocio: cada uno fija su código y sus parámetros. */
class ValidacionError extends AppError {
  /** detalles: [{ campo, codigo, mensaje, accion }] */
  constructor(detalles) {
    super('DATOS_INVALIDOS', { campo: detalles[0] && detalles[0].campo, detalles });
  }
}
class StockInsuficienteError extends AppError {
  /** faltantes (opcional): lista de todos los productos que no alcanzan, para mostrarlos juntos. */
  constructor({ producto, disponible, pedido, faltantes }) {
    super('STOCK_INSUFICIENTE', { campo: 'cantidad', params: { producto, disponible, pedido }, extra: faltantes ? { faltantes } : undefined });
  }
}
class TransicionEntregaInvalidaError extends AppError {
  constructor({ desde, hasta, permitidos }) {
    const legible = { PENDIENTE: 'pendiente', EN_CAMINO: 'en camino', ENTREGADA: 'entregado', CANCELADA: 'cancelado' };
    super('TRANSICION_ENTREGA_INVALIDA', {
      campo: 'estado',
      params: {
        desde: legible[desde] || desde, hasta: legible[hasta] || hasta,
        ayuda: permitidos.length ? `Desde ese estado solo puede pasar a: ${permitidos.map((p) => legible[p]).join(' o ')}.` : 'Ese estado es final: el pedido ya no se puede cambiar.',
      },
    });
  }
}
class NoEncontradoError extends AppError {
  constructor(recurso) { super('NO_ENCONTRADO', { params: { recurso } }); }
}
class ReglaNegocioError extends AppError {
  constructor(mensaje, accion, campo) { super('REGLA_NEGOCIO', { campo, params: { mensaje, accion } }); }
}

class CredencialesInvalidasError extends AppError {
  constructor() { super('CREDENCIALES_INVALIDAS'); }
}
class SesionExpiradaError extends AppError {
  constructor() { super('SESION_EXPIRADA'); }
}
class NoAutenticadoError extends AppError {
  constructor() { super('NO_AUTENTICADO'); }
}
class SinPermisoError extends AppError {
  constructor() { super('SIN_PERMISO'); }
}
class DemasiadosIntentosError extends AppError {
  constructor(segundos) {
    super('DEMASIADOS_INTENTOS', { params: { minutos: Math.max(1, Math.ceil(segundos / 60)) }, extra: { reintentarEnSegundos: segundos } });
  }
}
/** Error de un solo campo con mensaje propio (reglas que el esquema de validación no expresa). */
function errorCampo(campo, mensaje, accion) {
  return new ValidacionError([{ campo, codigo: 'VALOR_INVALIDO', mensaje, accion }]);
}
class DuplicadoError extends AppError {
  /** codigo: CODIGO_DUPLICADO | CATEGORIA_DUPLICADA | DOCUMENTO_REGISTRADO */
  constructor(codigo, { campo, params, existente }) { super(codigo, { campo, params, extra: existente ? { existente } : undefined }); }
}

/** Un dato único ya existe (lo detecta la base de datos al escribir). No es un AppError: el servicio decide qué mensaje dar. */
class RegistroDuplicadoError extends Error {
  constructor() { super('registro duplicado'); this.name = 'RegistroDuplicadoError'; }
}

module.exports = { RegistroDuplicadoError, errorCampo, DuplicadoError, CredencialesInvalidasError, SesionExpiradaError, NoAutenticadoError, SinPermisoError, DemasiadosIntentosError, ValidacionError, StockInsuficienteError, TransicionEntregaInvalidaError, NoEncontradoError, ReglaNegocioError };

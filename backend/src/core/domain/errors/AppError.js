'use strict';
const { describir } = require('./catalogo');

/**
 * Error del negocio o de la API. Lleva un código del catálogo, el campo
 * afectado (si lo hay) y parámetros para completar el mensaje.
 * Los errores específicos (StockInsuficienteError, etc.) heredan de esta clase.
 */
class AppError extends Error {
  constructor(codigo, { campo, params = {}, detalles, extra } = {}) {
    super(codigo);
    this.name = this.constructor.name;
    this.codigo = codigo;
    this.campo = campo;
    this.params = params;
    this.extra = extra; // datos adicionales que viajan en la respuesta (p. ej. reintentarEnSegundos)
    this.detalles = detalles; // lista de { campo, codigo, mensaje } en errores de validación
    this.estado = describir(codigo, params).estado;
  }
}

module.exports = AppError;

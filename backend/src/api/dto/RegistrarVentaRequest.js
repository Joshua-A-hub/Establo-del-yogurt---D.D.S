'use strict';
const { validarObjeto } = require('../middlewares/validacion.middleware');
const { ValidacionError } = require('../../core/domain/errors/errores');
const RegistrarVentaComando = require('../../core/application/commands/RegistrarVentaComando');

/**
 * DTO de entrada de POST /ventas (S29, nivel 1 de validación: forma y límites).
 * Revisa tipos, valores permitidos y largos ANTES de tocar la aplicación, y devuelve
 * TODOS los errores a la vez (422), sin consultar ni escribir en la base de datos.
 * Las reglas del negocio (stock, cliente obligatorio en delivery...) son del nivel 2
 * (VentaService) y las restricciones de la base de datos son el nivel 3.
 */
const MAX_LINEAS = 50;

const ESQUEMA_VENTA = {
  canal: { tipo: 'enumerado', obligatorio: true, valores: ['LOCAL', 'DELIVERY', 'MAYORISTA'], etiqueta: 'el canal de venta' },
  clienteId: { tipo: 'entero', min: 1, etiqueta: 'el cliente' },
  metodoPago: { tipo: 'enumerado', obligatorio: true, valores: ['EFECTIVO', 'YAPE', 'PLIN'], etiqueta: 'el método de pago' },
  tipoComprobante: { tipo: 'enumerado', valores: ['BOLETA', 'FACTURA'], etiqueta: 'el tipo de comprobante' },
};
const ESQUEMA_ITEM = {
  productoId: { tipo: 'entero', obligatorio: true, min: 1, etiqueta: 'el producto' },
  cantidad: { tipo: 'entero', obligatorio: true, min: 1, max: 9999, etiqueta: 'la cantidad', ayuda: 'Escriba un número entero entre 1 y 9999.' },
};
const ESQUEMA_ENTREGA = {
  direccion: { tipo: 'texto', min: 3, max: 150, etiqueta: 'la dirección de entrega' },
  referencia: { tipo: 'texto', max: 120, etiqueta: 'la referencia' },
  horaProgramada: { tipo: 'texto', max: 40, etiqueta: 'la hora programada' },
  costoEnvio: { tipo: 'dinero', etiqueta: 'el costo de envío' },
};

class RegistrarVentaRequest {
  constructor(datos) { Object.assign(this, datos); Object.freeze(this); }

  /** Valida el cuerpo crudo (con listas y objeto anidado). Lanza ValidacionError con todos los problemas. */
  static desde(cuerpo) {
    const detalles = [];
    const origen = cuerpo && typeof cuerpo === 'object' && !Array.isArray(cuerpo) ? cuerpo : {};
    const intentar = (fn, prefijo = '') => {
      try { return fn(); } catch (e) {
        if (!(e instanceof ValidacionError)) throw e;
        detalles.push(...e.detalles.map((d) => ({ ...d, campo: prefijo + d.campo })));
        return undefined;
      }
    };
    const datos = intentar(() => validarObjeto(origen, ESQUEMA_VENTA)) || {};
    let items = [];
    if (!Array.isArray(origen.items) || origen.items.length === 0) {
      detalles.push({ campo: 'items', codigo: 'CAMPO_OBLIGATORIO', mensaje: 'Agregue al menos un producto a la venta.', accion: 'Elija un producto y su cantidad.' });
    } else if (origen.items.length > MAX_LINEAS) {
      detalles.push({ campo: 'items', codigo: 'VALOR_INVALIDO', mensaje: `Una venta admite hasta ${MAX_LINEAS} productos distintos.`, accion: 'Divida la venta en dos.' });
    } else {
      items = origen.items.map((it, n) => intentar(() => validarObjeto(it, ESQUEMA_ITEM), `items[${n}].`)).filter(Boolean);
    }
    let entrega;
    if (origen.entrega !== undefined && origen.entrega !== null) {
      if (typeof origen.entrega !== 'object' || Array.isArray(origen.entrega)) detalles.push({ campo: 'entrega', codigo: 'VALOR_INVALIDO', mensaje: 'Los datos de entrega no son válidos.', accion: 'Revise la dirección, referencia y hora.' });
      else entrega = intentar(() => validarObjeto(origen.entrega, ESQUEMA_ENTREGA), 'entrega.');
    }
    if (detalles.length) throw new ValidacionError(detalles);
    return new RegistrarVentaRequest({ ...datos, items, ...(entrega ? { entrega } : {}) });
  }

  /** Convierte el DTO de entrada en el comando que entiende la aplicación. */
  aComando() { return new RegistrarVentaComando(this); }
}

module.exports = RegistrarVentaRequest;
module.exports.MAX_LINEAS = MAX_LINEAS;

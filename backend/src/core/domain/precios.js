'use strict';
const Dinero = require('./valores/Dinero');

/**
 * Estrategias de precio por canal (patrón Strategy, principio abierto/cerrado):
 * una política nueva (promoción, descuento por volumen) es una clase más,
 * sin tocar VentaService ni VentaFactory. Reciben la fila del producto.
 */
class PrecioMinorista {
  precioPara(producto) { return Dinero.de(producto.precio_unitario); } // RN-06: local y delivery
}
class PrecioMayorista {
  /** RN-06: precio mayorista y, si el producto no lo tiene, el unitario. */
  precioPara(producto) { return Dinero.de(producto.precio_mayorista != null ? producto.precio_mayorista : producto.precio_unitario); }
}

const estrategiaPorCanal = {
  LOCAL: new PrecioMinorista(),
  DELIVERY: new PrecioMinorista(),
  MAYORISTA: new PrecioMayorista(),
};

module.exports = { PrecioMinorista, PrecioMayorista, estrategiaPorCanal };

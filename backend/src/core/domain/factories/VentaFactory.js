'use strict';
const Dinero = require('../valores/Dinero');
const { estrategiaPorCanal } = require('../precios');

/**
 * Crea la venta según el canal: fija el precio de cada línea con la estrategia
 * del canal (RN-06, guardado en la línea por RN-07), calcula subtotales y total,
 * y en delivery agrega la línea de servicio ENVIO gravada (RN-04, RN-26).
 * No toca la base de datos: recibe productos ya leídos y devuelve un objeto.
 */
class VentaFactory {
  constructor(estrategias = estrategiaPorCanal) { this.estrategias = estrategias; }

  /**
   * @param {object} d { canal, cliente, metodoPago, usuarioId,
   *                     items: [{ producto (fila), cantidad }],
   *                     entrega?: { direccion, referencia, horaProgramada, costoEnvio: Dinero },
   *                     productoEnvio?: fila del producto ENVIO }
   */
  crearVenta(d) {
    const estrategia = this.estrategias[d.canal];
    const lineas = d.items.map(({ producto, cantidad }) => {
      const precioAplicado = estrategia.precioPara(producto);
      return {
        productoId: Number(producto.id), codigo: producto.codigo, nombre: producto.nombre, presentacion: producto.presentacion,
        cantidad, precioAplicado, afectacionIgv: producto.afectacion_igv,
        subtotal: precioAplicado.por(cantidad),
        controlaStock: producto.controla_stock,
        unidadesStock: cantidad * producto.unidades_por_venta, // RN-30
      };
    });
    let entrega = null;
    if (d.canal === 'DELIVERY') {
      entrega = { direccion: d.entrega.direccion, referencia: d.entrega.referencia ?? null, horaProgramada: d.entrega.horaProgramada ?? null, costoEnvio: d.entrega.costoEnvio };
      if (!d.entrega.costoEnvio.esCero()) { // precio_aplicado > 0 en el esquema: sin costo, no hay línea
        const e = d.productoEnvio;
        lineas.push({
          productoId: Number(e.id), codigo: e.codigo, nombre: e.nombre, presentacion: e.presentacion,
          cantidad: 1, precioAplicado: d.entrega.costoEnvio, afectacionIgv: e.afectacion_igv,
          subtotal: d.entrega.costoEnvio, controlaStock: false, unidadesStock: 0,
        });
      }
    }
    const total = lineas.reduce((acc, l) => acc.sumar(l.subtotal), Dinero.cero());
    return { canal: d.canal, clienteId: d.cliente ? Number(d.cliente.id) : null, metodoPago: d.metodoPago, usuarioId: d.usuarioId, lineas, total, entrega };
  }
}
module.exports = VentaFactory;

'use strict';

/**
 * Comando del caso de uso "registrar venta" (S29): lo único que la capa de aplicación necesita
 * para ejecutarlo, ya validado y sin nada de HTTP. Es inmutable y solo lleva campos de la lista
 * de abajo: un dato de más en la solicitud (por ejemplo "usuarioId") nunca llega hasta aquí.
 */
class RegistrarVentaComando {
  constructor({ canal, clienteId, metodoPago, tipoComprobante, items, entrega }) {
    this.canal = canal;
    this.clienteId = clienteId;
    this.metodoPago = metodoPago;
    this.tipoComprobante = tipoComprobante;
    this.items = Object.freeze(items.map((i) => Object.freeze({ productoId: i.productoId, cantidad: i.cantidad })));
    this.entrega = entrega ? Object.freeze({ ...entrega }) : undefined;
    Object.freeze(this);
  }
}
module.exports = RegistrarVentaComando;

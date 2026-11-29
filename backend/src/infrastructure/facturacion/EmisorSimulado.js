'use strict';
const crypto = require('node:crypto');

/**
 * IEmisorComprobantes del prototipo: numera, calcula y "firma" el comprobante SIN enviarlo a nadie
 * (no abre ninguna conexión). Se usa en desarrollo, en las pruebas y en la demostración.
 * Para poder probar los flujos alternativos del CU-11, el RUC del receptor decide la respuesta:
 *   - empieza con 2099  -> la SUNAT lo RECHAZA (código 2800)
 *   - empieza con 2088  -> el proveedor NO RESPONDE (queda pendiente de reenvío)
 *   - cualquier otro    -> ACEPTADO
 * `respuesta` permite a las pruebas reemplazar esa regla.
 */
class EmisorSimulado {
  constructor({ respuesta } = {}) { this.respuesta = respuesta; }

  /** @param {object} c comprobante público con `lineas`. Devuelve { estado, codigo, mensaje, hash, urlPdf, urlXml }. */
  async emitir(c) {
    if (this.respuesta) return this.respuesta(c);
    const doc = c.receptor.numeroDocumento || '';
    if (doc.startsWith('2088')) throw new Error('El proveedor de facturación no responde (simulado).');
    const hash = crypto.createHash('sha256').update(JSON.stringify([c.numero, c.fechaEmision, c.receptor, c.total, c.lineas])).digest('hex');
    if (doc.startsWith('2099')) {
      return { estado: 'RECHAZADO', codigo: '2800', mensaje: 'El RUC del receptor no existe en el padrón (simulado).', hash, urlPdf: null, urlXml: null };
    }
    return { estado: 'ACEPTADO', codigo: '0', mensaje: `El comprobante ${c.numero} ha sido aceptado (simulado).`, hash, urlPdf: `/api/comprobantes/${c.id}/pdf`, urlXml: null };
  }
}
module.exports = EmisorSimulado;

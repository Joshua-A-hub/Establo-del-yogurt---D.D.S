'use strict';

/**
 * IEmisorComprobantes real: envía el comprobante al proveedor de servicios electrónicos (PSE)
 * que elija el propietario. El formato del mensaje y de la respuesta depende del proveedor:
 * esta clase fija el contrato con el sistema y concentra TODO lo que habrá que ajustar al
 * contratarlo. Se activa con EMISOR=pse, PSE_URL y PSE_TOKEN. No se ha probado contra un
 * proveedor real: las pruebas TC-28-05 a TC-28-07 usan una función fetch simulada.
 */
class EmisorPSE {
  constructor({ url, token, fetchFn = globalThis.fetch, tiempoMs = 15000 }) { Object.assign(this, { url, token, fetchFn, tiempoMs }); }

  async emitir(c) {
    const r = await this.fetchFn(this.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}` },
      body: JSON.stringify(c),
      signal: AbortSignal.timeout(this.tiempoMs),
    });
    if (!r.ok && r.status >= 500) throw new Error(`El proveedor respondió ${r.status}`); // pendiente de reenvío
    const j = await r.json();
    return {
      estado: j.aceptado ? 'ACEPTADO' : 'RECHAZADO', codigo: String(j.codigo ?? ''), mensaje: j.mensaje ?? null,
      hash: j.hash ?? null, urlPdf: j.urlPdf ?? null, urlXml: j.urlXml ?? null,
    };
  }
}
module.exports = EmisorPSE;

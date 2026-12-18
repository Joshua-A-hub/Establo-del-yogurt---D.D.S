'use strict';

/**
 * IConsultaContribuyente real (S31): consulta un RUC en el servicio web que elija el propietario
 * (por ejemplo, un servicio de terceros que lee el padrón reducido de SUNAT). Es un Adapter, igual
 * que EmisorPSE: concentra TODO lo que depende del proveedor (dirección, cabecera y nombres de los
 * campos de la respuesta) para que el resto del sistema solo vea consultarRuc().
 *
 * Se activa con CONSULTA_RUC=http, CONSULTA_RUC_URL (con {ruc} donde va el número) y CONSULTA_RUC_TOKEN.
 * Ejemplo:  CONSULTA_RUC_URL=https://proveedor.example/v1/ruc/{ruc}
 *
 * No se ha probado contra un proveedor real: las pruebas usan una función fetch simulada. Al elegir
 * el proveedor, lo único que podría ajustarse es la lista de nombres de campo de `normalizar`.
 * El token nunca se escribe en el registro ni en los mensajes de error.
 */
// La SUNAT usa "-" para un dato que no existe (p. ej. persona natural sin domicilio): se trata como vacío.
const vacio = (v) => v === undefined || v === null || /^[-\s.]*$/.test(String(v));
const primero = (o, claves) => { for (const k of claves) if (!vacio(o[k])) return String(o[k]).trim(); return null; };

function normalizar(ruc, cuerpo) {
  const o = cuerpo && typeof cuerpo === 'object' && cuerpo.data && typeof cuerpo.data === 'object' ? cuerpo.data : cuerpo;
  if (!o || typeof o !== 'object') throw new Error('La respuesta del proveedor no tiene el formato esperado.');
  if (cuerpo.success === false || cuerpo.encontrado === false) return null;
  const nombre = primero(o, ['razonSocial', 'razon_social', 'nombre_o_razon_social', 'nombreRazonSocial', 'nombre']);
  if (!nombre) throw new Error('La respuesta del proveedor no trae la razón social.');
  return {
    ruc,
    nombre,
    direccion: primero(o, ['direccion', 'domicilioFiscal', 'domicilio_fiscal']),
    estado: primero(o, ['estado']),
    condicion: primero(o, ['condicion', 'condición']),
  };
}

class ConsultaHttp {
  constructor({ url, token, fetchFn = globalThis.fetch, tiempoMs = 5000 }) { Object.assign(this, { url, token, fetchFn, tiempoMs }); }

  get origen() { return 'http'; }

  async consultarRuc(ruc) {
    const r = await this.fetchFn(this.url.replace('{ruc}', encodeURIComponent(ruc)), {
      method: 'GET',
      headers: { accept: 'application/json', authorization: `Bearer ${this.token}` },
      signal: AbortSignal.timeout(this.tiempoMs),
    });
    if (r.status === 404) return null;                                                         // el RUC no existe
    if (r.status === 401 || r.status === 403) throw new Error('El proveedor rechazó el token.'); // revisar CONSULTA_RUC_TOKEN
    if (r.status === 429) throw new Error('Se agotó el límite de consultas del proveedor.');
    if (!r.ok) throw new Error(`El proveedor respondió ${r.status}.`);
    return normalizar(ruc, await r.json());
  }
}
ConsultaHttp.normalizar = normalizar;
module.exports = ConsultaHttp;

'use strict';

/**
 * Protege contra el doble envío (doble clic, reintento por mala señal): si llega
 * dos veces la misma clave (cabecera Idempotency-Key) del mismo usuario, la
 * operación se ejecuta UNA vez y la segunda recibe la misma respuesta.
 * Vive en la memoria del servidor (15 minutos): no agrega tablas al esquema.
 */
class Idempotencia {
  constructor({ ttlMs = 15 * 60 * 1000, ahora = Date.now } = {}) { this.ttlMs = ttlMs; this.ahora = ahora; this.mapa = new Map(); }

  _limpiar() { const t = this.ahora(); for (const [k, v] of this.mapa) if (v.expira <= t) this.mapa.delete(k); }

  /** Ejecuta `operacion` una sola vez por (usuario, clave). Devuelve { resultado, repetida }. */
  async ejecutar(usuarioId, clave, operacion) {
    if (!clave) return { resultado: await operacion(), repetida: false };
    this._limpiar();
    const llave = `${usuarioId}:${clave}`;
    const previa = this.mapa.get(llave);
    if (previa) return { resultado: await previa.promesa, repetida: true };
    const promesa = operacion();
    this.mapa.set(llave, { promesa, expira: this.ahora() + this.ttlMs });
    try { return { resultado: await promesa, repetida: false }; } catch (e) { this.mapa.delete(llave); throw e; } // si falló, se puede reintentar
  }
}
module.exports = Idempotencia;

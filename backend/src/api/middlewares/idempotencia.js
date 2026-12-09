'use strict';
const AppError = require('../../core/domain/errors/AppError');

/**
 * IIdempotencia en memoria (una sola instancia, se pierde al reiniciar). Se usa en las pruebas
 * y como alternativa sin base de datos; en el servidor real se usa PostgresIdempotenciaStore.
 *
 * Reglas (S26): la misma clave del mismo usuario con los MISMOS datos ejecuta la operación una
 * sola vez y devuelve la misma respuesta; con OTROS datos es un conflicto (409) y no se ejecuta nada.
 */
class Idempotencia {
  constructor({ ttlMs = 15 * 60 * 1000, ahora = Date.now } = {}) { this.ttlMs = ttlMs; this.ahora = ahora; this.mapa = new Map(); }

  _limpiar() { const t = this.ahora(); for (const [k, v] of this.mapa) if (v.expira <= t) this.mapa.delete(k); }

  /** Ejecuta `operacion` una sola vez por (usuario, clave). Devuelve { resultado, repetida }. */
  async ejecutar(usuarioId, clave, huella, operacion) {
    if (!clave) return { resultado: await operacion(), repetida: false };
    this._limpiar();
    const llave = `${usuarioId}:${clave}`;
    const previa = this.mapa.get(llave);
    if (previa) {
      if (previa.huella !== huella) throw new AppError('OPERACION_DUPLICADA', { campo: 'Idempotency-Key' });
      return { resultado: await previa.promesa, repetida: true };
    }
    const promesa = operacion();
    this.mapa.set(llave, { huella, promesa, expira: this.ahora() + this.ttlMs });
    try { return { resultado: await promesa, repetida: false }; } catch (e) { this.mapa.delete(llave); throw e; } // si falló, se puede reintentar
  }
}
module.exports = Idempotencia;

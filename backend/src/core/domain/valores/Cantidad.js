'use strict';
const AppError = require('../errors/AppError');

/**
 * Cantidad de un insumo con hasta 3 decimales (litros, kilogramos). Como Dinero, se guarda
 * como entero (milésimas, BigInt) para que 0.1 + 0.2 sea exactamente 0.3.
 */
class Cantidad {
  #milesimas;
  constructor(milesimas) { this.#milesimas = BigInt(milesimas); Object.freeze(this); }

  /** Acepta 12, "12.5" o -3.250 (solo si permiteNegativa). Rechaza notación científica y más de 3 decimales. */
  static de(valor, campo, { permiteNegativa = false } = {}) {
    const t = typeof valor === 'number' ? String(valor) : String(valor ?? '').trim();
    const m = /^(-)?(\d{1,9})(?:\.(\d{1,3}))?$/.exec(t);
    if (!m || (m[1] && !permiteNegativa)) throw new AppError('CANTIDAD_INVALIDA', { campo });
    const n = BigInt(m[2]) * 1000n + BigInt((m[3] || '').padEnd(3, '0') || '0');
    return new Cantidad(m[1] ? -n : n);
  }
  static cero() { return new Cantidad(0n); }
  /** Desde el texto que devuelve PostgreSQL (NUMERIC(12,3)): "12.500". */
  static deBD(texto) { return Cantidad.de(texto, 'cantidad', { permiteNegativa: true }); }

  get milesimas() { return this.#milesimas; }
  esCero() { return this.#milesimas === 0n; }
  esNegativa() { return this.#milesimas < 0n; }
  negar() { return new Cantidad(-this.#milesimas); }
  sumar(o) { return new Cantidad(this.#milesimas + o.milesimas); }
  comparar(o) { return this.#milesimas < o.milesimas ? -1 : this.#milesimas > o.milesimas ? 1 : 0; }
  aTexto() {
    const neg = this.#milesimas < 0n; const abs = neg ? -this.#milesimas : this.#milesimas;
    return `${neg ? '-' : ''}${abs / 1000n}.${String(abs % 1000n).padStart(3, '0')}`;
  }
  toJSON() { return this.aTexto(); }
  toString() { return this.aTexto(); }
}
module.exports = Cantidad;

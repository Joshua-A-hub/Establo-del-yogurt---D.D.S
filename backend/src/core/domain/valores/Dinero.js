'use strict';
const AppError = require('../errors/AppError');

/**
 * Dinero en soles con aritmética exacta: se guarda como número entero de
 * céntimos (BigInt), nunca como decimal flotante (0.1 + 0.2 != 0.3 en JS).
 * Es inmutable: cada operación devuelve un Dinero nuevo.
 */
const TASA_IGV_PORCENTAJE = 18n; // IGV 18 % (Perú), incluido en los precios del catálogo

class Dinero {
  #centimos;

  constructor(centimos) {
    if (typeof centimos !== 'bigint') throw new TypeError('Dinero se construye con céntimos (BigInt); use Dinero.de()');
    this.#centimos = centimos;
    Object.freeze(this);
  }

  /** Crea Dinero desde "12.50", 12.5 o un entero de soles. Máximo 2 decimales. */
  static de(valor, campo) {
    const texto = typeof valor === 'number' ? String(valor) : String(valor ?? '').trim();
    const m = /^(-)?(\d{1,12})(?:\.(\d{1,2}))?$/.exec(texto);
    if (!m) throw new AppError('MONTO_INVALIDO', { campo });
    const c = BigInt(m[2]) * 100n + BigInt((m[3] || '').padEnd(2, '0') || '0');
    return new Dinero(m[1] ? -c : c);
  }

  static cero() { return new Dinero(0n); }
  static deCentimos(n) { return new Dinero(BigInt(n)); }

  get centimos() { return this.#centimos; }
  sumar(otro) { return new Dinero(this.#centimos + otro.centimos); }
  restar(otro) { return new Dinero(this.#centimos - otro.centimos); }
  esNegativo() { return this.#centimos < 0n; }
  esCero() { return this.#centimos === 0n; }
  comparar(otro) { return this.#centimos < otro.centimos ? -1 : this.#centimos > otro.centimos ? 1 : 0; }
  igual(otro) { return this.#centimos === otro.centimos; }

  /**
   * Multiplica por una cantidad (entera o con hasta 3 decimales, p. ej. 1.5 kg)
   * y redondea al céntimo más cercano (mitad hacia arriba).
   */
  por(cantidad, campo) {
    const m = /^(\d{1,9})(?:\.(\d{1,3}))?$/.exec(String(cantidad));
    if (!m) throw new AppError('CANTIDAD_INVALIDA', { campo });
    const decimales = (m[2] || '');
    const escala = 10n ** BigInt(decimales.length);
    const num = BigInt(m[1] + decimales);
    return new Dinero(dividirRedondeando(this.#centimos * num, escala));
  }

  /** Reparte un porcentaje (p. ej. descuento 10 %) con redondeo exacto. */
  porcentaje(pct) { return new Dinero(dividirRedondeando(this.#centimos * BigInt(pct), 100n)); }

  /**
   * Desglosa un total que YA incluye IGV: base = total / 1.18 (redondeada a
   * 2 decimales) e igv = total - base, de modo que base + igv == total siempre.
   */
  desglosarIGV() {
    const base = new Dinero(dividirRedondeando(this.#centimos * 100n, 100n + TASA_IGV_PORCENTAJE));
    return { base, igv: this.restar(base), total: this };
  }

  /**
   * Redondeo de pagos en efectivo (Ley 29571, art. 44): hacia abajo al
   * múltiplo de S/ 0.10, a favor del consumidor. PUNTO ÚNICO DE CAMBIO: si el
   * contador confirma otra regla, solo se modifica este método.
   */
  redondearEfectivo() { return new Dinero((this.#centimos / 10n) * 10n); }

  /** "12.50" para guardar en NUMERIC(12,2) o enviar por la API. */
  aTexto() {
    const neg = this.#centimos < 0n;
    const abs = neg ? -this.#centimos : this.#centimos;
    const s = `${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
    return neg ? `-${s}` : s;
  }
  toJSON() { return this.aTexto(); }
  toString() { return this.aTexto(); }
}

/** a / b redondeando la mitad hacia arriba (lejos de cero); b > 0. */
function dividirRedondeando(a, b) {
  const neg = a < 0n;
  const abs = neg ? -a : a;
  const q = (abs * 2n + b) / (b * 2n);
  return neg ? -q : q;
}

module.exports = Dinero;

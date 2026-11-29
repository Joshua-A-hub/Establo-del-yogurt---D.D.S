'use strict';
const { DemasiadosIntentosError } = require('../../core/domain/errors/errores');

/**
 * Limita los intentos fallidos de ingreso (RNF-06) con dos contadores:
 *  - por usuario + dirección (`max`): quien insiste con un usuario se bloquea
 *    solo para ese usuario y desde esa dirección; los demás siguen entrando.
 *  - por dirección (`maxPorDireccion`): evita probar usuarios distintos sin parar.
 * Al bloquear indica cuántos segundos faltan. Está en memoria: sirve para una
 * sola instancia de la aplicación y se reinicia al reiniciarla.
 */
class LimitadorIntentos {
  constructor({ max = 5, maxPorDireccion = 20, ventanaMs = 15 * 60 * 1000, ahora = () => Date.now() } = {}) {
    Object.assign(this, { max, maxPorDireccion, ventanaMs, ahora });
    this.registro = new Map();
  }
  _claves(ip, usuario) {
    return [{ k: `u|${ip}|${String(usuario || '').toLowerCase()}`, tope: this.max }, { k: `ip|${ip}`, tope: this.maxPorDireccion }];
  }
  _vigente(k) {
    const r = this.registro.get(k);
    if (r && this.ahora() - r.desde >= this.ventanaMs) { this.registro.delete(k); return null; }
    return r || null;
  }
  verificar(ip, usuario) {
    let espera = 0;
    for (const { k, tope } of this._claves(ip, usuario)) {
      const r = this._vigente(k);
      if (r && r.fallos >= tope) espera = Math.max(espera, Math.ceil((r.desde + this.ventanaMs - this.ahora()) / 1000));
    }
    if (espera > 0) throw new DemasiadosIntentosError(espera);
  }
  fallo(ip, usuario) {
    for (const { k } of this._claves(ip, usuario)) {
      const r = this._vigente(k) || { fallos: 0, desde: this.ahora() };
      r.fallos += 1; this.registro.set(k, r);
    }
  }
  /** Un ingreso correcto limpia el contador de ese usuario (el de la dirección sigue su ventana). */
  exito(ip, usuario) { this.registro.delete(this._claves(ip, usuario)[0].k); }
}
module.exports = LimitadorIntentos;

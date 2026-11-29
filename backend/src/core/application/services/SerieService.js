'use strict';
const { NoEncontradoError, ReglaNegocioError, errorCampo } = require('../../domain/errors/errores');

const FORMATO = { FACTURA: /^F[A-Z0-9]{3}$/, BOLETA: /^B[A-Z0-9]{3}$/, NOTA_CREDITO: /^(FC|BC)[A-Z0-9]{2}$/ };
const AYUDA = { FACTURA: 'La serie de factura tiene 4 caracteres y empieza con F, por ejemplo F002.', BOLETA: 'La serie de boleta tiene 4 caracteres y empieza con B, por ejemplo B002.', NOTA_CREDITO: 'La serie de nota de crédito empieza con FC (facturas) o BC (boletas), por ejemplo FC02.' };
const publica = (f) => ({ id: Number(f.id), tipoComprobante: f.tipo_comprobante, serie: String(f.serie).trim(), ultimoCorrelativo: f.ultimo_correlativo, activa: f.activa });

/** Series de comprobantes (RN-23): las consulta el vendedor y las gestiona el administrador. */
class SerieService {
  constructor({ series, uow = null }) { this.series = series; this.uow = uow; }
  _tx(fn, usuario) { return this.uow && usuario ? this.uow.ejecutar(fn, { usuarioId: usuario.id }) : fn(); }
  async listar() { return (await this.series.listar()).map(publica); }
  async obtener(id) {
    const f = await this.series.buscarPorId(id);
    if (!f) throw new NoEncontradoError('la serie');
    return publica(f);
  }
  crear(datos, usuario) { return this._tx(() => this._crear(datos), usuario); }
  async _crear({ tipoComprobante, serie }) {
    const s = serie.toUpperCase();
    if (!FORMATO[tipoComprobante].test(s)) throw errorCampo('serie', 'La serie no tiene el formato que pide la SUNAT.', AYUDA[tipoComprobante]);
    if (await this.series.buscarPorSerie(s)) throw new ReglaNegocioError(`La serie ${s} ya existe.`, 'Use otra serie.', 'serie');
    return publica(await this.series.crear({ tipoComprobante, serie: s }));
  }
  /** Una serie no se borra (sus comprobantes existen); se activa o desactiva. Siempre debe quedar una activa por tipo. */
  cambiarActiva(id, activa, usuario) { return this._tx(() => this._cambiarActiva(id, activa), usuario); }
  async _cambiarActiva(id, activa) {
    const f = await this.series.buscarPorId(id);
    if (!f) throw new NoEncontradoError('la serie');
    if (!activa && f.activa && (await this.series.contarActivas(f.tipo_comprobante)) <= 1) {
      throw new ReglaNegocioError('Es la única serie activa de este tipo.', 'Active otra antes de desactivar esta; sin serie no se pueden emitir comprobantes.');
    }
    return publica(await this.series.cambiarActiva(id, activa));
  }
}
module.exports = SerieService;

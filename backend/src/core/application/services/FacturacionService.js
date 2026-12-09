'use strict';
const Dinero = require('../../domain/valores/Dinero');
const { desglosarTotales, ventaPublica } = require('../../domain/entities/venta');
const { determinarReceptor, comprobantePublico, SERIE_NOTA } = require('../../domain/entities/comprobante');
const { NoEncontradoError, ReglaNegocioError, errorCampo } = require('../../domain/errors/errores');

/**
 * CU-11: comprobantes electrónicos. Numera (RN-23), valida el receptor (RN-24), calcula el
 * desglose del IGV (RN-26) y guarda el comprobante PENDIENTE dentro de la transacción de la venta.
 * El envío al emisor (SUNAT / PSE) es aparte y fuera de esa transacción: si falla, la venta
 * se conserva y el comprobante queda pendiente de reenvío (RN-25).
 */
class FacturacionService {
  constructor({ uow, comprobantes, series, ventas, emisor, empresa, simulado = true, log = console.error, generadorPdf }) {
    Object.assign(this, { uow, comprobantes, series, ventas, emisor, empresa, simulado, log, generadorPdf });
  }

  /**
   * Dentro de la transacción de la venta. venta: { lineas: [{ afectacionIgv, subtotal: Dinero }], total: Dinero }.
   * Devuelve el id del comprobante creado (pendiente).
   */
  async emitirParaVenta({ ventaId, venta, cliente, tipoComprobante = 'BOLETA', usuario }) {
    const receptor = determinarReceptor({ cliente, tipoComprobante, total: venta.total });
    const d = desglosarTotales(venta.lineas);
    return this._crear({ ventaId, tipo: tipoComprobante, prefijo: null, receptor, d, usuarioId: usuario.id });
  }

  async _crear({ ventaId, tipo, prefijo, receptor, d, usuarioId, referenciaId, motivoNota }) {
    const serie = await this.series.siguienteCorrelativo(tipo, prefijo);
    if (!serie) throw new ReglaNegocioError('No hay una serie activa para este comprobante.', 'Pida al administrador que active una serie.');
    return this.comprobantes.crear({
      ventaId, serieId: serie.id, correlativo: serie.correlativo, receptor,
      opGravada: d.opGravada, opExonerada: d.opExonerada, opInafecta: d.opInafecta, igv: d.igv, total: d.total,
      referenciaId, motivoNota, usuarioId,
    });
  }

  /** Comprobante principal vigente de la venta: ni rechazado ni corregido con nota. */
  async vigenteDeVenta(ventaId) {
    const todos = await this.comprobantes.listarDeVenta(ventaId);
    const conNota = new Set(todos.filter((c) => c.comprobante_ref_id).map((c) => Number(c.comprobante_ref_id)));
    return todos.find((c) => !c.comprobante_ref_id && c.estado_sunat !== 'RECHAZADO' && !conNota.has(Number(c.id))) || null;
  }

  /**
   * Nota de crédito (RN-27): referencia al comprobante, copia receptor e importes y usa la serie FC
   * (facturas) o BC (boletas). Dentro de una transacción. Devuelve el id de la nota.
   */
  async emitirNotaCredito({ comprobanteId, motivo, usuario }) {
    const orig = await this.comprobantes.bloquearPorId(comprobanteId);
    if (!orig) throw new NoEncontradoError('el comprobante');
    if (orig.comprobante_ref_id) throw new ReglaNegocioError('Una nota de crédito no se corrige con otra nota.', 'Emita un comprobante nuevo si hace falta.');
    if (orig.estado_sunat === 'RECHAZADO') throw new ReglaNegocioError('El comprobante fue rechazado por la SUNAT.', 'No necesita nota de crédito: corrija los datos y emita un comprobante nuevo.');
    if (await this.comprobantes.buscarNotaDe(comprobanteId)) throw new ReglaNegocioError('Este comprobante ya tiene una nota de crédito.', 'Cada comprobante admite una sola nota.');
    if (motivo === 'ERROR_EN_RUC' && orig.tipo_comprobante !== 'FACTURA') throw errorCampo('motivo', 'El error en el RUC solo se corrige en facturas.', 'Elija otro motivo.');
    const d = {
      opGravada: Dinero.de(orig.op_gravada), opExonerada: Dinero.de(orig.op_exonerada), opInafecta: Dinero.de(orig.op_inafecta),
      igv: Dinero.de(orig.igv), total: Dinero.de(orig.total),
    };
    const receptor = { tipoDocumento: orig.receptor_tipo_documento, numeroDocumento: orig.receptor_numero_documento, nombre: orig.receptor_nombre, direccion: orig.receptor_direccion };
    return this._crear({ ventaId: Number(orig.venta_id), tipo: 'NOTA_CREDITO', prefijo: SERIE_NOTA[orig.tipo_comprobante], receptor, d, usuarioId: usuario.id, referenciaId: Number(orig.id), motivoNota: motivo });
  }

  async _lineas(ventaId) { return ventaPublica(await this.ventas.buscarPorId(ventaId)).lineas; }

  /**
   * Envía un comprobante pendiente al emisor y registra la respuesta. NUNCA lanza por culpa del emisor:
   * si no responde, queda pendiente (y se cuenta el intento). Una nota espera a que su original esté aceptado.
   */
  async enviar(id, { usuarioId } = {}) {
    const fila = await this.comprobantes.buscarPorId(id);
    if (!fila) throw new NoEncontradoError('el comprobante');
    if (fila.estado_sunat !== 'PENDIENTE') return comprobantePublico(fila);
    if (fila.comprobante_ref_id) {
      const ref = await this.comprobantes.buscarPorId(fila.comprobante_ref_id);
      if (ref.estado_sunat !== 'ACEPTADO') return comprobantePublico(fila);
    }
    const publico = { ...comprobantePublico(fila), lineas: await this._lineas(fila.venta_id) };
    let r;
    try {
      r = await this.emisor.emitir(publico);
      if (!r || !['ACEPTADO', 'RECHAZADO'].includes(r.estado)) throw new Error('Respuesta no válida del emisor');
    } catch (e) {
      this.log(`Comprobante ${publico.numero}: envío pendiente (${e.message})`);
      await this.uow.ejecutar(() => this.comprobantes.registrarIntentoFallido(id, e.message), { usuarioId });
      return comprobantePublico(await this.comprobantes.buscarPorId(id));
    }
    await this.uow.ejecutar(() => this.comprobantes.actualizarRespuesta(id, r), { usuarioId });
    return comprobantePublico(await this.comprobantes.buscarPorId(id));
  }

  /** CU-11 A6: reintenta todos los pendientes, los originales antes que sus notas. */
  async reenviarPendientes() {
    const resumen = { revisados: 0, aceptados: 0, rechazados: 0, pendientes: 0 };
    for (const c of await this.comprobantes.listarPendientes()) {
      const r = await this.enviar(Number(c.id), { usuarioId: Number(c.usuario_id) });
      resumen.revisados += 1;
      if (r.estadoSunat === 'ACEPTADO') resumen.aceptados += 1; else if (r.estadoSunat === 'RECHAZADO') resumen.rechazados += 1; else resumen.pendientes += 1;
    }
    return resumen;
  }

  async obtener(id) {
    const f = await this.comprobantes.buscarPorId(id);
    if (!f) throw new NoEncontradoError('el comprobante');
    return comprobantePublico(f);
  }
  async listar(filtros) { return (await this.comprobantes.listar(filtros)).map(comprobantePublico); }
  async listarDeVenta(ventaId) { return (await this.comprobantes.listarDeVenta(ventaId)).map(comprobantePublico); }

  async generarPdf(id) {
    if (!this.generadorPdf) throw new ReglaNegocioError('La descarga del PDF no está disponible.', 'Intente más tarde.');
    const f = await this.comprobantes.buscarPorId(id);
    if (!f) throw new NoEncontradoError('el comprobante');
    return this.generadorPdf({ comprobante: comprobantePublico(f), lineas: await this._lineas(f.venta_id), empresa: this.empresa, simulado: this.simulado });
  }
}
module.exports = FacturacionService;

'use strict';
const Dinero = require('../valores/Dinero');
const { errorCampo } = require('../errors/errores');

const LIMITE_BOLETA_SIN_DOCUMENTO = Dinero.de('700.00'); // RN-24
const SERIE_NOTA = { FACTURA: 'FC', BOLETA: 'BC' };       // RN-23

/** "F001-00000012": serie y correlativo con 8 dígitos. */
const numeroDe = (serie, correlativo) => `${serie}-${String(correlativo).padStart(8, '0')}`;

/**
 * Receptor del comprobante (RN-24): se copia del cliente en el momento de emitir.
 * - Factura: exige un cliente con RUC.
 * - Boleta: puede ser sin cliente ("CLIENTES VARIOS") hasta S/ 700; por encima exige documento.
 */
function determinarReceptor({ cliente, tipoComprobante, total }) {
  const tieneDocumento = cliente && cliente.tipo_documento !== 'SIN_DOC';
  if (tipoComprobante === 'FACTURA') {
    if (!cliente || cliente.tipo_documento !== 'RUC') {
      throw errorCampo('tipoComprobante', 'Para emitir una factura el cliente debe tener RUC.', 'Elija una boleta o registre el RUC del cliente.');
    }
  } else if (!tieneDocumento && total.comparar(LIMITE_BOLETA_SIN_DOCUMENTO) > 0) {
    throw errorCampo('clienteId', 'Una boleta de más de S/ 700 necesita el documento del cliente.', 'Registre al cliente con su DNI e indíquelo en la venta.');
  }
  if (!cliente) return { tipoDocumento: 'SIN_DOC', numeroDocumento: null, nombre: 'CLIENTES VARIOS', direccion: null };
  return {
    tipoDocumento: cliente.tipo_documento, numeroDocumento: cliente.numero_documento,
    nombre: cliente.nombre, direccion: cliente.direccion || null,
  };
}

/** Formato público de un comprobante (fila con serie y referencia ya unidas). */
function comprobantePublico(f) {
  return {
    id: Number(f.id), numero: numeroDe(f.serie, f.correlativo), tipo: f.tipo_comprobante, serie: f.serie, correlativo: f.correlativo,
    ventaId: Number(f.venta_id), fechaEmision: f.fecha_emision, moneda: f.moneda,
    receptor: { tipoDocumento: f.receptor_tipo_documento, numeroDocumento: f.receptor_numero_documento, nombre: f.receptor_nombre, direccion: f.receptor_direccion },
    tasaIgv: String(Number(f.tasa_igv)),
    opGravada: Dinero.de(f.op_gravada).aTexto(), opExonerada: Dinero.de(f.op_exonerada).aTexto(), opInafecta: Dinero.de(f.op_inafecta).aTexto(),
    igv: Dinero.de(f.igv).aTexto(), total: Dinero.de(f.total).aTexto(),
    estadoSunat: f.estado_sunat, codigoRespuesta: f.codigo_respuesta, mensajeSunat: f.mensaje_sunat, hash: f.hash_cpe,
    intentosEnvio: f.intentos_envio,
    referencia: f.comprobante_ref_id == null ? null : { id: Number(f.comprobante_ref_id), numero: f.numero_ref },
    motivoNota: f.motivo_nota,
  };
}

/** Resumen corto que se muestra dentro de la venta. */
const comprobanteResumen = (c) => ({ id: c.id, numero: c.numero, tipo: c.tipo, estadoSunat: c.estadoSunat, total: c.total });

module.exports = { determinarReceptor, comprobantePublico, comprobanteResumen, numeroDe, SERIE_NOTA, LIMITE_BOLETA_SIN_DOCUMENTO };

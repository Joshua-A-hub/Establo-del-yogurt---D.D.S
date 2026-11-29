'use strict';
const Dinero = require('../valores/Dinero');

/**
 * Desglose del IGV (RN-26): los precios ya incluyen el 18 %. Separa las
 * operaciones gravadas (base + IGV), exoneradas e inafectas; la suma es
 * siempre igual al total de la venta.
 */
function desglosarTotales(lineas) {
  const suma = { GRAVADO: Dinero.cero(), EXONERADO: Dinero.cero(), INAFECTO: Dinero.cero() };
  for (const l of lineas) suma[l.afectacionIgv] = suma[l.afectacionIgv].sumar(l.subtotal);
  const g = suma.GRAVADO.desglosarIGV();
  const total = g.base.sumar(g.igv).sumar(suma.EXONERADO).sumar(suma.INAFECTO);
  return { opGravada: g.base, igv: g.igv, opExonerada: suma.EXONERADO, opInafecta: suma.INAFECTO, total };
}

const texto = (d) => d.aTexto();

/** Formato público de una venta completa (dinero como texto "8.00"). */
function ventaPublica(f) {
  const lineas = (f.lineas || []).map((l) => ({
    productoId: Number(l.producto_id), codigo: l.codigo, nombre: l.nombre, presentacion: l.presentacion,
    cantidad: l.cantidad, precioAplicado: Dinero.de(l.precio_aplicado).aTexto(), afectacionIgv: l.afectacion_igv,
    subtotal: Dinero.de(l.subtotal).aTexto(),
  }));
  const d = desglosarTotales((f.lineas || []).map((l) => ({ afectacionIgv: l.afectacion_igv, subtotal: Dinero.de(l.subtotal) })));
  return {
    id: Number(f.id), fechaHora: f.fecha_hora, canal: f.canal, metodoPago: f.metodo_pago, estado: f.estado,
    total: Dinero.de(f.total).aTexto(),
    redondeo: Dinero.de(f.redondeo ?? '0').aTexto(), totalCobrado: Dinero.de(f.total).restar(Dinero.de(f.redondeo ?? '0')).aTexto(),
    cliente: f.cliente_id == null ? null : { id: Number(f.cliente_id), nombre: f.cliente_nombre },
    vendedor: { id: Number(f.usuario_id), nombre: f.usuario_nombre },
    lineas,
    desglose: { opGravada: texto(d.opGravada), opExonerada: texto(d.opExonerada), opInafecta: texto(d.opInafecta), igv: texto(d.igv), total: texto(d.total) },
    entrega: f.entrega ? entregaPublica(f.entrega) : null,
    comprobantes: f.comprobantes || [],
  };
}

function entregaPublica(e) {
  return {
    direccion: e.direccion, referencia: e.referencia, horaProgramada: e.hora_programada,
    costoEnvio: Dinero.de(e.costo_envio).aTexto(), estado: e.estado,
  };
}

/** Resumen para listados (sin líneas). */
function ventaResumen(f) {
  return {
    id: Number(f.id), fechaHora: f.fecha_hora, canal: f.canal, metodoPago: f.metodo_pago, estado: f.estado,
    total: Dinero.de(f.total).aTexto(),
    redondeo: Dinero.de(f.redondeo ?? '0').aTexto(), totalCobrado: Dinero.de(f.total).restar(Dinero.de(f.redondeo ?? '0')).aTexto(),
    cliente: f.cliente_id == null ? null : { id: Number(f.cliente_id), nombre: f.cliente_nombre },
    estadoEntrega: f.estado_entrega || null,
  };
}

module.exports = { desglosarTotales, ventaPublica, ventaResumen, entregaPublica };

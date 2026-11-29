'use strict';
const Cantidad = require('../valores/Cantidad');

/** Insumo en formato público: cantidades como texto con 3 decimales ("12.500"). */
function insumoPublico(f) {
  const stock = Cantidad.deBD(f.stock); const minimo = Cantidad.deBD(f.stock_minimo);
  return {
    id: Number(f.id), nombre: f.nombre, unidadMedida: f.unidad_medida, stock: stock.aTexto(), stockMinimo: minimo.aTexto(),
    alertaStock: stock.comparar(minimo) <= 0, // RN-10
    activo: f.activo,
  };
}

/** Movimiento del kardex: productos con cantidades enteras (número); insumos con 3 decimales (texto). */
function movimientoPublico(f) {
  const esInsumo = f.insumo_id != null;
  const num = (v) => (esInsumo ? Cantidad.deBD(v).aTexto() : Number(v));
  return {
    id: Number(f.id), fechaHora: f.fecha_hora, tipo: f.tipo, cantidad: num(f.cantidad), saldo: num(f.saldo),
    ventaId: f.venta_id == null ? null : Number(f.venta_id), loteId: f.lote_id == null ? null : Number(f.lote_id),
    usuario: f.usuario_nombre, observacion: f.observacion,
  };
}

function lotePublico(f) {
  return {
    id: Number(f.id), producto: { id: Number(f.producto_id), codigo: f.producto_codigo, nombre: f.producto_nombre, presentacion: f.producto_presentacion },
    cantidadProducida: f.cantidad_producida, fechaElaboracion: f.fecha_elaboracion, fechaVencimiento: f.fecha_vencimiento,
    observaciones: f.observaciones, registradoPor: { id: Number(f.usuario_id), nombre: f.usuario_nombre },
    consumos: (f.consumos || []).map((c) => ({ insumoId: Number(c.insumo_id), nombre: c.nombre, unidadMedida: c.unidad_medida, cantidadUsada: Cantidad.deBD(c.cantidad_usada).aTexto() })),
  };
}
module.exports = { insumoPublico, movimientoPublico, lotePublico };

'use strict';
const Dinero = require('../valores/Dinero');

/** Conversión de filas del catálogo al formato público de la API (dinero como texto "8.00"). */
function categoriaPublica(f) {
  return { id: Number(f.id), nombre: f.nombre, descripcion: f.descripcion, activo: f.activo };
}

function productoPublico(f) {
  const stock = Number(f.stock); const minimo = Number(f.stock_minimo);
  return {
    id: Number(f.id), codigo: f.codigo, nombre: f.nombre, presentacion: f.presentacion,
    categoriaId: Number(f.categoria_id), categoria: f.categoria,
    precioUnitario: Dinero.de(f.precio_unitario).aTexto(),
    precioMayorista: f.precio_mayorista == null ? null : Dinero.de(f.precio_mayorista).aTexto(),
    afectacionIgv: f.afectacion_igv, unidadesPorVenta: f.unidades_por_venta,
    controlaStock: f.controla_stock, stock, stockMinimo: minimo,
    alertaStock: f.controla_stock && stock <= minimo, // RN-10
    activo: f.activo,
  };
}

function clientePublico(f) {
  return {
    id: Number(f.id), tipo: f.tipo, tipoDocumento: f.tipo_documento, numeroDocumento: f.numero_documento,
    nombre: f.nombre, telefono: f.telefono, direccion: f.direccion, correo: f.correo, activo: f.activo,
  };
}

module.exports = { categoriaPublica, productoPublico, clientePublico };

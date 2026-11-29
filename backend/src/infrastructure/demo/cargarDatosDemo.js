'use strict';
const Cantidad = require('../../core/domain/valores/Cantidad');

/**
 * Datos de demostración para probar el sistema sin escribir todo a mano.
 * NO se ejecutan al arrancar: se piden con `node scripts/cargar_datos_demo.js`.
 * Es idempotente: lo que ya existe se respeta y no se duplica, y el stock
 * inicial solo se registra para los productos que se crean en esa corrida.
 * El stock entra por el kardex (ajuste "stock inicial"), como cualquier cambio (RN-28).
 */
const CATEGORIAS = [
  ['Yogures', 'Yogur natural y de sabores'],
  ['Ensaladas', 'Ensalada de frutas'],
  ['Griego y kefir', 'Yogur griego, kefir y ensaladas con ellos'],
  ['Complementos', 'Leche asada, miel, galletas, cereales, agua y servicios'],
];

// [código, nombre, presentación, categoría, unitario, mayorista, unidadesPorVenta, stock, stockMínimo]
const PRODUCTOS = [
  ['YOG-FRE-500', 'Yogur de fresa', 'vaso 500 ml', 'Yogures', '8.00', '7.50', 1, 40, 10],
  ['YOG-NAT-500', 'Yogur natural', 'vaso 500 ml', 'Yogures', '7.00', '6.50', 1, 30, 10],
  ['YOG-NAT-1000', 'Yogur natural', 'botella 1 L', 'Yogures', '13.00', '12.00', 2, 30, 10], // RN-30: descuenta 2 porciones
  ['YOG-DUR-500', 'Yogur de durazno', 'vaso 500 ml', 'Yogures', '8.00', '7.50', 1, 30, 10],
  ['ENS-FRU-GDE', 'Ensalada de frutas', 'vaso grande', 'Ensaladas', '6.00', null, 1, 20, 5],
  ['GRI-NAT-250', 'Yogur griego natural', 'vaso 250 ml', 'Griego y kefir', '9.00', '8.00', 1, 20, 5],
  ['LEC-ASA-150', 'Leche asada', 'porción', 'Complementos', '4.00', null, 1, 15, 5],
  ['MIE-ABE-250', 'Miel de abeja', 'frasco 250 ml', 'Complementos', '12.00', '10.00', 1, 3, 5], // stock bajo a propósito: muestra la alerta (RN-10)
];

// [nombre, unidad, stockMínimo, stockInicial] (stock inicial entra por el kardex como COMPRA, RN-28)
const INSUMOS = [
  ['Leche fresca', 'litro', '20', '200'],
  ['Azúcar', 'kg', '5', '40'],
  ['Cultivo láctico', 'sobre', '3', '12'],
  ['Pulpa de fresa', 'kg', '4', '25'],
  ['Envase de 500 ml', 'unidad', '50', '400'],
  ['Esencia de vainilla', 'frasco', '2', '1'], // bajo a propósito: muestra la alerta de stock (RN-10)
];

const CLIENTES = [
  { tipo: 'FINAL', tipoDocumento: 'DNI', numeroDocumento: '45678912', nombre: 'María Quispe (demo)', telefono: '987654321', direccion: 'Jr. Progreso 123, Tingo María' },
  { tipo: 'FINAL', tipoDocumento: 'SIN_DOC', nombre: 'Cliente sin dirección (demo)', telefono: '912345678' },
  { tipo: 'DISTRIBUIDOR', tipoDocumento: 'RUC', numeroDocumento: '20601234565', nombre: 'Bodega Los Pinos E.I.R.L. (demo)', telefono: '945678123', direccion: 'Av. Raymondi 456, Tingo María' },
  // Para probar los flujos alternativos del comprobante con el emisor simulado (ver EmisorSimulado):
  { tipo: 'DISTRIBUIDOR', tipoDocumento: 'RUC', numeroDocumento: '20992345676', nombre: 'Distribuidora RUC rechazado (demo SUNAT rechaza)', direccion: 'Jr. Demo 2' },
  { tipo: 'DISTRIBUIDOR', tipoDocumento: 'RUC', numeroDocumento: '20882345671', nombre: 'Distribuidora sin respuesta (demo proveedor caído)', direccion: 'Jr. Demo 3' },
];

async function cargarDatosDemo({ categoriaService, categorias, productoService, productos, clienteService, clientes, inventario, insumos, insumoService, usuarios, hasher, idAdmin, claveDemo, reponer = false, log = console.log }) {
  const resumen = { insumos: 0, categorias: 0, productos: 0, clientes: 0, usuarios: [], repuestos: 0 };

  for (const [nombre, descripcion] of CATEGORIAS) {
    if (!(await categorias.buscarPorNombre(nombre))) { await categoriaService.crear({ nombre, descripcion }); resumen.categorias += 1; }
  }
  for (const [codigo, nombre, presentacion, cat, unitario, mayorista, unidades, stock, minimo] of PRODUCTOS) {
    const existente = await productos.buscarPorCodigo(codigo);
    if (existente) { // --reponer: devuelve el stock al nivel inicial (por el kardex) para repetir las pruebas
      if (reponer && existente.stock < stock) {
        await inventario.ajustar({ productoId: existente.id, cantidad: stock - existente.stock, observacion: 'Reposición de demostración', usuarioId: idAdmin });
        resumen.repuestos += 1;
      }
      continue;
    }
    const categoria = await categorias.buscarPorNombre(cat);
    const p = await productoService.crear({ codigo, nombre, presentacion, categoriaId: Number(categoria.id), precioUnitario: unitario, precioMayorista: mayorista, unidadesPorVenta: unidades, stockMinimo: minimo });
    await inventario.ajustar({ productoId: p.id, cantidad: stock, observacion: 'Stock inicial de demostración', usuarioId: idAdmin });
    resumen.productos += 1;
  }
  if (insumos && insumoService) {
    for (const [nombre, unidadMedida, stockMinimo, inicial] of INSUMOS) {
      const existente = await insumos.buscarPorNombre(nombre, unidadMedida);
      if (existente) { // --reponer: vuelve al nivel inicial con una compra de demostración
        const falta = Cantidad.de(inicial, 'stock').milesimas - Cantidad.deBD(existente.stock).milesimas;
        if (reponer && falta > 0n) {
          await inventario.registrarMovimiento({ tipo: 'ENTRADA_COMPRA', insumoId: Number(existente.id), cantidad: new Cantidad(falta), usuarioId: idAdmin, observacion: 'Reposición de demostración' });
        }
        continue;
      }
      const i = await insumoService.crear({ nombre, unidadMedida, stockMinimo });
      await inventario.registrarMovimiento({ tipo: 'ENTRADA_COMPRA', insumoId: i.id, cantidad: Cantidad.de(inicial, 'stock'), usuarioId: idAdmin, observacion: 'Stock inicial de demostración' });
      resumen.insumos += 1;
    }
  }
  for (const c of CLIENTES) {
    const existe = c.numeroDocumento
      ? await clientes.buscarPorDocumento(c.tipoDocumento, c.numeroDocumento)
      : (await clientes.buscar({ q: c.nombre, incluirInactivos: true })).find((x) => x.nombre === c.nombre);
    if (!existe) { await clienteService.crear(c); resumen.clientes += 1; }
  }
  // Un vendedor y un encargado de producción de demostración (el administrador no registra ventas, RN-22).
  for (const [nombreUsuario, nombre, rol] of [['vendedor', 'Vendedor de demostración', 'VENDEDOR'], ['produccion', 'Encargado de producción (demo)', 'PRODUCCION']]) {
    if (!(await usuarios.buscarPorNombreUsuario(nombreUsuario))) {
      await usuarios.crear({ nombre, nombreUsuario, claveHash: await hasher.cifrar(claveDemo), rol });
      resumen.usuarios.push(nombreUsuario);
    }
  }
  log(`Datos de demostración: ${resumen.categorias} categorías, ${resumen.productos} productos, ${resumen.insumos} insumos, ${resumen.clientes} clientes, usuarios nuevos: ${resumen.usuarios.join(', ') || 'ninguno'}${reponer ? `, productos repuestos: ${resumen.repuestos}` : ''}.`);
  return resumen;
}
module.exports = { cargarDatosDemo, CLAVE_DEMO_POR_DEFECTO: 'Demo-Establo-2026' };

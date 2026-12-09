'use strict';
// S27: prueba de PARIDAD. Ejecuta registrarVenta en 18 escenarios con dobles que anotan cada llamada
// (orden, componente, argumentos) y compara todo con una "foto" tomada ANTES del refactor
// (fixtures/venta_service_antes.json). Si el refactor cambia el comportamiento, esta prueba falla.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const VentaService = require('../../backend/src/core/application/services/VentaService');

const FOTO = path.join(__dirname, 'fixtures', 'venta_service_antes.json');

const plano = (x) => {
  if (x == null) return x;
  if (typeof x === 'bigint') return String(x);
  if (typeof x.aTexto === 'function') return `$${x.aTexto()}`;
  if (x instanceof Date) return x.toISOString();
  if (Array.isArray(x)) return x.map(plano);
  if (typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plano(v)]));
  return x;
};

const P = (id, o = {}) => ({ id, activo: true, codigo: `P${id}`, nombre: `prod${id}`, presentacion: 'u', precio_unitario: '10.00', precio_mayorista: null, afectacion_igv: 'GRAVADO', unidades_por_venta: 1, controla_stock: true, stock: 10, ...o });
const ENVIO = P(99, { codigo: 'ENVIO', nombre: 'Envío', precio_unitario: '3.00', controla_stock: false, stock: 0 });
const CLI = (o = {}) => ({ id: 5, activo: true, tipo: 'FINAL', nombre: 'zz', direccion: 'Jr. Cliente 1', ...o });
const AHORA = new Date('2026-12-08T15:00:00.000Z');

async function correr(nombre, { datos, filas = [P(1), P(2, { unidades_por_venta: 2 })], envio = ENVIO, cliente = null, facturacion = 'ok', usuario = { id: 7 } }) {
  const traza = []; const registrar = (...a) => traza.push(plano(a));
  const uow = { async ejecutar(trabajo, opc) { registrar('uow', 'abre', opc); try { const r = await trabajo(); registrar('uow', 'confirma'); return r; } catch (e) { registrar('uow', 'deshace', e.codigo || e.message); throw e; } } };
  const ventas = {
    async guardar(v) { registrar('ventas', 'guardar', { canal: v.canal, metodoPago: v.metodoPago, clienteId: v.clienteId, usuarioId: v.usuarioId, total: v.total, redondeo: v.redondeo, lineas: v.lineas, entrega: v.entrega }); return 100; },
    async buscarPorId(id) { registrar('ventas', 'buscarPorId', id); return { id, fecha_hora: '2026-12-08T15:00:00Z', canal: datos.canal, metodo_pago: datos.metodoPago, estado: 'REGISTRADA', total: '10.00', redondeo: '0', cliente_id: null, usuario_id: 7, usuario_nombre: 'v', lineas: [], entrega: null }; },
  };
  const productos = {
    async buscarPorCodigo(c) { registrar('productos', 'buscarPorCodigo', c); return envio; },
    async bloquearPorIds(ids) { registrar('productos', 'bloquearPorIds', ids); return filas.filter((f) => ids.includes(f.id)); },
  };
  const clientes = { async buscarPorId(id) { registrar('clientes', 'buscarPorId', id); return cliente; } };
  const inventario = { async registrarMovimiento(m) { registrar('inventario', 'registrarMovimiento', m); } };
  const fact = facturacion === 'ninguna' ? null : {
    async emitirParaVenta(a) { registrar('facturacion', 'emitirParaVenta', { ventaId: a.ventaId, total: a.venta.total, tipo: a.tipoComprobante, cliente: a.cliente && a.cliente.id, usuario: a.usuario.id }); return 77; },
    async enviar(id, o) { registrar('facturacion', 'enviar', id, o); if (facturacion === 'falla') throw new Error('el proveedor no responde'); },
    async listarDeVenta(id) { registrar('facturacion', 'listarDeVenta', id); return []; },
  };
  const svc = new VentaService({ uow, ventas, productos, clientes, inventario, facturacion: fact, ahora: () => AHORA });
  svc.log = (m) => registrar('log', m);
  let resultado = null; let error = null;
  try { const r = await svc.registrarVenta(datos, usuario); resultado = { id: r.id, canal: r.canal, estado: r.estado, total: r.total }; } catch (e) {
    error = { clase: e.constructor.name, codigo: e.codigo, campo: e.campo, params: plano(e.params), detalles: e.detalles, extra: plano(e.extra) };
  }
  return { nombre, resultado, error, traza };
}

const base = { canal: 'LOCAL', metodoPago: 'EFECTIVO', items: [{ productoId: 1, cantidad: 1 }] };
const ESCENARIOS = [
  ['01 local en efectivo con líneas repetidas que se unifican', { datos: { ...base, items: [{ productoId: 2, cantidad: 1 }, { productoId: 1, cantidad: 1 }, { productoId: 1, cantidad: 2 }] } }],
  ['02 mayorista a un distribuidor con factura', { datos: { ...base, canal: 'MAYORISTA', clienteId: 5, tipoComprobante: 'FACTURA' }, cliente: CLI({ tipo: 'DISTRIBUIDOR' }), filas: [P(1, { precio_mayorista: '8.00' })] }],
  ['03 delivery con cliente, referencia y costo de envío propio', { datos: { ...base, canal: 'DELIVERY', metodoPago: 'YAPE', clienteId: 5, entrega: { direccion: ' Av. Perú 10 ', referencia: 'portón verde', costoEnvio: '4.50', horaProgramada: '2026-12-08T20:00:00-05:00' } }, cliente: CLI() }],
  ['04 delivery con costo de envío por defecto y dirección del cliente', { datos: { ...base, canal: 'DELIVERY', metodoPago: 'PLIN', clienteId: 5 }, cliente: CLI() }],
  ['05 el envío al emisor falla: la venta se conserva y se anota', { datos: { ...base, tipoComprobante: 'BOLETA' }, facturacion: 'falla' }],
  ['06 sin servicio de facturación', { datos: base, facturacion: 'ninguna' }],
  ['07 stock insuficiente en dos productos', { datos: { ...base, items: [{ productoId: 1, cantidad: 11 }, { productoId: 2, cantidad: 6 }] } }],
  ['08 datos de entrega en una venta local', { datos: { ...base, entrega: { direccion: 'x y z' } } }],
  ['09 delivery sin cliente', { datos: { ...base, canal: 'DELIVERY' } }],
  ['10 delivery sin dirección en ningún lado', { datos: { ...base, canal: 'DELIVERY', clienteId: 5 }, cliente: CLI({ direccion: null }) }],
  ['11 delivery sin el servicio de envío configurado', { datos: { ...base, canal: 'DELIVERY', clienteId: 5 }, cliente: CLI(), envio: null }],
  ['12 producto desactivado', { datos: base, filas: [P(1, { activo: false })] }],
  ['13 el envío no se agrega como producto', { datos: { ...base, items: [{ productoId: 99, cantidad: 1 }] }, filas: [ENVIO] }],
  ['14 total demasiado grande', { datos: { ...base, items: [{ productoId: 1, cantidad: 9999 }] }, filas: [P(1, { precio_unitario: '99999999.00', stock: 99999 })] }],
  ['15 mayorista a un cliente que no es distribuidor', { datos: { ...base, canal: 'MAYORISTA', clienteId: 5 }, cliente: CLI() }],
  ['16 hora programada ya pasada', { datos: { ...base, canal: 'DELIVERY', clienteId: 5, entrega: { horaProgramada: '2026-12-08T09:00:00-05:00' } }, cliente: CLI() }],
  ['17 pago con Yape y total sin múltiplo de S/ 0.10: no hay redondeo', { datos: { ...base, metodoPago: 'YAPE' }, filas: [P(1, { precio_unitario: '10.05' })] }],
  ['18 pago en efectivo y total sin múltiplo de S/ 0.10: redondeo RN-31', { datos: base, filas: [P(1, { precio_unitario: '10.05' })] }],
];

test('S27 paridad: registrarVenta se comporta igual que antes del refactor en 18 escenarios', async () => {
  const actual = [];
  for (const [nombre, def] of ESCENARIOS) actual.push(await correr(nombre, def));
  if (process.env.GENERAR_FOTO === '1') { fs.writeFileSync(FOTO, `${JSON.stringify(actual, null, 1)}\n`); return; }
  const antes = JSON.parse(fs.readFileSync(FOTO, 'utf8'));
  assert.strictEqual(actual.length, antes.length);
  for (let i = 0; i < actual.length; i += 1) {
    assert.deepStrictEqual(JSON.parse(JSON.stringify(actual[i])), antes[i], `escenario ${actual[i].nombre}`);
  }
});

test('S27 paridad: la foto cubre éxitos y errores (la prueba no es trivial)', () => {
  const antes = JSON.parse(fs.readFileSync(FOTO, 'utf8'));
  assert.ok(antes.filter((x) => x.resultado).length >= 8);
  assert.ok(antes.filter((x) => x.error).length >= 9);
  assert.ok(antes.filter((x) => x.resultado).every((x) => x.traza.length > 0));
});

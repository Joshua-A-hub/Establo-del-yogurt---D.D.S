'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Dinero = require('../../backend/src/core/domain/valores/Dinero');
const VentaFactory = require('../../backend/src/core/domain/factories/VentaFactory');
const { desglosarTotales } = require('../../backend/src/core/domain/entities/venta');
const Idempotencia = require('../../backend/src/api/middlewares/idempotencia');

const prod = (id, o = {}) => ({ id, codigo: `P${id}`, nombre: `p${id}`, presentacion: 'u', precio_unitario: '10.00', precio_mayorista: null, afectacion_igv: 'GRAVADO', unidades_por_venta: 1, controla_stock: true, ...o });
const envio = prod(99, { codigo: 'ENVIO', controla_stock: false });
const factory = new VentaFactory();

test('RN-06: minorista usa el unitario; mayorista el mayorista o, si falta, el unitario', () => {
  const items = [{ producto: prod(1, { precio_mayorista: '8.00' }), cantidad: 2 }, { producto: prod(2), cantidad: 1 }];
  const loc = factory.crearVenta({ canal: 'LOCAL', metodoPago: 'YAPE', usuarioId: 1, items });
  assert.strictEqual(loc.total.aTexto(), '30.00');
  const may = factory.crearVenta({ canal: 'MAYORISTA', metodoPago: 'YAPE', usuarioId: 1, cliente: { id: 5 }, items });
  assert.strictEqual(may.total.aTexto(), '26.00');
  assert.strictEqual(may.clienteId, 5);
});

test('RN-30: la botella de 1 L descuenta 2 unidades de stock por cada una vendida', () => {
  const v = factory.crearVenta({ canal: 'LOCAL', metodoPago: 'YAPE', usuarioId: 1, items: [{ producto: prod(1, { unidades_por_venta: 2 }), cantidad: 3 }] });
  assert.strictEqual(v.lineas[0].unidadesStock, 6);
});

test('RN-04: delivery agrega la línea ENVIO gravada, y sin costo no agrega línea', () => {
  const base = { canal: 'DELIVERY', metodoPago: 'YAPE', usuarioId: 1, cliente: { id: 1 }, items: [{ producto: prod(1), cantidad: 1 }], productoEnvio: envio };
  const v = factory.crearVenta({ ...base, entrega: { direccion: 'x', costoEnvio: Dinero.de('3.50') } });
  assert.strictEqual(v.lineas.length, 2);
  assert.deepStrictEqual([v.lineas[1].codigo, v.lineas[1].controlaStock, v.lineas[1].afectacionIgv, v.total.aTexto()], ['ENVIO', false, 'GRAVADO', '13.50']);
  const g = factory.crearVenta({ ...base, entrega: { direccion: 'x', costoEnvio: Dinero.cero() } });
  assert.strictEqual(g.lineas.length, 1);
});

test('RN-26: el desglose del IGV separa gravado, exonerado e inafecto y siempre suma el total', () => {
  const l = (afectacionIgv, s) => ({ afectacionIgv, subtotal: Dinero.de(s) });
  const d = desglosarTotales([l('GRAVADO', '11.80'), l('EXONERADO', '5.00'), l('INAFECTO', '2.00')]);
  assert.deepStrictEqual([d.opGravada, d.igv, d.opExonerada, d.opInafecta, d.total].map(String), ['10.00', '1.80', '5.00', '2.00', '18.80']);
  for (let c = 1; c <= 5000; c += 7) { // la suma de las partes nunca difiere del total
    const t = Dinero.deCentimos(c); const x = desglosarTotales([{ afectacionIgv: 'GRAVADO', subtotal: t }]);
    assert.ok(x.opGravada.sumar(x.igv).igual(t));
  }
});

test('doble envío: la misma clave y los mismos datos ejecutan una sola vez; si falla, se puede reintentar', async () => {
  const idem = new Idempotencia();
  let n = 0;
  const op = async () => { n += 1; await new Promise((r) => setTimeout(r, 10)); return { n }; };
  const [a, b] = await Promise.all([idem.ejecutar(1, 'k', 'h1', op), idem.ejecutar(1, 'k', 'h1', op)]);
  assert.strictEqual(n, 1); assert.strictEqual(a.repetida, false); assert.strictEqual(b.repetida, true); assert.strictEqual(b.resultado.n, 1);
  assert.strictEqual((await idem.ejecutar(2, 'k', 'h1', op)).repetida, false); // otro usuario: otra operación
  await assert.rejects(idem.ejecutar(1, 'f', 'h1', async () => { throw new Error('x'); }));
  assert.strictEqual((await idem.ejecutar(1, 'f', 'h1', async () => 7)).resultado, 7);
  assert.strictEqual((await idem.ejecutar(1, undefined, 'h1', op)).repetida, false); // sin clave: siempre ejecuta
});

test('la misma clave con otros datos es un conflicto 409 y no ejecuta nada', async () => {
  const idem = new Idempotencia();
  let n = 0;
  await idem.ejecutar(1, 'clave-1', 'datos-A', async () => { n += 1; });
  await assert.rejects(idem.ejecutar(1, 'clave-1', 'datos-B', async () => { n += 1; }), (e) => e.codigo === 'OPERACION_DUPLICADA' && e.estado === 409);
  assert.strictEqual(n, 1);
});

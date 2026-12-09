'use strict';
// S28: pruebas de los patrones del sistema: Strategy (precio por canal), Factory (VentaFactory) y Adapter (EmisorPSE).
const test = require('node:test');
const assert = require('node:assert');
const Dinero = require('../../backend/src/core/domain/valores/Dinero');
const { PrecioMinorista, PrecioMayorista, estrategiaPorCanal } = require('../../backend/src/core/domain/precios');
const VentaFactory = require('../../backend/src/core/domain/factories/VentaFactory');
const EmisorPSE = require('../../backend/src/infrastructure/facturacion/EmisorPSE');

const prod = (o = {}) => ({ id: 1, codigo: 'P1', nombre: 'Yogurt', presentacion: 'litro', precio_unitario: '10.00', precio_mayorista: '8.00', afectacion_igv: 'GRAVADO', controla_stock: true, unidades_por_venta: 1, ...o });
const ENVIO = { id: 99, codigo: 'ENVIO', nombre: 'Servicio de delivery', presentacion: 'servicio', afectacion_igv: 'GRAVADO' };

test('TC-28-01 Strategy: local y delivery usan el precio unitario (RN-06)', () => {
  assert.strictEqual(estrategiaPorCanal.LOCAL.precioPara(prod()).aTexto(), '10.00');
  assert.strictEqual(estrategiaPorCanal.DELIVERY.precioPara(prod()).aTexto(), '10.00');
});

test('TC-28-02 Strategy: mayorista usa el precio mayorista y, si no lo tiene, el unitario', () => {
  assert.strictEqual(estrategiaPorCanal.MAYORISTA.precioPara(prod()).aTexto(), '8.00');
  assert.strictEqual(estrategiaPorCanal.MAYORISTA.precioPara(prod({ precio_mayorista: null })).aTexto(), '10.00');
});

test('TC-28-03 Strategy abierta a extensión: una política nueva cambia el precio sin modificar VentaFactory', () => {
  class Descuento10 { precioPara(p) { return Dinero.de(p.precio_unitario).por(1).restar(Dinero.de('1.00')); } } // política de ejemplo solo para la prueba
  const f = new VentaFactory({ ...estrategiaPorCanal, LOCAL: new Descuento10() });
  const v = f.crearVenta({ canal: 'LOCAL', cliente: null, metodoPago: 'EFECTIVO', usuarioId: 1, items: [{ producto: prod(), cantidad: 2 }] });
  assert.strictEqual(v.lineas[0].precioAplicado.aTexto(), '9.00');
  assert.strictEqual(v.total.aTexto(), '18.00');
  assert.ok(new VentaFactory().estrategias.LOCAL instanceof PrecioMinorista);
  assert.ok(new VentaFactory().estrategias.MAYORISTA instanceof PrecioMayorista);
});

test('TC-28-04 Factory: delivery agrega la línea de envío gravada; sin costo de envío no hay línea', () => {
  const f = new VentaFactory();
  const base = { canal: 'DELIVERY', cliente: { id: 5 }, metodoPago: 'YAPE', usuarioId: 1, items: [{ producto: prod(), cantidad: 1 }], productoEnvio: ENVIO };
  const con = f.crearVenta({ ...base, entrega: { direccion: 'Jr. Demo 1', costoEnvio: Dinero.de('2.50') } });
  assert.strictEqual(con.lineas.length, 2);
  assert.strictEqual(con.lineas[1].codigo, 'ENVIO');
  assert.strictEqual(con.total.aTexto(), '12.50');
  const sin = f.crearVenta({ ...base, entrega: { direccion: 'Jr. Demo 1', costoEnvio: Dinero.cero() } });
  assert.strictEqual(sin.lineas.length, 1);
  assert.strictEqual(sin.total.aTexto(), '10.00');
});

function fetchFalso(respuesta, registro = []) {
  return async (url, opciones) => { registro.push({ url, opciones }); return respuesta; };
}
const resp = (status, cuerpo) => ({ ok: status >= 200 && status < 300, status, json: async () => cuerpo });

test('TC-28-05 Adapter: EmisorPSE traduce el comprobante a la solicitud del proveedor y su respuesta aceptada al contrato', async () => {
  const llamadas = [];
  const e = new EmisorPSE({ url: 'https://pse.ejemplo.pe/api', token: 'tok-demo', fetchFn: fetchFalso(resp(200, { aceptado: true, codigo: 0, mensaje: 'ok', hash: 'h1', urlPdf: 'p', urlXml: 'x' }), llamadas) });
  const r = await e.emitir({ numero: 'B001-1', total: '10.00' });
  assert.strictEqual(llamadas.length, 1);
  assert.strictEqual(llamadas[0].url, 'https://pse.ejemplo.pe/api');
  assert.strictEqual(llamadas[0].opciones.method, 'POST');
  assert.strictEqual(llamadas[0].opciones.headers.authorization, 'Bearer tok-demo');
  assert.deepStrictEqual(JSON.parse(llamadas[0].opciones.body), { numero: 'B001-1', total: '10.00' });
  assert.deepStrictEqual(r, { estado: 'ACEPTADO', codigo: '0', mensaje: 'ok', hash: 'h1', urlPdf: 'p', urlXml: 'x' });
});

test('TC-28-06 Adapter: respuesta no aceptada se traduce a RECHAZADO y los datos ausentes quedan en null', async () => {
  const e = new EmisorPSE({ url: 'https://pse.ejemplo.pe/api', token: 't', fetchFn: fetchFalso(resp(200, { aceptado: false, codigo: 2335, mensaje: 'RUC inválido' })) });
  const r = await e.emitir({});
  assert.deepStrictEqual(r, { estado: 'RECHAZADO', codigo: '2335', mensaje: 'RUC inválido', hash: null, urlPdf: null, urlXml: null });
});

test('TC-28-07 Adapter: un fallo 5xx o de red lanza error (el comprobante queda pendiente de reenvío, RN-25)', async () => {
  const e5 = new EmisorPSE({ url: 'https://pse.ejemplo.pe/api', token: 't', fetchFn: fetchFalso(resp(503, {})) });
  await assert.rejects(e5.emitir({}), /503/);
  const eRed = new EmisorPSE({ url: 'https://pse.ejemplo.pe/api', token: 't', fetchFn: async () => { throw new Error('sin conexión'); } });
  await assert.rejects(eRed.emitir({}), /sin conexión/);
});

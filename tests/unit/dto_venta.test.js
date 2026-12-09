'use strict';
// S29: DTO de entrada, comando del caso de uso y validación en tres niveles. Pruebas TC-29-xx.
const test = require('node:test');
const assert = require('node:assert');
const RegistrarVentaRequest = require('../../backend/src/api/dto/RegistrarVentaRequest');
const RegistrarVentaComando = require('../../backend/src/core/application/commands/RegistrarVentaComando');
const { ValidacionError } = require('../../backend/src/core/domain/errors/errores');
const { montarApi } = require('../fakes/montarApi');

const valido = () => ({ canal: 'LOCAL', metodoPago: 'YAPE', items: [{ productoId: 1, cantidad: 2 }] });
const errores = (cuerpo) => { try { RegistrarVentaRequest.desde(cuerpo); return []; } catch (e) { assert.ok(e instanceof ValidacionError); return e.detalles; } };
const campos = (cuerpo) => errores(cuerpo).map((d) => d.campo);

test('TC-29-01 un cuerpo válido produce el DTO y el comando inmutable', () => {
  const dto = RegistrarVentaRequest.desde(valido());
  assert.ok(Object.isFrozen(dto));
  const cmd = dto.aComando();
  assert.ok(cmd instanceof RegistrarVentaComando && Object.isFrozen(cmd) && Object.isFrozen(cmd.items) && Object.isFrozen(cmd.items[0]));
  assert.deepStrictEqual([cmd.canal, cmd.metodoPago, cmd.items[0].cantidad], ['LOCAL', 'YAPE', 2]);
  assert.throws(() => { 'use strict'; cmd.canal = 'DELIVERY'; }, TypeError);
});

test('TC-29-02 campos obligatorios ausentes: 422 con todos los campos a la vez', () => {
  assert.deepStrictEqual(campos({}).sort(), ['canal', 'items', 'metodoPago']);
  assert.deepStrictEqual(campos(null).sort(), ['canal', 'items', 'metodoPago']);
  assert.deepStrictEqual(campos([]).sort(), ['canal', 'items', 'metodoPago']);
});

test('TC-29-03 valores fuera de la lista permitida se rechazan con el campo', () => {
  assert.ok(campos({ ...valido(), canal: 'INTERNET' }).includes('canal'));
  assert.ok(campos({ ...valido(), metodoPago: 'TARJETA' }).includes('metodoPago'));
  assert.ok(campos({ ...valido(), tipoComprobante: 'TICKET' }).includes('tipoComprobante'));
});

test('TC-29-04 cantidades: límites 1 a 9999, solo enteros y como número (no como texto)', () => {
  for (const mala of [0, -1, 10000, 2.5, 'abc', '5', null]) assert.deepStrictEqual(campos({ ...valido(), items: [{ productoId: 1, cantidad: mala }] }), ['items[0].cantidad'], `cantidad ${mala}`);
  for (const buena of [1, 9999]) assert.deepStrictEqual(campos({ ...valido(), items: [{ productoId: 1, cantidad: buena }] }), [], `cantidad ${buena}`);
});

test('TC-29-05 lista de productos: vacía, no es lista o con más de 50 líneas', () => {
  assert.ok(campos({ ...valido(), items: [] }).includes('items'));
  assert.ok(campos({ ...valido(), items: 'x' }).includes('items'));
  assert.ok(campos({ ...valido(), items: Array.from({ length: 51 }, (_, i) => ({ productoId: i + 1, cantidad: 1 })) }).includes('items'));
  assert.deepStrictEqual(campos({ ...valido(), items: Array.from({ length: 50 }, (_, i) => ({ productoId: i + 1, cantidad: 1 })) }), []);
});

test('TC-29-06 entrega: largos máximos y costo con formato de dinero', () => {
  const con = (entrega) => ({ ...valido(), canal: 'DELIVERY', clienteId: 1, entrega });
  assert.deepStrictEqual(campos(con({ direccion: 'ab' })), ['entrega.direccion']);
  assert.deepStrictEqual(campos(con({ direccion: 'x'.repeat(151) })), ['entrega.direccion']);
  assert.deepStrictEqual(campos(con({ direccion: 'Jr. Prueba 123', referencia: 'r'.repeat(121) })), ['entrega.referencia']);
  assert.deepStrictEqual(campos(con({ direccion: 'Jr. Prueba 123', costoEnvio: '3,5' })), ['entrega.costoEnvio']);
  assert.deepStrictEqual(campos(con('texto')), ['entrega']);
  assert.deepStrictEqual(campos(con({ direccion: 'Jr. Prueba 123', costoEnvio: '3.50' })), []);
});

test('TC-29-07 varios errores a la vez, cada uno con mensaje y acción en lenguaje claro', () => {
  const d = errores({ canal: 'X', items: [{ productoId: 0, cantidad: 0 }, { productoId: 1, cantidad: 'a' }] });
  assert.ok(d.length >= 4);
  for (const x of d) { assert.ok(x.mensaje && x.mensaje.length > 5, x.campo); assert.ok(x.accion && x.accion.length > 5, x.campo); }
});

test('TC-29-08 campos de más no pasan al comando (no se puede colar usuarioId ni precios)', () => {
  const cmd = RegistrarVentaRequest.desde({ ...valido(), usuarioId: 99, total: '0.01', items: [{ productoId: 1, cantidad: 1, precio: '0.01' }] }).aComando();
  assert.deepStrictEqual(Object.keys(cmd).sort(), ['canal', 'clienteId', 'entrega', 'items', 'metodoPago', 'tipoComprobante']);
  assert.deepStrictEqual(Object.keys(cmd.items[0]).sort(), ['cantidad', 'productoId']);
  assert.ok(!JSON.stringify(cmd).includes('99') && !JSON.stringify(cmd).includes('0.01'));
});

test('TC-29-09 por HTTP: una solicitud inválida responde 422 y no llega a la aplicación ni a la base', async () => {
  const llamadas = [];
  const ventaService = { registrarVenta: async (c, u) => { llamadas.push([c, u]); return { id: 1 }; } };
  const api = await montarApi({ ventaService });
  try {
    const vend = await api.tokenDe('vend', 'VENDEDOR');
    const r = await api.llamar('POST', '/api/ventas', { token: vend, cuerpo: { canal: 'LOCAL', metodoPago: 'YAPE', items: [{ productoId: 1, cantidad: 0 }] } });
    assert.strictEqual(r.estado, 422);
    assert.strictEqual(r.cuerpo.status, 422);
    assert.strictEqual(r.cuerpo.errors[0].campo, 'items[0].cantidad');
    assert.strictEqual(llamadas.length, 0, 'no se llamó al caso de uso');
    const ok = await api.llamar('POST', '/api/ventas', { token: vend, cuerpo: { ...valido(), usuarioId: 12345 } });
    assert.strictEqual(ok.estado, 201);
    assert.strictEqual(llamadas.length, 1);
    assert.ok(llamadas[0][0] instanceof RegistrarVentaComando);
    assert.notStrictEqual(llamadas[0][1].id, 12345, 'el usuario sale del token, no del cuerpo');
  } finally { api.cerrar(); }
});

test('TC-29-10 por HTTP: JSON mal formado es 400, regla de negocio 409 y fallo de una dependencia 500 sin detalles internos', async () => {
  const { ReglaNegocioError } = require('../../backend/src/core/domain/errors/errores');
  let modo = 'regla';
  const ventaService = { registrarVenta: async () => { throw modo === 'regla' ? new ReglaNegocioError('El cliente es obligatorio.', 'Elija un cliente.') : new Error('connect ECONNREFUSED 10.0.0.5:5432 password=secreto'); } };
  const api = await montarApi({ ventaService });
  try {
    const vend = await api.tokenDe('vend', 'VENDEDOR');
    const cuerpo = valido();
    const malo = await fetch(`${api.base}/api/ventas`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${vend}` }, body: '{"canal": ' });
    assert.strictEqual(malo.status, 400);
    assert.strictEqual((await malo.json()).codigo, 'JSON_INVALIDO');
    const regla = await api.llamar('POST', '/api/ventas', { token: vend, cuerpo });
    assert.strictEqual(regla.estado, 409);
    assert.strictEqual(regla.cuerpo.codigo, 'REGLA_NEGOCIO');
    modo = 'caida';
    const caida = await api.llamar('POST', '/api/ventas', { token: vend, cuerpo });
    assert.strictEqual(caida.estado, 500);
    assert.strictEqual(caida.cuerpo.codigo, 'ERROR_INTERNO');
    assert.doesNotMatch(JSON.stringify(caida.cuerpo), /ECONNREFUSED|10\.0\.0\.5|secreto|password/);
    assert.ok(caida.cuerpo.idOperacion, 'trae el idOperacion para ubicarlo en el registro');
  } finally { api.cerrar(); }
});

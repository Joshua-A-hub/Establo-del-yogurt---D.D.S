'use strict';
const test = require('node:test');
const assert = require('node:assert');
const AppError = require('../../backend/src/core/domain/errors/AppError');
const { describir, codigosBase } = require('../../backend/src/core/domain/errors/catalogo');
const { manejadorErrores } = require('../../backend/src/api/middlewares/error.middleware');

function respuestaFalsa() {
  return { estado: null, cuerpo: null, tipo: null, status(s) { this.estado = s; return this; }, type(t) { this.tipo = t; return this; }, json(c) { this.cuerpo = c; return this; } };
}

test('todo error del catálogo tiene mensaje y acción en español', () => {
  for (const [codigo, def] of Object.entries(codigosBase)) {
    assert.ok(def.mensaje.length > 5, codigo);
    assert.ok(def.accion.length > 5, codigo);
    assert.ok(!/error \d{3}|exception|stack/i.test(def.mensaje + def.accion), codigo);
  }
});

test('describir rellena parámetros de la plantilla', () => {
  const d = describir('CAMPO_OBLIGATORIO', { etiqueta: 'el nombre del cliente' });
  assert.match(d.mensaje, /el nombre del cliente/);
});

test('un AppError responde con el formato {codigo, mensaje, accion, campo}', () => {
  const res = respuestaFalsa();
  manejadorErrores({ error() {} })(new AppError('CAMPO_OBLIGATORIO', { campo: 'nombre', params: { etiqueta: 'el nombre' } }), { idOperacion: 'x' }, res);
  assert.strictEqual(res.estado, 422);
  assert.strictEqual(res.cuerpo.error.codigo, 'CAMPO_OBLIGATORIO');
  assert.strictEqual(res.cuerpo.error.campo, 'nombre');
  assert.ok(res.cuerpo.error.accion);
});

test('un fallo inesperado no filtra detalles técnicos', () => {
  const res = respuestaFalsa();
  let registrado = false;
  manejadorErrores({ error() { registrado = true; } })(new Error('connection refused 10.0.0.5'), { idOperacion: 'x' }, res);
  assert.strictEqual(res.estado, 500);
  assert.ok(registrado);
  assert.doesNotMatch(JSON.stringify(res.cuerpo), /10\.0\.0\.5|connection/);
});

test('TC-26-01 el error sigue RFC 9457 (problem+json) y conserva el objeto "error" del navegador', () => {
  const res = respuestaFalsa();
  manejadorErrores({ error() {} })(new AppError('STOCK_INSUFICIENTE', { campo: 'cantidad', params: { producto: 'Yogurt 1 L', disponible: 2, pedido: 5 } }), { idOperacion: '3f2b8c1e-0000-4000-8000-000000000001' }, res);
  assert.strictEqual(res.estado, 409);
  assert.strictEqual(res.tipo, 'application/problem+json');
  const c = res.cuerpo;
  assert.strictEqual(c.type, 'urn:establo:error:STOCK_INSUFICIENTE');
  assert.strictEqual(c.title, 'Stock insuficiente');
  assert.strictEqual(c.status, 409);
  assert.match(c.detail, /quedan 2 y se piden 5/);
  assert.strictEqual(c.instance, 'urn:uuid:3f2b8c1e-0000-4000-8000-000000000001');
  assert.strictEqual(c.codigo, 'STOCK_INSUFICIENTE');
  assert.strictEqual(c.error.codigo, 'STOCK_INSUFICIENTE'); // compatibilidad con el frontend
  assert.strictEqual(c.error.campo, 'cantidad');
});

test('TC-26-02 los errores de validación llevan la lista completa en "errors" y en error.detalles', () => {
  const res = respuestaFalsa();
  const detalles = [{ campo: 'a', mensaje: 'x', accion: 'y' }, { campo: 'b', mensaje: 'z', accion: 'w' }];
  manejadorErrores({ error() {} })(new AppError('DATOS_INVALIDOS', { detalles }), { idOperacion: 'x' }, res);
  assert.strictEqual(res.estado, 422);
  assert.deepStrictEqual(res.cuerpo.errors, detalles);
  assert.deepStrictEqual(res.cuerpo.error.detalles, detalles);
});

test('TC-26-03 todo código del catálogo tiene título y su estado HTTP es de error', () => {
  const { titulo } = require('../../backend/src/core/domain/errors/catalogo');
  for (const [codigo, def] of Object.entries(codigosBase)) {
    assert.ok(titulo(codigo) && titulo(codigo) !== 'Error interno' || codigo === 'ERROR_INTERNO', `${codigo} sin título`);
    assert.ok(def.estado >= 400 && def.estado < 600, codigo);
  }
});

test('TC-26-04 un fallo inesperado no filtra detalles en ninguno de los campos RFC 9457', () => {
  const res = respuestaFalsa();
  manejadorErrores({ error() {} })(new Error('password=secreto host=10.0.0.5'), { idOperacion: 'x' }, res);
  assert.strictEqual(res.cuerpo.status, 500);
  assert.doesNotMatch(JSON.stringify(res.cuerpo), /secreto|10\.0\.0\.5/);
});

test('TC-26-12 un fallo de conexión con la base responde 503 sin detalles técnicos; un error de programa sigue siendo 500', () => {
  for (const e of [Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432 password=secreto'), { code: 'ECONNREFUSED' }),
    Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' }), Object.assign(new Error('getaddrinfo EAI_AGAIN db'), { code: 'EAI_AGAIN' }), new Error('Connection terminated unexpectedly')]) {
    const res = respuestaFalsa();
    manejadorErrores({ error() {} })(e, { idOperacion: 'x' }, res);
    assert.strictEqual(res.estado, 503);
    assert.strictEqual(res.cuerpo.codigo, 'SERVICIO_NO_DISPONIBLE');
    assert.doesNotMatch(JSON.stringify(res.cuerpo), /secreto|10\.0\.0\.5|ECONNREFUSED/);
  }
  const res = respuestaFalsa();
  manejadorErrores({ error() {} })(new TypeError('x is not a function'), { idOperacion: 'x' }, res);
  assert.strictEqual(res.estado, 500);
});

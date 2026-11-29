'use strict';
const test = require('node:test');
const assert = require('node:assert');
const AppError = require('../../backend/src/core/domain/errors/AppError');
const { describir, codigosBase } = require('../../backend/src/core/domain/errors/catalogo');
const { manejadorErrores } = require('../../backend/src/api/middlewares/error.middleware');

function respuestaFalsa() {
  return { estado: null, cuerpo: null, status(s) { this.estado = s; return this; }, json(c) { this.cuerpo = c; return this; } };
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

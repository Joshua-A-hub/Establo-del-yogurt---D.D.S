'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { validarObjeto } = require('../../backend/src/api/middlewares/validacion.middleware');
const { esDNI, esRUC } = require('../../backend/src/core/domain/valores/documentos');
const { StockInsuficienteError, NoEncontradoError, ValidacionError } = require('../../backend/src/core/domain/errors/errores');
const { describir } = require('../../backend/src/core/domain/errors/catalogo');

test('DNI: exactamente 8 dígitos', () => {
  assert.ok(esDNI('12345678'));
  for (const m of ['1234567', '123456789', 'abcdefgh', '']) assert.ok(!esDNI(m), m);
});
test('RUC: acepta uno válido y rechaza dígito verificador o prefijo erróneos', () => {
  assert.ok(esRUC('20100070970'));
  assert.ok(!esRUC('20100070971'));
  assert.ok(!esRUC('30100070970'));
  assert.ok(!esRUC('2010007097'));
});
const esquema = {
  nombre: { tipo: 'texto', obligatorio: true, etiqueta: 'el nombre', min: 2, max: 80 },
  dni: { tipo: 'dni', etiqueta: 'el DNI' },
  correo: { tipo: 'correo', etiqueta: 'el correo' },
  precio: { tipo: 'dinero', obligatorio: true, etiqueta: 'el precio' },
};
test('devuelve todos los errores juntos, cada uno con campo y qué hacer', () => {
  try { validarObjeto({ dni: '123', correo: 'x', precio: '1.234' }, esquema); assert.fail('debía fallar'); }
  catch (e) {
    assert.ok(e instanceof ValidacionError);
    assert.deepStrictEqual(e.detalles.map((d) => d.campo), ['nombre', 'dni', 'correo', 'precio']);
    for (const d of e.detalles) { assert.ok(d.mensaje && d.accion, d.campo); assert.ok(!/undefined/.test(d.mensaje + d.accion)); }
    assert.strictEqual(e.estado, 422);
  }
});
test('datos correctos: devuelve solo los campos del esquema, recortados', () => {
  const r = validarObjeto({ nombre: '  Ana  ', precio: '5.50', extra: 'x' }, esquema);
  assert.deepStrictEqual(r, { nombre: 'Ana', precio: '5.50' });
});
test('cuerpo ausente: reporta los obligatorios, sin romperse', () => {
  assert.throws(() => validarObjeto(undefined, esquema), ValidacionError);
});
test('errores del negocio traen su mensaje completo', () => {
  const e = new StockInsuficienteError({ producto: 'Yogurt fresa 1 L', disponible: 3, pedido: 5 });
  assert.strictEqual(e.estado, 409);
  const d = describir(e.codigo, e.params);
  assert.match(d.mensaje, /Yogurt fresa 1 L.*3.*5/);
  assert.strictEqual(new NoEncontradoError('el cliente').estado, 404);
});

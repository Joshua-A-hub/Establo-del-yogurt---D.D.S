'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Cantidad = require('../../backend/src/core/domain/valores/Cantidad');

test('Cantidad: lectura y formato con 3 decimales', () => {
  assert.strictEqual(Cantidad.de('12.5', 'c').aTexto(), '12.500');
  assert.strictEqual(Cantidad.de(3, 'c').aTexto(), '3.000');
  assert.strictEqual(Cantidad.deBD('0.250').aTexto(), '0.250');
});
test('Cantidad: aritmética exacta (0.1 + 0.2 = 0.3)', () => {
  assert.strictEqual(Cantidad.de('0.1', 'c').sumar(Cantidad.de('0.2', 'c')).aTexto(), '0.300');
  assert.strictEqual(Cantidad.de('2', 'c').negar().aTexto(), '-2.000');
  assert.strictEqual(Cantidad.de('1.5', 'c').comparar(Cantidad.de('1.499', 'c')), 1);
});
test('Cantidad: rechaza negativos, más de 3 decimales, notación científica y texto', () => {
  for (const malo of ['-1', '1.2345', '1e3', 'abc', '', null, '1,5']) assert.throws(() => Cantidad.de(malo, 'c'), (e) => e.codigo === 'CANTIDAD_INVALIDA' || e.code === 'CANTIDAD_INVALIDA' || /CANTIDAD/.test(JSON.stringify(e) + e.message), `debía rechazar ${malo}`);
  assert.strictEqual(Cantidad.de('-1.5', 'c', { permiteNegativa: true }).esNegativa(), true);
  assert.ok(Cantidad.cero().esCero());
});

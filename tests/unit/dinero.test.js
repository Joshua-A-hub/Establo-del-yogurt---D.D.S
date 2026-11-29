'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Dinero = require('../../backend/src/core/domain/valores/Dinero');

test('suma exacta: 0.10 + 0.20 es 0.30 (sin error de decimales)', () => {
  assert.strictEqual(Dinero.de('0.10').sumar(Dinero.de('0.20')).aTexto(), '0.30');
});
test('de() acepta número, texto y enteros; rechaza más de 2 decimales y basura', () => {
  assert.strictEqual(Dinero.de(12.5).aTexto(), '12.50');
  assert.strictEqual(Dinero.de('7').aTexto(), '7.00');
  for (const mal of ['12.345', 'abc', '', null, '1,5', '--3']) assert.throws(() => Dinero.de(mal), (e) => e.codigo === 'MONTO_INVALIDO', String(mal));
});
test('por(cantidad) multiplica y redondea al céntimo', () => {
  assert.strictEqual(Dinero.de('5.55').por(3).aTexto(), '16.65');
  assert.strictEqual(Dinero.de('5.55').por('1.5').aTexto(), '8.33'); // 8.325 -> 8.33
  assert.throws(() => Dinero.de('1').por('abc'), (e) => e.codigo === 'CANTIDAD_INVALIDA');
});
test('desglose de IGV incluido: base + igv == total siempre', () => {
  const d = Dinero.de('118.00').desglosarIGV();
  assert.strictEqual(d.base.aTexto(), '100.00');
  assert.strictEqual(d.igv.aTexto(), '18.00');
  for (let c = 1; c <= 5000; c++) {
    const t = Dinero.deCentimos(c); const x = t.desglosarIGV();
    assert.ok(x.base.sumar(x.igv).igual(t), `falla en ${c}`);
  }
});
test('desglose de un precio real: S/ 5.55 -> base 4.70, IGV 0.85', () => {
  const d = Dinero.de('5.55').desglosarIGV();
  assert.strictEqual(d.base.aTexto(), '4.70');
  assert.strictEqual(d.igv.aTexto(), '0.85');
});
test('redondeo de efectivo: hacia abajo al múltiplo de 0.10 (5.55 -> 5.50)', () => {
  assert.strictEqual(Dinero.de('5.55').redondearEfectivo().aTexto(), '5.50');
  assert.strictEqual(Dinero.de('5.50').redondearEfectivo().aTexto(), '5.50');
  assert.strictEqual(Dinero.de('5.59').redondearEfectivo().aTexto(), '5.50');
});
test('es inmutable y compara', () => {
  const a = Dinero.de('3.00'); a.sumar(Dinero.de('1.00'));
  assert.strictEqual(a.aTexto(), '3.00');
  assert.strictEqual(a.comparar(Dinero.de('4')), -1);
  assert.strictEqual(JSON.stringify({ m: a }), '{"m":"3.00"}');
  assert.strictEqual(Dinero.de('-2.5').aTexto(), '-2.50');
});

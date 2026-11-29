'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { cargarConfig } = require('../../backend/src/config/config');

test('falla con un mensaje claro si falta una variable obligatoria', () => {
  const copia = { ...process.env };
  delete process.env.DB_NAME;
  try { assert.throws(() => cargarConfig(), /DB_NAME/); } finally { process.env = copia; }
});

test('usa valores por defecto para puerto y emisor', () => {
  Object.assign(process.env, { DB_NAME: 'x', DB_USER: 'u', DB_PASSWORD: 'p', JWT_SECRET: 'a'.repeat(40) });
  delete process.env.PORT; delete process.env.EMISOR;
  const c = cargarConfig();
  assert.strictEqual(c.puerto, 3000);
  assert.strictEqual(c.emisor, 'simulado');
  assert.strictEqual(c.jwtExpiraHoras, 8);
  assert.strictEqual(c.adminInicial, null);
});

test('la migración no exige JWT_SECRET (solo datos de la base)', () => {
  const copia = { ...process.env };
  delete process.env.JWT_SECRET;
  Object.assign(process.env, { DB_NAME: 'x', DB_USER: 'u', DB_PASSWORD: 'p' });
  try {
    const { cargarConfigBD } = require('../../backend/src/config/config');
    assert.strictEqual(cargarConfigBD().database, 'x');
  } finally { process.env = copia; }
});

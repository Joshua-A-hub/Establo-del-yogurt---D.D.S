'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { crearApp } = require('../../backend/src/api/app');

async function conServidor(pool, fn) {
  const app = crearApp({ pool }, { log: { error() {} } });
  const s = app.listen(0);
  try { await fn(`http://127.0.0.1:${s.address().port}`); } finally { s.close(); }
}

test('GET /api/salud responde ok con base de datos disponible', async () => {
  await conServidor({ query: async () => ({}) }, async (base) => {
    const r = await fetch(`${base}/api/salud`);
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(await r.json(), { estado: 'ok', baseDeDatos: 'ok' });
  });
});

test('GET /api/salud responde 503 con mensaje claro si la base falla', async () => {
  await conServidor({ query: async () => { throw new Error('boom'); } }, async (base) => {
    const r = await fetch(`${base}/api/salud`);
    assert.strictEqual(r.status, 503);
    assert.strictEqual((await r.json()).error.codigo, 'SERVICIO_NO_DISPONIBLE');
  });
});

test('una ruta inexistente devuelve el formato de error estándar', async () => {
  await conServidor({ query: async () => ({}) }, async (base) => {
    const r = await fetch(`${base}/api/nada`);
    assert.strictEqual(r.status, 404);
    const j = await r.json();
    assert.strictEqual(j.error.codigo, 'RUTA_NO_ENCONTRADA');
    assert.ok(j.error.idOperacion);
  });
});

test('JSON mal formado devuelve JSON_INVALIDO', async () => {
  await conServidor({ query: async () => ({}) }, async (base) => {
    const r = await fetch(`${base}/api/salud`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{mal' });
    assert.strictEqual(r.status, 400);
    assert.strictEqual((await r.json()).error.codigo, 'JSON_INVALIDO');
  });
});

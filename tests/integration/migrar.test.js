'use strict';
// Requiere PostgreSQL con las variables TEST_DB_* (si faltan, se omite).
const test = require('node:test');
const assert = require('node:assert');
const { crearPoolPostgres } = require('../../backend/src/infrastructure/database/connection');
const { migrar } = require('../../backend/src/migrar');

const cfg = process.env.TEST_DB_NAME && {
  host: process.env.TEST_DB_HOST || 'localhost', port: Number(process.env.TEST_DB_PORT || 5432),
  database: process.env.TEST_DB_NAME, user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD,
};

test('migrar aplica el esquema, es idempotente y queda registrado', { skip: !cfg && 'sin TEST_DB_*' }, async () => {
  const pool = crearPoolPostgres(cfg, { max: 1 });
  try {
    const silencio = () => {};
    await migrar(pool, { log: silencio });
    await migrar(pool, { log: silencio }); // segunda vez: no debe repetir nada
    const t = await pool.query("SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'");
    assert.strictEqual(t.rows[0].n, 16); // 15 del dominio + idempotencia (migración 006)
    const v = await pool.query('SELECT count(*)::int n FROM migracion.version_esquema');
    assert.ok(v.rows[0].n >= 2);
  } finally { await pool.end(); }
});

'use strict';
// Requiere PostgreSQL con el esquema aplicado y TEST_DB_* (si faltan, se omite).
const test = require('node:test');
const assert = require('node:assert');
const { crearPoolPostgres } = require('../../backend/src/infrastructure/database/connection');
const PostgresUsuarioRepository = require('../../backend/src/infrastructure/repositories/PostgresUsuarioRepository');
const PasswordService = require('../../backend/src/infrastructure/auth/PasswordService');
const crearAdminInicial = require('../../backend/src/infrastructure/auth/crearAdminInicial');

const cfg = process.env.TEST_DB_NAME && {
  host: process.env.TEST_DB_HOST || 'localhost', port: Number(process.env.TEST_DB_PORT || 5432),
  database: process.env.TEST_DB_NAME, user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD,
};

test('repositorio de usuarios sobre PostgreSQL y administrador inicial', { skip: !cfg && 'sin TEST_DB_*' }, async () => {
  const pool = crearPoolPostgres(cfg, { max: 2 });
  try {
    const repo = new PostgresUsuarioRepository(pool);
    const hasher = new PasswordService({ costo: 4 });
    await pool.query("DELETE FROM usuario WHERE nombre_usuario LIKE 'zz_test%'");
    const u = await repo.crear({ nombre: 'Prueba', nombreUsuario: 'zz_test1', claveHash: await hasher.cifrar('Abc12345'), rol: 'VENDEDOR' });
    assert.strictEqual(u.rol, 'VENDEDOR'); assert.strictEqual(u.versionSesion, 0);
    const h = await repo.buscarPorNombreUsuario('ZZ_TEST1');
    assert.ok(await hasher.verificar('Abc12345', h.claveHash));
    assert.ok(h.claveHash.length === 60 && h.claveHash.startsWith('$2'));
    await repo.incrementarVersionSesion(u.id);
    assert.strictEqual((await repo.buscarPorId(u.id)).versionSesion, 1);
    assert.strictEqual(await repo.buscarPorNombreUsuario("x' OR '1'='1"), null); // parámetros: sin inyección
    // administrador inicial: solo si no hay uno activo
    const hayAdmin = await repo.existeRol('ADMINISTRADOR');
    const creado = await crearAdminInicial({ usuarios: repo, hasher, adminInicial: { nombreUsuario: 'zz_testadmin', clave: 'Abc12345', nombre: 'Adm' }, log() {} });
    assert.strictEqual(creado, !hayAdmin);
    await pool.query("DELETE FROM usuario WHERE nombre_usuario LIKE 'zz_test%'");
  } finally { await pool.end(); }
});

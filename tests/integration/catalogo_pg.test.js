'use strict';
// Requiere PostgreSQL con el esquema aplicado y TEST_DB_* (si faltan, se omite).
const test = require('node:test');
const assert = require('node:assert');
const { montarApi } = require('../fakes/montarApi');
const { crearPoolPostgres } = require('../../backend/src/infrastructure/database/connection');
const PostgresCategoriaRepository = require('../../backend/src/infrastructure/repositories/PostgresCategoriaRepository');
const PostgresProductoRepository = require('../../backend/src/infrastructure/repositories/PostgresProductoRepository');
const PostgresClienteRepository = require('../../backend/src/infrastructure/repositories/PostgresClienteRepository');
const crearDatosBase = require('../../backend/src/infrastructure/auth/crearDatosBase');

const cfg = process.env.TEST_DB_NAME && {
  host: process.env.TEST_DB_HOST || 'localhost', port: Number(process.env.TEST_DB_PORT || 5432),
  database: process.env.TEST_DB_NAME, user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD,
};

test('catálogo y clientes sobre PostgreSQL (restricciones reales del esquema)', { skip: !cfg && 'sin TEST_DB_*' }, async () => {
  const pool = crearPoolPostgres(cfg, { max: 2 });
  const limpiar = async () => {
    await pool.query("DELETE FROM cliente WHERE nombre LIKE 'zz_%'");
    await pool.query("DELETE FROM producto WHERE codigo LIKE 'ZZ-%'");
    await pool.query("DELETE FROM categoria WHERE nombre LIKE 'zz_%'");
  };
  await limpiar();
  const categorias = new PostgresCategoriaRepository(pool);
  const api = await montarApi({ catalogo: { categorias, productos: new PostgresProductoRepository(pool), clientes: new PostgresClienteRepository(pool) } });
  try {
    const admin = await api.tokenDe('admin', 'ADMINISTRADOR');
    const llamar = (m, r, cuerpo) => api.llamar(m, r, { token: admin, cuerpo });

    const cat = (await llamar('POST', '/api/categorias', { nombre: 'zz_Yogures', descripcion: 'prueba' })).cuerpo;
    assert.ok(cat.id);
    assert.strictEqual((await llamar('POST', '/api/categorias', { nombre: 'ZZ_YOGURES' })).estado, 409);

    const p = await llamar('POST', '/api/productos', { codigo: 'zz-fre-1', nombre: 'Yogur fresa', presentacion: 'vaso', categoriaId: cat.id, precioUnitario: '8.5', precioMayorista: '7.50', unidadesPorVenta: 2, stockMinimo: 5 });
    assert.strictEqual(p.estado, 201);
    assert.deepStrictEqual([p.cuerpo.codigo, p.cuerpo.precioUnitario, p.cuerpo.precioMayorista, p.cuerpo.unidadesPorVenta, p.cuerpo.categoria], ['ZZ-FRE-1', '8.50', '7.50', 2, 'zz_Yogures']);
    assert.strictEqual((await llamar('POST', '/api/productos', { codigo: 'ZZ-FRE-1', nombre: 'x1', presentacion: 'v', categoriaId: cat.id, precioUnitario: '1' })).cuerpo.error.codigo, 'CODIGO_DUPLICADO');
    const lista = (await llamar('GET', '/api/productos?q=fresa&categoria=' + cat.id)).cuerpo.productos;
    assert.strictEqual(lista.length, 1);
    assert.strictEqual((await llamar('GET', '/api/productos?q=%25')).cuerpo.productos.filter((x) => x.codigo.startsWith('ZZ-')).length, 0); // el % se trata como texto, no comodín
    assert.strictEqual((await llamar('GET', "/api/productos?q=' OR 1=1 --")).cuerpo.productos.length, 0); // sin inyección
    assert.strictEqual((await llamar('DELETE', '/api/categorias/' + cat.id)).estado, 409);
    assert.strictEqual((await llamar('DELETE', '/api/productos/' + p.cuerpo.id)).cuerpo.activo, false);
    assert.strictEqual((await llamar('DELETE', '/api/categorias/' + cat.id)).cuerpo.activo, false);
    assert.strictEqual((await llamar('POST', '/api/productos', { codigo: 'ZZ-2', nombre: 'x2', presentacion: 'v', categoriaId: cat.id, precioUnitario: '1' })).estado, 422); // categoría desactivada

    const c1 = await llamar('POST', '/api/clientes', { nombre: 'zz_Ana', tipoDocumento: 'DNI', numeroDocumento: '87654321', telefono: '987654321' });
    assert.strictEqual(c1.estado, 201);
    const dup = await llamar('POST', '/api/clientes', { nombre: 'zz_Otra', tipoDocumento: 'DNI', numeroDocumento: '87654321' });
    assert.strictEqual(dup.cuerpo.error.codigo, 'DOCUMENTO_REGISTRADO');
    assert.strictEqual((await llamar('GET', '/api/clientes?documento=87654321')).cuerpo.clientes[0].nombre, 'zz_Ana');
    const dist = await llamar('POST', '/api/clientes', { nombre: 'zz_Distri', tipo: 'DISTRIBUIDOR', tipoDocumento: 'RUC', numeroDocumento: '20100070970' });
    assert.strictEqual(dist.estado, 201);
    assert.strictEqual((await llamar('DELETE', '/api/clientes/' + c1.cuerpo.id)).cuerpo.activo, false);
    assert.strictEqual((await llamar('GET', '/api/clientes?documento=87654321')).cuerpo.clientes.length, 0);

    // ENVIO: se crea una sola vez
    await pool.query("DELETE FROM producto WHERE codigo = 'ENVIO'");
    assert.strictEqual(await crearDatosBase({ pool, log() {} }), true);
    assert.strictEqual(await crearDatosBase({ pool, log() {} }), false);
    const envio = (await pool.query("SELECT precio_unitario::text p, controla_stock FROM producto WHERE codigo='ENVIO'")).rows[0];
    assert.deepStrictEqual(envio, { p: '3.00', controla_stock: false });
  } finally {
    api.cerrar(); await limpiar(); await pool.end();
  }
});

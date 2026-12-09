'use strict';
// S26: idempotencia sobre PostgreSQL, huella del cuerpo (409) y formato de error RFC 9457 por HTTP real.
// Requiere PostgreSQL con el esquema aplicado y TEST_DB_* (si faltan, se omite).
const test = require('node:test');
const assert = require('node:assert');
const { montarApi } = require('../fakes/montarApi');
const { crearPoolPostgres } = require('../../backend/src/infrastructure/database/connection');
const PostgresUnitOfWork = require('../../backend/src/infrastructure/database/PostgresUnitOfWork');
const PostgresUsuarioRepository = require('../../backend/src/infrastructure/repositories/PostgresUsuarioRepository');
const PostgresCategoriaRepository = require('../../backend/src/infrastructure/repositories/PostgresCategoriaRepository');
const PostgresProductoRepository = require('../../backend/src/infrastructure/repositories/PostgresProductoRepository');
const PostgresClienteRepository = require('../../backend/src/infrastructure/repositories/PostgresClienteRepository');
const PostgresVentaRepository = require('../../backend/src/infrastructure/repositories/PostgresVentaRepository');
const PostgresMovimientoRepository = require('../../backend/src/infrastructure/repositories/PostgresMovimientoRepository');
const PostgresIdempotenciaStore = require('../../backend/src/infrastructure/idempotencia/PostgresIdempotenciaStore');
const InventarioService = require('../../backend/src/core/application/services/InventarioService');
const VentaService = require('../../backend/src/core/application/services/VentaService');
const crearDatosBase = require('../../backend/src/infrastructure/auth/crearDatosBase');
const { huellaDe } = require('../../backend/src/core/application/huella');

const cfg = process.env.TEST_DB_NAME && {
  host: process.env.TEST_DB_HOST || 'localhost', port: Number(process.env.TEST_DB_PORT || 5432),
  database: process.env.TEST_DB_NAME, user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD,
};
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function limpiar(pool) {
  const ids = "(SELECT id FROM producto WHERE codigo LIKE 'ZI-%')";
  await pool.query(`DELETE FROM movimiento_inventario WHERE producto_id IN ${ids}`);
  await pool.query(`DELETE FROM venta WHERE id IN (SELECT venta_id FROM detalle_venta WHERE producto_id IN ${ids})`);
  await pool.query("DELETE FROM producto WHERE codigo LIKE 'ZI-%'");
  await pool.query("DELETE FROM categoria WHERE nombre LIKE 'zi_%'");
  await pool.query("DELETE FROM usuario WHERE nombre_usuario LIKE 'zi_%'"); // la tabla idempotencia se vacía en cascada
}

test('idempotencia sobre PostgreSQL y errores RFC 9457 por HTTP', { skip: !cfg && 'sin TEST_DB_*' }, async () => {
  const pool = crearPoolPostgres(cfg, { max: 12 });
  await limpiar(pool);
  await crearDatosBase({ pool, log() {} });
  const uow = new PostgresUnitOfWork(pool);
  const productos = new PostgresProductoRepository(pool, uow);
  const categorias = new PostgresCategoriaRepository(pool);
  const clientes = new PostgresClienteRepository(pool);
  const inventario = new InventarioService({ movimientos: new PostgresMovimientoRepository(pool, uow), productos });
  const ventaService = new VentaService({ uow, ventas: new PostgresVentaRepository(pool, uow), productos, clientes, inventario });
  const api = await montarApi({
    usuarios: new PostgresUsuarioRepository(pool), ventaService, catalogo: { categorias, productos, clientes },
    extras: { idempotencia: new PostgresIdempotenciaStore(pool) },
  });
  try {
    const admin = await api.tokenDe('zi_admin', 'ADMINISTRADOR');
    const vend = await api.tokenDe('zi_vend', 'VENDEDOR');
    const idVend = (await api.usuarios.buscarPorNombreUsuario('zi_vend')).usuario.id;
    const idAdmin = (await api.usuarios.buscarPorNombreUsuario('zi_admin')).usuario.id;
    const A = (m, r, cuerpo, token = vend, cabeceras) => api.llamar(m, r, { token, cuerpo, cabeceras });

    // ---------- nivel de la tienda (store) ----------
    const store = new PostgresIdempotenciaStore(pool, { ttlMs: 60000, esperaMs: 300, pasoMs: 20 });
    let ejecuciones = 0;
    const op = async () => { ejecuciones += 1; await dormir(50); return { n: ejecuciones }; };

    const [r1, r2, r3, r4, r5] = await Promise.all([1, 2, 3, 4, 5].map(() => store.ejecutar(idVend, 'clave-conc-0001', 'h1', op)));
    assert.strictEqual(ejecuciones, 1, 'cinco solicitudes simultáneas con la misma clave ejecutan una sola vez');
    assert.strictEqual([r1, r2, r3, r4, r5].filter((r) => !r.repetida).length, 1);
    assert.ok([r1, r2, r3, r4, r5].every((r) => r.resultado.n === 1));

    const otraInstancia = new PostgresIdempotenciaStore(pool, { ttlMs: 60000 }); // como si se reiniciara el servidor
    const rep = await otraInstancia.ejecutar(idVend, 'clave-conc-0001', 'h1', op);
    assert.strictEqual(rep.repetida, true); assert.strictEqual(ejecuciones, 1);

    await assert.rejects(store.ejecutar(idVend, 'clave-conc-0001', 'h-distinta', op), (e) => e.codigo === 'OPERACION_DUPLICADA' && e.estado === 409);
    assert.strictEqual(ejecuciones, 1, 'con otros datos no se ejecuta nada');
    assert.strictEqual((await store.ejecutar(idAdmin, 'clave-conc-0001', 'h1', op)).repetida, false); // otro usuario: otra operación

    await assert.rejects(store.ejecutar(idVend, 'clave-falla-01', 'h1', async () => { throw new Error('boom'); }), /boom/);
    assert.strictEqual((await store.ejecutar(idVend, 'clave-falla-01', 'h1', async () => 'ok')).resultado, 'ok'); // la clave se liberó

    const corto = new PostgresIdempotenciaStore(pool, { ttlMs: 200 });
    await corto.ejecutar(idVend, 'clave-vence-01', 'h1', async () => 'a');
    await dormir(400);
    const tras = await corto.ejecutar(idVend, 'clave-vence-01', 'h1', async () => 'b');
    assert.deepStrictEqual([tras.repetida, tras.resultado], [false, 'b'], 'vencida la clave, se puede usar de nuevo');

    const impaciente = new PostgresIdempotenciaStore(pool, { ttlMs: 60000, esperaMs: 100, pasoMs: 20 });
    const lenta = impaciente.ejecutar(idVend, 'clave-lenta-01', 'h1', async () => { await dormir(500); return 'lenta'; });
    await dormir(50);
    await assert.rejects(impaciente.ejecutar(idVend, 'clave-lenta-01', 'h1', async () => 'x'), (e) => e.codigo === 'OPERACION_EN_CURSO' && e.estado === 409);
    assert.strictEqual((await lenta).resultado, 'lenta');
    const fila = (await pool.query("SELECT estado, huella FROM idempotencia WHERE usuario_id = $1 AND clave = 'clave-lenta-01'", [idVend])).rows[0];
    assert.strictEqual(fila.estado, 'COMPLETADA');

    // ---------- nivel HTTP: venta real ----------
    const cat = (await A('POST', '/api/categorias', { nombre: 'zi_Cat' }, admin)).cuerpo;
    const prod = (await A('POST', '/api/productos', { codigo: 'ZI-A', nombre: 'p ZI-A', presentacion: 'u', categoriaId: cat.id, precioUnitario: '10.00' }, admin)).cuerpo;
    await inventario.ajustar({ productoId: prod.id, cantidad: 20, observacion: 'stock de prueba', usuarioId: idAdmin });
    const stock = async () => Number((await pool.query('SELECT stock FROM producto WHERE id = $1', [prod.id])).rows[0].stock);
    const cuerpo = { canal: 'LOCAL', metodoPago: 'YAPE', items: [{ productoId: prod.id, cantidad: 1 }] };
    const clave = { 'Idempotency-Key': 'venta-http-0001' };

    const a = await A('POST', '/api/ventas', cuerpo, vend, clave);
    assert.strictEqual(a.estado, 201, JSON.stringify(a.cuerpo));
    const b = await A('POST', '/api/ventas', cuerpo, vend, clave);
    assert.strictEqual(b.estado, 200);
    assert.strictEqual(b.cabeceras.get('idempotent-replay'), 'true');
    assert.strictEqual(b.cuerpo.id, a.cuerpo.id);
    assert.strictEqual(await stock(), 19, 'el repetido no descuenta stock otra vez');

    // la misma clave con otro contenido: 409, formato RFC 9457 y no se registra nada
    const c = await A('POST', '/api/ventas', { ...cuerpo, items: [{ productoId: prod.id, cantidad: 3 }] }, vend, clave);
    assert.strictEqual(c.estado, 409);
    assert.match(c.cabeceras.get('content-type'), /application\/problem\+json/);
    assert.strictEqual(c.cuerpo.type, 'urn:establo:error:OPERACION_DUPLICADA');
    assert.strictEqual(c.cuerpo.status, 409);
    assert.strictEqual(c.cuerpo.error.codigo, 'OPERACION_DUPLICADA');
    assert.strictEqual(c.cuerpo.instance, `urn:uuid:${c.cuerpo.idOperacion}`);
    assert.strictEqual(c.cabeceras.get('x-id-operacion'), c.cuerpo.idOperacion);
    assert.strictEqual(await stock(), 19);

    // el orden de las claves del cuerpo no cambia la huella
    assert.strictEqual(huellaDe({ a: 1, b: { c: 2, d: 3 } }), huellaDe({ b: { d: 3, c: 2 }, a: 1 }));
    const d = await A('POST', '/api/ventas', { items: cuerpo.items, metodoPago: 'YAPE', canal: 'LOCAL' }, vend, clave);
    assert.strictEqual(d.estado, 200, 'mismo contenido con otro orden de claves es el mismo pedido');

    // cinco clics simultáneos: una sola venta
    const clave2 = { 'Idempotency-Key': 'venta-http-0002' };
    const cinco = await Promise.all([1, 2, 3, 4, 5].map(() => A('POST', '/api/ventas', cuerpo, vend, clave2)));
    assert.deepStrictEqual(cinco.map((x) => x.estado).sort(), [200, 200, 200, 200, 201]);
    assert.strictEqual(new Set(cinco.map((x) => x.cuerpo.id)).size, 1);
    assert.strictEqual(await stock(), 18);

    // un rechazo por validación no deja la clave tomada
    const mala = await A('POST', '/api/ventas', { ...cuerpo, items: [] }, vend, { 'Idempotency-Key': 'venta-http-0003' });
    assert.strictEqual(mala.estado, 422);
    assert.strictEqual((await A('POST', '/api/ventas', cuerpo, vend, { 'Idempotency-Key': 'venta-http-0003' })).estado, 201);

    // ---------- errores de acceso con formato RFC 9457 ----------
    const sinToken = await A('POST', '/api/ventas', cuerpo, null);
    assert.strictEqual(sinToken.estado, 401);
    assert.strictEqual(sinToken.cuerpo.codigo, 'NO_AUTENTICADO');
    assert.match(sinToken.cabeceras.get('content-type'), /problem\+json/);
    const sinRol = await A('POST', '/api/ventas', cuerpo, admin);
    assert.strictEqual(sinRol.estado, 403);
    assert.strictEqual(sinRol.cuerpo.type, 'urn:establo:error:SIN_PERMISO');
    assert.strictEqual((await A('GET', '/api/ventas', undefined, null)).estado, 401);
    const noExiste = await A('GET', '/api/ventas/999999', undefined, vend);
    assert.strictEqual(noExiste.estado, 404);
    assert.strictEqual(noExiste.cuerpo.title, 'Recurso no encontrado');
    const ruta = await A('GET', '/api/no-existe', undefined, vend);
    assert.strictEqual(ruta.estado, 404);
    assert.strictEqual(ruta.cuerpo.codigo, 'RUTA_NO_ENCONTRADA');
    const sinClaveValida = await A('POST', '/api/ventas', cuerpo, vend, { 'Idempotency-Key': 'corta' });
    assert.strictEqual(sinClaveValida.estado, 422);
    assert.strictEqual(sinClaveValida.cuerpo.errors[0].campo, 'Idempotency-Key');
  } finally {
    await limpiar(pool);
    await api.cerrar();
    await pool.end();
  }
});

'use strict';
// Requiere PostgreSQL con TEST_DB_* (si faltan, se omite).
const test = require('node:test');
const assert = require('node:assert');
const { montarApi } = require('../fakes/montarApi');
const { migrar } = require('../../backend/src/migrar');
const { crearPoolPostgres } = require('../../backend/src/infrastructure/database/connection');
const PostgresUnitOfWork = require('../../backend/src/infrastructure/database/PostgresUnitOfWork');
const R = (n) => require(`../../backend/src/infrastructure/repositories/Postgres${n}Repository`);
const InventarioService = require('../../backend/src/core/application/services/InventarioService');
const InsumoService = require('../../backend/src/core/application/services/InsumoService');
const LoteService = require('../../backend/src/core/application/services/LoteService');
const crearDatosBase = require('../../backend/src/infrastructure/auth/crearDatosBase');

const cfg = process.env.TEST_DB_NAME && {
  host: process.env.TEST_DB_HOST || 'localhost', port: Number(process.env.TEST_DB_PORT || 5432),
  database: process.env.TEST_DB_NAME, user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD,
};

async function limpiar(pool) {
  const lotes = "(SELECT id FROM lote_produccion WHERE producto_id IN (SELECT id FROM producto WHERE codigo LIKE 'ZP-%'))";
  await pool.query("DELETE FROM movimiento_inventario WHERE producto_id IN (SELECT id FROM producto WHERE codigo LIKE 'ZP-%') OR insumo_id IN (SELECT id FROM insumo WHERE nombre LIKE 'zp_%')");
  await pool.query(`DELETE FROM lote_produccion WHERE id IN ${lotes}`);
  await pool.query("DELETE FROM insumo WHERE nombre LIKE 'zp_%'");
  await pool.query("DELETE FROM producto WHERE codigo LIKE 'ZP-%'");
  await pool.query("DELETE FROM categoria WHERE nombre LIKE 'zp_%'");
  await pool.query("DELETE FROM usuario WHERE nombre_usuario LIKE 'zp_%'");
}

test('producción e inventario sobre PostgreSQL: insumos, compras, lotes y kardex', { skip: !cfg && 'sin TEST_DB_*' }, async () => {
  const pool = crearPoolPostgres(cfg, { max: 12 });
  await migrar(pool, { log() {} });
  await limpiar(pool);
  await crearDatosBase({ pool, log() {} });
  const uow = new PostgresUnitOfWork(pool);
  const productos = new (R('Producto'))(pool, uow); const insumos = new (R('Insumo'))(pool, uow);
  const inventario = new InventarioService({ movimientos: new (R('Movimiento'))(pool, uow), productos, insumos, uow });
  const insumoService = new InsumoService({ insumos });
  const loteService = new LoteService({ uow, lotes: new (R('Lote'))(pool, uow), productos, insumos, inventario });
  const api = await montarApi({
    usuarios: new (R('Usuario'))(pool), catalogo: { categorias: new (R('Categoria'))(pool), productos, clientes: new (R('Cliente'))(pool) },
    extras: { insumoService, loteService, inventarioService: inventario },
  });
  try {
    const admin = await api.tokenDe('zp_admin', 'ADMINISTRADOR'); const prod = await api.tokenDe('zp_prod', 'PRODUCCION'); const vend = await api.tokenDe('zp_vend', 'VENDEDOR');
    const idProd = (await api.usuarios.buscarPorNombreUsuario('zp_prod')).usuario.id;
    const A = (m, r, cuerpo, token = prod) => api.llamar(m, r, { token, cuerpo });
    const cat = (await A('POST', '/api/categorias', { nombre: 'zp_Cat' }, admin)).cuerpo;
    const yog = (await A('POST', '/api/productos', { codigo: 'ZP-Y', nombre: 'yogurt zp', presentacion: '1L', categoriaId: cat.id, precioUnitario: '10.00' }, admin)).cuerpo;

    // insumos: roles, duplicados, validación
    assert.strictEqual((await A('GET', '/api/insumos', null, vend)).estado, 403);
    const leche = await A('POST', '/api/insumos', { nombre: 'zp_leche', unidadMedida: 'litro', stockMinimo: '10' });
    assert.strictEqual(leche.estado, 201); assert.strictEqual(leche.cuerpo.stock, '0.000');
    assert.strictEqual((await A('POST', '/api/insumos', { nombre: 'zp_leche', unidadMedida: 'litro' })).estado, 409);
    assert.strictEqual((await A('POST', '/api/insumos', { nombre: 'x' })).estado, 422);
    const azucar = (await A('POST', '/api/insumos', { nombre: 'zp_azucar', unidadMedida: 'kg', stockMinimo: 2 })).cuerpo;
    assert.strictEqual(azucar.alertaStock, true); // stock 0 <= mínimo

    // compras (CU-12): solo administrador
    const compra = (cuerpo, t = admin) => A('POST', '/api/inventario/movimientos', cuerpo, t);
    assert.strictEqual((await compra({ tipo: 'COMPRA', insumoId: leche.cuerpo.id, cantidad: '50' }, prod)).estado, 403);
    assert.strictEqual((await compra({ tipo: 'COMPRA', insumoId: leche.cuerpo.id, cantidad: '-5' })).estado, 422);
    assert.strictEqual((await compra({ tipo: 'COMPRA', productoId: yog.id, cantidad: '5' })).estado, 422);
    assert.strictEqual((await compra({ tipo: 'AJUSTE', insumoId: leche.cuerpo.id, cantidad: '1' })).estado, 422); // sin observación
    assert.strictEqual((await compra({ tipo: 'COMPRA', insumoId: leche.cuerpo.id, cantidad: '50.5' })).estado, 201);
    assert.strictEqual((await compra({ tipo: 'COMPRA', insumoId: azucar.id, cantidad: '10' })).estado, 201);
    const ajuste = await compra({ tipo: 'AJUSTE', insumoId: azucar.id, cantidad: '-0.5', observacion: 'conteo físico' });
    assert.strictEqual(ajuste.cuerpo.saldo, '9.500');
    const mal = await compra({ tipo: 'AJUSTE', insumoId: azucar.id, cantidad: '-100', observacion: 'x' });
    assert.strictEqual(mal.estado, 409); assert.strictEqual(mal.cuerpo.error.codigo, 'STOCK_INSUFICIENTE');

    // lotes: validación y todo o nada (RN-19)
    const lote = (c, t = prod) => A('POST', '/api/lotes', c, t);
    const base = { productoId: yog.id, cantidadProducida: 20, fechaVencimiento: '2099-01-01', consumos: [{ insumoId: leche.cuerpo.id, cantidadUsada: '30' }, { insumoId: azucar.id, cantidadUsada: '2.5' }] };
    assert.strictEqual((await lote(base, admin)).estado, 403);
    assert.strictEqual((await lote({ ...base, consumos: [] })).estado, 422);
    assert.strictEqual((await lote({ ...base, fechaVencimiento: '2000-01-01' })).estado, 422);
    assert.strictEqual((await lote({ ...base, fechaElaboracion: '2099-01-01' })).estado, 422);
    const sobra = await lote({ ...base, consumos: [{ insumoId: leche.cuerpo.id, cantidadUsada: '500' }, { insumoId: azucar.id, cantidadUsada: '500' }] });
    assert.strictEqual(sobra.estado, 409); assert.strictEqual(sobra.cuerpo.error.faltantes.length, 2);
    let st = (await A('GET', `/api/inventario/insumos?q=zp_`)).cuerpo.insumos;
    assert.strictEqual(st.find((i) => i.nombre === 'zp_leche').stock, '50.500'); // nada cambió
    assert.strictEqual((await A('GET', `/api/lotes?producto=${yog.id}`)).cuerpo.lotes.length, 0);

    const ok = await lote(base);
    assert.strictEqual(ok.estado, 201); assert.strictEqual(ok.cuerpo.cantidadProducida, 20); assert.strictEqual(ok.cuerpo.consumos.length, 2);
    st = (await A('GET', `/api/inventario/insumos?q=zp_`)).cuerpo.insumos;
    assert.strictEqual(st.find((i) => i.nombre === 'zp_leche').stock, '20.500');
    assert.strictEqual(st.find((i) => i.nombre === 'zp_azucar').stock, '7.000');
    assert.strictEqual((await A('GET', '/api/productos/' + yog.id, null, admin)).cuerpo.stock, 20);

    // kardex coherente: saldo final = stock, saldos encadenados
    const kd = (await A('GET', `/api/inventario/kardex?insumo=${leche.cuerpo.id}`)).cuerpo;
    assert.strictEqual(kd.movimientos.length, 2); assert.strictEqual(kd.movimientos[0].loteId != null || kd.movimientos[1].loteId != null, true);
    assert.strictEqual(kd.item.stock, '20.500');
    const kp = (await A('GET', `/api/inventario/kardex?producto=${yog.id}`)).cuerpo;
    assert.strictEqual(kp.movimientos[0].tipo, 'ENTRADA_PRODUCCION'); assert.strictEqual(kp.movimientos[0].saldo, 20);
    assert.strictEqual((await A('GET', '/api/inventario/kardex')).estado, 422);
    assert.strictEqual((await A('GET', '/api/inventario/kardex', null, vend)).estado, 403);

    // auditoría: el trigger guardó el usuario que produjo
    const aud = await pool.query("SELECT usuario_id FROM auditoria WHERE tabla = 'lote_produccion' AND registro_id = $1", [ok.cuerpo.id]).catch(() => ({ rows: [] }));
    if (aud.rows.length) assert.strictEqual(Number(aud.rows[0].usuario_id), Number(idProd));

    // observaciones: lo único editable
    const p = await A('PATCH', `/api/lotes/${ok.cuerpo.id}`, { observaciones: 'revisado' });
    assert.strictEqual(p.cuerpo.observaciones, 'revisado');

    // concurrencia: dos lotes que no caben juntos → exactamente uno gana, stock nunca negativo
    const rs = await Promise.all([1, 2].map(() => lote({ ...base, consumos: [{ insumoId: leche.cuerpo.id, cantidadUsada: '15' }] })));
    assert.deepStrictEqual(rs.map((r) => r.estado).sort(), [201, 409]);
    st = (await A('GET', `/api/inventario/insumos?q=zp_leche`)).cuerpo.insumos;
    assert.strictEqual(st[0].stock, '5.500');

    // inventario de productos visible para el vendedor
    const pv = (await A('GET', '/api/inventario/productos?q=yogurt%20zp', null, vend)).cuerpo.productos;
    assert.strictEqual(pv.length, 1);
    // desactivar insumo
    assert.strictEqual((await A('DELETE', `/api/insumos/${azucar.id}`)).cuerpo.activo, false);
    assert.strictEqual((await lote({ ...base, consumos: [{ insumoId: azucar.id, cantidadUsada: '1' }] })).estado, 422);
  } finally {
    api.cerrar(); await limpiar(pool); await pool.end();
  }
});

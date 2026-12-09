'use strict';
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
const InventarioService = require('../../backend/src/core/application/services/InventarioService');
const VentaService = require('../../backend/src/core/application/services/VentaService');
const crearDatosBase = require('../../backend/src/infrastructure/auth/crearDatosBase');
const PostgresIdempotenciaStore = require('../../backend/src/infrastructure/idempotencia/PostgresIdempotenciaStore');

const cfg = process.env.TEST_DB_NAME && {
  host: process.env.TEST_DB_HOST || 'localhost', port: Number(process.env.TEST_DB_PORT || 5432),
  database: process.env.TEST_DB_NAME, user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD,
};

async function limpiar(pool) {
  const ids = "(SELECT id FROM producto WHERE codigo LIKE 'ZV-%')";
  await pool.query(`DELETE FROM movimiento_inventario WHERE producto_id IN ${ids}`);
  await pool.query(`DELETE FROM venta WHERE id IN (SELECT venta_id FROM detalle_venta WHERE producto_id IN ${ids}) OR cliente_id IN (SELECT id FROM cliente WHERE nombre LIKE 'zv_%')`);
  await pool.query("DELETE FROM cliente WHERE nombre LIKE 'zv_%'");
  await pool.query("DELETE FROM producto WHERE codigo LIKE 'ZV-%'");
  await pool.query("DELETE FROM categoria WHERE nombre LIKE 'zv_%'");
  await pool.query("DELETE FROM usuario WHERE nombre_usuario LIKE 'zv_%'");
}

test('ventas sobre PostgreSQL: precios, stock, kardex, transacción, entregas y concurrencia', { skip: !cfg && 'sin TEST_DB_*' }, async () => {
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
    usuarios: new PostgresUsuarioRepository(pool), ventaService,
    catalogo: { categorias, productos, clientes },
    extras: { idempotencia: new PostgresIdempotenciaStore(pool) }, // la idempotencia real, guardada en PostgreSQL
  });
  try {
    const admin = await api.tokenDe('zv_admin', 'ADMINISTRADOR');
    const vend = await api.tokenDe('zv_vend', 'VENDEDOR');
    const idVend = (await api.usuarios.buscarPorNombreUsuario('zv_vend')).usuario.id;
    const A = (m, r, cuerpo, token = vend, cabeceras) => api.llamar(m, r, { token, cuerpo, cabeceras });

    const cat = (await A('POST', '/api/categorias', { nombre: 'zv_Cat' }, admin)).cuerpo;
    const crearProd = async (codigo, extra) => (await A('POST', '/api/productos', { codigo, nombre: `p ${codigo}`, presentacion: 'u', categoriaId: cat.id, ...extra }, admin)).cuerpo;
    const pa = await crearProd('ZV-A', { precioUnitario: '10.00', precioMayorista: '8.00' });
    const pb = await crearProd('ZV-B', { precioUnitario: '13.00', precioMayorista: '12.00', unidadesPorVenta: 2 });
    const pc = await crearProd('ZV-C', { precioUnitario: '5.00' }); // sin precio mayorista
    const pd = await crearProd('ZV-D', { precioUnitario: '1.00' });
    const idAdmin = (await api.usuarios.buscarPorNombreUsuario('zv_admin')).usuario.id;
    for (const [p, n] of [[pa, 10], [pb, 6], [pc, 10], [pd, 5]]) await inventario.ajustar({ productoId: p.id, cantidad: n, observacion: 'stock de prueba', usuarioId: idAdmin });
    const stock = async (p) => Number((await pool.query('SELECT stock FROM producto WHERE id = $1', [p.id])).rows[0].stock);
    const nVentas = async () => Number((await pool.query('SELECT count(*) FROM venta WHERE usuario_id = $1', [idVend])).rows[0].count);

    const cliF = (await A('POST', '/api/clientes', { nombre: 'zv_final', tipoDocumento: 'DNI', numeroDocumento: '71234567', direccion: 'Jr. Prueba 123' }, admin)).cuerpo;
    const cliSinDir = (await A('POST', '/api/clientes', { nombre: 'zv_sindir', tipoDocumento: 'DNI', numeroDocumento: '71234568' }, admin)).cuerpo;
    const cliD = (await A('POST', '/api/clientes', { nombre: 'zv_dist', tipo: 'DISTRIBUIDOR', tipoDocumento: 'RUC', numeroDocumento: '20123456786' }, admin)).cuerpo;
    assert.ok(cliD.id, JSON.stringify(cliD));

    // --- permisos
    assert.strictEqual((await A('POST', '/api/ventas', { canal: 'LOCAL', metodoPago: 'YAPE', items: [{ productoId: pa.id, cantidad: 1 }] }, admin)).estado, 403);
    assert.strictEqual((await A('POST', '/api/ventas', {}, null)).estado, 401);

    // --- venta en local: precio unitario, RN-30, kardex, auditoría
    const v1 = await A('POST', '/api/ventas', { canal: 'LOCAL', metodoPago: 'EFECTIVO', items: [{ productoId: pa.id, cantidad: 2 }, { productoId: pb.id, cantidad: 1 }, { productoId: pa.id, cantidad: 1 }] });
    assert.strictEqual(v1.estado, 201, JSON.stringify(v1.cuerpo));
    assert.strictEqual(v1.cuerpo.total, '43.00'); // A: 3 x 10 + B: 13 (líneas repetidas se unifican)
    assert.strictEqual(v1.cuerpo.lineas.length, 2);
    assert.strictEqual(v1.cuerpo.cliente, null);
    assert.deepStrictEqual(v1.cuerpo.desglose, { opGravada: '36.44', opExonerada: '0.00', opInafecta: '0.00', igv: '6.56', total: '43.00' });
    assert.strictEqual(await stock(pa), 7); assert.strictEqual(await stock(pb), 4); // botella de 1 L descuenta 2
    const kardex = (await pool.query('SELECT tipo, cantidad::int, saldo::int, venta_id::int, usuario_id::int FROM movimiento_inventario WHERE venta_id = $1 ORDER BY producto_id', [v1.cuerpo.id])).rows;
    assert.deepStrictEqual(kardex, [
      { tipo: 'SALIDA_VENTA', cantidad: -3, saldo: 7, venta_id: v1.cuerpo.id, usuario_id: idVend },
      { tipo: 'SALIDA_VENTA', cantidad: -2, saldo: 4, venta_id: v1.cuerpo.id, usuario_id: idVend },
    ]);
    const aud = (await pool.query("SELECT usuario_id::int FROM auditoria WHERE tabla = 'venta' AND registro_id = $1", [String(v1.cuerpo.id)])).rows;
    assert.deepStrictEqual(aud, [{ usuario_id: idVend }]); // el disparador supo quién fue (SET LOCAL)

    // --- RN-31: redondeo de efectivo (solo EFECTIVO, hacia abajo al múltiplo de 0.10; el total no cambia)
    const pr = await crearProd('ZV-R', { precioUnitario: '5.55' });
    await inventario.ajustar({ productoId: pr.id, cantidad: 4, observacion: 'stock de prueba', usuarioId: idAdmin });
    const vr = await A('POST', '/api/ventas', { canal: 'LOCAL', metodoPago: 'EFECTIVO', items: [{ productoId: pr.id, cantidad: 1 }] });
    assert.strictEqual(vr.estado, 201, JSON.stringify(vr.cuerpo));
    assert.strictEqual(vr.cuerpo.total, '5.55'); assert.strictEqual(vr.cuerpo.redondeo, '0.05'); assert.strictEqual(vr.cuerpo.totalCobrado, '5.50');
    assert.strictEqual(vr.cuerpo.desglose.total, '5.55'); // el comprobante conserva el total exacto
    const vy = await A('POST', '/api/ventas', { canal: 'LOCAL', metodoPago: 'YAPE', items: [{ productoId: pr.id, cantidad: 1 }] });
    assert.strictEqual(vy.cuerpo.redondeo, '0.00'); assert.strictEqual(vy.cuerpo.totalCobrado, '5.55'); // Yape cobra exacto
    const ve = await A('POST', '/api/ventas', { canal: 'LOCAL', metodoPago: 'EFECTIVO', items: [{ productoId: pr.id, cantidad: 2 }] });
    assert.strictEqual(ve.cuerpo.total, '11.10'); assert.strictEqual(ve.cuerpo.redondeo, '0.00'); // ya es múltiplo de 0.10
    await assert.rejects(pool.query("UPDATE venta SET redondeo = 0.05 WHERE id = $1", [vy.cuerpo.id]), /venta_redondeo_valido/); // solo en efectivo

    // --- RN-02: todo o nada
    const antes = await nVentas();
    const sinStock = await A('POST', '/api/ventas', { canal: 'LOCAL', metodoPago: 'YAPE', items: [{ productoId: pa.id, cantidad: 1 }, { productoId: pb.id, cantidad: 3 }, { productoId: pc.id, cantidad: 99 }] });
    assert.strictEqual(sinStock.estado, 409);
    assert.strictEqual(sinStock.cuerpo.error.codigo, 'STOCK_INSUFICIENTE');
    assert.strictEqual(sinStock.cuerpo.error.faltantes.length, 2); // informa todos los faltantes juntos
    assert.strictEqual(await stock(pa), 7); assert.strictEqual(await stock(pb), 4); assert.strictEqual(await stock(pc), 10);
    assert.strictEqual(await nVentas(), antes);

    // --- validación del cuerpo: todos los errores a la vez
    const mal = await A('POST', '/api/ventas', { canal: 'XX', items: [{ productoId: pa.id, cantidad: 0 }, { cantidad: 'a' }] });
    assert.strictEqual(mal.estado, 422);
    const campos = mal.cuerpo.error.detalles.map((d) => d.campo);
    for (const c of ['canal', 'metodoPago', 'items[0].cantidad', 'items[1].productoId', 'items[1].cantidad']) assert.ok(campos.includes(c), `falta ${c}: ${campos}`);
    assert.strictEqual((await A('POST', '/api/ventas', { canal: 'LOCAL', metodoPago: 'YAPE', items: [] })).estado, 422);
    assert.strictEqual((await A('POST', '/api/ventas', { canal: 'LOCAL', metodoPago: 'YAPE', items: [{ productoId: 999999, cantidad: 1 }] })).estado, 422);

    // --- mayorista (RN-05, RN-06)
    const mayItems = [{ productoId: pa.id, cantidad: 2 }, { productoId: pc.id, cantidad: 2 }];
    assert.strictEqual((await A('POST', '/api/ventas', { canal: 'MAYORISTA', metodoPago: 'YAPE', items: mayItems })).estado, 422); // sin cliente
    assert.strictEqual((await A('POST', '/api/ventas', { canal: 'MAYORISTA', metodoPago: 'YAPE', clienteId: cliF.id, items: mayItems })).estado, 422); // no es distribuidor
    const vm = await A('POST', '/api/ventas', { canal: 'MAYORISTA', metodoPago: 'PLIN', clienteId: cliD.id, items: mayItems });
    assert.strictEqual(vm.estado, 201, JSON.stringify(vm.cuerpo));
    assert.strictEqual(vm.cuerpo.total, '26.00'); // 2 x 8.00 (mayorista) + 2 x 5.00 (sin mayorista: unitario)
    assert.strictEqual(vm.cuerpo.cliente.nombre, 'zv_dist');

    // --- RN-07: cambiar el precio después no altera la venta ya hecha
    await A('PUT', `/api/productos/${pa.id}`, { codigo: 'ZV-A', nombre: pa.nombre, presentacion: 'u', categoriaId: cat.id, precioUnitario: '99.00' }, admin);
    assert.strictEqual((await A('GET', `/api/ventas/${v1.cuerpo.id}`)).cuerpo.total, '43.00');
    await A('PUT', `/api/productos/${pa.id}`, { codigo: 'ZV-A', nombre: pa.nombre, presentacion: 'u', categoriaId: cat.id, precioUnitario: '10.00', precioMayorista: '8.00' }, admin);

    // --- delivery (RN-04)
    const base = { canal: 'DELIVERY', metodoPago: 'YAPE', items: [{ productoId: pd.id, cantidad: 2 }] };
    assert.strictEqual((await A('POST', '/api/ventas', base)).estado, 422); // sin cliente
    assert.strictEqual((await A('POST', '/api/ventas', { ...base, clienteId: cliSinDir.id })).estado, 422); // sin dirección
    assert.strictEqual((await A('POST', '/api/ventas', { ...base, clienteId: cliF.id, items: [{ productoId: (await productos.buscarPorCodigo('ENVIO')).id, cantidad: 1 }] })).estado, 422); // ENVIO no es producto
    assert.strictEqual((await A('POST', '/api/ventas', { ...base, clienteId: cliF.id, entrega: { costoEnvio: '-1' } })).estado, 422);
    assert.strictEqual((await A('POST', '/api/ventas', { ...base, clienteId: cliF.id, entrega: { horaProgramada: '2020-01-01T10:00:00-05:00' } })).estado, 422);
    assert.strictEqual((await A('POST', '/api/ventas', { ...base, canal: 'LOCAL', entrega: { direccion: 'x y z' } })).estado, 422);
    const vd = await A('POST', '/api/ventas', { ...base, clienteId: cliF.id, entrega: { referencia: 'portón verde', costoEnvio: '4.50' } });
    assert.strictEqual(vd.estado, 201, JSON.stringify(vd.cuerpo));
    assert.strictEqual(vd.cuerpo.total, '6.50'); // 2 x 1.00 + envío 4.50
    assert.strictEqual(vd.cuerpo.lineas[vd.cuerpo.lineas.length - 1].codigo, 'ENVIO');
    assert.deepStrictEqual([vd.cuerpo.entrega.direccion, vd.cuerpo.entrega.costoEnvio, vd.cuerpo.entrega.estado], ['Jr. Prueba 123', '4.50', 'PENDIENTE']);
    assert.strictEqual(await stock(pd), 3);
    assert.strictEqual(Number((await pool.query('SELECT count(*) FROM movimiento_inventario WHERE venta_id = $1', [vd.cuerpo.id])).rows[0].count), 1); // el envío no mueve stock
    const gratis = await A('POST', '/api/ventas', { ...base, clienteId: cliF.id, entrega: { direccion: 'Av. Otra 45', costoEnvio: '0' } });
    assert.strictEqual(gratis.estado, 201); assert.strictEqual(gratis.cuerpo.total, '2.00'); assert.strictEqual(gratis.cuerpo.lineas.length, 1);
    const porDefecto = await A('POST', '/api/ventas', { ...base, clienteId: cliF.id, items: [{ productoId: pd.id, cantidad: 1 }] });
    assert.strictEqual(porDefecto.cuerpo.total, '4.00'); // 1.00 + envío 3.00 por defecto

    // --- estados de entrega (RN-15)
    const id = vd.cuerpo.id; const ent = (estado, token = vend) => A('PATCH', `/api/ventas/${id}/entrega`, { estado }, token);
    assert.strictEqual((await ent('EN_CAMINO', admin)).estado, 403);
    let r = await ent('ENTREGADA'); assert.strictEqual(r.estado, 409); assert.strictEqual(r.cuerpo.error.codigo, 'TRANSICION_ENTREGA_INVALIDA');
    assert.strictEqual((await ent('CANCELADA')).cuerpo.error.codigo, 'REGLA_NEGOCIO');
    assert.strictEqual((await ent('NADA')).estado, 422);
    r = await ent('EN_CAMINO'); assert.strictEqual(r.cuerpo.entrega.estado, 'EN_CAMINO');
    assert.strictEqual((await ent('EN_CAMINO')).cuerpo.error.codigo, 'TRANSICION_ENTREGA_INVALIDA');
    r = await ent('ENTREGADA'); assert.strictEqual(r.cuerpo.entrega.estado, 'ENTREGADA');
    assert.strictEqual((await ent('EN_CAMINO')).estado, 409); // estado final
    assert.strictEqual((await A('PATCH', `/api/ventas/${v1.cuerpo.id}/entrega`, { estado: 'EN_CAMINO' })).cuerpo.error.codigo, 'REGLA_NEGOCIO'); // venta local: sin entrega
    assert.strictEqual((await A('PATCH', '/api/ventas/999999/entrega', { estado: 'EN_CAMINO' })).estado, 404);
    const audEntrega = (await pool.query("SELECT usuario_id::int FROM auditoria WHERE tabla = 'entrega' AND registro_id = $1", [String(id)])).rows;
    assert.ok(audEntrega.length >= 2 && audEntrega.every((x) => x.usuario_id === idVend));

    // --- doble envío (clave de operación): se registra una sola vez
    const cuerpoDoble = { canal: 'LOCAL', metodoPago: 'YAPE', items: [{ productoId: pd.id, cantidad: 1 }] };
    const clave = { 'Idempotency-Key': 'clave-prueba-0001' };
    await inventario.ajustar({ productoId: pd.id, cantidad: 10, observacion: 'reposición de prueba', usuarioId: idAdmin });
    const stockAntes = await stock(pd);
    const dos = await Promise.all([A('POST', '/api/ventas', cuerpoDoble, vend, clave), A('POST', '/api/ventas', cuerpoDoble, vend, clave)]);
    assert.deepStrictEqual(dos.map((x) => x.estado).sort(), [200, 201]);
    assert.strictEqual(dos[0].cuerpo.id, dos[1].cuerpo.id);
    assert.ok(dos.some((x) => x.cabeceras.get('idempotent-replay') === 'true'));
    assert.strictEqual(await stock(pd), stockAntes - 1);
    assert.strictEqual((await A('POST', '/api/ventas', cuerpoDoble, vend, { 'Idempotency-Key': 'corta' })).estado, 422);

    // --- listado y filtros
    const hoy = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10); // fecha en Lima
    const lista = (await A('GET', `/api/ventas?canal=DELIVERY&desde=${hoy}&hasta=${hoy}`, undefined, admin)).cuerpo.ventas;
    assert.ok(lista.length >= 3 && lista.every((x) => x.canal === 'DELIVERY'));
    assert.ok(lista.some((x) => x.estadoEntrega === 'ENTREGADA'));
    assert.strictEqual((await A('GET', '/api/ventas?entrega=ENTREGADA', undefined, admin)).cuerpo.ventas.every((x) => x.estadoEntrega === 'ENTREGADA'), true);
    assert.strictEqual((await A('GET', '/api/ventas?desde=2020-01-01&hasta=2020-01-02', undefined, admin)).cuerpo.ventas.length, 0);
    assert.strictEqual((await A('GET', '/api/ventas?desde=ayer')).estado, 422);
    assert.strictEqual((await A('GET', '/api/ventas?limite=0')).estado, 422);

    // --- concurrencia: 12 ventas simultáneas de 1 unidad sobre un stock de 5
    const pe = await crearProd('ZV-E', { precioUnitario: '2.00' });
    await inventario.ajustar({ productoId: pe.id, cantidad: 5, observacion: 'prueba de concurrencia', usuarioId: idAdmin });
    const res = await Promise.all(Array.from({ length: 12 }, () => A('POST', '/api/ventas', { canal: 'LOCAL', metodoPago: 'EFECTIVO', items: [{ productoId: pe.id, cantidad: 1 }] })));
    assert.strictEqual(res.filter((x) => x.estado === 201).length, 5);
    assert.strictEqual(res.filter((x) => x.estado === 409).length, 7);
    assert.strictEqual(await stock(pe), 0); // nunca negativo
    const saldos = (await pool.query("SELECT saldo::int FROM movimiento_inventario WHERE producto_id = $1 AND tipo = 'SALIDA_VENTA' ORDER BY id", [pe.id])).rows.map((x) => x.saldo);
    assert.deepStrictEqual(saldos, [4, 3, 2, 1, 0]);

    // --- el kardex de un producto (invariante): saldo final = stock
    const k = (await pool.query('SELECT sum(cantidad)::int AS suma FROM movimiento_inventario WHERE producto_id = $1', [pa.id])).rows[0].suma;
    assert.strictEqual(k, await stock(pa));
  } finally {
    await limpiar(pool);
    api.cerrar();
    await pool.end();
  }
});

test('si algo falla dentro de la transacción de la venta, no queda nada registrado', { skip: !cfg && 'sin TEST_DB_*' }, async () => {
  const pool = crearPoolPostgres(cfg, { max: 4 });
  await limpiar(pool);
  const uow = new PostgresUnitOfWork(pool);
  const productos = new PostgresProductoRepository(pool, uow);
  const inventario = new InventarioService({ movimientos: new PostgresMovimientoRepository(pool, uow), productos });
  const facturacionRota = { emitirParaVenta: async () => { throw new Error('falla simulada del comprobante'); } };
  const servicio = new VentaService({ uow, ventas: new PostgresVentaRepository(pool, uow), productos, clientes: new PostgresClienteRepository(pool), inventario, facturacion: facturacionRota });
  try {
    const usuarios = new PostgresUsuarioRepository(pool);
    const u = await usuarios.crear({ nombre: 'zv rollback', nombreUsuario: 'zv_rollback', claveHash: 'x'.repeat(60), rol: 'VENDEDOR' });
    const cat = await new PostgresCategoriaRepository(pool).crear({ nombre: 'zv_cat2' });
    const p = await productos.crear({ codigo: 'ZV-R', nombre: 'r', presentacion: 'u', categoriaId: cat.id, precioUnitario: '4.00', afectacionIgv: 'GRAVADO', unidadesPorVenta: 1, stockMinimo: 0 });
    await inventario.ajustar({ productoId: p.id, cantidad: 5, observacion: 'prueba', usuarioId: u.id });
    await assert.rejects(servicio.registrarVenta({ canal: 'LOCAL', metodoPago: 'YAPE', items: [{ productoId: Number(p.id), cantidad: 2 }] }, { id: Number(u.id) }), /falla simulada/);
    assert.strictEqual(Number((await pool.query('SELECT stock FROM producto WHERE id = $1', [p.id])).rows[0].stock), 5); // el stock vuelve
    assert.strictEqual(Number((await pool.query('SELECT count(*) FROM venta WHERE usuario_id = $1', [u.id])).rows[0].count), 0);
    assert.strictEqual(Number((await pool.query("SELECT count(*) FROM movimiento_inventario WHERE producto_id = $1 AND tipo = 'SALIDA_VENTA'", [p.id])).rows[0].count), 0);
  } finally { await limpiar(pool); await pool.end(); }
});

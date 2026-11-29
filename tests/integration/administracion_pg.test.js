'use strict';
// Requiere PostgreSQL con TEST_DB_* (si faltan, se omite). Usuarios (CU-13), dashboard (CU-09) y auditoría.
const test = require('node:test');
const assert = require('node:assert');
const { montarApi } = require('../fakes/montarApi');
const { migrar } = require('../../backend/src/migrar');
const { crearPoolPostgres } = require('../../backend/src/infrastructure/database/connection');
const PostgresUnitOfWork = require('../../backend/src/infrastructure/database/PostgresUnitOfWork');
const R = (n) => require(`../../backend/src/infrastructure/repositories/Postgres${n}Repository`);
const PasswordService = require('../../backend/src/infrastructure/auth/PasswordService');
const InventarioService = require('../../backend/src/core/application/services/InventarioService');
const UsuarioService = require('../../backend/src/core/application/services/UsuarioService');
const DashboardService = require('../../backend/src/core/application/services/DashboardService');
const AuditoriaService = require('../../backend/src/core/application/services/AuditoriaService');
const crearDatosBase = require('../../backend/src/infrastructure/auth/crearDatosBase');

const cfg = process.env.TEST_DB_NAME && {
  host: process.env.TEST_DB_HOST || 'localhost', port: Number(process.env.TEST_DB_PORT || 5432),
  database: process.env.TEST_DB_NAME, user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD,
};

async function limpiar(pool) {
  await pool.query("DELETE FROM venta WHERE cliente_id IN (SELECT id FROM cliente WHERE nombre LIKE 'zy_%')");
  await pool.query("DELETE FROM movimiento_inventario WHERE producto_id IN (SELECT id FROM producto WHERE codigo LIKE 'ZY-%')");
  await pool.query("DELETE FROM cliente WHERE nombre LIKE 'zy_%'");
  await pool.query("DELETE FROM producto WHERE codigo LIKE 'ZY-%'");
  await pool.query("DELETE FROM categoria WHERE nombre LIKE 'zy_%'");
  await pool.query("DELETE FROM usuario WHERE nombre_usuario LIKE 'zy_%'");
}

test('administración sobre PostgreSQL: usuarios, sesiones (RN-29), auditoría y dashboard', { skip: !cfg && 'sin TEST_DB_*' }, async () => {
  const pool = crearPoolPostgres(cfg, { max: 8 });
  await migrar(pool, { log() {} });
  await limpiar(pool);
  await crearDatosBase({ pool, log() {} });
  const uow = new PostgresUnitOfWork(pool);
  const usuarios = new (R('Usuario'))(pool, uow); const productos = new (R('Producto'))(pool, uow); const insumos = new (R('Insumo'))(pool, uow);
  const inventario = new InventarioService({ movimientos: new (R('Movimiento'))(pool, uow), productos, insumos, uow });
  const api = await montarApi({
    usuarios, catalogo: { categorias: new (R('Categoria'))(pool), productos, clientes: new (R('Cliente'))(pool), uow },
    extras: {
      usuarioService: new UsuarioService({ usuarios, hasher: new PasswordService({ costo: 4 }), uow }),
      dashboardService: new DashboardService({ reportes: new (R('Reporte'))(pool), inventario }),
      auditoriaService: new AuditoriaService({ auditoria: new (R('Auditoria'))(pool) }),
    },
  });
  try {
    const admin = await api.tokenDe('zy_admin', 'ADMINISTRADOR'); const vend = await api.tokenDe('zy_vend', 'VENDEDOR'); const prod = await api.tokenDe('zy_prod', 'PRODUCCION');
    const idAdmin = (await usuarios.buscarPorNombreUsuario('zy_admin')).usuario.id;
    const A = (m, r, cuerpo, token = admin) => api.llamar(m, r, { token, cuerpo });

    // ---- CU-13: alta, validación y roles ----
    assert.strictEqual((await A('GET', '/api/usuarios', null, vend)).estado, 403);
    assert.strictEqual((await A('POST', '/api/usuarios', { nombre: 'x', nombreUsuario: 'zy_a', clave: 'Clave123', rol: 'VENDEDOR' }, prod)).estado, 403);
    const nuevo = (extra) => A('POST', '/api/usuarios', { nombre: 'Ana Prueba', nombreUsuario: 'zy_ana', clave: 'Clave123', rol: 'VENDEDOR', ...extra });
    assert.strictEqual((await nuevo({ clave: 'corta1' })).estado, 422);
    assert.strictEqual((await nuevo({ clave: 'sololetrasss' })).estado, 422);
    assert.strictEqual((await nuevo({ nombreUsuario: 'con espacio' })).estado, 422);
    assert.strictEqual((await nuevo({ rol: 'DUEÑO' })).estado, 422);
    const ana = await nuevo();
    assert.strictEqual(ana.estado, 201); assert.strictEqual(ana.cuerpo.activo, true); assert.ok(!JSON.stringify(ana.cuerpo).includes('clave'));
    assert.strictEqual((await nuevo()).estado, 409);                                  // A1: repetido
    assert.strictEqual((await nuevo({ nombreUsuario: 'ZY_ANA' })).estado, 409);       // sin distinguir mayúsculas
    const lista = (await A('GET', '/api/usuarios?q=zy_')).cuerpo.usuarios;
    assert.ok(lista.length >= 4 && lista.every((u) => u.activo !== undefined && u.clave === undefined && u.claveHash === undefined));
    assert.strictEqual((await A('GET', '/api/usuarios?rol=PRODUCCION&q=zy_')).cuerpo.usuarios.length, 1);
    assert.strictEqual((await A('GET', '/api/usuarios/999999')).estado, 404);

    // ---- RN-29: cambios que cierran sesiones ----
    const entrar = (u, c) => A('POST', '/api/auth/login', { nombreUsuario: u, clave: c }, null);
    const yo = (t) => A('GET', '/api/auth/yo', null, t);
    let tk = (await entrar('zy_ana', 'Clave123')).cuerpo.token;
    assert.strictEqual((await yo(tk)).estado, 200);
    assert.strictEqual((await A('PUT', `/api/usuarios/${ana.cuerpo.id}`, { nombre: 'Ana P. Prueba', rol: 'VENDEDOR' })).estado, 200);
    assert.strictEqual((await yo(tk)).estado, 200);                                   // solo cambió el nombre: la sesión sigue
    const cambio = await A('PUT', `/api/usuarios/${ana.cuerpo.id}`, { nombre: 'Ana P. Prueba', rol: 'PRODUCCION' });
    assert.strictEqual(cambio.cuerpo.rol, 'PRODUCCION');
    assert.strictEqual((await yo(tk)).estado, 401);                                   // cambio de rol: sesión invalidada
    tk = (await entrar('zy_ana', 'Clave123')).cuerpo.token;
    assert.strictEqual((await yo(tk)).cuerpo.usuario.rol, 'PRODUCCION');
    const rc = await A('POST', `/api/usuarios/${ana.cuerpo.id}/clave`, { clave: 'NuevaClave456' });
    assert.strictEqual(rc.estado, 200);
    assert.strictEqual((await yo(tk)).estado, 401);                                   // clave restablecida: sesión invalidada
    assert.strictEqual((await entrar('zy_ana', 'Clave123')).estado, 401);
    assert.strictEqual((await A('POST', `/api/usuarios/${ana.cuerpo.id}/clave`, { clave: 'corta' })).estado, 422);
    tk = (await entrar('zy_ana', 'NuevaClave456')).cuerpo.token;
    assert.strictEqual((await yo(tk)).estado, 200);
    await A('PUT', `/api/usuarios/${ana.cuerpo.id}`, { nombre: 'Ana P. Prueba', rol: 'PRODUCCION', activo: false });
    assert.strictEqual((await yo(tk)).estado, 401);                                   // desactivada: sesión invalidada
    assert.strictEqual((await entrar('zy_ana', 'NuevaClave456')).estado, 401);
    await A('PUT', `/api/usuarios/${ana.cuerpo.id}`, { nombre: 'Ana P. Prueba', rol: 'PRODUCCION', activo: true });
    assert.strictEqual((await entrar('zy_ana', 'NuevaClave456')).estado, 200);       // reactivada
    // el administrador no se quita a sí mismo el acceso
    assert.strictEqual((await A('PUT', `/api/usuarios/${idAdmin}`, { nombre: 'Yo', rol: 'VENDEDOR' })).estado, 409);
    assert.strictEqual((await A('PUT', `/api/usuarios/${idAdmin}`, { nombre: 'Yo', rol: 'ADMINISTRADOR', activo: false })).estado, 409);
    assert.strictEqual((await A('PUT', `/api/usuarios/${idAdmin}`, { nombre: 'Yo mismo', rol: 'ADMINISTRADOR' })).estado, 200);

    // ---- Auditoría ----
    const eventos = async (q, t = admin) => (await A('GET', `/api/auditoria?${q}`, null, t)).cuerpo.eventos;
    assert.strictEqual((await A('GET', '/api/auditoria', null, vend)).estado, 403);
    assert.strictEqual((await A('GET', '/api/auditoria?limite=0')).estado, 422);
    const evU = await eventos(`tabla=usuario&registro=${ana.cuerpo.id}`);
    assert.ok(evU.some((e) => e.operacion === 'INSERT' && e.usuario === 'zy_admin' && e.rol === 'ADMINISTRADOR'), 'alta con su autor y rol');
    assert.ok(evU.some((e) => e.operacion === 'UPDATE' && e.datos._cambios.includes('rol_id')), 'cambio de rol');
    assert.ok(evU.some((e) => e.datos._cambios.includes('clave_hash')), 'cambio de clave');
    assert.ok(evU.some((e) => e.datos._cambios.includes('activo')), 'cambio de estado');
    assert.ok(!JSON.stringify(evU).includes('$2') && evU.every((e) => e.datos.clave_hash === undefined), 'nunca se copia la clave');
    const antes = (await eventos(`tabla=usuario&registro=${ana.cuerpo.id}&limite=200`)).length;
    await A('POST', '/api/auth/logout', null, tk);                                    // solo sube version_sesion
    assert.strictEqual((await eventos(`tabla=usuario&registro=${ana.cuerpo.id}&limite=200`)).length, antes, 'cerrar sesión no genera ruido');
    const pag = await eventos('limite=2'); assert.strictEqual(pag.length, 2);
    assert.ok((await eventos(`antesDe=${pag[1].id}&limite=2`)).every((e) => e.id < pag[1].id));

    // ---- Dashboard (CU-09): datos en 2031 para no mezclarse con datos reales ----
    const cat = (await A('POST', '/api/categorias', { nombre: 'zy_Cat' })).cuerpo;
    const mk = async (codigo, precio) => (await A('POST', '/api/productos', { codigo, nombre: `p ${codigo}`, presentacion: 'u', categoriaId: cat.id, precioUnitario: precio, stockMinimo: 5 })).cuerpo;
    const pa = await mk('ZY-A', '10.00'); const pb = await mk('ZY-B', '10.00');
    const evP = await eventos(`tabla=producto&registro=${pa.id}`);
    assert.ok(evP.some((e) => e.operacion === 'INSERT'));
    await A('PUT', `/api/productos/${pa.id}`, { codigo: 'ZY-A', nombre: 'p ZY-A', presentacion: 'u', categoriaId: cat.id, precioUnitario: '10.00', stockMinimo: 5, activo: true }); // sin cambio relevante
    const nP = (await eventos(`tabla=producto&registro=${pa.id}`)).length;
    await A('PUT', `/api/productos/${pa.id}`, { codigo: 'ZY-A', nombre: 'p ZY-A', presentacion: 'u', categoriaId: cat.id, precioUnitario: '11.00', stockMinimo: 5, activo: true });
    await A('PUT', `/api/productos/${pa.id}`, { codigo: 'ZY-A', nombre: 'p ZY-A', presentacion: 'u', categoriaId: cat.id, precioUnitario: '10.00', stockMinimo: 5, activo: true });
    const evP2 = await eventos(`tabla=producto&registro=${pa.id}`);
    assert.strictEqual(evP2.length, nP + 2); assert.ok(evP2[0].datos._cambios.includes('precio_unitario') && evP2[0].usuario === 'zy_admin');
    const cli = (await A('POST', '/api/clientes', { nombre: 'zy_cliente', telefono: '987654321' })).cuerpo;
    const idVend = (await usuarios.buscarPorNombreUsuario('zy_vend')).usuario.id;
    const venta = async (fecha, canal, estado, total, lineas) => {
      const id = (await pool.query('INSERT INTO venta (fecha_hora, canal, metodo_pago, estado, total, cliente_id, usuario_id) VALUES ($1,$2,\'YAPE\',$3,$4,$5,$6) RETURNING id', [fecha, canal, estado, total, cli.id, idVend])).rows[0].id;
      for (const [p, cant, precio] of lineas) await pool.query('INSERT INTO detalle_venta (venta_id, producto_id, cantidad, precio_aplicado, subtotal) VALUES ($1,$2,$3,$4,$5)', [id, p.id, cant, precio, (cant * precio).toFixed(2)]);
    };
    await venta('2031-03-10 12:00:00-05', 'LOCAL', 'REGISTRADA', '30.00', [[pa, 2, 10], [pb, 1, 10]]);
    await venta('2031-03-10 18:00:00-05', 'DELIVERY', 'REGISTRADA', '25.50', [[pa, 1, 10], [pb, 1, 15.5]]);
    await venta('2031-03-10 19:00:00-05', 'LOCAL', 'ANULADA', '100.00', [[pa, 10, 10]]);       // RN-17: no cuenta
    await venta('2031-03-12 10:00:00-05', 'LOCAL', 'REGISTRADA', '10.00', [[pa, 1, 10]]);
    await venta('2031-04-01 10:00:00-05', 'LOCAL', 'REGISTRADA', '7.00', [[pb, 1, 7]]);
    const D = (q, t = admin) => A('GET', `/api/dashboard/resumen?${q}`, null, t);
    let r = (await D('periodo=dia&fecha=2031-03-10')).cuerpo;
    assert.strictEqual(r.totalVendido, '55.50'); assert.strictEqual(r.numeroVentas, 2); assert.strictEqual(r.ticketPromedio, '27.75'); assert.strictEqual(r.sinDatos, false);
    assert.deepStrictEqual(r.ventasPorCanal.map((c) => [c.canal, c.ventas, c.total]), [['LOCAL', 1, '30.00'], ['DELIVERY', 1, '25.50'], ['MAYORISTA', 0, '0.00']]);
    assert.deepStrictEqual(r.masVendidos.map((p) => [p.productoId, p.unidades, p.importe]), [[Number(pa.id), 3, '30.00'], [Number(pb.id), 2, '25.50']]);
    r = (await D('periodo=semana&fecha=2031-03-12')).cuerpo;
    assert.deepStrictEqual([r.desde, r.hasta, r.totalVendido, r.numeroVentas], ['2031-03-10', '2031-03-16', '65.50', 3]);
    r = (await D('periodo=mes&fecha=2031-03-20')).cuerpo;
    assert.deepStrictEqual([r.desde, r.hasta, r.totalVendido], ['2031-03-01', '2031-03-31', '65.50']);
    r = (await D('periodo=dia&fecha=2031-03-10&canal=DELIVERY')).cuerpo;
    assert.deepStrictEqual([r.totalVendido, r.numeroVentas], ['25.50', 1]);
    r = (await D(`periodo=dia&fecha=2031-03-10&producto=${pb.id}`)).cuerpo;
    assert.deepStrictEqual([r.totalVendido, r.numeroVentas, r.masVendidos.length], ['25.50', 2, 1]);
    r = (await D('periodo=dia&fecha=2031-05-05')).cuerpo;
    assert.deepStrictEqual([r.sinDatos, r.totalVendido, r.numeroVentas, r.ticketPromedio], [true, '0.00', 0, '0.00']); // A1
    assert.strictEqual((await D('periodo=siglo')).estado, 422);
    assert.strictEqual((await D('fecha=2031-02-30')).estado, 422);
    assert.strictEqual((await D('periodo=dia', vend)).estado, 403);
    assert.strictEqual((await D('periodo=dia', prod)).estado, 403);
    // alertas: ZY-A y ZY-B tienen stock 0 y mínimo 5
    const al = await A('GET', '/api/dashboard/alertas-stock', null, prod);
    assert.strictEqual(al.estado, 200); assert.ok(al.cuerpo.productos.some((p) => p.codigo === 'ZY-A'));
    assert.strictEqual((await A('GET', '/api/dashboard/alertas-stock', null, vend)).estado, 403);
  } finally {
    api.cerrar(); await limpiar(pool); await pool.end();
  }
});

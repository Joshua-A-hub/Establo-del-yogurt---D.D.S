'use strict';
// Requiere PostgreSQL con TEST_DB_* (si faltan, se omite). Aplica las migraciones al empezar.
const test = require('node:test');
const assert = require('node:assert');
const { montarApi } = require('../fakes/montarApi');
const { migrar } = require('../../backend/src/migrar');
const { crearPoolPostgres } = require('../../backend/src/infrastructure/database/connection');
const PostgresUnitOfWork = require('../../backend/src/infrastructure/database/PostgresUnitOfWork');
const R = (n) => require(`../../backend/src/infrastructure/repositories/Postgres${n}Repository`);
const InventarioService = require('../../backend/src/core/application/services/InventarioService');
const VentaService = require('../../backend/src/core/application/services/VentaService');
const FacturacionService = require('../../backend/src/core/application/services/FacturacionService');
const SerieService = require('../../backend/src/core/application/services/SerieService');
const EmisorSimulado = require('../../backend/src/infrastructure/facturacion/EmisorSimulado');
const crearDatosBase = require('../../backend/src/infrastructure/auth/crearDatosBase');

const cfg = process.env.TEST_DB_NAME && {
  host: process.env.TEST_DB_HOST || 'localhost', port: Number(process.env.TEST_DB_PORT || 5432),
  database: process.env.TEST_DB_NAME, user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD,
};

async function limpiar(pool) {
  const ventas = "(SELECT venta_id FROM detalle_venta WHERE producto_id IN (SELECT id FROM producto WHERE codigo LIKE 'ZC-%') UNION SELECT id FROM venta WHERE cliente_id IN (SELECT id FROM cliente WHERE nombre LIKE 'zc_%'))";
  await pool.query(`DELETE FROM comprobante WHERE comprobante_ref_id IS NOT NULL AND venta_id IN ${ventas}`);
  await pool.query(`DELETE FROM comprobante WHERE venta_id IN ${ventas}`);
  await pool.query("DELETE FROM movimiento_inventario WHERE producto_id IN (SELECT id FROM producto WHERE codigo LIKE 'ZC-%')");
  await pool.query(`DELETE FROM venta WHERE id IN ${ventas}`);
  await pool.query("DELETE FROM cliente WHERE nombre LIKE 'zc_%'");
  await pool.query("DELETE FROM producto WHERE codigo LIKE 'ZC-%'");
  await pool.query("DELETE FROM categoria WHERE nombre LIKE 'zc_%'");
  await pool.query("DELETE FROM serie_comprobante WHERE serie IN ('FZC1','XZC1') AND ultimo_correlativo = 0");
  await pool.query("DELETE FROM usuario WHERE nombre_usuario LIKE 'zc_%'");
}

test('comprobantes sobre PostgreSQL: emisión, envío, notas de crédito y cancelación', { skip: !cfg && 'sin TEST_DB_*' }, async () => {
  const pool = crearPoolPostgres(cfg, { max: 12 });
  await migrar(pool, { log() {} });
  await limpiar(pool);
  await crearDatosBase({ pool, log() {} });
  const uow = new PostgresUnitOfWork(pool);
  const productos = new (R('Producto'))(pool, uow); const clientes = new (R('Cliente'))(pool);
  const inventario = new InventarioService({ movimientos: new (R('Movimiento'))(pool, uow), productos });
  const ventas = new (R('Venta'))(pool, uow); const series = new (R('Serie'))(pool, uow);
  const base = new EmisorSimulado(); const estado = { forzar: null };
  const emisor = { emitir: (c) => (estado.forzar ? estado.forzar(c) : base.emitir(c)) };
  const facturacionService = new FacturacionService({ uow, comprobantes: new (R('Comprobante'))(pool, uow), series, ventas, emisor, empresa: { ruc: '20000000001', nombre: 'EMPRESA PRUEBA', direccion: 'x' }, log() {}, generadorPdf: require('../../backend/src/infrastructure/facturacion/ComprobantePdf').generarPdf });
  const ventaService = new VentaService({ uow, ventas, productos, clientes, inventario, facturacion: facturacionService });
  ventaService.log = () => {};
  const api = await montarApi({
    usuarios: new (R('Usuario'))(pool), ventaService, facturacionService, serieService: new SerieService({ series }),
    catalogo: { categorias: new (R('Categoria'))(pool), productos, clientes },
  });
  try {
    const admin = await api.tokenDe('zc_admin', 'ADMINISTRADOR'); const vend = await api.tokenDe('zc_vend', 'VENDEDOR');
    const idVend = (await api.usuarios.buscarPorNombreUsuario('zc_vend')).usuario.id; const idAdmin = (await api.usuarios.buscarPorNombreUsuario('zc_admin')).usuario.id;
    const A = (m, r, cuerpo, token = vend) => api.llamar(m, r, { token, cuerpo });
    const cat = (await A('POST', '/api/categorias', { nombre: 'zc_Cat' }, admin)).cuerpo;
    const crearProd = async (codigo, extra) => (await A('POST', '/api/productos', { codigo, nombre: `p ${codigo}`, presentacion: 'u', categoriaId: cat.id, ...extra }, admin)).cuerpo;
    const pa = await crearProd('ZC-A', { precioUnitario: '10.00', precioMayorista: '8.00' });
    const pb = await crearProd('ZC-B', { precioUnitario: '13.00', unidadesPorVenta: 2 });
    const pcaro = await crearProd('ZC-CARO', { precioUnitario: '800.00' });
    const pe = await crearProd('ZC-E', { precioUnitario: '1.00' });
    for (const [p, n] of [[pa, 100], [pb, 20], [pcaro, 10], [pe, 30]]) await inventario.ajustar({ productoId: p.id, cantidad: n, observacion: 'prueba', usuarioId: idAdmin });
    const stock = async (p) => Number((await pool.query('SELECT stock FROM producto WHERE id = $1', [p.id])).rows[0].stock);
    const cli = async (nombre, extra) => (await A('POST', '/api/clientes', { nombre: `zc_${nombre}`, ...extra }, admin)).cuerpo;
    const cDni = await cli('dni', { tipoDocumento: 'DNI', numeroDocumento: '72345678', direccion: 'Jr. Prueba 1' });
    const cRuc = await cli('ruc', { tipo: 'DISTRIBUIDOR', tipoDocumento: 'RUC', numeroDocumento: '20123456786', direccion: 'Av. Ruc 2' });
    const cRech = await cli('rechaza', { tipo: 'DISTRIBUIDOR', tipoDocumento: 'RUC', numeroDocumento: '20991234561' });
    const cCaido = await cli('caido', { tipo: 'DISTRIBUIDOR', tipoDocumento: 'RUC', numeroDocumento: '20881234565' });
    for (const c of [cDni, cRuc, cRech, cCaido]) assert.ok(c.id, JSON.stringify(c));
    const local = (items, extra = {}) => A('POST', '/api/ventas', { canal: 'LOCAL', metodoPago: 'YAPE', items, ...extra });
    const ult = async (serie) => Number((await pool.query('SELECT ultimo_correlativo FROM serie_comprobante WHERE serie = $1', [serie])).rows[0].ultimo_correlativo);

    // --- boleta por defecto, sin cliente (CLIENTES VARIOS), con desglose del IGV
    const v1 = await local([{ productoId: pa.id, cantidad: 2 }, { productoId: pb.id, cantidad: 1 }]);
    assert.strictEqual(v1.estado, 201, JSON.stringify(v1.cuerpo));
    assert.strictEqual(v1.cuerpo.comprobantes.length, 1);
    const b1 = (await A('GET', `/api/comprobantes/${v1.cuerpo.comprobantes[0].id}`)).cuerpo;
    assert.match(b1.numero, /^B001-\d{8}$/); assert.strictEqual(b1.tipo, 'BOLETA');
    assert.strictEqual(b1.estadoSunat, 'ACEPTADO'); assert.strictEqual(b1.intentosEnvio, 1); assert.strictEqual(b1.hash.length, 64);
    assert.deepStrictEqual([b1.receptor.nombre, b1.receptor.tipoDocumento, b1.receptor.numeroDocumento], ['CLIENTES VARIOS', 'SIN_DOC', null]);
    assert.deepStrictEqual([b1.opGravada, b1.igv, b1.total], ['27.97', '5.03', '33.00']); assert.strictEqual(b1.total, v1.cuerpo.total); // RN-26
    const v2 = await local([{ productoId: pa.id, cantidad: 1 }]);
    const b2 = (await A('GET', `/api/comprobantes/${v2.cuerpo.comprobantes[0].id}`)).cuerpo;
    assert.strictEqual(b2.correlativo, b1.correlativo + 1); // consecutivo
    const aud = (await pool.query("SELECT usuario_id::int FROM auditoria WHERE tabla = 'comprobante' AND registro_id = $1 ORDER BY id", [String(b1.id)])).rows;
    assert.ok(aud.length >= 2 && aud.every((x) => x.usuario_id === idVend)); // emisión y respuesta, con su usuario

    // --- factura: exige RUC; si falla, no queda nada ni se gasta un número (RN-24)
    const f0 = await ult('F001'); const stockAntes = await stock(pa);
    const mal = await local([{ productoId: pa.id, cantidad: 1 }], { clienteId: cDni.id, tipoComprobante: 'FACTURA' });
    assert.strictEqual(mal.estado, 422); assert.strictEqual(mal.cuerpo.error.campo, 'tipoComprobante');
    assert.strictEqual((await local([{ productoId: pa.id, cantidad: 1 }], { tipoComprobante: 'FACTURA' })).estado, 422); // sin cliente
    assert.strictEqual(await ult('F001'), f0); assert.strictEqual(await stock(pa), stockAntes);
    const vf = await A('POST', '/api/ventas', { canal: 'MAYORISTA', metodoPago: 'PLIN', clienteId: cRuc.id, tipoComprobante: 'FACTURA', items: [{ productoId: pa.id, cantidad: 3 }] });
    assert.strictEqual(vf.estado, 201, JSON.stringify(vf.cuerpo));
    const fac = (await A('GET', `/api/comprobantes/${vf.cuerpo.comprobantes[0].id}`)).cuerpo;
    assert.match(fac.numero, /^F001-\d{8}$/); assert.deepStrictEqual([fac.receptor.tipoDocumento, fac.receptor.nombre, fac.total], ['RUC', 'zc_ruc', '24.00']);

    // --- boleta de más de S/ 700 exige documento
    const caro = [{ productoId: pcaro.id, cantidad: 1 }];
    const sinDoc = await local(caro); assert.strictEqual(sinDoc.estado, 422); assert.strictEqual(sinDoc.cuerpo.error.campo, 'clienteId');
    assert.strictEqual((await local(caro, { clienteId: cDni.id })).estado, 201);
    assert.strictEqual((await local([{ productoId: pcaro.id, cantidad: 1 }, { productoId: pe.id, cantidad: 1 }].slice(0, 1), {})).estado, 422);

    // --- la SUNAT rechaza: la venta se conserva y se emite un comprobante nuevo (RN-25)
    const vr = await A('POST', '/api/ventas', { canal: 'MAYORISTA', metodoPago: 'YAPE', clienteId: cRech.id, tipoComprobante: 'FACTURA', items: [{ productoId: pa.id, cantidad: 1 }] });
    assert.strictEqual(vr.estado, 201);
    const rech = (await A('GET', `/api/comprobantes/${vr.cuerpo.comprobantes[0].id}`)).cuerpo;
    assert.deepStrictEqual([rech.estadoSunat, rech.codigoRespuesta], ['RECHAZADO', '2800']);
    assert.strictEqual((await A('POST', `/api/comprobantes/${rech.id}/nota-credito`, { motivo: 'ERROR_EN_RUC' })).estado, 409); // un rechazado no lleva nota
    assert.strictEqual((await A('PUT', `/api/clientes/${cRech.id}`, { tipo: 'DISTRIBUIDOR', nombre: 'zc_rechaza', tipoDocumento: 'RUC', numeroDocumento: '20123456794' }, admin)).estado, 200); // se corrige el dato
    const nuevo = await A('POST', `/api/ventas/${vr.cuerpo.id}/comprobante`, { tipoComprobante: 'FACTURA' });
    assert.strictEqual(nuevo.estado, 201, JSON.stringify(nuevo.cuerpo));
    assert.deepStrictEqual(nuevo.cuerpo.comprobantes.map((c) => c.estadoSunat), ['RECHAZADO', 'ACEPTADO']);
    assert.strictEqual((await A('POST', `/api/ventas/${vr.cuerpo.id}/comprobante`, { tipoComprobante: 'FACTURA' })).estado, 409); // ya hay uno vigente
    const dup = await pool.query("INSERT INTO comprobante (venta_id, serie_id, correlativo, receptor_tipo_documento, receptor_nombre, total, usuario_id) SELECT $1, id, 999999, 'SIN_DOC', 'x', 0, $2 FROM serie_comprobante WHERE serie = 'B001'", [vr.cuerpo.id, idVend]).catch((e) => e);
    assert.match(dup.message, /comprobante vigente/); // el disparador de la migración 003 lo respalda

    // --- el proveedor no responde: queda pendiente y se reenvía (RN-25)
    const vc = await A('POST', '/api/ventas', { canal: 'MAYORISTA', metodoPago: 'YAPE', clienteId: cCaido.id, tipoComprobante: 'FACTURA', items: [{ productoId: pa.id, cantidad: 1 }] });
    assert.strictEqual(vc.estado, 201); assert.strictEqual(vc.cuerpo.comprobantes[0].estadoSunat, 'PENDIENTE');
    const idC = vc.cuerpo.comprobantes[0].id;
    let pen = (await A('GET', `/api/comprobantes/${idC}`)).cuerpo; assert.strictEqual(pen.intentosEnvio, 1);
    pen = (await A('POST', `/api/comprobantes/${idC}/reenvio`)).cuerpo; assert.deepStrictEqual([pen.estadoSunat, pen.intentosEnvio], ['PENDIENTE', 2]);
    estado.forzar = (c) => ({ estado: 'ACEPTADO', codigo: '0', mensaje: 'ok', hash: 'a'.repeat(64), urlPdf: null, urlXml: null });
    const masivo = (await A('POST', '/api/comprobantes/reenvio')).cuerpo;
    assert.ok(masivo.aceptados >= 1 && masivo.pendientes === 0, JSON.stringify(masivo));
    estado.forzar = null;
    assert.strictEqual((await A('GET', `/api/comprobantes/${idC}`)).cuerpo.estadoSunat, 'ACEPTADO');
    assert.strictEqual((await A('POST', `/api/comprobantes/${idC}/reenvio`)).cuerpo.intentosEnvio, 3); // ya aceptado: no se vuelve a enviar

    // --- nota de crédito por error de RUC: anula el comprobante, no la venta (RN-27)
    const nota = await A('POST', `/api/comprobantes/${fac.id}/nota-credito`, { motivo: 'ERROR_EN_RUC' });
    assert.strictEqual(nota.estado, 201, JSON.stringify(nota.cuerpo));
    assert.match(nota.cuerpo.numero, /^FC01-\d{8}$/);
    assert.deepStrictEqual([nota.cuerpo.tipo, nota.cuerpo.estadoSunat, nota.cuerpo.total, nota.cuerpo.referencia.numero, nota.cuerpo.motivoNota], ['NOTA_CREDITO', 'ACEPTADO', '24.00', fac.numero, 'ERROR_EN_RUC']);
    assert.strictEqual((await A('GET', `/api/ventas/${vf.cuerpo.id}`)).cuerpo.estado, 'REGISTRADA');
    assert.strictEqual((await A('POST', `/api/comprobantes/${fac.id}/nota-credito`, { motivo: 'ERROR_EN_RUC' })).estado, 409); // una sola nota
    assert.strictEqual((await A('POST', `/api/comprobantes/${b1.id}/nota-credito`, { motivo: 'ERROR_EN_RUC' })).estado, 422); // solo facturas
    assert.strictEqual((await A('POST', `/api/comprobantes/${nota.cuerpo.id}/nota-credito`, { motivo: 'DEVOLUCION_TOTAL' })).estado, 409); // una nota no se corrige
    assert.strictEqual((await A('POST', `/api/ventas/${vf.cuerpo.id}/comprobante`, { tipoComprobante: 'FACTURA' })).estado, 201); // factura nueva

    // --- nota por devolución total: anula la venta y devuelve el stock
    const sA = await stock(pa); const vd = await local([{ productoId: pa.id, cantidad: 4 }, { productoId: pb.id, cantidad: 2 }]);
    assert.strictEqual(await stock(pa), sA - 4);
    const nd = await A('POST', `/api/comprobantes/${vd.cuerpo.comprobantes[0].id}/nota-credito`, { motivo: 'DEVOLUCION_TOTAL' });
    assert.strictEqual(nd.estado, 201, JSON.stringify(nd.cuerpo));
    assert.match(nd.cuerpo.numero, /^BC01-/); assert.strictEqual(await stock(pa), sA);
    assert.strictEqual((await A('GET', `/api/ventas/${vd.cuerpo.id}`)).cuerpo.estado, 'ANULADA');
    assert.strictEqual((await A('POST', `/api/comprobantes/${vd.cuerpo.comprobantes[0].id}/nota-credito`, { motivo: 'ANULACION_OPERACION' })).estado, 409);

    // --- cancelación de un pedido delivery (CU-10, RN-16)
    const cancelable = async (items) => (await A('POST', '/api/ventas', { canal: 'DELIVERY', metodoPago: 'EFECTIVO', clienteId: cDni.id, items })).cuerpo;
    const sB = await stock(pb); const sA2 = await stock(pa);
    const pedido = await cancelable([{ productoId: pa.id, cantidad: 2 }, { productoId: pb.id, cantidad: 3 }]);
    assert.strictEqual(await stock(pb), sB - 6);
    assert.strictEqual((await A('POST', `/api/ventas/${pedido.id}/cancelacion`, undefined, admin)).estado, 403);
    await A('PATCH', `/api/ventas/${pedido.id}/entrega`, { estado: 'EN_CAMINO' });
    const cx = await A('POST', `/api/ventas/${pedido.id}/cancelacion`);
    assert.strictEqual(cx.estado, 200, JSON.stringify(cx.cuerpo));
    assert.deepStrictEqual([cx.cuerpo.estado, cx.cuerpo.entrega.estado], ['ANULADA', 'CANCELADA']);
    assert.strictEqual(await stock(pb), sB); assert.strictEqual(await stock(pa), sA2); // la botella devuelve 6 porciones
    assert.deepStrictEqual(cx.cuerpo.comprobantes.map((c) => [c.tipo, c.estadoSunat]), [['BOLETA', 'ACEPTADO'], ['NOTA_CREDITO', 'ACEPTADO']]);
    const ent = (await pool.query("SELECT tipo, cantidad::int FROM movimiento_inventario WHERE venta_id = $1 ORDER BY id", [pedido.id])).rows;
    assert.deepStrictEqual(ent.map((x) => x.tipo), ['SALIDA_VENTA', 'SALIDA_VENTA', 'ENTRADA_ANULACION', 'ENTRADA_ANULACION']);
    assert.strictEqual((await pool.query("SELECT sum(cantidad)::int s FROM movimiento_inventario WHERE venta_id = $1", [pedido.id])).rows[0].s, 0);
    assert.strictEqual((await A('POST', `/api/ventas/${pedido.id}/cancelacion`)).estado, 409); // ya anulada
    assert.strictEqual((await A('POST', `/api/ventas/${v1.cuerpo.id}/cancelacion`)).estado, 409); // no es delivery
    const entregado = await cancelable([{ productoId: pe.id, cantidad: 1 }]);
    await A('PATCH', `/api/ventas/${entregado.id}/entrega`, { estado: 'EN_CAMINO' }); await A('PATCH', `/api/ventas/${entregado.id}/entrega`, { estado: 'ENTREGADA' });
    assert.strictEqual((await A('POST', `/api/ventas/${entregado.id}/cancelacion`)).cuerpo.error.codigo, 'TRANSICION_ENTREGA_INVALIDA');
    assert.strictEqual((await A('PATCH', `/api/ventas/${entregado.id}/entrega`, { estado: 'CANCELADA' })).estado, 409);
    const lista = (await A('GET', '/api/ventas?estado=ANULADA', undefined, admin)).cuerpo.ventas; assert.ok(lista.some((x) => x.id === pedido.id));

    // --- cancelar cuando el comprobante original sigue pendiente: la nota espera y sale después, en orden
    const vp = await A('POST', '/api/ventas', { canal: 'DELIVERY', metodoPago: 'YAPE', clienteId: cCaido.id, tipoComprobante: 'FACTURA', entrega: { direccion: 'Jr. Caído 5' }, items: [{ productoId: pe.id, cantidad: 2 }] });
    assert.strictEqual(vp.cuerpo.comprobantes[0].estadoSunat, 'PENDIENTE');
    const cp = await A('POST', `/api/ventas/${vp.cuerpo.id}/cancelacion`);
    assert.strictEqual(cp.estado, 200, JSON.stringify(cp.cuerpo));
    assert.deepStrictEqual(cp.cuerpo.comprobantes.map((c) => c.estadoSunat), ['PENDIENTE', 'PENDIENTE']);
    estado.forzar = () => ({ estado: 'ACEPTADO', codigo: '0', mensaje: 'ok', hash: null, urlPdf: null, urlXml: null });
    await A('POST', '/api/comprobantes/reenvio'); estado.forzar = null;
    assert.deepStrictEqual((await A('GET', `/api/ventas/${vp.cuerpo.id}`)).cuerpo.comprobantes.map((c) => c.estadoSunat), ['ACEPTADO', 'ACEPTADO']);

    // --- PDF y listados
    const pdf = await fetch(`${api.base}/api/comprobantes/${fac.id}/pdf`, { headers: { authorization: `Bearer ${vend}` } });
    assert.strictEqual(pdf.status, 200); assert.match(pdf.headers.get('content-type'), /application\/pdf/);
    assert.strictEqual(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
    assert.strictEqual((await A('GET', '/api/comprobantes/999999/pdf')).estado, 404);
    const hoy = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
    const lc = (await A('GET', `/api/comprobantes?tipo=NOTA_CREDITO&estado=ACEPTADO&desde=${hoy}&hasta=${hoy}`, undefined, admin)).cuerpo.comprobantes;
    assert.ok(lc.length >= 3 && lc.every((x) => x.tipo === 'NOTA_CREDITO'));
    assert.strictEqual((await A('GET', `/api/comprobantes?venta=${vr.cuerpo.id}`)).cuerpo.comprobantes.length, 2);
    assert.strictEqual((await A('GET', '/api/comprobantes?estado=XX')).estado, 422);

    // --- series (RN-23)
    assert.strictEqual((await A('POST', '/api/series', { tipoComprobante: 'FACTURA', serie: 'FZC1' })).estado, 403);
    const s1 = await A('POST', '/api/series', { tipoComprobante: 'FACTURA', serie: 'fzc1' }, admin);
    assert.strictEqual(s1.estado, 201); assert.deepStrictEqual([s1.cuerpo.serie, s1.cuerpo.activa, s1.cuerpo.ultimoCorrelativo], ['FZC1', true, 0]);
    assert.strictEqual((await A('POST', '/api/series', { tipoComprobante: 'FACTURA', serie: 'XZC1' }, admin)).estado, 422); // no empieza con F
    assert.strictEqual((await A('POST', '/api/series', { tipoComprobante: 'FACTURA', serie: 'FZC1' }, admin)).estado, 409);
    assert.strictEqual((await A('PATCH', `/api/series/${s1.cuerpo.id}`, { activa: false }, admin)).cuerpo.activa, false);
    assert.ok((await A('GET', '/api/series')).cuerpo.series.length >= 5);
    assert.strictEqual((await A('GET', `/api/series/${s1.cuerpo.id}`)).cuerpo.serie, 'FZC1');
    const unica = (await A('GET', '/api/series')).cuerpo.series.find((s) => s.serie === 'B001');
    assert.strictEqual((await A('PATCH', `/api/series/${unica.id}`, { activa: false }, admin)).estado, 409); // debe quedar una activa

    // --- numeración sin saltos con ventas simultáneas
    const antes = await ult('B001');
    const res = await Promise.all(Array.from({ length: 10 }, () => local([{ productoId: pe.id, cantidad: 1 }])));
    assert.ok(res.every((r) => r.estado === 201));
    const nums = (await pool.query("SELECT correlativo FROM comprobante WHERE serie_id = (SELECT id FROM serie_comprobante WHERE serie = 'B001') AND correlativo > $1 ORDER BY correlativo", [antes])).rows.map((r) => r.correlativo);
    assert.deepStrictEqual(nums, Array.from({ length: 10 }, (_, i) => antes + 1 + i));
    assert.strictEqual(await ult('B001'), antes + 10);
  } finally {
    await limpiar(pool); api.cerrar(); await pool.end();
  }
});

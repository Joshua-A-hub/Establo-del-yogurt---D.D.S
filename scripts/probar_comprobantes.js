'use strict';
/**
 * Prueba guiada de la etapa 6 (comprobantes, notas de crédito y cancelación de pedidos).
 * Requiere los datos de demostración (usa sus clientes, productos y el usuario "vendedor"):
 *
 *     docker compose exec app node scripts/cargar_datos_demo.js --reponer
 *     docker compose exec app node scripts/probar_comprobantes.js
 *
 * Registra ventas reales de demostración (son historial: no se borran) y emite sus comprobantes
 * con el emisor SIMULADO (no se envía nada a la SUNAT).
 */
const BASE = `http://localhost:${process.env.PORT || 3000}/api`;
const CLAVE_DEMO = process.env.DEMO_CLAVE || 'Demo-Establo-2026';
let ok = 0; let fallos = 0; let token = null;

async function llamar(metodo, ruta, cuerpo, tk = token) {
  const r = await fetch(BASE + ruta, {
    method: metodo, headers: { 'content-type': 'application/json', ...(tk ? { authorization: `Bearer ${tk}` } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const ct = r.headers.get('content-type') || '';
  const t = ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer());
  return { estado: r.status, cuerpo: t, tipo: ct };
}
function comprobar(d, c, det) { if (c) { ok += 1; console.log(`  ✔ ${d}`); } else { fallos += 1; console.log(`  ✘ ${d}${det ? `  -> ${det}` : ''}`); } }
const titulo = (t) => console.log(`\n${t}`);
const msg = (r) => (r.cuerpo && r.cuerpo.error ? `${r.estado} ${r.cuerpo.error.codigo}: ${r.cuerpo.error.mensaje}` : `estado ${r.estado}`);

async function main() {
  const login = await llamar('POST', '/auth/login', { nombreUsuario: 'vendedor', clave: CLAVE_DEMO }, null);
  if (login.estado !== 200) { console.log('No se pudo entrar como "vendedor". Ejecute antes: docker compose exec app node scripts/cargar_datos_demo.js'); process.exit(1); }
  token = login.cuerpo.token;
  const prods = (await llamar('GET', '/productos')).cuerpo.productos;
  const fresa = prods.find((p) => p.codigo === 'YOG-FRE-500'); const botella = prods.find((p) => p.codigo === 'YOG-NAT-1000'); const griego = prods.find((p) => p.codigo === 'GRI-NAT-250');
  const cls = (await llamar('GET', '/clientes?q=demo')).cuerpo.clientes;
  const maria = cls.find((c) => c.nombre.startsWith('María')); const bodega = cls.find((c) => c.nombre.startsWith('Bodega'));
  const rechaza = cls.find((c) => /rechazado/.test(c.nombre)); const caida = cls.find((c) => /sin respuesta/.test(c.nombre));
  if (!fresa || !botella || !griego || !maria || !bodega || !rechaza || !caida) { console.log('Faltan datos de demostración. Ejecute: docker compose exec app node scripts/cargar_datos_demo.js --reponer'); process.exit(1); }
  const stockDe = async (p) => (await llamar('GET', `/productos/${p.id}`)).cuerpo.stock;
  if ((await stockDe(fresa)) < 20 || (await stockDe(botella)) < 20) { console.log('Poco stock. Ejecute: docker compose exec app node scripts/cargar_datos_demo.js --reponer'); process.exit(1); }
  const venta = (cuerpo) => llamar('POST', '/ventas', { metodoPago: 'YAPE', ...cuerpo });

  titulo('1. Series de comprobantes (RN-23)');
  let r = await llamar('GET', '/series');
  const nombres = r.cuerpo.series.map((s) => s.serie);
  comprobar('Existen F001, B001, FC01 y BC01', ['F001', 'B001', 'FC01', 'BC01'].every((s) => nombres.includes(s)), nombres.join(','));

  titulo('2. Boleta automática (CU-11)');
  r = await venta({ canal: 'LOCAL', items: [{ productoId: fresa.id, cantidad: 2 }, { productoId: botella.id, cantidad: 1 }] });
  const b = r.cuerpo.comprobantes && r.cuerpo.comprobantes[0];
  comprobar('La venta sin cliente genera una boleta B001 aceptada', r.estado === 201 && b && /^B001-\d{8}$/.test(b.numero) && b.estadoSunat === 'ACEPTADO', msg(r));
  const boleta = (await llamar('GET', `/comprobantes/${b.id}`)).cuerpo;
  comprobar('Receptor "CLIENTES VARIOS" y desglose del IGV: base 24.58 + IGV 4.42 = 29.00', boleta.receptor.nombre === 'CLIENTES VARIOS' && boleta.opGravada === '24.58' && boleta.igv === '4.42' && boleta.total === '29.00', JSON.stringify(boleta));
  r = await llamar('GET', `/comprobantes/${b.id}/pdf`);
  comprobar('Se descarga la representación impresa en PDF', r.estado === 200 && r.tipo.includes('pdf') && r.cuerpo.subarray(0, 5).toString() === '%PDF-', msg(r));

  titulo('3. Factura (RN-24)');
  r = await venta({ canal: 'LOCAL', clienteId: maria.id, tipoComprobante: 'FACTURA', items: [{ productoId: fresa.id, cantidad: 1 }] });
  comprobar('Una factura a un cliente con DNI se rechaza y propone la boleta', r.estado === 422 && /RUC/.test(r.cuerpo.error.mensaje), msg(r));
  r = await venta({ canal: 'MAYORISTA', clienteId: bodega.id, tipoComprobante: 'FACTURA', items: [{ productoId: fresa.id, cantidad: 4 }] });
  const fac = r.cuerpo.comprobantes && r.cuerpo.comprobantes[0];
  comprobar('Factura F001 al distribuidor con RUC: 4 x 7.50 = S/ 30.00, aceptada', r.estado === 201 && fac && /^F001-/.test(fac.numero) && fac.total === '30.00' && fac.estadoSunat === 'ACEPTADO', msg(r));
  const ventaFacId = r.cuerpo.id;

  titulo('4. La SUNAT rechaza el comprobante (CU-11 A4, RN-25)');
  r = await venta({ canal: 'MAYORISTA', clienteId: rechaza.id, tipoComprobante: 'FACTURA', items: [{ productoId: fresa.id, cantidad: 1 }] });
  comprobar('La venta SE REGISTRA aunque el comprobante sea rechazado', r.estado === 201 && r.cuerpo.estado === 'REGISTRADA' && r.cuerpo.comprobantes[0].estadoSunat === 'RECHAZADO', msg(r));
  const vRech = r.cuerpo.id;
  const rech = (await llamar('GET', `/comprobantes/${r.cuerpo.comprobantes[0].id}`)).cuerpo;
  comprobar('Se guarda el código y el motivo del rechazo', rech.codigoRespuesta === '2800' && rech.mensajeSunat.length > 0, rech.mensajeSunat);
  r = await llamar('POST', `/ventas/${vRech}/comprobante`, { tipoComprobante: 'FACTURA' });
  comprobar('Se puede emitir un comprobante nuevo para esa venta (con el siguiente número)', r.estado === 201 && r.cuerpo.comprobantes.length === 2 && r.cuerpo.comprobantes[0].numero !== r.cuerpo.comprobantes[1].numero, msg(r));
  console.log('    (el nuevo vuelve a ser rechazado porque el RUC del cliente no se corrigió; con el dato corregido saldría aceptado)');

  titulo('5. El proveedor no responde (CU-11 A3 y A6)');
  r = await venta({ canal: 'MAYORISTA', clienteId: caida.id, tipoComprobante: 'FACTURA', items: [{ productoId: fresa.id, cantidad: 1 }] });
  comprobar('La venta se registra y el comprobante queda PENDIENTE', r.estado === 201 && r.cuerpo.comprobantes[0].estadoSunat === 'PENDIENTE', msg(r));
  r = await llamar('POST', '/comprobantes/reenvio');
  comprobar('Reenviar pendientes: sigue sin responder, no se pierde nada', r.estado === 200 && r.cuerpo.pendientes >= 1, JSON.stringify(r.cuerpo));

  titulo('6. Nota de crédito por error de RUC (RN-27)');
  r = await llamar('POST', `/comprobantes/${fac.id}/nota-credito`, { motivo: 'ERROR_EN_RUC' });
  comprobar('La nota FC01 referencia la factura y repite su total', r.estado === 201 && /^FC01-/.test(r.cuerpo.numero) && r.cuerpo.referencia.numero === fac.numero && r.cuerpo.total === '30.00', msg(r));
  r = await llamar('POST', `/comprobantes/${fac.id}/nota-credito`, { motivo: 'ERROR_EN_RUC' });
  comprobar('Cada comprobante admite una sola nota', r.estado === 409, msg(r));
  r = await llamar('GET', `/ventas/${ventaFacId}`);
  comprobar('La venta sigue registrada (solo se corrigió el comprobante)', r.cuerpo.estado === 'REGISTRADA');

  titulo('7. Cancelar un pedido delivery (CU-10, RN-16)');
  const f0 = await stockDe(fresa); const b0 = await stockDe(botella);
  r = await venta({ canal: 'DELIVERY', clienteId: maria.id, items: [{ productoId: fresa.id, cantidad: 3 }, { productoId: botella.id, cantidad: 2 }] });
  const pedido = r.cuerpo;
  comprobar('Pedido delivery: 3 x 8.00 + 2 x 13.00 + envío 3.00 = S/ 53.00 con su boleta', r.estado === 201 && pedido.total === '53.00' && pedido.comprobantes.length === 1, msg(r));
  comprobar('El stock bajó: 3 vasos y 4 porciones de botella', (await stockDe(fresa)) === f0 - 3 && (await stockDe(botella)) === b0 - 4);
  r = await llamar('POST', `/ventas/${pedido.id}/cancelacion`);
  comprobar('Cancelar: la venta queda ANULADA y la entrega CANCELADA', r.estado === 200 && r.cuerpo.estado === 'ANULADA' && r.cuerpo.entrega.estado === 'CANCELADA', msg(r));
  comprobar('El stock vuelve al inventario (RN-16)', (await stockDe(fresa)) === f0 && (await stockDe(botella)) === b0);
  comprobar('Se emitió la nota de crédito BC01 de la boleta', r.cuerpo.comprobantes.length === 2 && r.cuerpo.comprobantes[1].tipo === 'NOTA_CREDITO' && r.cuerpo.comprobantes[1].estadoSunat === 'ACEPTADO', JSON.stringify(r.cuerpo.comprobantes));
  r = await llamar('POST', `/ventas/${pedido.id}/cancelacion`);
  comprobar('No se puede cancelar dos veces', r.estado === 409, msg(r));
  r = await venta({ canal: 'DELIVERY', clienteId: maria.id, items: [{ productoId: griego.id, cantidad: 1 }] });
  await llamar('PATCH', `/ventas/${r.cuerpo.id}/entrega`, { estado: 'EN_CAMINO' }); await llamar('PATCH', `/ventas/${r.cuerpo.id}/entrega`, { estado: 'ENTREGADA' });
  r = await llamar('POST', `/ventas/${r.cuerpo.id}/cancelacion`);
  comprobar('Un pedido ya entregado no se cancela (RN-15)', r.estado === 409 && r.cuerpo.error.codigo === 'TRANSICION_ENTREGA_INVALIDA', msg(r));

  titulo('8. Consultas');
  r = await llamar('GET', '/comprobantes?tipo=NOTA_CREDITO');
  comprobar('Se listan las notas de crédito', r.estado === 200 && r.cuerpo.comprobantes.length >= 2 && r.cuerpo.comprobantes.every((c) => c.tipo === 'NOTA_CREDITO'), msg(r));
  r = await llamar('GET', '/comprobantes?estado=PENDIENTE');
  comprobar('Se listan los pendientes de envío', r.estado === 200 && r.cuerpo.comprobantes.length >= 1, msg(r));

  console.log(`\nResultado: ${ok} correctas, ${fallos} con problemas.`);
  process.exit(fallos ? 1 : 0);
}
main().catch((e) => { console.error(`No se pudo ejecutar la prueba: ${e.message}`); process.exit(2); });

'use strict';
/**
 * Prueba guiada de la etapa 5 (ventas, kardex y entregas). Requiere haber cargado
 * los datos de demostración (usa los productos, clientes y el usuario "vendedor"):
 *
 *     docker compose exec app node scripts/cargar_datos_demo.js --reponer
 *     docker compose exec app node scripts/probar_ventas.js
 *
 * Cada corrida registra ventas reales de demostración (las ventas no se borran:
 * son historial) y descuenta stock; con --reponer en el cargador se vuelve a llenar.
 */
const BASE = `http://localhost:${process.env.PORT || 3000}/api`;
const CLAVE_DEMO = process.env.DEMO_CLAVE || 'Demo-Establo-2026';
let ok = 0; let fallos = 0;

async function llamar(token, metodo, ruta, cuerpo, cabeceras) {
  const r = await fetch(BASE + ruta, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(cabeceras || {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const t = await r.text();
  return { estado: r.status, cuerpo: t ? JSON.parse(t) : null, cabeceras: r.headers };
}
function comprobar(descripcion, condicion, detalle) {
  if (condicion) { ok += 1; console.log(`  ✔ ${descripcion}`); } else { fallos += 1; console.log(`  ✘ ${descripcion}${detalle ? `  -> ${detalle}` : ''}`); }
}
const titulo = (t) => console.log(`\n${t}`);
const msg = (r) => (r.cuerpo && r.cuerpo.error ? `${r.estado} ${r.cuerpo.error.codigo}: ${r.cuerpo.error.mensaje}` : `estado ${r.estado}`);

async function main() {
  titulo('0. Preparación');
  const v = await llamar(null, 'POST', '/auth/login', { nombreUsuario: 'vendedor', clave: CLAVE_DEMO });
  if (v.estado !== 200) { console.log('No se pudo entrar como "vendedor". Ejecute antes: docker compose exec app node scripts/cargar_datos_demo.js'); process.exit(1); }
  const tv = v.cuerpo.token;
  const a = await llamar(null, 'POST', '/auth/login', { nombreUsuario: process.env.ADMIN_USUARIO, clave: process.env.ADMIN_CLAVE });
  const ta = a.cuerpo && a.cuerpo.token;
  comprobar('Entran el vendedor y el administrador', !!tv && !!ta);

  const productos = (await llamar(tv, 'GET', '/productos')).cuerpo.productos;
  const por = (c) => productos.find((p) => p.codigo === c);
  const fresa = por('YOG-FRE-500'); const botella = por('YOG-NAT-1000'); const natural = por('YOG-NAT-500'); const griego = por('GRI-NAT-250');
  if (!fresa || !botella || !natural || !griego) { console.log('Faltan los productos de demostración. Ejecute: docker compose exec app node scripts/cargar_datos_demo.js'); process.exit(1); }
  const stockDe = async (p) => (await llamar(tv, 'GET', `/productos/${p.id}`)).cuerpo.stock;
  const clientes = (await llamar(tv, 'GET', '/clientes?q=demo')).cuerpo.clientes;
  const maria = clientes.find((c) => c.nombre.startsWith('María')); const bodega = clientes.find((c) => c.tipo === 'DISTRIBUIDOR'); const sinDir = clientes.find((c) => /sin dirección/.test(c.nombre));
  comprobar('Están los clientes de demostración', !!maria && !!bodega && !!sinDir);
  const f0 = await stockDe(fresa); const b0 = await stockDe(botella);
  if (f0 < 10 || b0 < 10) { console.log('Poco stock. Ejecute: docker compose exec app node scripts/cargar_datos_demo.js --reponer'); process.exit(1); }

  titulo('1. Venta en local (CU-02)');
  let r = await llamar(ta, 'POST', '/ventas', { canal: 'LOCAL', metodoPago: 'EFECTIVO', items: [{ productoId: fresa.id, cantidad: 1 }] });
  comprobar('El administrador NO puede registrar ventas (RN-22)', r.estado === 403, msg(r));
  r = await llamar(tv, 'POST', '/ventas', { canal: 'LOCAL', metodoPago: 'YAPE', items: [{ productoId: fresa.id, cantidad: 2 }, { productoId: botella.id, cantidad: 1 }] });
  comprobar('Venta sin cliente: 2 vasos de fresa y 1 botella = S/ 29.00', r.estado === 201 && r.cuerpo.total === '29.00' && r.cuerpo.cliente === null, msg(r));
  comprobar('El desglose del IGV suma el total (base 24.58 + IGV 4.42)', r.cuerpo && r.cuerpo.desglose.opGravada === '24.58' && r.cuerpo.desglose.igv === '4.42', JSON.stringify(r.cuerpo && r.cuerpo.desglose));
  comprobar('El vaso baja 2 y la botella de 1 L baja 2 porciones (RN-30)', (await stockDe(fresa)) === f0 - 2 && (await stockDe(botella)) === b0 - 2, `${await stockDe(fresa)} / ${await stockDe(botella)}`);

  titulo('2. Stock insuficiente: no se registra nada (RN-02)');
  const antes = (await llamar(tv, 'GET', '/ventas?limite=200')).cuerpo.ventas.length;
  r = await llamar(tv, 'POST', '/ventas', { canal: 'LOCAL', metodoPago: 'EFECTIVO', items: [{ productoId: fresa.id, cantidad: 1 }, { productoId: natural.id, cantidad: 9999 }] });
  comprobar('Se rechaza con un mensaje que dice cuánto queda', r.estado === 409 && r.cuerpo.error.codigo === 'STOCK_INSUFICIENTE' && /quedan/.test(r.cuerpo.error.mensaje), msg(r));
  comprobar('El otro producto de la venta tampoco se descontó', (await stockDe(fresa)) === f0 - 2);
  comprobar('No quedó ninguna venta nueva', (await llamar(tv, 'GET', '/ventas?limite=200')).cuerpo.ventas.length === antes);
  r = await llamar(tv, 'POST', '/ventas', { canal: 'LOCAL', items: [{ productoId: fresa.id, cantidad: 0 }] });
  comprobar('Datos incompletos: se informan todos los campos a corregir', r.estado === 422 && r.cuerpo.error.detalles.length >= 2, msg(r));

  titulo('3. Venta mayorista (CU-04)');
  r = await llamar(tv, 'POST', '/ventas', { canal: 'MAYORISTA', metodoPago: 'YAPE', clienteId: maria.id, items: [{ productoId: fresa.id, cantidad: 1 }] });
  comprobar('A un cliente que no es distribuidor se rechaza (RN-05)', r.estado === 422, msg(r));
  r = await llamar(tv, 'POST', '/ventas', { canal: 'MAYORISTA', metodoPago: 'PLIN', clienteId: bodega.id, items: [{ productoId: fresa.id, cantidad: 10 }] });
  comprobar('Al distribuidor: 10 vasos a S/ 7.50 = S/ 75.00 (precio mayorista, RN-06)', r.estado === 201 && r.cuerpo.total === '75.00', msg(r));

  titulo('4. Pedido delivery (CU-03)');
  r = await llamar(tv, 'POST', '/ventas', { canal: 'DELIVERY', metodoPago: 'YAPE', clienteId: sinDir.id, items: [{ productoId: natural.id, cantidad: 1 }] });
  comprobar('Sin dirección de entrega se rechaza (RN-04)', r.estado === 422 && r.cuerpo.error.campo === 'entrega.direccion', msg(r));
  r = await llamar(tv, 'POST', '/ventas', { canal: 'DELIVERY', metodoPago: 'YAPE', clienteId: maria.id, items: [{ productoId: griego.id, cantidad: 2 }], entrega: { referencia: 'Frente al parque' } });
  comprobar('Con la dirección guardada del cliente: 2 x 9.00 + envío 3.00 = S/ 21.00', r.estado === 201 && r.cuerpo.total === '21.00', msg(r));
  const pedido = r.cuerpo;
  comprobar('El envío viaja como línea de servicio y la entrega queda pendiente', pedido.lineas.some((l) => l.codigo === 'ENVIO') && pedido.entrega.estado === 'PENDIENTE' && pedido.entrega.direccion.includes('Progreso'));

  titulo('5. Estados de la entrega (CU-10, RN-15)');
  r = await llamar(tv, 'PATCH', `/ventas/${pedido.id}/entrega`, { estado: 'ENTREGADA' });
  comprobar('No se puede pasar de pendiente a entregada', r.estado === 409 && r.cuerpo.error.codigo === 'TRANSICION_ENTREGA_INVALIDA', msg(r));
  r = await llamar(tv, 'PATCH', `/ventas/${pedido.id}/entrega`, { estado: 'EN_CAMINO' });
  comprobar('Pendiente → en camino', r.estado === 200 && r.cuerpo.entrega.estado === 'EN_CAMINO', msg(r));
  r = await llamar(tv, 'PATCH', `/ventas/${pedido.id}/entrega`, { estado: 'ENTREGADA' });
  comprobar('En camino → entregada', r.estado === 200 && r.cuerpo.entrega.estado === 'ENTREGADA', msg(r));
  r = await llamar(tv, 'PATCH', `/ventas/${pedido.id}/entrega`, { estado: 'EN_CAMINO' });
  comprobar('Entregada es un estado final', r.estado === 409, msg(r));

  titulo('6. Doble clic: la misma operación se registra una sola vez');
  const s0 = await stockDe(natural); const clave = { 'Idempotency-Key': `prueba-${Date.now()}` };
  const cuerpo = { canal: 'LOCAL', metodoPago: 'EFECTIVO', items: [{ productoId: natural.id, cantidad: 1 }] };
  const [x, y] = await Promise.all([llamar(tv, 'POST', '/ventas', cuerpo, clave), llamar(tv, 'POST', '/ventas', cuerpo, clave)]);
  comprobar('Las dos respuestas son la misma venta', x.cuerpo && y.cuerpo && x.cuerpo.id === y.cuerpo.id, `${x.estado}/${y.estado}`);
  comprobar('El stock bajó solo 1 unidad', (await stockDe(natural)) === s0 - 1);

  titulo('7. Consultas');
  r = await llamar(ta, 'GET', '/ventas?canal=DELIVERY&entrega=ENTREGADA');
  comprobar('El administrador consulta ventas con filtros', r.estado === 200 && r.cuerpo.ventas.length >= 1 && r.cuerpo.ventas.every((x2) => x2.canal === 'DELIVERY'), msg(r));
  r = await llamar(tv, 'GET', `/ventas/${pedido.id}`);
  comprobar('Se ve el detalle de una venta con su vendedor', r.estado === 200 && r.cuerpo.vendedor.nombre.length > 0 && r.cuerpo.lineas.length === 2, msg(r));
  r = await llamar(tv, 'GET', '/ventas?desde=ayer');
  comprobar('Una fecha mal escrita dice cómo corregirla', r.estado === 422 && /AAAA-MM-DD/.test(r.cuerpo.error.detalles[0].accion), msg(r));

  console.log(`\nResultado: ${ok} correctas, ${fallos} con problemas.`);
  process.exit(fallos ? 1 : 0);
}
main().catch((e) => { console.error(`No se pudo ejecutar la prueba: ${e.message}`); process.exit(2); });

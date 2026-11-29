'use strict';
/**
 * Prueba guiada de la etapa 7a (insumos, compras, ajustes, lotes de producción y kardex).
 * Requiere los datos de demostración (insumos, productos y los usuarios "vendedor" y "produccion"):
 *
 *     docker compose exec app node scripts/cargar_datos_demo.js --reponer
 *     docker compose exec app node scripts/probar_produccion.js
 *
 * Registra compras y lotes reales de demostración (quedan en el historial; no se borran).
 * El administrador es el de ADMIN_USUARIO / ADMIN_CLAVE (variables del contenedor).
 */
const BASE = `http://localhost:${process.env.PORT || 3000}/api`;
const CLAVE_DEMO = process.env.DEMO_CLAVE || 'Demo-Establo-2026';
let ok = 0; let fallos = 0;

async function llamar(metodo, ruta, cuerpo, token) {
  const r = await fetch(BASE + ruta, {
    method: metodo, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const t = await r.text();
  return { estado: r.status, cuerpo: t ? JSON.parse(t) : null };
}
function comprobar(d, c, det) { if (c) { ok += 1; console.log(`  ✔ ${d}`); } else { fallos += 1; console.log(`  ✘ ${d}${det ? `  -> ${det}` : ''}`); } }
const titulo = (t) => console.log(`\n${t}`);
const msg = (r) => (r.cuerpo && r.cuerpo.error ? `${r.estado} ${r.cuerpo.error.codigo}: ${r.cuerpo.error.mensaje}` : `estado ${r.estado}`);

async function entrar(usuario, clave) {
  const r = await llamar('POST', '/auth/login', { nombreUsuario: usuario, clave });
  return r.estado === 200 ? r.cuerpo.token : null;
}

async function main() {
  const prod = await entrar('produccion', CLAVE_DEMO); const vend = await entrar('vendedor', CLAVE_DEMO);
  const admin = await entrar(process.env.ADMIN_USUARIO || 'admin', process.env.ADMIN_CLAVE || '');
  if (!prod || !vend) { console.log('No se pudo entrar como "produccion"/"vendedor". Ejecute: docker compose exec app node scripts/cargar_datos_demo.js'); process.exit(1); }
  if (!admin) { console.log('No se pudo entrar como administrador (ADMIN_USUARIO / ADMIN_CLAVE del contenedor).'); process.exit(1); }

  const lista = (await llamar('GET', '/insumos', null, prod)).cuerpo.insumos;
  const leche = lista.find((i) => i.nombre === 'Leche fresca'); const azucar = lista.find((i) => i.nombre === 'Azúcar');
  const vainilla = lista.find((i) => i.nombre === 'Esencia de vainilla');
  const yogur = (await llamar('GET', '/productos', null, prod)).cuerpo.productos.find((p) => p.codigo === 'YOG-NAT-500');
  if (!leche || !azucar || !vainilla || !yogur) { console.log('Faltan datos de demostración. Ejecute: docker compose exec app node scripts/cargar_datos_demo.js --reponer'); process.exit(1); }
  const insumoDe = async (id) => (await llamar('GET', `/insumos/${id}`, null, prod)).cuerpo;
  const stockProd = async () => (await llamar('GET', `/productos/${yogur.id}`, null, prod)).cuerpo.stock;

  titulo('1. Roles (RN-22)');
  comprobar('El vendedor no ve los insumos (403)', (await llamar('GET', '/insumos', null, vend)).estado === 403);
  comprobar('El vendedor sí ve el inventario de productos', (await llamar('GET', '/inventario/productos', null, vend)).estado === 200);
  comprobar('El administrador no registra lotes (403)', (await llamar('POST', '/lotes', {}, admin)).estado === 403);
  comprobar('Producción no registra compras (403)', (await llamar('POST', '/inventario/movimientos', { tipo: 'COMPRA', insumoId: leche.id, cantidad: '5' }, prod)).estado === 403);

  titulo('2. Insumos (CU-07)');
  let r = await llamar('POST', '/insumos', { nombre: 'Leche fresca', unidadMedida: 'litro' }, prod);
  comprobar('No permite repetir un insumo (409)', r.estado === 409, msg(r));
  r = await llamar('POST', '/insumos', { nombre: '', unidadMedida: '' }, prod);
  comprobar('Valida los campos (422 con detalles)', r.estado === 422 && r.cuerpo.error.detalles.length >= 2, msg(r));
  const nuevo = `Prueba ${Date.now() % 100000}`;
  r = await llamar('POST', '/insumos', { nombre: nuevo, unidadMedida: 'kg', stockMinimo: '1.5' }, prod);
  comprobar('Crea un insumo con stock 0 y mínimo 1.500', r.estado === 201 && r.cuerpo.stock === '0.000' && r.cuerpo.stockMinimo === '1.500', msg(r));
  const idNuevo = r.cuerpo && r.cuerpo.id;
  r = await llamar('DELETE', `/insumos/${idNuevo}`, null, prod);
  comprobar('Desactiva el insumo de prueba (no se borra)', r.estado === 200 && r.cuerpo.activo === false, msg(r));

  titulo('3. Compras y ajustes (CU-12, solo administrador)');
  const l0 = Number((await insumoDe(leche.id)).stock);
  r = await llamar('POST', '/inventario/movimientos', { tipo: 'COMPRA', insumoId: leche.id, cantidad: '25.5' }, admin);
  comprobar('Compra de 25.5 litros: sube el stock', r.estado === 201 && Number(r.cuerpo.saldo) === l0 + 25.5, msg(r));
  r = await llamar('POST', '/inventario/movimientos', { tipo: 'COMPRA', insumoId: leche.id, cantidad: '-3' }, admin);
  comprobar('Una compra negativa se rechaza (422)', r.estado === 422, msg(r));
  r = await llamar('POST', '/inventario/movimientos', { tipo: 'AJUSTE', insumoId: azucar.id, cantidad: '-0.5' }, admin);
  comprobar('Un ajuste sin motivo se rechaza (422)', r.estado === 422, msg(r));
  r = await llamar('POST', '/inventario/movimientos', { tipo: 'AJUSTE', insumoId: azucar.id, cantidad: '-0.5', observacion: 'conteo físico' }, admin);
  comprobar('Ajuste de -0.5 kg con motivo', r.estado === 201, msg(r));
  r = await llamar('POST', '/inventario/movimientos', { tipo: 'AJUSTE', insumoId: azucar.id, cantidad: '-99999', observacion: 'prueba' }, admin);
  comprobar('El stock no puede quedar negativo (409 STOCK_INSUFICIENTE)', r.estado === 409 && r.cuerpo.error.codigo === 'STOCK_INSUFICIENTE', msg(r));

  titulo('4. Lote de producción (CU-07, RN-18 y RN-19)');
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  const venc = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date(Date.now() + 15 * 86400000));
  const lote = { productoId: yogur.id, cantidadProducida: 12, fechaVencimiento: venc, observaciones: 'Lote de demostración', consumos: [{ insumoId: leche.id, cantidadUsada: '18' }, { insumoId: azucar.id, cantidadUsada: '1.25' }] };
  r = await llamar('POST', '/lotes', { ...lote, consumos: [] }, prod);
  comprobar('Sin insumos se rechaza (422)', r.estado === 422, msg(r));
  r = await llamar('POST', '/lotes', { ...lote, fechaVencimiento: '2020-01-01' }, prod);
  comprobar('Vencimiento anterior a la elaboración se rechaza (422)', r.estado === 422, msg(r));
  const lA = Number((await insumoDe(leche.id)).stock); const aA = Number((await insumoDe(azucar.id)).stock); const sA = await stockProd();
  r = await llamar('POST', '/lotes', { ...lote, consumos: [{ insumoId: leche.id, cantidadUsada: '5' }, { insumoId: vainilla.id, cantidadUsada: '999' }] }, prod);
  comprobar('Si un insumo no alcanza, falla todo el lote (409) y lista lo que falta', r.estado === 409 && r.cuerpo.error.faltantes && r.cuerpo.error.faltantes.length >= 1, msg(r));
  comprobar('...y ningún stock cambió (todo o nada)', Number((await insumoDe(leche.id)).stock) === lA && (await stockProd()) === sA);
  r = await llamar('POST', '/lotes', lote, prod);
  comprobar('Lote válido registrado (201)', r.estado === 201 && r.cuerpo.cantidadProducida === 12 && r.cuerpo.consumos.length === 2, msg(r));
  const loteId = r.cuerpo && r.cuerpo.id;
  comprobar('Los insumos bajaron 18 L y 1.25 kg', Number((await insumoDe(leche.id)).stock) === lA - 18 && Math.abs(Number((await insumoDe(azucar.id)).stock) - (aA - 1.25)) < 1e-9);
  comprobar('El yogur subió 12 unidades', (await stockProd()) === sA + 12);
  r = await llamar('PATCH', `/lotes/${loteId}`, { observaciones: 'Revisado por producción' }, prod);
  comprobar('Se pueden corregir las observaciones del lote', r.estado === 200 && r.cuerpo.observaciones === 'Revisado por producción', msg(r));

  titulo('5. Kardex y alertas (CU-08)');
  r = await llamar('GET', `/inventario/kardex?insumo=${leche.id}`, null, prod);
  const mv = r.cuerpo.movimientos || [];
  comprobar('Kardex de la leche con compras y consumo del lote', r.estado === 200 && mv.some((m) => m.tipo === 'SALIDA_CONSUMO' && m.loteId === loteId) && mv.some((m) => m.tipo === 'ENTRADA_COMPRA'), msg(r));
  comprobar('El saldo del último movimiento es el stock actual', mv.length > 0 && mv[0].saldo === r.cuerpo.item.stock, `${mv[0] && mv[0].saldo} vs ${r.cuerpo.item.stock}`);
  r = await llamar('GET', `/inventario/kardex?producto=${yogur.id}`, null, prod);
  comprobar('Kardex del yogur con ENTRADA_PRODUCCION del lote', r.estado === 200 && r.cuerpo.movimientos.some((m) => m.tipo === 'ENTRADA_PRODUCCION' && m.loteId === loteId), msg(r));
  r = await llamar('GET', '/inventario/kardex', null, prod);
  comprobar('El kardex exige ?producto= o ?insumo= (422)', r.estado === 422, msg(r));
  r = await llamar('GET', '/inventario/insumos?alerta=1', null, prod);
  comprobar('La esencia de vainilla aparece en alerta de stock', r.estado === 200 && r.cuerpo.insumos.some((i) => i.nombre === 'Esencia de vainilla' && i.alertaStock), msg(r));

  console.log(`\nResultado: ${ok} correctas, ${fallos} con fallo.`);
  process.exit(fallos ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

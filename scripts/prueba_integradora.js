'use strict';
/**
 * Prueba de concepto de la PI4 (S30): recorre GUI→API→aplicación→dominio→BD con las
 * pruebas CP-01 a CP-05 de la guía, adaptadas al registro de ventas del establo.
 *
 *   fase 1 (antes de reiniciar):   node scripts/prueba_integradora.js antes
 *   reiniciar el sistema:          docker compose down  &&  docker compose up   (sin -v)
 *   fase 2 (después de reiniciar): node scripts/prueba_integradora.js despues <id> <total>
 *       (la fase 1 imprime el comando exacto; en Docker el contenedor se recrea y no conserva archivos)
 *
 * Requiere los datos de demostración (docker compose exec app node scripts/cargar_datos_demo.js --reponer).
 * Si se omiten <id> y <total>, la fase 2 los lee de scripts/.pi4_estado.json (solo sirve fuera de Docker).
 * Dentro de Docker: docker compose exec app node scripts/prueba_integradora.js antes
 */
const fs = require('fs');
const path = require('path');

const BASE = `http://localhost:${process.env.PORT || 3000}/api`;
const CLAVE_DEMO = process.env.DEMO_CLAVE || 'Demo-Establo-2026';
const ESTADO = path.join(__dirname, '.pi4_estado.json');
let ok = 0; let fallos = 0;

async function llamar(token, metodo, ruta, cuerpo, crudo) {
  const r = await fetch(BASE + ruta, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: crudo !== undefined ? crudo : (cuerpo ? JSON.stringify(cuerpo) : undefined),
  });
  const t = await r.text();
  let json = null; try { json = t ? JSON.parse(t) : null; } catch (e) { json = null; }
  return { estado: r.status, cuerpo: json };
}
function comprobar(descripcion, condicion, detalle) {
  if (condicion) { ok += 1; console.log(`  ✔ ${descripcion}`); } else { fallos += 1; console.log(`  ✘ ${descripcion}${detalle ? `  -> ${detalle}` : ''}`); }
}
const titulo = (t) => console.log(`\n${t}`);
// El listado admite como máximo 200 ventas: se compara el id más alto (los ids solo crecen).
const ultimoId = async (tk) => Math.max(0, ...(await llamar(tk, 'GET', '/ventas?limite=200')).cuerpo.ventas.map((x) => x.id));

async function entrar() {
  const v = await llamar(null, 'POST', '/auth/login', { nombreUsuario: 'vendedor', clave: CLAVE_DEMO });
  if (v.estado !== 200) { console.log('No se pudo entrar como "vendedor". Cargue antes los datos de demostración.'); process.exit(1); }
  return v.cuerpo.token;
}

async function antes() {
  console.log(`PI4 · fase 1 · ${new Date().toISOString()} · ${BASE}`);
  const tk = await entrar();
  const productos = (await llamar(tk, 'GET', '/productos')).cuerpo.productos;
  const p = productos.find((x) => x.activo && x.precioMayorista && x.stock >= 4);
  const cli = (await llamar(tk, 'GET', '/clientes?q=demo')).cuerpo.clientes.find((c) => c.tipo === 'DISTRIBUIDOR');
  if (!p || !cli) { console.log('Faltan datos de demostración (producto con precio mayorista o cliente distribuidor).'); process.exit(1); }
  const stock = async () => (await llamar(tk, 'GET', `/productos/${p.id}`)).cuerpo.stock;

  titulo('CP-01 Registro válido: 201, id generado y fila persistida (RF-01)');
  const s0 = await stock(); const n0 = await ultimoId(tk);
  const r1 = await llamar(tk, 'POST', '/ventas', { canal: 'LOCAL', metodoPago: 'EFECTIVO', items: [{ productoId: p.id, cantidad: 2 }] });
  const v = r1.cuerpo;
  comprobar(`POST /ventas devuelve 201 (venta ${v && v.id})`, r1.estado === 201 && v && Number.isInteger(v.id));
  comprobar('La venta nace REGISTRADA', v && v.estado === 'REGISTRADA');
  const g = await llamar(tk, 'GET', `/ventas/${v.id}`);
  comprobar('GET /ventas/:id devuelve la misma venta (fila persistida)', g.estado === 200 && g.cuerpo.id === v.id && g.cuerpo.total === v.total);
  comprobar('El stock bajó 2 unidades (kardex)', (await stock()) === s0 - 2, `${s0} → ${await stock()}`);

  titulo('CP-02 Solicitud inválida: se rechaza y no se guarda nada (RNF-01)');
  const n1 = await ultimoId(tk); const s1 = await stock();
  const r2 = await llamar(tk, 'POST', '/ventas', { canal: 'LOCAL', metodoPago: 'EFECTIVO', items: [{ productoId: p.id, cantidad: 0 }] });
  comprobar('Cantidad 0 → 422 DATOS_INVALIDOS con el campo items[0].cantidad', r2.estado === 422 && r2.cuerpo.codigo === 'DATOS_INVALIDOS' && r2.cuerpo.errors[0].campo === 'items[0].cantidad', `estado ${r2.estado}`);
  const r2b = await llamar(tk, 'POST', '/ventas', { canal: 'TIENDA', metodoPago: 'EFECTIVO', items: [{ productoId: p.id, cantidad: 1 }] });
  comprobar('Canal inexistente → 422', r2b.estado === 422, `estado ${r2b.estado}`);
  const r2c = await llamar(tk, 'POST', '/ventas', null, '{"canal": "LOCAL",');
  comprobar('JSON mal formado → 400', r2c.estado === 400, `estado ${r2c.estado}`);
  comprobar('No hay ventas nuevas ni cambio de stock', (await ultimoId(tk)) === n1 && (await stock()) === s1);
  comprobar('Cada error trae idOperacion (código de referencia)', !!(r2.cuerpo.idOperacion && r2c.cuerpo && r2c.cuerpo.idOperacion));
  comprobar('La única venta nueva hasta aquí es la de CP-01', n1 === v.id && n1 > n0);

  titulo('CP-03 Política por canal aplicada (equivale a la prioridad del caso modelo)');
  const rl = await llamar(tk, 'POST', '/ventas', { canal: 'LOCAL', metodoPago: 'YAPE', items: [{ productoId: p.id, cantidad: 1 }] });
  const rm = await llamar(tk, 'POST', '/ventas', { canal: 'MAYORISTA', metodoPago: 'YAPE', clienteId: cli.id, items: [{ productoId: p.id, cantidad: 1 }] });
  comprobar(`LOCAL cobra el precio unitario (${p.precioUnitario})`, rl.estado === 201 && Number(rl.cuerpo.total) === Number(p.precioUnitario), `total ${rl.cuerpo && rl.cuerpo.total}`);
  comprobar(`MAYORISTA cobra el precio mayorista (${p.precioMayorista})`, rm.estado === 201 && Number(rm.cuerpo.total) === Number(p.precioMayorista), `total ${rm.cuerpo && rm.cuerpo.total}`);
  const rn = await llamar(tk, 'POST', '/ventas', { canal: 'MAYORISTA', metodoPago: 'YAPE', items: [{ productoId: p.id, cantidad: 1 }] });
  comprobar('MAYORISTA sin cliente se rechaza (regla de dominio)', rn.estado === 422 || rn.estado === 409, `estado ${rn.estado}`);

  titulo('CP-04 Consulta: la lista trae los datos reales (RF-02)');
  const lista = (await llamar(tk, 'GET', '/ventas?limite=200')).cuerpo.ventas;
  comprobar('GET /ventas incluye la venta de CP-01 con su total', lista.some((x) => x.id === v.id && x.total === v.total));
  comprobar('Incluye las ventas LOCAL y MAYORISTA de CP-03', lista.some((x) => x.id === rl.cuerpo.id) && lista.some((x) => x.id === rm.cuerpo.id));
  comprobar('La GUI usa estos mismos campos (id, canal, metodoPago, estado, total)', ['id', 'canal', 'metodoPago', 'estado', 'total'].every((k) => k in lista[0]));

  try { fs.writeFileSync(ESTADO, JSON.stringify({ id: v.id, total: v.total, estado: v.estado, canal: v.canal, ids: [v.id, rl.cuerpo.id, rm.cuerpo.id], fecha: new Date().toISOString() }, null, 2)); } catch (e) { /* carpeta de solo lectura: se usan los argumentos */ }
  console.log(`\nAnote: venta ${v.id}, total ${v.total}. Reinicie el sistema SIN borrar volúmenes y ejecute:\n  node scripts/prueba_integradora.js despues ${v.id} ${v.total}`);
}

async function despues() {
  console.log(`PI4 · fase 2 · ${new Date().toISOString()} · ${BASE}`);
  let e;
  if (process.argv[3] && process.argv[4]) e = { id: Number(process.argv[3]), total: process.argv[4], estado: 'REGISTRADA', canal: 'LOCAL', ids: [Number(process.argv[3])] };
  else if (fs.existsSync(ESTADO)) e = JSON.parse(fs.readFileSync(ESTADO, 'utf8'));
  else { console.log('Uso: node scripts/prueba_integradora.js despues <id> <total>  (los imprime la fase "antes")'); process.exit(1); }
  const tk = await entrar();
  titulo(`CP-05 Persistencia: la venta ${e.id} sigue después de reiniciar (RNF-02)`);
  const g = await llamar(tk, 'GET', `/ventas/${e.id}`);
  comprobar('GET /ventas/:id responde 200 con el mismo id', g.estado === 200 && g.cuerpo.id === e.id);
  comprobar(`Mismo total (${e.total}), canal y estado`, g.cuerpo && g.cuerpo.total === e.total && g.cuerpo.canal === e.canal && g.cuerpo.estado === e.estado);
  const lista = (await llamar(tk, 'GET', '/ventas?limite=200')).cuerpo.ventas;
  comprobar('La lista sigue incluyendo la venta de CP-01', lista.some((x) => x.id === e.id && x.total === e.total));
  if (e.ids.length > 1) comprobar(`Siguen también las ventas ${e.ids.slice(1).join(' y ')} de CP-03`, e.ids.every((i) => lista.some((x) => x.id === i)));
}

(async () => {
  const fase = process.argv[2];
  if (fase === 'antes') await antes(); else if (fase === 'despues') await despues();
  else { console.log('Uso: node scripts/prueba_integradora.js antes | despues'); process.exit(2); }
  console.log(`\nResultado: ${ok} correctas, ${fallos} con fallo.`);
  process.exit(fallos ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });

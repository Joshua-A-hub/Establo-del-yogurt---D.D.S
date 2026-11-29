'use strict';
/**
 * Prueba guiada de la etapa 7b (usuarios, dashboard y auditoría).
 * Requiere los datos de demostración y que haya ventas del día (ejecute antes probar_ventas.js):
 *
 *     docker compose exec app node scripts/cargar_datos_demo.js --reponer
 *     docker compose exec app node scripts/probar_ventas.js
 *     docker compose exec app node scripts/probar_administracion.js
 *
 * Crea usuarios de prueba "prueba_NNNNN" (quedan desactivados al final: los usuarios no se borran)
 * y cambia y restaura el precio de un producto para comprobar la auditoría.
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
const entrar = async (u, c) => { const r = await llamar('POST', '/auth/login', { nombreUsuario: u, clave: c }); return r.estado === 200 ? r.cuerpo.token : null; };

async function main() {
  const adminUsuario = process.env.ADMIN_USUARIO || 'admin';
  const admin = await entrar(adminUsuario, process.env.ADMIN_CLAVE || '');
  const vend = await entrar('vendedor', CLAVE_DEMO); const prod = await entrar('produccion', CLAVE_DEMO);
  if (!admin || !vend || !prod) { console.log('No se pudo entrar. Ejecute antes: docker compose exec app node scripts/cargar_datos_demo.js'); process.exit(1); }
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());

  titulo('1. Roles (RN-22)');
  comprobar('El vendedor no ve los usuarios (403)', (await llamar('GET', '/usuarios', null, vend)).estado === 403);
  comprobar('Producción no ve el dashboard de ventas (403)', (await llamar('GET', '/dashboard/resumen', null, prod)).estado === 403);
  comprobar('El vendedor no ve la auditoría (403)', (await llamar('GET', '/auditoria', null, vend)).estado === 403);
  comprobar('Producción sí ve las alertas de stock', (await llamar('GET', '/dashboard/alertas-stock', null, prod)).estado === 200);

  titulo('2. Usuarios (CU-13)');
  const nombreUsuario = `prueba_${Date.now() % 100000}`;
  let r = await llamar('POST', '/usuarios', { nombre: 'Usuario de prueba', nombreUsuario, clave: 'corta1', rol: 'VENDEDOR' }, admin);
  comprobar('Una clave corta se rechaza (422)', r.estado === 422, msg(r));
  r = await llamar('POST', '/usuarios', { nombre: 'Usuario de prueba', nombreUsuario, clave: 'Prueba2026', rol: 'VENDEDOR' }, admin);
  comprobar('Crea el usuario (201) sin devolver la clave', r.estado === 201 && !JSON.stringify(r.cuerpo).toLowerCase().includes('clave'), msg(r));
  const id = r.cuerpo && r.cuerpo.id;
  r = await llamar('POST', '/usuarios', { nombre: 'Otro', nombreUsuario: nombreUsuario.toUpperCase(), clave: 'Prueba2026', rol: 'VENDEDOR' }, admin);
  comprobar('Nombre de usuario repetido (409, sin distinguir mayúsculas)', r.estado === 409, msg(r));
  let tk = await entrar(nombreUsuario, 'Prueba2026');
  comprobar('El usuario nuevo puede entrar', !!tk);
  r = await llamar('PUT', `/usuarios/${id}`, { nombre: 'Usuario de prueba', rol: 'PRODUCCION' }, admin);
  comprobar('Cambia su rol a PRODUCCION', r.estado === 200 && r.cuerpo.rol === 'PRODUCCION', msg(r));
  comprobar('Su sesión abierta quedó invalidada (RN-29)', (await llamar('GET', '/auth/yo', null, tk)).estado === 401);
  tk = await entrar(nombreUsuario, 'Prueba2026');
  r = await llamar('POST', `/usuarios/${id}/clave`, { clave: 'Reinicio2026' }, admin);
  comprobar('Restablece su clave', r.estado === 200, msg(r));
  comprobar('...la sesión anterior se invalida y la clave vieja ya no sirve', (await llamar('GET', '/auth/yo', null, tk)).estado === 401 && !(await entrar(nombreUsuario, 'Prueba2026')));
  tk = await entrar(nombreUsuario, 'Reinicio2026');
  comprobar('...y entra con la clave nueva', !!tk);
  const yo = (await llamar('GET', `/usuarios?q=${encodeURIComponent(adminUsuario)}`, null, admin)).cuerpo.usuarios.find((u) => u.nombreUsuario === adminUsuario);
  r = await llamar('PUT', `/usuarios/${yo.id}`, { nombre: yo.nombre, rol: 'VENDEDOR' }, admin);
  comprobar('El administrador no puede cambiar su propio rol (409)', r.estado === 409, msg(r));
  r = await llamar('PUT', `/usuarios/${id}`, { nombre: 'Usuario de prueba', rol: 'PRODUCCION', activo: false }, admin);
  comprobar('Desactiva al usuario de prueba', r.estado === 200 && r.cuerpo.activo === false, msg(r));
  comprobar('...su sesión se invalida y ya no puede entrar', (await llamar('GET', '/auth/yo', null, tk)).estado === 401 && !(await entrar(nombreUsuario, 'Reinicio2026')));

  titulo('3. Dashboard (CU-09)');
  r = await llamar('GET', '/dashboard/resumen', null, admin);
  const d = r.cuerpo;
  comprobar('Resumen del día con totales, canales y más vendidos', r.estado === 200 && d.periodo === 'dia' && d.desde === hoy && d.ventasPorCanal.length === 3 && Array.isArray(d.masVendidos), msg(r));
  const ventas = (await llamar('GET', `/ventas?desde=${hoy}&hasta=${hoy}&limite=200`, null, admin)).cuerpo.ventas;
  const vigentes = ventas.filter((v) => v.estado === 'REGISTRADA');
  const suma = vigentes.reduce((a, v) => a + Math.round(Number(v.total) * 100), 0);
  comprobar(`Coincide con las ventas del día: ${vigentes.length} registradas, S/ ${(suma / 100).toFixed(2)}`, d.numeroVentas === vigentes.length && Math.round(Number(d.totalVendido) * 100) === suma, `dashboard ${d.numeroVentas} / ${d.totalVendido}`);
  comprobar(`Las ventas anuladas (${ventas.length - vigentes.length}) no se cuentan (RN-17)`, d.numeroVentas === vigentes.length);
  const porCanal = d.ventasPorCanal.reduce((a, c) => a + c.ventas, 0);
  comprobar('La suma por canal es el número de ventas', porCanal === d.numeroVentas);
  const sem = (await llamar('GET', '/dashboard/resumen?periodo=semana', null, admin)).cuerpo; const mes = (await llamar('GET', '/dashboard/resumen?periodo=mes', null, admin)).cuerpo;
  comprobar('Semana y mes abarcan al menos las ventas del día', sem.numeroVentas >= d.numeroVentas && mes.numeroVentas >= sem.numeroVentas, `${d.numeroVentas}/${sem.numeroVentas}/${mes.numeroVentas}`);
  r = await llamar('GET', '/dashboard/resumen?periodo=dia&fecha=2000-01-01', null, admin);
  comprobar('Un día sin ventas devuelve sinDatos (A1)', r.estado === 200 && r.cuerpo.sinDatos === true && r.cuerpo.totalVendido === '0.00', msg(r));
  r = await llamar('GET', '/dashboard/resumen?periodo=siglo', null, admin);
  comprobar('Un periodo inválido se rechaza (422)', r.estado === 422, msg(r));
  r = await llamar('GET', '/dashboard/alertas-stock', null, admin);
  comprobar('Alertas de stock incluyen la esencia de vainilla y la miel', r.estado === 200 && r.cuerpo.insumos.some((i) => i.nombre === 'Esencia de vainilla') && r.cuerpo.productos.some((p) => p.codigo === 'MIE-ABE-250'), msg(r));

  titulo('4. Auditoría (informe 4.7.3)');
  let ev = (await llamar('GET', `/auditoria?tabla=usuario&registro=${id}&limite=50`, null, admin)).cuerpo.eventos;
  comprobar('Quedó el alta del usuario, hecha por el administrador', ev.some((e) => e.operacion === 'INSERT' && e.usuario === adminUsuario && e.rol === 'ADMINISTRADOR'));
  comprobar('Quedaron el cambio de rol, de clave y de estado', ['rol_id', 'clave_hash', 'activo'].every((c) => ev.some((e) => e.datos._cambios.includes(c))));
  comprobar('Nunca aparece la clave cifrada', !JSON.stringify(ev).includes('$2'));
  const lista = (await llamar('GET', '/productos', null, admin)).cuerpo.productos;
  const p = lista.find((x) => x.codigo === 'YOG-DUR-500');
  const cuerpoP = (precio) => ({ codigo: p.codigo, nombre: p.nombre, presentacion: p.presentacion, categoriaId: p.categoriaId, precioUnitario: precio, precioMayorista: p.precioMayorista, afectacionIgv: p.afectacionIgv, unidadesPorVenta: p.unidadesPorVenta, stockMinimo: p.stockMinimo });
  const nuevo = (Number(p.precioUnitario) + 0.5).toFixed(2);
  await llamar('PUT', `/productos/${p.id}`, cuerpoP(nuevo), admin);
  await llamar('PUT', `/productos/${p.id}`, cuerpoP(p.precioUnitario), admin);
  ev = (await llamar('GET', `/auditoria?tabla=producto&registro=${p.id}&limite=2`, null, admin)).cuerpo.eventos;
  comprobar('Los dos cambios de precio del producto quedaron registrados con su autor', ev.length === 2 && ev.every((e) => e.datos._cambios.includes('precio_unitario') && e.usuario === adminUsuario), JSON.stringify(ev.map((e) => e.datos && e.datos._cambios)));
  comprobar('El precio quedó como estaba', (await llamar('GET', `/productos/${p.id}`, null, admin)).cuerpo.precioUnitario === p.precioUnitario);
  r = await llamar('GET', '/auditoria?tabla=venta&operacion=INSERT&limite=3', null, admin);
  comprobar('Se pueden consultar las ventas registradas, de la más reciente', r.estado === 200 && r.cuerpo.eventos.length > 0 && r.cuerpo.eventos[0].usuario === 'vendedor', msg(r));
  r = await llamar('GET', '/auditoria?limite=500', null, admin);
  comprobar('El límite máximo es 200 (422)', r.estado === 422, msg(r));

  console.log(`\nResultado: ${ok} correctas, ${fallos} con fallo.`);
  process.exit(fallos ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

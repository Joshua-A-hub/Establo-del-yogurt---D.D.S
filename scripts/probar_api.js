'use strict';
/**
 * Prueba guiada de la API (etapas 1 a 4) sin instalar nada más: se ejecuta
 * dentro del contenedor de la aplicación, que ya tiene Node:
 *
 *     docker compose exec app node scripts/probar_api.js
 *
 * Usa el administrador del archivo .env. Crea datos de prueba con el prefijo
 * "prueba_" y los desactiva al terminar (la aplicación no puede borrar filas).
 */
const BASE = `http://localhost:${process.env.PORT || 3000}/api`;
const USUARIO = process.env.ADMIN_USUARIO;
const CLAVE = process.env.ADMIN_CLAVE;

let ok = 0; let fallos = 0; let token = null;

async function llamar(metodo, ruta, cuerpo, conToken = true) {
  const r = await fetch(BASE + ruta, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(conToken && token ? { authorization: `Bearer ${token}` } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const t = await r.text();
  return { estado: r.status, cuerpo: t ? JSON.parse(t) : null };
}
function comprobar(descripcion, condicion, detalle) {
  if (condicion) { ok += 1; console.log(`  ✔ ${descripcion}`); } else { fallos += 1; console.log(`  ✘ ${descripcion}${detalle ? `  -> ${detalle}` : ''}`); }
}
const titulo = (t) => console.log(`\n${t}`);
const aleatorio = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
function rucValido() { // prefijo 20 + 8 dígitos + dígito verificador
  const base = `20${aleatorio(8)}`; const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const d = 11 - (pesos.reduce((a, p, i) => a + p * Number(base[i]), 0) % 11);
  return base + (d === 10 ? 0 : d === 11 ? 1 : d);
}

async function main() {
  if (!USUARIO || !CLAVE) { console.log('Faltan ADMIN_USUARIO y ADMIN_CLAVE en el archivo .env.'); process.exit(2); }
  const marca = Date.now().toString().slice(-6);

  titulo('1. Estado del sistema y acceso');
  let r = await llamar('GET', '/salud', null, false);
  comprobar('La API y la base de datos responden', r.estado === 200 && r.cuerpo.baseDeDatos === 'ok');
  r = await llamar('GET', '/productos', null, false);
  comprobar('Sin iniciar sesión se responde 401', r.estado === 401, `estado ${r.estado}`);
  r = await llamar('POST', '/auth/login', { nombreUsuario: USUARIO, clave: `${CLAVE}-mala` }, false);
  comprobar('Clave incorrecta: mensaje claro, sin revelar qué falló', r.estado === 401 && /no son correctos/.test(r.cuerpo.error.mensaje));
  r = await llamar('POST', '/auth/login', { nombreUsuario: USUARIO, clave: CLAVE }, false);
  comprobar('El administrador inicia sesión', r.estado === 200 && !!r.cuerpo.token, JSON.stringify(r.cuerpo));
  if (!r.cuerpo || !r.cuerpo.token) { console.log('\nNo se pudo iniciar sesión: revise ADMIN_USUARIO y ADMIN_CLAVE.'); process.exit(1); }
  token = r.cuerpo.token;
  r = await llamar('GET', '/auth/yo');
  comprobar('El token identifica al usuario y su rol', r.estado === 200 && r.cuerpo.usuario.rol === 'ADMINISTRADOR');

  titulo('2. Servicio ENVIO');
  r = await llamar('GET', '/productos?q=ENVIO');
  const envio = r.cuerpo.productos.find((p) => p.codigo === 'ENVIO');
  comprobar('Existe el servicio ENVIO y no controla stock', !!envio && envio.controlaStock === false);
  r = await llamar('DELETE', `/productos/${envio.id}`);
  comprobar('ENVIO no se puede desactivar', r.estado === 409, `estado ${r.estado}`);

  titulo('3. Categorías');
  r = await llamar('POST', '/categorias', { nombre: `prueba_cat_${marca}`, descripcion: 'creada por la prueba' });
  comprobar('Crear una categoría', r.estado === 201); const cat = r.cuerpo;
  r = await llamar('POST', '/categorias', { nombre: `PRUEBA_CAT_${marca}` });
  comprobar('Nombre repetido (sin distinguir mayúsculas) da 409', r.estado === 409 && r.cuerpo.error.codigo === 'CATEGORIA_DUPLICADA');
  r = await llamar('POST', '/categorias', {});
  comprobar('Sin nombre: el mensaje dice qué campo falta', r.estado === 422 && r.cuerpo.error.campo === 'nombre', r.cuerpo.error && r.cuerpo.error.mensaje);

  titulo('4. Productos');
  const codigo = `PRB-${marca}`;
  r = await llamar('POST', '/productos', { codigo: codigo.toLowerCase(), nombre: 'prueba_yogur', presentacion: 'vaso 500 ml', categoriaId: cat.id, precioUnitario: '8.50', precioMayorista: '7.50', stockMinimo: 5 });
  comprobar('Crear producto: código en mayúsculas y precios con 2 decimales', r.estado === 201 && r.cuerpo.codigo === codigo && r.cuerpo.precioUnitario === '8.50', JSON.stringify(r.cuerpo));
  const prod = r.cuerpo;
  comprobar('El stock inicia en 0 y marca alerta (stock <= mínimo)', prod.stock === 0 && prod.alertaStock === true);
  r = await llamar('POST', '/productos', { codigo, nombre: 'otro', presentacion: 'v', categoriaId: cat.id, precioUnitario: '1' });
  comprobar('Código repetido da 409', r.estado === 409 && r.cuerpo.error.codigo === 'CODIGO_DUPLICADO');
  r = await llamar('POST', '/productos', { codigo: `PRB-X${marca}`, nombre: 'x1', presentacion: 'v', categoriaId: cat.id, precioUnitario: '5', precioMayorista: '6' });
  comprobar('Mayorista mayor que unitario se rechaza', r.estado === 422 && r.cuerpo.error.campo === 'precioMayorista');
  r = await llamar('POST', '/productos', { codigo: '??', precioUnitario: '0' });
  comprobar('Datos malos: se informan todos los campos a corregir', r.estado === 422 && r.cuerpo.error.detalles.length >= 4, `${r.cuerpo.error && r.cuerpo.error.detalles.length} errores`);
  r = await llamar('GET', `/productos?q=${codigo}&categoria=${cat.id}`);
  comprobar('Buscar por texto y categoría', r.cuerpo.productos.length === 1);
  r = await llamar('DELETE', `/categorias/${cat.id}`);
  comprobar('No se desactiva una categoría con productos activos', r.estado === 409);

  titulo('5. Clientes');
  const dni = aleatorio(8);
  r = await llamar('POST', '/clientes', { nombre: 'prueba_Ana', tipoDocumento: 'DNI', numeroDocumento: dni, telefono: '9' + aleatorio(8) });
  comprobar('Crear cliente con DNI', r.estado === 201); const cli = r.cuerpo;
  r = await llamar('POST', '/clientes', { nombre: 'prueba_Otra', tipoDocumento: 'DNI', numeroDocumento: dni });
  comprobar('DNI repetido: informa a nombre de quién está', r.estado === 409 && /prueba_Ana/.test(r.cuerpo.error.mensaje), r.cuerpo.error && r.cuerpo.error.mensaje);
  r = await llamar('POST', '/clientes', { nombre: 'prueba_Mal', tipoDocumento: 'DNI', numeroDocumento: '123' });
  comprobar('DNI inválido: dice cuántos dígitos lleva', r.estado === 422 && /8 dígitos/.test(r.cuerpo.error.accion));
  r = await llamar('POST', '/clientes', { nombre: 'prueba_Dist', tipo: 'DISTRIBUIDOR', tipoDocumento: 'RUC', numeroDocumento: rucValido() });
  comprobar('Crear distribuidor con RUC válido', r.estado === 201, JSON.stringify(r.cuerpo));
  r = await llamar('POST', '/clientes', { nombre: 'prueba_Dist2', tipo: 'DISTRIBUIDOR', tipoDocumento: 'RUC', numeroDocumento: '20100070971' });
  comprobar('RUC con dígito verificador incorrecto se rechaza', r.estado === 422);
  r = await llamar('POST', '/clientes', { nombre: 'prueba_Sin', tipo: 'DISTRIBUIDOR' });
  comprobar('Un distribuidor sin documento se rechaza', r.estado === 422);
  r = await llamar('GET', `/clientes?documento=${dni}`);
  comprobar('Buscar cliente por documento', r.cuerpo.clientes.length === 1 && r.cuerpo.clientes[0].id === cli.id);

  titulo('6. Desactivar y reactivar (no se borra nada)');
  r = await llamar('DELETE', `/clientes/${cli.id}`);
  comprobar('Desactivar cliente', r.estado === 200 && r.cuerpo.activo === false);
  r = await llamar('GET', `/clientes?documento=${dni}`);
  comprobar('Ya no se ofrece en las búsquedas', r.cuerpo.clientes.length === 0);
  r = await llamar('PUT', `/clientes/${cli.id}`, { nombre: 'prueba_Ana', tipoDocumento: 'DNI', numeroDocumento: dni, activo: true });
  comprobar('Reactivar cliente', r.estado === 200 && r.cuerpo.activo === true);
  r = await llamar('DELETE', `/clientes/${cli.id}`);
  r = await llamar('DELETE', `/productos/${prod.id}`);
  comprobar('Desactivar producto', r.estado === 200 && r.cuerpo.activo === false);
  r = await llamar('DELETE', `/categorias/${cat.id}`);
  comprobar('Ahora sí se desactiva la categoría', r.estado === 200 && r.cuerpo.activo === false);

  titulo('7. Cierre de sesión');
  r = await llamar('POST', '/auth/logout');
  comprobar('Cerrar sesión', r.estado === 204);
  r = await llamar('GET', '/auth/yo');
  comprobar('El token anterior ya no sirve', r.estado === 401 && r.cuerpo.error.codigo === 'SESION_EXPIRADA');

  console.log(`\nResultado: ${ok} correctas, ${fallos} con problemas.`);
  process.exit(fallos ? 1 : 0);
}
main().catch((e) => { console.error(`No se pudo ejecutar la prueba: ${e.message}`); process.exit(2); });

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { montarApi } = require('../fakes/montarApi');
const { CategoriaRepoMem, ProductoRepoMem, ClienteRepoMem } = require('../fakes/catalogoEnMemoria');
const LimitadorIntentos = require('../../backend/src/api/middlewares/limitador');

async function conApi(fn) {
  const categorias = new CategoriaRepoMem();
  const catalogo = { categorias, productos: new ProductoRepoMem(categorias), clientes: new ClienteRepoMem() };
  const api = await montarApi({ catalogo });
  const t = { admin: await api.tokenDe('admin', 'ADMINISTRADOR'), vende: await api.tokenDe('vende', 'VENDEDOR'), prod: await api.tokenDe('prod', 'PRODUCCION') };
  try { await fn(api, t, catalogo); } finally { api.cerrar(); }
}
const producto = (o = {}) => ({ codigo: 'yog-fre-500', nombre: 'Yogur de fresa', presentacion: 'vaso 500 ml', categoriaId: 1, precioUnitario: '8.00', precioMayorista: '7.50', stockMinimo: 10, ...o });

// ---------- Roles (Tabla 30) ----------
test('sin token todo el catálogo responde 401', () => conApi(async (api) => {
  for (const r of ['/api/categorias', '/api/productos', '/api/clientes']) assert.strictEqual((await api.llamar('GET', r)).estado, 401, r);
}));
test('el vendedor y producción leen productos y categorías, pero no los modifican (403)', () => conApi(async (api, t) => {
  for (const tok of [t.vende, t.prod]) {
    assert.strictEqual((await api.llamar('GET', '/api/productos', { token: tok })).estado, 200);
    assert.strictEqual((await api.llamar('GET', '/api/categorias', { token: tok })).estado, 200);
    assert.strictEqual((await api.llamar('POST', '/api/categorias', { token: tok, cuerpo: { nombre: 'X' } })).estado, 403);
    assert.strictEqual((await api.llamar('POST', '/api/productos', { token: tok, cuerpo: producto() })).estado, 403);
    assert.strictEqual((await api.llamar('DELETE', '/api/productos/1', { token: tok })).estado, 403);
  }
}));
test('clientes: administrador y vendedor sí; producción no; eliminar solo administrador', () => conApi(async (api, t) => {
  assert.strictEqual((await api.llamar('GET', '/api/clientes', { token: t.prod })).estado, 403);
  const r = await api.llamar('POST', '/api/clientes', { token: t.vende, cuerpo: { nombre: 'Ana Pérez' } });
  assert.strictEqual(r.estado, 201);
  assert.strictEqual((await api.llamar('DELETE', `/api/clientes/${r.cuerpo.id}`, { token: t.vende })).estado, 403);
  assert.strictEqual((await api.llamar('DELETE', `/api/clientes/${r.cuerpo.id}`, { token: t.admin })).estado, 200);
}));

// ---------- Categorías ----------
test('categorías: crear, nombre duplicado (sin distinguir mayúsculas), no desactivar con productos activos', () => conApi(async (api, t) => {
  const c = await api.llamar('POST', '/api/categorias', { token: t.admin, cuerpo: { nombre: 'Yogures' } });
  assert.strictEqual(c.estado, 201);
  const d = await api.llamar('POST', '/api/categorias', { token: t.admin, cuerpo: { nombre: 'YOGURES' } });
  assert.strictEqual(d.estado, 409); assert.strictEqual(d.cuerpo.error.codigo, 'CATEGORIA_DUPLICADA');
  await api.llamar('POST', '/api/productos', { token: t.admin, cuerpo: producto({ categoriaId: c.cuerpo.id }) });
  const x = await api.llamar('DELETE', `/api/categorias/${c.cuerpo.id}`, { token: t.admin });
  assert.strictEqual(x.estado, 409); assert.match(x.cuerpo.error.mensaje, /productos activos/);
}));

// ---------- Productos ----------
test('producto: alta correcta normaliza el código, formatea dinero y no acepta stock', () => conApi(async (api, t) => {
  const c = (await api.llamar('POST', '/api/categorias', { token: t.admin, cuerpo: { nombre: 'Yogures' } })).cuerpo;
  const r = await api.llamar('POST', '/api/productos', { token: t.admin, cuerpo: producto({ categoriaId: c.id, precioUnitario: 8, stock: 999 }) });
  assert.strictEqual(r.estado, 201);
  assert.strictEqual(r.cuerpo.codigo, 'YOG-FRE-500');
  assert.strictEqual(r.cuerpo.precioUnitario, '8.00');
  assert.strictEqual(r.cuerpo.stock, 0);          // RN-28: el stock no se fija por la API
  assert.strictEqual(r.cuerpo.alertaStock, true); // 0 <= stock mínimo 10 (RN-10)
  assert.strictEqual(r.cuerpo.unidadesPorVenta, 1);
}));
test('producto: errores de validación, todos juntos y con qué hacer (RN-08)', () => conApi(async (api, t) => {
  const r = await api.llamar('POST', '/api/productos', { token: t.admin, cuerpo: { codigo: 'a b', precioUnitario: '0', precioMayorista: '1.234' } });
  assert.strictEqual(r.estado, 422);
  const campos = r.cuerpo.error.detalles.map((d) => d.campo);
  for (const esperado of ['codigo', 'nombre', 'presentacion', 'categoriaId', 'precioUnitario', 'precioMayorista']) assert.ok(campos.includes(esperado), esperado);
  for (const d of r.cuerpo.error.detalles) assert.ok(d.mensaje && d.accion);
}));
test('producto: código único (RN-11), mayorista <= unitario, categoría activa', () => conApi(async (api, t) => {
  const c = (await api.llamar('POST', '/api/categorias', { token: t.admin, cuerpo: { nombre: 'Yogures' } })).cuerpo;
  assert.strictEqual((await api.llamar('POST', '/api/productos', { token: t.admin, cuerpo: producto({ categoriaId: c.id }) })).estado, 201);
  const dup = await api.llamar('POST', '/api/productos', { token: t.admin, cuerpo: producto({ categoriaId: c.id, codigo: 'YOG-FRE-500' }) });
  assert.strictEqual(dup.estado, 409); assert.strictEqual(dup.cuerpo.error.codigo, 'CODIGO_DUPLICADO');
  const may = await api.llamar('POST', '/api/productos', { token: t.admin, cuerpo: producto({ categoriaId: c.id, codigo: 'OTRO', precioMayorista: '9.00' }) });
  assert.strictEqual(may.estado, 422); assert.strictEqual(may.cuerpo.error.campo, 'precioMayorista');
  const sinCat = await api.llamar('POST', '/api/productos', { token: t.admin, cuerpo: producto({ categoriaId: 99, codigo: 'OTRO2' }) });
  assert.strictEqual(sinCat.cuerpo.error.campo, 'categoriaId');
}));
test('producto: filtros por categoría y búsqueda; desactivar y reactivar (RN-13)', () => conApi(async (api, t) => {
  const c1 = (await api.llamar('POST', '/api/categorias', { token: t.admin, cuerpo: { nombre: 'Yogures' } })).cuerpo;
  const c2 = (await api.llamar('POST', '/api/categorias', { token: t.admin, cuerpo: { nombre: 'Ensaladas' } })).cuerpo;
  const p1 = (await api.llamar('POST', '/api/productos', { token: t.admin, cuerpo: producto({ categoriaId: c1.id }) })).cuerpo;
  await api.llamar('POST', '/api/productos', { token: t.admin, cuerpo: producto({ categoriaId: c2.id, codigo: 'ENS-1', nombre: 'Ensalada de frutas', presentacion: 'vaso' }) });
  const lista = async (q, tok = t.vende) => (await api.llamar('GET', `/api/productos${q}`, { token: tok })).cuerpo.productos;
  assert.strictEqual((await lista('')).length, 2);
  assert.strictEqual((await lista(`?categoria=${c2.id}`)).length, 1);
  assert.strictEqual((await lista('?q=fresa')).length, 1);
  assert.strictEqual((await api.llamar('GET', '/api/productos?categoria=abc', { token: t.vende })).estado, 422);
  const off = await api.llamar('DELETE', `/api/productos/${p1.id}`, { token: t.admin });
  assert.strictEqual(off.cuerpo.activo, false);
  assert.strictEqual((await lista('')).length, 1);                       // ya no se ofrece
  assert.strictEqual((await lista('?inactivos=1')).length, 1);            // el vendedor no ve inactivos
  assert.strictEqual((await lista('?inactivos=1', t.admin)).length, 2);   // el administrador sí
  const on = await api.llamar('PUT', `/api/productos/${p1.id}`, { token: t.admin, cuerpo: producto({ categoriaId: c1.id, activo: true }) });
  assert.strictEqual(on.cuerpo.activo, true);
  assert.strictEqual((await api.llamar('GET', '/api/productos/999', { token: t.admin })).estado, 404);
  assert.strictEqual((await api.llamar('GET', '/api/productos/abc', { token: t.admin })).estado, 422);
}));
test('el servicio ENVIO no se puede desactivar ni renombrar, y su código está reservado', () => conApi(async (api, t, cat) => {
  const c = (await api.llamar('POST', '/api/categorias', { token: t.admin, cuerpo: { nombre: 'Complementos' } })).cuerpo;
  await cat.productos.crear({ codigo: 'ENVIO', nombre: 'Servicio de delivery', presentacion: 'servicio', categoriaId: c.id, precioUnitario: '3.00', afectacionIgv: 'GRAVADO', unidadesPorVenta: 1, stockMinimo: 0, controlaStock: false });
  const r = await api.llamar('DELETE', '/api/productos/1', { token: t.admin });
  assert.strictEqual(r.estado, 409); assert.match(r.cuerpo.error.mensaje, /ENVIO/);
  const ren = await api.llamar('PUT', '/api/productos/1', { token: t.admin, cuerpo: producto({ categoriaId: c.id, codigo: 'OTRO' }) });
  assert.strictEqual(ren.estado, 422);
  const cambia = await api.llamar('PUT', '/api/productos/1', { token: t.admin, cuerpo: producto({ categoriaId: c.id, codigo: 'ENVIO', nombre: 'Delivery', precioUnitario: '4.50', precioMayorista: undefined }) });
  assert.strictEqual(cambia.cuerpo.precioUnitario, '4.50');
  const res = await api.llamar('POST', '/api/productos', { token: t.admin, cuerpo: producto({ categoriaId: c.id, codigo: 'envio' }) });
  assert.strictEqual(res.estado, 409); // ya existe: no se puede duplicar
}));

// ---------- Clientes ----------
test('cliente: documento validado según el tipo (RN-12)', () => conApi(async (api, t) => {
  const crear = (c) => api.llamar('POST', '/api/clientes', { token: t.vende, cuerpo: c });
  assert.strictEqual((await crear({ nombre: 'Ana', tipoDocumento: 'DNI', numeroDocumento: '12345678' })).estado, 201);
  const malDni = await crear({ nombre: 'Beto', tipoDocumento: 'DNI', numeroDocumento: '123' });
  assert.strictEqual(malDni.estado, 422); assert.match(malDni.cuerpo.error.accion, /8 dígitos/);
  assert.strictEqual((await crear({ nombre: 'Empresa', tipo: 'DISTRIBUIDOR', tipoDocumento: 'RUC', numeroDocumento: '20100070970' })).estado, 201);
  assert.strictEqual((await crear({ nombre: 'Empresa 2', tipoDocumento: 'RUC', numeroDocumento: '20100070971' })).estado, 422);
  assert.strictEqual((await crear({ nombre: 'Falta', tipoDocumento: 'DNI' })).estado, 422);
  assert.strictEqual((await crear({ nombre: 'Sobra', tipoDocumento: 'SIN_DOC', numeroDocumento: '1234' })).estado, 422);
  assert.strictEqual((await crear({ nombre: 'Dist', tipo: 'DISTRIBUIDOR' })).estado, 422); // el distribuidor siempre tiene documento
  assert.strictEqual((await crear({ nombre: 'Tel', telefono: '12' })).estado, 422);
  assert.strictEqual((await crear({ nombre: 'Mail', correo: 'x@y' })).estado, 422);
  assert.strictEqual((await crear({ nombre: 'Ok', telefono: '987654321', correo: 'ok@correo.pe' })).estado, 201);
}));
test('cliente: documento repetido informa el cliente existente en vez de duplicar (RN-12)', () => conApi(async (api, t) => {
  await api.llamar('POST', '/api/clientes', { token: t.vende, cuerpo: { nombre: 'Ana Pérez', tipoDocumento: 'DNI', numeroDocumento: '12345678' } });
  const r = await api.llamar('POST', '/api/clientes', { token: t.vende, cuerpo: { nombre: 'Otra', tipoDocumento: 'DNI', numeroDocumento: '12345678' } });
  assert.strictEqual(r.estado, 409);
  assert.strictEqual(r.cuerpo.error.codigo, 'DOCUMENTO_REGISTRADO');
  assert.match(r.cuerpo.error.mensaje, /Ana Pérez/);
  assert.strictEqual(r.cuerpo.error.existente.nombre, 'Ana Pérez');
}));
test('cliente: búsqueda por teléfono o documento, edición, desactivar y reactivar', () => conApi(async (api, t) => {
  const a = (await api.llamar('POST', '/api/clientes', { token: t.vende, cuerpo: { nombre: 'Ana', telefono: '987654321', tipoDocumento: 'DNI', numeroDocumento: '12345678' } })).cuerpo;
  await api.llamar('POST', '/api/clientes', { token: t.vende, cuerpo: { nombre: 'Luis', telefono: '911111111' } });
  const buscar = async (q) => (await api.llamar('GET', `/api/clientes${q}`, { token: t.vende })).cuerpo.clientes;
  assert.strictEqual((await buscar('?telefono=987654321')).length, 1);
  assert.strictEqual((await buscar('?documento=12345678'))[0].nombre, 'Ana');
  assert.strictEqual((await buscar('?q=lu')).length, 1);
  assert.strictEqual((await buscar('')).length, 2);
  const e = await api.llamar('PUT', `/api/clientes/${a.id}`, { token: t.vende, cuerpo: { nombre: 'Ana María', telefono: '987654321', tipoDocumento: 'DNI', numeroDocumento: '12345678' } });
  assert.strictEqual(e.cuerpo.nombre, 'Ana María'); // el mismo documento en el mismo cliente no es duplicado
  await api.llamar('DELETE', `/api/clientes/${a.id}`, { token: t.admin });
  assert.strictEqual((await buscar('')).length, 1);
  const on = await api.llamar('PUT', `/api/clientes/${a.id}`, { token: t.admin, cuerpo: { nombre: 'Ana María', tipoDocumento: 'DNI', numeroDocumento: '12345678', activo: true } });
  assert.strictEqual(on.cuerpo.activo, true);
  assert.strictEqual((await api.llamar('GET', '/api/clientes/999', { token: t.vende })).estado, 404);
}));

// ---------- Bloqueo de ingreso (RNF-06) ----------
test('bloqueo por usuario+dirección: solo el que insiste queda bloqueado y se informa cuánto esperar', async () => {
  let ahora = 1_000_000;
  const api = await montarApi({ limitador: new LimitadorIntentos({ ahora: () => ahora }) });
  try {
    await api.crearUsuario('vende', 'Clave123', 'VENDEDOR'); await api.crearUsuario('admin', 'Clave123', 'ADMINISTRADOR');
    const entrar = (u, c) => api.llamar('POST', '/api/auth/login', { cuerpo: { nombreUsuario: u, clave: c } });
    for (let i = 0; i < 5; i++) assert.strictEqual((await entrar('vende', 'mala')).estado, 401);
    const bloq = await entrar('vende', 'Clave123');
    assert.strictEqual(bloq.estado, 429);
    assert.strictEqual(bloq.cuerpo.error.reintentarEnSegundos, 900);
    ahora += 300_000; // pasan 5 minutos
    assert.strictEqual((await entrar('vende', 'Clave123')).cuerpo.error.reintentarEnSegundos, 600);
    assert.strictEqual((await entrar('admin', 'Clave123')).estado, 200); // otro usuario desde la misma dirección: entra
    ahora += 600_000; // se cumplen los 15 minutos
    assert.strictEqual((await entrar('vende', 'Clave123')).estado, 200);
  } finally { api.cerrar(); }
});
test('el límite por dirección frena a quien prueba muchos usuarios distintos', async () => {
  const api = await montarApi({ limitador: new LimitadorIntentos({ maxPorDireccion: 6 }) });
  try {
    const entrar = (u) => api.llamar('POST', '/api/auth/login', { cuerpo: { nombreUsuario: u, clave: 'x' } });
    for (let i = 0; i < 6; i++) assert.strictEqual((await entrar(`u${i}`)).estado, 401);
    assert.strictEqual((await entrar('u99')).estado, 429);
  } finally { api.cerrar(); }
});

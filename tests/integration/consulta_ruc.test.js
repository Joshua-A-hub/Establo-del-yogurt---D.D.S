'use strict';
// S31: consulta de RUC para llenar los datos de un cliente. Cada prueba se identifica como TC-31-xx.
const test = require('node:test');
const assert = require('node:assert');
const { montarApi } = require('../fakes/montarApi');
const { CategoriaRepoMem, ProductoRepoMem, ClienteRepoMem } = require('../fakes/catalogoEnMemoria');
const ConsultaSimulada = require('../../backend/src/infrastructure/consulta/ConsultaSimulada');
const ConsultaHttp = require('../../backend/src/infrastructure/consulta/ConsultaHttp');
const ConsultaContribuyenteService = require('../../backend/src/core/application/services/ConsultaContribuyenteService');
const { cargarConfig, describirConfig, ConfigError } = require('../../backend/src/config/config');
const { verificarContratos } = require('../../backend/src/core/domain/interfaces/contratos');

const RUC_OK = '20600000013';        // inventado, con dígito verificador válido
const RUC_NO_HABIDO = '20600000048';
const RUC_NO_EXISTE = '20770000018'; // válido pero no está en la fuente simulada
const RUC_FALLA = '20880000013';     // la fuente simulada "no responde"

async function conApi(fn, { consulta = new ConsultaSimulada() } = {}) {
  const categorias = new CategoriaRepoMem();
  const catalogo = { categorias, productos: new ProductoRepoMem(categorias), clientes: new ClienteRepoMem() };
  const consultaService = new ConsultaContribuyenteService({ consulta, clientes: catalogo.clientes, log: { error() {} } });
  const api = await montarApi({ catalogo, extras: { consultaService } });
  const t = { admin: await api.tokenDe('admin', 'ADMINISTRADOR'), vende: await api.tokenDe('vende', 'VENDEDOR'), prod: await api.tokenDe('prod', 'PRODUCCION') };
  try { await fn(api, t, catalogo); } finally { api.cerrar(); }
}

test('TC-31-01 el vendedor consulta un RUC y recibe nombre, dirección y condición', () => conApi(async (api, t) => {
  const r = await api.llamar('GET', `/api/consultas/ruc/${RUC_OK}`, { token: t.vende });
  assert.strictEqual(r.estado, 200);
  assert.strictEqual(r.cuerpo.nombre, 'LÁCTEOS EL VALLE S.A.C.');
  assert.ok(r.cuerpo.direccion.includes('HUÁNUCO'));
  assert.strictEqual(r.cuerpo.condicion, 'HABIDO');
  assert.strictEqual(r.cuerpo.personaNatural, false);
  assert.strictEqual(r.cuerpo.origen, 'simulado');
  assert.strictEqual(r.cuerpo.clienteExistente, null);
}));

test('TC-31-02 sin sesión 401 y producción 403', () => conApi(async (api, t) => {
  assert.strictEqual((await api.llamar('GET', `/api/consultas/ruc/${RUC_OK}`)).estado, 401);
  assert.strictEqual((await api.llamar('GET', `/api/consultas/ruc/${RUC_OK}`, { token: t.prod })).estado, 403);
  assert.strictEqual((await api.llamar('GET', `/api/consultas/ruc/${RUC_OK}`, { token: t.admin })).estado, 200);
}));

test('TC-31-03 un RUC mal escrito se rechaza con 422 sin llamar a la fuente', async () => {
  let llamadas = 0;
  const consulta = { consultarRuc: async () => { llamadas += 1; return null; } };
  await conApi(async (api, t) => {
    for (const malo of ['123', 'abcdefghijk', '20600000014' /* dígito verificador errado */]) {
      const r = await api.llamar('GET', `/api/consultas/ruc/${malo}`, { token: t.vende });
      assert.strictEqual(r.estado, 422, malo);
    }
    assert.strictEqual(llamadas, 0);
  }, { consulta });
});

test('TC-31-04 un RUC válido que la fuente no conoce responde 404 RUC_NO_ENCONTRADO', () => conApi(async (api, t) => {
  const r = await api.llamar('GET', `/api/consultas/ruc/${RUC_NO_EXISTE}`, { token: t.vende });
  assert.strictEqual(r.estado, 404);
  assert.strictEqual(r.cuerpo.codigo, 'RUC_NO_ENCONTRADO');
  assert.ok(r.cuerpo.idOperacion);
}));

test('TC-31-05 si la fuente no responde, 503 con mensaje claro y sin filtrar el motivo', () => conApi(async (api, t) => {
  const r = await api.llamar('GET', `/api/consultas/ruc/${RUC_FALLA}`, { token: t.vende });
  assert.strictEqual(r.estado, 503);
  const texto = JSON.stringify(r.cuerpo);
  assert.strictEqual(r.cuerpo.codigo, 'CONSULTA_NO_DISPONIBLE');
  assert.match(texto, /No pudimos consultar el RUC/);
  assert.ok(!texto.includes('no responde.'), 'no debe exponer el error interno');
}));

test('TC-31-06 avisa si el RUC ya es un cliente registrado', () => conApi(async (api, t) => {
  const c = await api.llamar('POST', '/api/clientes', { token: t.vende, cuerpo: { tipo: 'DISTRIBUIDOR', tipoDocumento: 'RUC', numeroDocumento: RUC_OK, nombre: 'Lácteos El Valle' } });
  assert.strictEqual(c.estado, 201, JSON.stringify(c.cuerpo));
  const r = await api.llamar('GET', `/api/consultas/ruc/${RUC_OK}`, { token: t.vende });
  assert.strictEqual(r.estado, 200);
  assert.strictEqual(r.cuerpo.clienteExistente.id, Number(c.cuerpo.id));
  assert.strictEqual(r.cuerpo.clienteExistente.nombre, 'Lácteos El Valle');
}));

test('TC-31-07 consultar no guarda nada; guardar el cliente es otra acción', () => conApi(async (api, t, cat) => {
  await api.llamar('GET', `/api/consultas/ruc/${RUC_OK}`, { token: t.vende });
  assert.strictEqual((await api.llamar('GET', '/api/clientes', { token: t.vende })).cuerpo.clientes.length, 0);
}));

test('TC-31-08 el RUC de persona natural (10…) se marca y la condición NO HABIDO viaja', () => conApi(async (api, t) => {
  const natural = await api.llamar('GET', '/api/consultas/ruc/10123456781', { token: t.vende });
  assert.strictEqual(natural.cuerpo.personaNatural, true);
  const nh = await api.llamar('GET', `/api/consultas/ruc/${RUC_NO_HABIDO}`, { token: t.vende });
  assert.strictEqual(nh.cuerpo.condicion, 'NO HABIDO');
}));

test('TC-31-09 nombre y dirección se recortan a 150 caracteres (límite de la tabla cliente)', async () => {
  const largo = { consultarRuc: async (ruc) => ({ ruc, nombre: 'N'.repeat(300), direccion: 'D'.repeat(300), estado: 'ACTIVO', condicion: 'HABIDO' }) };
  const svc = new ConsultaContribuyenteService({ consulta: largo, clientes: new ClienteRepoMem() });
  const d = await svc.consultarRuc(RUC_OK);
  assert.strictEqual(d.nombre.length, 150);
  assert.strictEqual(d.direccion.length, 150);
});

// ---------- Adaptador HTTP (con fetch simulado: no sale a internet) ----------
const respuesta = (estado, cuerpo) => ({ status: estado, ok: estado >= 200 && estado < 300, json: async () => cuerpo });

test('TC-31-10 ConsultaHttp arma la URL con el RUC, envía el token y normaliza la respuesta', async () => {
  let visto;
  const fetchFn = async (url, op) => { visto = { url, op }; return respuesta(200, { razonSocial: 'EMPRESA X SAC', direccion: 'AV. 1', estado: 'ACTIVO', condicion: 'HABIDO' }); };
  const c = new ConsultaHttp({ url: 'https://p.example/v1/ruc/{ruc}', token: 'tok-123', fetchFn });
  const d = await c.consultarRuc(RUC_OK);
  assert.strictEqual(visto.url, `https://p.example/v1/ruc/${RUC_OK}`);
  assert.strictEqual(visto.op.headers.authorization, 'Bearer tok-123');
  assert.deepStrictEqual(d, { ruc: RUC_OK, nombre: 'EMPRESA X SAC', direccion: 'AV. 1', estado: 'ACTIVO', condicion: 'HABIDO' });
});

test('TC-31-11 ConsultaHttp: 404 es "no existe" (null); 401, 429, 500 o formato raro son fallo de la fuente', async () => {
  const con = (estado, cuerpo) => new ConsultaHttp({ url: 'https://p/{ruc}', token: 't', fetchFn: async () => respuesta(estado, cuerpo) });
  assert.strictEqual(await con(404, {}).consultarRuc(RUC_OK), null);
  for (const e of [401, 403, 429, 500]) await assert.rejects(() => con(e, {}).consultarRuc(RUC_OK), Error, String(e));
  await assert.rejects(() => con(200, { algo: 1 }).consultarRuc(RUC_OK), /razón social/);
  assert.deepStrictEqual((await con(200, { data: { razon_social: 'Y', domicilio_fiscal: 'Z' } }).consultarRuc(RUC_OK)).nombre, 'Y');
});

test('TC-31-12 con la fuente HTTP caída la API responde 503 y el mensaje no incluye el token', () => conApi(async (api, t) => {
  const r = await api.llamar('GET', `/api/consultas/ruc/${RUC_OK}`, { token: t.vende });
  assert.strictEqual(r.estado, 503);
  assert.ok(!JSON.stringify(r.cuerpo).includes('tok-secreto-xyz'));
}, { consulta: new ConsultaHttp({ url: 'https://p/{ruc}', token: 'tok-secreto-xyz', fetchFn: async () => { throw new Error('ECONNREFUSED tok-secreto-xyz'); } }) }));

// ---------- Configuración y contrato ----------
const BASE = { DB_NAME: 'x', DB_USER: 'u', DB_PASSWORD: 'clave-bd-secreta', JWT_SECRET: 'a'.repeat(40) };
const problemas = (env) => { try { cargarConfig(env); return []; } catch (e) { assert.ok(e instanceof ConfigError); return e.problemas; } };

test('TC-31-13 la consulta es simulada por defecto; http exige URL con {ruc} y token', () => {
  assert.strictEqual(cargarConfig(BASE).consultaRuc.origen, 'simulada');
  const p = problemas({ ...BASE, CONSULTA_RUC: 'http' });
  assert.ok(p.some((m) => /exige CONSULTA_RUC_URL/.test(m)));
  assert.ok(p.some((m) => /exige CONSULTA_RUC_TOKEN/.test(m)));
  assert.ok(problemas({ ...BASE, CONSULTA_RUC: 'http', CONSULTA_RUC_URL: 'https://p/ruc', CONSULTA_RUC_TOKEN: 't' }).some((m) => /\{ruc\}/.test(m)));
  assert.deepStrictEqual(problemas({ ...BASE, CONSULTA_RUC: 'http', CONSULTA_RUC_URL: 'https://p/ruc/{ruc}', CONSULTA_RUC_TOKEN: 't' }), []);
  assert.ok(problemas({ ...BASE, CONSULTA_RUC: 'sunat' }).some((m) => /CONSULTA_RUC debe ser uno de/.test(m)));
});

test('TC-31-14 el token de la consulta se oculta en el registro y no sale en los mensajes', () => {
  const c = cargarConfig({ ...BASE, CONSULTA_RUC: 'http', CONSULTA_RUC_URL: 'https://p/ruc/{ruc}', CONSULTA_RUC_TOKEN: 'token-ultra-secreto' });
  assert.ok(!JSON.stringify(describirConfig(c)).includes('token-ultra-secreto'));
  try { cargarConfig({ ...BASE, CONSULTA_RUC: 'http', CONSULTA_RUC_URL: 'ftp://x', CONSULTA_RUC_TOKEN: 'token-ultra-secreto' }); assert.fail(); } catch (e) { assert.ok(!e.message.includes('token-ultra-secreto')); }
});

test('TC-31-15 en prod la consulta http exige https y en test debe ser simulada', () => {
  const PROD = { ...BASE, APP_ENV: 'prod', EMISOR: 'pse', PSE_URL: 'https://pse.ejemplo.pe/api', PSE_TOKEN: 't', EMPRESA_RUC: '20512345678', JWT_SECRET: 'frase-larga-unica-de-mas-de-treinta-y-dos-caracteres' };
  assert.ok(problemas({ ...PROD, CONSULTA_RUC: 'http', CONSULTA_RUC_URL: 'http://p/{ruc}', CONSULTA_RUC_TOKEN: 't' }).some((m) => /CONSULTA_RUC_URL debe usar https/.test(m)));
  assert.ok(problemas({ ...BASE, APP_ENV: 'test', CONSULTA_RUC: 'http', CONSULTA_RUC_URL: 'https://p/{ruc}', CONSULTA_RUC_TOKEN: 't' }).some((m) => /En test la consulta de RUC/.test(m)));
});

test('TC-31-16 el contrato IConsultaContribuyente lo cumplen ambas fuentes y se detecta si falta consultarRuc', () => {
  verificarContratos({ IConsultaContribuyente: new ConsultaSimulada() });
  verificarContratos({ IConsultaContribuyente: new ConsultaHttp({ url: 'https://p/{ruc}', token: 't' }) });
  assert.throws(() => verificarContratos({ IConsultaContribuyente: {} }), /consultarRuc/);
});

// ---------- Interfaz: textos ----------
test('TC-31-17 los textos de «Nuevo cliente» existen en español e inglés y el código no usa claves inexistentes', async () => {
  const { pathToFileURL } = require('node:url');
  const fs = require('node:fs'); const path = require('node:path');
  const raiz = path.join(__dirname, '../../frontend/js');
  const es = (await import(pathToFileURL(path.join(raiz, 'i18n/es-PE.js')))).default.clienteRapido;
  const en = (await import(pathToFileURL(path.join(raiz, 'i18n/en-US.js')))).default.clienteRapido;
  const claves = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? claves(v, `${pre}${k}.`) : [`${pre}${k}`]));
  assert.deepStrictEqual(claves(en).sort(), claves(es).sort(), 'las dos lenguas deben tener las mismas claves');
  const codigo = fs.readFileSync(path.join(raiz, 'vistas/clienteRapido.js'), 'utf8');
  const existe = (o, k) => k.split('.').reduce((a, p) => (a && typeof a === 'object' ? a[p] : undefined), o) !== undefined;
  for (const [, k] of codigo.matchAll(/\bt\('clienteRapido\.([\w.]+)'/g)) assert.ok(existe(es, k), `falta clienteRapido.${k}`);
  // claves armadas con plantilla: t(`clienteRapido.numero${tipo}Mal`) y t(`clienteRapido.doc.${k}`), etc.
  for (const k of ['numeroRUCMal', 'numeroDNIMal', 'doc.RUC', 'doc.DNI', 'doc.SIN_DOC', 'tipoCli.FINAL', 'tipoCli.DISTRIBUIDOR']) assert.ok(existe(es, k), k);
});

test('TC-31-18 ConsultaHttp: un guion "-" de la SUNAT se trata como dato vacío', () => {
  const { normalizar } = require('../../backend/src/infrastructure/consulta/ConsultaHttp');
  const r = normalizar('10779162449', { razon_social: 'SALAZAR RAMOS JHORDY ANTONIO', direccion: '-', estado: 'ACTIVO', condicion: 'HABIDO' });
  assert.strictEqual(r.direccion, null);
  assert.strictEqual(r.nombre, 'SALAZAR RAMOS JHORDY ANTONIO');
});

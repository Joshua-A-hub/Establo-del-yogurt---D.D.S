'use strict';
// S25: configuración tipada, perfiles dev/test/prod y reglas cruzadas. Cada prueba se identifica como TC-25-xx.
const test = require('node:test');
const assert = require('node:assert');
const { cargarConfig, cargarConfigBD, describirConfig, ConfigError } = require('../../backend/src/config/config');

const BASE = { DB_NAME: 'x', DB_USER: 'u', DB_PASSWORD: 'clave-bd-secreta', JWT_SECRET: 'a'.repeat(40) };
const PROD_OK = {
  ...BASE, APP_ENV: 'prod', EMISOR: 'pse', PSE_URL: 'https://pse.ejemplo.pe/api', PSE_TOKEN: 'tok-secreto',
  EMPRESA_RUC: '20512345678', JWT_SECRET: 'frase-larga-unica-de-mas-de-treinta-y-dos-caracteres',
};
const problemas = (env) => { try { cargarConfig(env); return []; } catch (e) { assert.ok(e instanceof ConfigError); return e.problemas; } };

test('TC-25-01 dev con emisor simulado arranca con los valores por defecto', () => {
  const c = cargarConfig(BASE);
  assert.strictEqual(c.entorno, 'dev');
  assert.strictEqual(c.puerto, 3000);
  assert.strictEqual(c.emisor, 'simulado');
  assert.strictEqual(c.jwtExpiraHoras, 8);
  assert.strictEqual(c.reenvioMinutos, 5);
  assert.strictEqual(c.limite.maxIntentos, 5);
  assert.strictEqual(c.idempotenciaMinutos, 15);
  assert.strictEqual(c.adminInicial, null);
});

test('TC-25-02 falla con un mensaje claro si falta una variable obligatoria', () => {
  const { DB_NAME, ...sinNombre } = BASE;
  assert.throws(() => cargarConfig(sinNombre), /Falta la variable de entorno DB_NAME/);
});

test('TC-25-03 lista todos los problemas juntos, no solo el primero', () => {
  const p = problemas({ PORT: 'abc', JWT_EXPIRA_HORAS: '0', APP_ENV: 'produccion' });
  assert.ok(p.some((m) => /PORT debe ser un número entero/.test(m)));
  assert.ok(p.some((m) => /JWT_EXPIRA_HORAS debe estar entre 1 y 168/.test(m)));
  assert.ok(p.some((m) => /APP_ENV debe ser uno de: dev, test, prod/.test(m)));
  assert.ok(p.some((m) => /DB_NAME/.test(m)) && p.some((m) => /JWT_SECRET/.test(m)));
});

test('TC-25-04 un EMISOR desconocido se rechaza (ya no cae en silencio a "simulado")', () => {
  assert.ok(problemas({ ...BASE, EMISOR: 'sunat' }).some((m) => /EMISOR debe ser uno de: simulado, pse/.test(m)));
});

test('TC-25-05 EMISOR=pse exige PSE_URL y PSE_TOKEN', () => {
  const p = problemas({ ...BASE, EMISOR: 'pse' });
  assert.ok(p.some((m) => /exige PSE_URL/.test(m)));
  assert.ok(p.some((m) => /exige PSE_TOKEN/.test(m)));
  assert.deepStrictEqual(problemas({ ...BASE, EMISOR: 'pse', PSE_URL: 'http://localhost:9000', PSE_TOKEN: 't' }), []);
});

test('TC-25-06 prod válido arranca', () => {
  const c = cargarConfig(PROD_OK);
  assert.strictEqual(c.entorno, 'prod');
  assert.strictEqual(c.emisor, 'pse');
});

test('TC-25-07 prod rechaza el emisor simulado', () => {
  assert.ok(problemas({ ...PROD_OK, EMISOR: 'simulado' }).some((m) => /En prod el emisor debe ser pse/.test(m)));
});

test('TC-25-08 prod rechaza secretos y datos de ejemplo', () => {
  const p = problemas({ ...PROD_OK, JWT_SECRET: 'cambie_este_secreto_por_una_frase_larga_de_32_o_mas_caracteres', EMPRESA_RUC: '20000000001', ADMIN_USUARIO: 'admin', ADMIN_CLAVE: 'cambie_esta_clave_4' });
  assert.ok(p.some((m) => /JWT_SECRET no puede ser el valor de ejemplo/.test(m)));
  assert.ok(p.some((m) => /EMPRESA_RUC debe ser el RUC real/.test(m)));
  assert.ok(p.some((m) => /ADMIN_CLAVE debe tener al menos 12/.test(m)));
});

test('TC-25-09 prod rechaza PSE sin https, sesiones largas, DEMO_CLAVE y límites flojos', () => {
  const p = problemas({ ...PROD_OK, PSE_URL: 'http://pse.ejemplo.pe', JWT_EXPIRA_HORAS: '24', DEMO_CLAVE: 'x', LOGIN_MAX_INTENTOS: '50', REENVIO_MINUTOS: '0' });
  assert.ok(p.some((m) => /PSE_URL debe usar https/.test(m)));
  assert.ok(p.some((m) => /JWT_EXPIRA_HORAS no puede pasar de 12/.test(m)));
  assert.ok(p.some((m) => /DEMO_CLAVE/.test(m)));
  assert.ok(p.some((m) => /LOGIN_MAX_INTENTOS no puede pasar de 10/.test(m)));
  assert.ok(p.some((m) => /REENVIO_MINUTOS debe estar entre 1 y 60/.test(m)));
});

test('TC-25-10 test exige emisor simulado y sin reintento automático', () => {
  const c = cargarConfig({ ...BASE, APP_ENV: 'test' });
  assert.strictEqual(c.reenvioMinutos, 0);
  assert.ok(problemas({ ...BASE, APP_ENV: 'test', EMISOR: 'pse', PSE_URL: 'https://x.pe', PSE_TOKEN: 't' }).some((m) => /En test el emisor debe ser simulado/.test(m)));
  assert.ok(problemas({ ...BASE, APP_ENV: 'test', REENVIO_MINUTOS: '5' }).some((m) => /En test REENVIO_MINUTOS debe ser 0/.test(m)));
});

test('TC-25-11 JWT_SECRET corto y RUC mal formado se rechazan en cualquier perfil', () => {
  assert.ok(problemas({ ...BASE, JWT_SECRET: 'corto' }).some((m) => /al menos 32 caracteres/.test(m)));
  assert.ok(problemas({ ...BASE, EMPRESA_RUC: '123' }).some((m) => /EMPRESA_RUC debe tener 11 dígitos/.test(m)));
});

test('TC-25-12 el resumen para el registro oculta todos los secretos', () => {
  const c = cargarConfig({ ...PROD_OK, ADMIN_USUARIO: 'admin', ADMIN_CLAVE: 'una-clave-larga-segura-1' });
  const texto = JSON.stringify(describirConfig(c));
  for (const secreto of ['clave-bd-secreta', 'tok-secreto', 'una-clave-larga-segura-1', PROD_OK.JWT_SECRET]) assert.ok(!texto.includes(secreto), `se filtró ${secreto}`);
  assert.ok(texto.includes('***'));
  assert.strictEqual(c.jwtSecreto, PROD_OK.JWT_SECRET); // el original no se altera
});

test('TC-25-13 el mensaje de error nunca incluye el valor de un secreto', () => {
  try { cargarConfig({ ...BASE, JWT_SECRET: 'corto-secreto', EMISOR: 'pse' }); assert.fail('debía fallar'); } catch (e) {
    assert.ok(!e.message.includes('corto-secreto'));
    assert.ok(!e.message.includes('clave-bd-secreta'));
  }
});

test('TC-25-14 la migración solo exige los datos de la base, no JWT_SECRET', () => {
  assert.strictEqual(cargarConfigBD({ DB_NAME: 'x', DB_USER: 'u', DB_PASSWORD: 'p' }).database, 'x');
  assert.throws(() => cargarConfigBD({ DB_USER: 'u', DB_PASSWORD: 'p' }), /DB_NAME/);
});

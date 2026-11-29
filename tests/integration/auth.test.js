'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { montarApi } = require('../fakes/montarApi');
const LimitadorIntentos = require('../../backend/src/api/middlewares/limitador');
const JwtService = require('../../backend/src/infrastructure/auth/JwtService');
const jwt = require('jsonwebtoken');

async function conApi(fn, opciones) {
  const api = await montarApi(opciones);
  try { await fn(api); } finally { api.cerrar(); }
}
const entrar = async (api, u, c) => (await api.llamar('POST', '/api/auth/login', { cuerpo: { nombreUsuario: u, clave: c } }));

test('login correcto devuelve token y usuario sin la clave', () => conApi(async (api) => {
  await api.crearUsuario('ana', 'Clave123', 'VENDEDOR');
  const r = await entrar(api, 'ANA', 'Clave123'); // el usuario no distingue mayúsculas
  assert.strictEqual(r.estado, 200);
  assert.ok(r.cuerpo.token);
  assert.deepStrictEqual(Object.keys(r.cuerpo.usuario).sort(), ['id', 'nombre', 'nombreUsuario', 'rol']);
  assert.ok(!JSON.stringify(r.cuerpo).includes('clave'));
}));

test('clave o usuario incorrectos dan el mismo mensaje (no revela cuál falló)', () => conApi(async (api) => {
  await api.crearUsuario('ana', 'Clave123', 'VENDEDOR');
  const a = await entrar(api, 'ana', 'otra');
  const b = await entrar(api, 'nadie', 'otra');
  assert.strictEqual(a.estado, 401); assert.strictEqual(b.estado, 401);
  assert.deepStrictEqual({ ...a.cuerpo.error, idOperacion: 0 }, { ...b.cuerpo.error, idOperacion: 0 });
  assert.strictEqual(a.cuerpo.error.codigo, 'CREDENCIALES_INVALIDAS');
}));

test('usuario desactivado no puede entrar', () => conApi(async (api) => {
  const u = await api.crearUsuario('ana', 'Clave123', 'VENDEDOR');
  api.usuarios.desactivar(u.id);
  assert.strictEqual((await entrar(api, 'ana', 'Clave123')).estado, 401);
}));

test('login sin datos: dice qué campo falta', () => conApi(async (api) => {
  const r = await api.llamar('POST', '/api/auth/login', { cuerpo: {} });
  assert.strictEqual(r.estado, 422);
  assert.deepStrictEqual(r.cuerpo.error.detalles.map((d) => d.campo), ['nombreUsuario', 'clave']);
}));

test('RNF-02: sin token responde 401; con token inválido, 401', () => conApi(async (api) => {
  assert.strictEqual((await api.llamar('GET', '/api/auth/yo')).estado, 401);
  const r = await api.llamar('GET', '/api/auth/yo', { token: 'abc.def.ghi' });
  assert.strictEqual(r.estado, 401);
  assert.strictEqual(r.cuerpo.error.codigo, 'NO_AUTENTICADO');
}));

test('con token válido, /auth/yo devuelve al usuario', () => conApi(async (api) => {
  await api.crearUsuario('ana', 'Clave123', 'VENDEDOR');
  const { cuerpo } = await entrar(api, 'ana', 'Clave123');
  const r = await api.llamar('GET', '/api/auth/yo', { token: cuerpo.token });
  assert.strictEqual(r.estado, 200);
  assert.strictEqual(r.cuerpo.usuario.rol, 'VENDEDOR');
}));

test('RN-29: al cerrar sesión, el token anterior deja de valer', () => conApi(async (api) => {
  await api.crearUsuario('ana', 'Clave123', 'VENDEDOR');
  const { cuerpo } = await entrar(api, 'ana', 'Clave123');
  assert.strictEqual((await api.llamar('POST', '/api/auth/logout', { token: cuerpo.token })).estado, 204);
  const r = await api.llamar('GET', '/api/auth/yo', { token: cuerpo.token });
  assert.strictEqual(r.estado, 401);
  assert.strictEqual(r.cuerpo.error.codigo, 'SESION_EXPIRADA');
  // y puede volver a entrar con un token nuevo
  const otra = await entrar(api, 'ana', 'Clave123');
  assert.strictEqual((await api.llamar('GET', '/api/auth/yo', { token: otra.cuerpo.token })).estado, 200);
}));

test('RN-29: al desactivar al usuario, su token deja de valer', () => conApi(async (api) => {
  const u = await api.crearUsuario('ana', 'Clave123', 'VENDEDOR');
  const { cuerpo } = await entrar(api, 'ana', 'Clave123');
  api.usuarios.desactivar(u.id);
  assert.strictEqual((await api.llamar('GET', '/api/auth/yo', { token: cuerpo.token })).estado, 401);
}));

test('un token vencido responde SESION_EXPIRADA', () => conApi(async (api) => {
  const u = await api.crearUsuario('ana', 'Clave123', 'VENDEDOR');
  const vencido = jwt.sign({ rol: u.rol, ver: 0 }, 's'.repeat(40), { subject: String(u.id), expiresIn: -10 });
  const r = await api.llamar('GET', '/api/auth/yo', { token: vencido });
  assert.strictEqual(r.cuerpo.error.codigo, 'SESION_EXPIRADA');
}));

test('un token firmado con otro secreto se rechaza', () => conApi(async (api) => {
  const u = await api.crearUsuario('ana', 'Clave123', 'VENDEDOR');
  const falso = new JwtService({ secreto: 'x'.repeat(40) }).generar(u);
  assert.strictEqual((await api.llamar('GET', '/api/auth/yo', { token: falso })).estado, 401);
}));

test('RNF-06: tras 5 fallos seguidos responde 429 con cuánto esperar', () => conApi(async (api) => {
  await api.crearUsuario('ana', 'Clave123', 'VENDEDOR');
  for (let i = 0; i < 5; i++) assert.strictEqual((await entrar(api, 'ana', 'mala')).estado, 401);
  const r = await entrar(api, 'ana', 'Clave123'); // aunque ahora sea la clave correcta
  assert.strictEqual(r.estado, 429);
  assert.match(r.cuerpo.error.accion, /15 minuto/);
}));

test('el limitador libera tras la ventana y un acierto reinicia la cuenta', () => {
  let t = 0; const l = new LimitadorIntentos({ max: 2, ventanaMs: 1000, ahora: () => t });
  l.fallo('ip','u'); l.exito('ip','u'); l.fallo('ip','u');
  l.verificar('ip','u');
  l.fallo('ip','u');
  assert.throws(() => l.verificar('ip','u'), (e) => e.estado === 429);
  t = 1500; l.verificar('ip','u');
});

test('exigirRol responde 403 si el rol no corresponde y deja pasar al correcto', async () => {
  const { autenticar: aut, exigirRol: exigir } = require('../../backend/src/api/middlewares/auth.middleware');
  const express = require('express');
  const { manejadorErrores } = require('../../backend/src/api/middlewares/error.middleware');
  const api = await montarApi();
  await api.crearUsuario('vende', 'Clave123', 'VENDEDOR');
  await api.crearUsuario('admin', 'Clave123', 'ADMINISTRADOR');
  const app = express();
  app.get('/solo-admin', aut(api.authService), exigir('ADMINISTRADOR'), (req, res) => res.json({ ok: true }));
  app.use(manejadorErrores({ error() {} }));
  const s = app.listen(0); const url = `http://127.0.0.1:${s.address().port}/solo-admin`;
  try {
    const tv = (await entrar(api, 'vende', 'Clave123')).cuerpo.token;
    const ta = (await entrar(api, 'admin', 'Clave123')).cuerpo.token;
    const rv = await fetch(url, { headers: { authorization: `Bearer ${tv}` } });
    assert.strictEqual(rv.status, 403);
    assert.strictEqual((await rv.json()).error.codigo, 'SIN_PERMISO');
    assert.strictEqual((await fetch(url, { headers: { authorization: `Bearer ${ta}` } })).status, 200);
    assert.strictEqual((await fetch(url)).status, 401);
  } finally { s.close(); api.cerrar(); }
});

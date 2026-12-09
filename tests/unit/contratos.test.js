'use strict';
// S26: contratos verificables. Se comprueba que las clases reales y los dobles de prueba cumplan lo que el core espera.
const test = require('node:test');
const assert = require('node:assert');
const { METODOS, cumple, cumpleClase, verificarContratos } = require('../../backend/src/core/domain/interfaces/contratos');
const EmisorSimulado = require('../../backend/src/infrastructure/facturacion/EmisorSimulado');
const EmisorPSE = require('../../backend/src/infrastructure/facturacion/EmisorPSE');
const PostgresUnitOfWork = require('../../backend/src/infrastructure/database/PostgresUnitOfWork');
const PostgresIdempotenciaStore = require('../../backend/src/infrastructure/idempotencia/PostgresIdempotenciaStore');
const Idempotencia = require('../../backend/src/api/middlewares/idempotencia');
const PasswordService = require('../../backend/src/infrastructure/auth/PasswordService');
const JwtService = require('../../backend/src/infrastructure/auth/JwtService');
const UsuarioRepositoryEnMemoria = require('../fakes/UsuarioRepositoryEnMemoria');
const R = (f) => require(`../../backend/src/infrastructure/repositories/${f}`);

test('TC-26-05 las clases reales cumplen los contratos del core', () => {
  cumpleClase('IEmisorComprobantes', EmisorSimulado);
  cumpleClase('IEmisorComprobantes', EmisorPSE);
  cumpleClase('IUnitOfWork', PostgresUnitOfWork);
  cumpleClase('IIdempotencia', PostgresIdempotenciaStore);
  cumpleClase('IIdempotencia', Idempotencia);
  cumpleClase('IPasswordHasher', PasswordService);
  cumpleClase('ITokenService', JwtService);
  cumpleClase('IUsuarioRepository', R('PostgresUsuarioRepository'));
  cumpleClase('IVentaRepository', R('PostgresVentaRepository'));
  cumpleClase('IProductoRepository', R('PostgresProductoRepository'));
  cumpleClase('IClienteRepository', R('PostgresClienteRepository'));
  cumpleClase('IComprobanteRepository', R('PostgresComprobanteRepository'));
  cumpleClase('ISerieRepository', R('PostgresSerieRepository'));
  cumpleClase('IAuditoriaRepository', R('PostgresAuditoriaRepository'));
});

test('TC-26-06 el doble de prueba de usuarios cumple el mismo contrato que el repositorio real', () => {
  cumple('IUsuarioRepository', new UsuarioRepositoryEnMemoria());
});

test('TC-26-07 una implementación incompleta se rechaza y el mensaje dice qué falta', () => {
  assert.throws(() => cumple('IEmisorComprobantes', {}), /IEmisorComprobantes: faltan emitir/);
  class Parcial { async cifrar() {} }
  assert.throws(() => cumpleClase('IPasswordHasher', Parcial), /Parcial no implementa verificar/);
  assert.throws(() => cumple('IContratoQueNoExiste', {}), /Contrato desconocido/);
});

test('TC-26-08 verificarContratos reúne todos los incumplimientos juntos', () => {
  assert.throws(
    () => verificarContratos({ IEmisorComprobantes: {}, IUnitOfWork: {}, IPasswordHasher: new PasswordService({ costo: 4 }) }),
    (e) => /IEmisorComprobantes: faltan emitir/.test(e.message) && /IUnitOfWork: faltan ejecutar/.test(e.message) && !/IPasswordHasher/.test(e.message),
  );
});

test('TC-26-09 todo contrato declara al menos un método y sin duplicados', () => {
  for (const [nombre, metodos] of Object.entries(METODOS)) {
    assert.ok(metodos.length > 0, nombre);
    assert.strictEqual(new Set(metodos).size, metodos.length, nombre);
  }
});

test('TC-26-10 el emisor simulado cumple el contrato en comportamiento: acepta, rechaza y no responde según el RUC', async () => {
  const e = new EmisorSimulado();
  const c = (doc) => ({ id: 1, numero: 'F001-1', fechaEmision: '2026-12-08', receptor: { numeroDocumento: doc }, total: '10.00', lineas: [] });
  assert.strictEqual((await e.emitir(c('20512345678'))).estado, 'ACEPTADO');
  assert.strictEqual((await e.emitir(c('20991234567'))).estado, 'RECHAZADO');
  await assert.rejects(e.emitir(c('20881234567')), /no responde/);
});

test('TC-26-11 el pool de conexiones atiende los errores de conexiones inactivas (la base caída no cierra el proceso)', () => {
  const { crearPoolPostgres } = require('../../backend/src/infrastructure/database/connection');
  const mensajes = [];
  const pool = crearPoolPostgres({ host: '127.0.0.1', port: 1, database: 'x', user: 'u', password: 'secreto-bd' }, { registrar: (m) => mensajes.push(m) });
  assert.ok(pool.listenerCount('error') >= 1);
  pool.emit('error', Object.assign(new Error('terminating connection password=secreto-bd'), { code: '57P01' }));
  assert.strictEqual(mensajes.length, 1);
  assert.match(mensajes[0], /57P01/);
  assert.doesNotMatch(mensajes[0], /secreto-bd/);
  return pool.end();
});

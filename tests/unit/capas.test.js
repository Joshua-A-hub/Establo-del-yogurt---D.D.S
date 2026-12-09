'use strict';
// S29: regla de dependencias entre paquetes. Pruebas TC-29-11 y TC-29-12.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { RegistroDuplicadoError, ReglaNegocioError } = require('../../backend/src/core/domain/errors/errores');
const UsuarioService = require('../../backend/src/core/application/services/UsuarioService');

const SRC = path.join(__dirname, '../../backend/src');
function archivos(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? archivos(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
}
function importaciones(f) {
  return [...fs.readFileSync(f, 'utf8').matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]);
}
/** Capa de un módulo importado, según su ruta resuelta; null si es un paquete externo o del propio Node. */
function capaDe(desde, destino) {
  if (!destino.startsWith('.')) return destino; // paquete npm o módulo de Node
  const rel = path.relative(SRC, path.resolve(path.dirname(desde), destino)).split(path.sep);
  return rel[0] === 'core' ? `core/${rel[1]}` : rel[0];
}

test('TC-29-11 el core (dominio y aplicación) no importa api, infraestructura ni paquetes de transporte o base de datos', () => {
  const prohibidos = [];
  for (const f of archivos(path.join(SRC, 'core'))) {
    const capaOrigen = path.relative(SRC, f).split(path.sep).slice(0, 2).join('/');
    for (const imp of importaciones(f)) {
      const capa = capaDe(f, imp);
      const malo = ['api', 'infrastructure', 'config', 'express', 'pg', 'jsonwebtoken', 'bcryptjs', 'bcrypt', 'pdfkit'].includes(capa)
        || (capaOrigen === 'core/domain' && capa === 'core/application');
      if (malo) prohibidos.push(`${path.relative(SRC, f)} → ${imp}`);
    }
  }
  assert.deepStrictEqual(prohibidos, []);
});

test('TC-29-12 un duplicado detectado por la base llega al servicio como error de dominio y sale como regla de negocio', async () => {
  const repo = { buscarPorNombreUsuario: async () => null, crear: async () => { throw new RegistroDuplicadoError(); } };
  const servicio = new UsuarioService({ usuarios: repo, hasher: { cifrar: async () => 'x' }, uow: { ejecutar: (fn) => fn() } });
  await assert.rejects(
    () => servicio.crear({ nombre: 'Ana', nombreUsuario: 'ana', clave: 'Yogur2026', rol: 'VENDEDOR' }, { id: 1 }),
    (e) => e instanceof ReglaNegocioError && e.campo === "nombreUsuario" && e.estado === 409 && /ya está en uso/.test(e.params.mensaje),
  );
});

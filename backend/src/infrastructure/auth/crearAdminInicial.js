'use strict';
/**
 * Crea el primer administrador (si se configuró ADMIN_USUARIO y ADMIN_CLAVE)
 * únicamente cuando todavía no hay ningún administrador activo. Es la forma
 * de poder entrar la primera vez sin tocar la base de datos a mano.
 */
async function crearAdminInicial({ usuarios, hasher, adminInicial, log = console.log }) {
  if (!adminInicial) return false;
  if (await usuarios.existeRol('ADMINISTRADOR')) return false;
  await usuarios.crear({
    nombre: adminInicial.nombre, nombreUsuario: adminInicial.nombreUsuario,
    claveHash: await hasher.cifrar(adminInicial.clave), rol: 'ADMINISTRADOR',
  });
  log(`Se creó el administrador inicial "${adminInicial.nombreUsuario}".`);
  return true;
}
module.exports = crearAdminInicial;

'use strict';
/**
 * Contratos (interfaces) que el core necesita. JavaScript no tiene interfaces,
 * así que se documentan aquí y cada implementación concreta (infrastructure)
 * o falsa (tests/fakes) debe cumplirlos: DIP.
 *
 * IPasswordHasher   { cifrar(clave): Promise<string>, verificar(clave, hash): Promise<boolean> }
 * ITokenService     { generar(usuario): string, verificar(token): { sub, rol, ver } }  (lanza AppError)
 * IUsuarioRepository {
 *   buscarPorNombreUsuario(nombre): Promise<{usuario: Usuario, claveHash}|null>,
 *   buscarPorId(id): Promise<Usuario|null>,
 *   incrementarVersionSesion(id): Promise<void>,
 *   crear({nombre, nombreUsuario, claveHash, rol}): Promise<Usuario>,
 *   existeRol(rol): Promise<boolean>
 * }
 */
const METODOS = {
  IPasswordHasher: ['cifrar', 'verificar'],
  ITokenService: ['generar', 'verificar'],
  IUsuarioRepository: ['buscarPorNombreUsuario', 'buscarPorId', 'incrementarVersionSesion', 'crear', 'existeRol'],
};

/** Comprueba que un objeto cumpla un contrato (se usa en la raíz de composición y en pruebas). */
function cumple(nombreContrato, objeto) {
  const faltan = METODOS[nombreContrato].filter((m) => typeof objeto[m] !== 'function');
  if (faltan.length) throw new Error(`${nombreContrato}: faltan ${faltan.join(', ')}`);
  return objeto;
}
module.exports = { METODOS, cumple };

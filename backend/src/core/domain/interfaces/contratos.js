'use strict';
/**
 * Contratos (puertos) que el core necesita (S26). JavaScript no tiene interfaces, así que
 * cada contrato se declara aquí como la lista de métodos que debe ofrecer, y se VERIFICA:
 *  - al arrancar el servidor (raíz de composición): si una implementación no cumple, la
 *    aplicación no inicia y dice qué contrato y qué métodos faltan;
 *  - en las pruebas, contra las clases reales y contra los dobles de prueba (tests/fakes).
 *
 * Firmas de los contratos principales:
 *  IPasswordHasher     { cifrar(clave): Promise<string>, verificar(clave, hash): Promise<boolean> }
 *  ITokenService       { generar(usuario): string, verificar(token): { sub, rol, ver } }  (lanza AppError)
 *  IUnitOfWork         { ejecutar(trabajo, { usuarioId }): Promise<resultado> }  una transacción por caso de uso
 *  IEmisorComprobantes { emitir(comprobante): Promise<{ estado, codigo, mensaje, hash, urlPdf, urlXml }> }
 *                      lanza un Error si el proveedor no responde (el comprobante queda pendiente, RN-25)
 *  IConsultaContribuyente { consultarRuc(ruc): Promise<{ ruc, nombre, direccion, estado, condicion } | null> }
 *                      null si el RUC no existe en la fuente; lanza un Error si la fuente no responde (S31)
 *  IIdempotencia       { ejecutar(usuarioId, clave, huella, operacion): Promise<{ resultado, repetida }> }
 *                      misma clave y misma huella: una sola ejecución; misma clave y otra huella: 409
 */
const METODOS = {
  IPasswordHasher: ['cifrar', 'verificar'],
  ITokenService: ['generar', 'verificar'],
  IUnitOfWork: ['ejecutar'],
  IEmisorComprobantes: ['emitir'],
  IIdempotencia: ['ejecutar'],
  IConsultaContribuyente: ['consultarRuc'],
  IUsuarioRepository: ['buscarPorNombreUsuario', 'buscarPorId', 'incrementarVersionSesion', 'crear', 'existeRol'],
  IVentaRepository: ['guardar', 'buscarPorId', 'listar', 'bloquearEntrega', 'bloquearVenta', 'marcarAnulada', 'lineasDeStock', 'actualizarEstadoEntrega'],
  IProductoRepository: ['listar', 'buscarPorId', 'buscarPorCodigo', 'bloquearPorIds', 'crear', 'actualizar'],
  IClienteRepository: ['buscar', 'buscarPorId', 'buscarPorDocumento', 'crear', 'actualizar'],
  IComprobanteRepository: ['crear', 'buscarPorId', 'bloquearPorId', 'listarDeVenta', 'buscarNotaDe', 'listar', 'listarPendientes', 'actualizarRespuesta', 'registrarIntentoFallido'],
  ISerieRepository: ['siguienteCorrelativo', 'listar', 'buscarPorId', 'buscarPorSerie', 'crear', 'cambiarActiva', 'contarActivas'],
  IAuditoriaRepository: ['listar'],
};

function metodosFaltantes(nombreContrato, existe) {
  const metodos = METODOS[nombreContrato];
  if (!metodos) throw new Error(`Contrato desconocido: ${nombreContrato}`);
  return metodos.filter((m) => !existe(m));
}

/** Comprueba que una INSTANCIA cumpla un contrato (se usa en la raíz de composición y en pruebas). */
function cumple(nombreContrato, objeto) {
  const faltan = metodosFaltantes(nombreContrato, (m) => typeof (objeto && objeto[m]) === 'function');
  if (faltan.length) throw new Error(`${nombreContrato}: faltan ${faltan.join(', ')}`);
  return objeto;
}

/** Comprueba que una CLASE cumpla un contrato sin crear instancias (no necesita base de datos). */
function cumpleClase(nombreContrato, Clase) {
  const faltan = metodosFaltantes(nombreContrato, (m) => typeof Clase.prototype[m] === 'function');
  if (faltan.length) throw new Error(`${nombreContrato}: ${Clase.name} no implementa ${faltan.join(', ')}`);
  return Clase;
}

/**
 * Verifica varias implementaciones a la vez: { IEmisorComprobantes: emisor, ... }.
 * Reúne TODOS los incumplimientos en un solo error para corregirlos juntos.
 */
function verificarContratos(implementaciones) {
  const problemas = [];
  for (const [contrato, objeto] of Object.entries(implementaciones)) {
    try { cumple(contrato, objeto); } catch (e) { problemas.push(e.message); }
  }
  if (problemas.length) throw new Error(`Contratos incumplidos:\n - ${problemas.join('\n - ')}`);
  return implementaciones;
}

module.exports = { METODOS, cumple, cumpleClase, verificarContratos };

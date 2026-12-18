'use strict';
/**
 * Configuración de la aplicación (S25). Todo llega por variables de entorno
 * (RNF-20): ninguna credencial se escribe en el código ni en la imagen.
 *
 * Qué hace este módulo:
 *  1. Lee cada variable con su tipo (texto, entero con rango, valor de una lista).
 *  2. Aplica las reglas del perfil elegido con APP_ENV (dev, test o prod).
 *  3. Aplica reglas cruzadas entre parámetros (por ejemplo, EMISOR=pse exige PSE_URL).
 *  4. Si algo está mal, falla al arrancar y lista TODOS los problemas juntos, sin
 *     mostrar nunca el valor de un secreto.
 *
 * APP_ENV elige el perfil del negocio (dev, test, prod). NODE_ENV queda para las
 * librerías de Node (la imagen de Docker lo fija en "production") y no decide estas reglas.
 */

const ENTORNOS = ['dev', 'test', 'prod'];
const EMISORES = ['simulado', 'pse'];
const CONSULTAS_RUC = ['simulada', 'http']; // S31: de dónde salen los datos al buscar un RUC
const RUC_DE_EJEMPLO = '20000000001';
const SECRETOS = ['jwtSecreto', 'adminInicial.clave', 'pse.token', 'consultaRuc.token', 'baseDeDatos.password'];

class ConfigError extends Error {
  constructor(problemas) {
    super(`Configuración inválida:\n - ${problemas.join('\n - ')}`);
    this.name = 'ConfigError';
    this.problemas = problemas;
  }
}

/** Lector tipado: acumula los problemas en vez de fallar con el primero. */
function crearLector(env, problemas) {
  const crudo = (n) => (env[n] !== undefined && env[n] !== '' ? env[n] : undefined);
  return {
    texto(nombre, porDefecto) {
      const v = crudo(nombre);
      if (v !== undefined) return v;
      if (porDefecto !== undefined) return porDefecto;
      problemas.push(`Falta la variable de entorno ${nombre} (revise .env.example).`);
      return undefined;
    },
    opcional(nombre) { return crudo(nombre); },
    entero(nombre, { porDefecto, min, max }) {
      const v = crudo(nombre);
      if (v === undefined) {
        if (porDefecto !== undefined) return porDefecto;
        problemas.push(`Falta la variable de entorno ${nombre} (revise .env.example).`);
        return undefined;
      }
      if (!/^-?\d+$/.test(v)) { problemas.push(`${nombre} debe ser un número entero (llegó "${v}").`); return undefined; }
      const n = Number(v);
      if (n < min || n > max) { problemas.push(`${nombre} debe estar entre ${min} y ${max} (llegó ${n}).`); return undefined; }
      return n;
    },
    lista(nombre, valores, porDefecto) {
      const v = crudo(nombre) ?? porDefecto;
      if (!valores.includes(v)) { problemas.push(`${nombre} debe ser uno de: ${valores.join(', ')} (llegó "${v}").`); return undefined; }
      return v;
    },
  };
}

/** Solo lo que necesita la base de datos (lo usa el servicio de migración). */
function cargarConfigBD(env = process.env) {
  const problemas = [];
  const l = crearLector(env, problemas);
  const bd = {
    host: l.texto('DB_HOST', 'localhost'),
    port: l.entero('DB_PORT', { porDefecto: 5432, min: 1, max: 65535 }),
    database: l.texto('DB_NAME'),
    user: l.texto('DB_USER'),
    password: l.texto('DB_PASSWORD'),
  };
  if (problemas.length) throw new ConfigError(problemas);
  return bd;
}

const esPlantilla = (v) => typeof v === 'string' && /cambie/i.test(v); // valores copiados de .env.example sin cambiar

/** Reglas por perfil y reglas cruzadas. Agrega a `problemas` lo que no se cumple. */
function validarReglas(c, env, problemas) {
  // Reglas cruzadas (valen en todos los perfiles).
  if (c.emisor === 'pse') {
    if (!c.pse.url) problemas.push('EMISOR=pse exige PSE_URL.');
    else if (!/^https?:\/\//.test(c.pse.url)) problemas.push('PSE_URL debe empezar con http:// o https://.');
    if (!c.pse.token) problemas.push('EMISOR=pse exige PSE_TOKEN.');
  }
  if (c.consultaRuc.origen === 'http') {
    if (!c.consultaRuc.url) problemas.push('CONSULTA_RUC=http exige CONSULTA_RUC_URL.');
    else if (!/^https?:\/\//.test(c.consultaRuc.url) || !c.consultaRuc.url.includes('{ruc}')) problemas.push('CONSULTA_RUC_URL debe empezar con http:// o https:// e incluir {ruc} donde va el número.');
    if (!c.consultaRuc.token) problemas.push('CONSULTA_RUC=http exige CONSULTA_RUC_TOKEN (guárdelo solo en .env).');
  }
  if (c.jwtSecreto !== undefined && c.jwtSecreto.length < 32) problemas.push('JWT_SECRET debe tener al menos 32 caracteres.');
  if (c.empresa.ruc && !/^\d{11}$/.test(c.empresa.ruc)) problemas.push('EMPRESA_RUC debe tener 11 dígitos.');

  if (c.entorno === 'test') {
    if (c.consultaRuc.origen !== 'simulada') problemas.push('En test la consulta de RUC debe ser simulada: las pruebas no salen a internet.');
    if (c.emisor !== 'simulado') problemas.push('En test el emisor debe ser simulado: las pruebas no llaman a un proveedor real.');
    if (c.reenvioMinutos !== 0) problemas.push('En test REENVIO_MINUTOS debe ser 0: el reintento automático dejaría temporizadores vivos en las pruebas.');
  }
  if (c.entorno === 'prod') {
    if (c.emisor !== 'pse') problemas.push('En prod el emisor debe ser pse: un emisor simulado no genera comprobantes válidos.');
    if (c.consultaRuc.origen === 'http' && c.consultaRuc.url && !/^https:\/\//.test(c.consultaRuc.url)) problemas.push('En prod CONSULTA_RUC_URL debe usar https://.');
    if (c.pse && c.pse.url && !/^https:\/\//.test(c.pse.url)) problemas.push('En prod PSE_URL debe usar https://.');
    if (esPlantilla(c.jwtSecreto)) problemas.push('En prod JWT_SECRET no puede ser el valor de ejemplo de .env.example.');
    if (c.jwtExpiraHoras > 12) problemas.push('En prod JWT_EXPIRA_HORAS no puede pasar de 12.');
    if (c.empresa.ruc === RUC_DE_EJEMPLO) problemas.push('En prod EMPRESA_RUC debe ser el RUC real, no el de ejemplo.');
    if (c.adminInicial && (c.adminInicial.clave.length < 12 || esPlantilla(c.adminInicial.clave))) {
      problemas.push('En prod ADMIN_CLAVE debe tener al menos 12 caracteres y no ser el valor de ejemplo.');
    }
    if (env.DEMO_CLAVE) problemas.push('En prod no se define DEMO_CLAVE: los usuarios de demostración no se usan en producción.');
    if (c.limite.maxIntentos > 10) problemas.push('En prod LOGIN_MAX_INTENTOS no puede pasar de 10.');
    if (c.reenvioMinutos < 1 || c.reenvioMinutos > 60) problemas.push('En prod REENVIO_MINUTOS debe estar entre 1 y 60: los pendientes deben reintentarse.');
  }
}

function cargarConfig(env = process.env) {
  const problemas = [];
  const l = crearLector(env, problemas);
  const entorno = l.lista('APP_ENV', ENTORNOS, 'dev');
  const emisor = l.lista('EMISOR', EMISORES, 'simulado');
  const origenRuc = l.lista('CONSULTA_RUC', CONSULTAS_RUC, 'simulada');
  const adminUsuario = l.opcional('ADMIN_USUARIO');
  const adminClave = l.opcional('ADMIN_CLAVE');

  let baseDeDatos;
  try { baseDeDatos = cargarConfigBD(env); } catch (e) { problemas.push(...e.problemas); }

  const config = {
    puerto: l.entero('PORT', { porDefecto: 3000, min: 1, max: 65535 }),
    entorno,
    baseDeDatos,
    emisor,
    pse: emisor === 'pse' ? { url: l.opcional('PSE_URL'), token: l.opcional('PSE_TOKEN') } : null,
    // S31: consulta de RUC al crear clientes. 'simulada' no sale a internet; 'http' usa un servicio con token.
    consultaRuc: origenRuc === 'http'
      ? { origen: origenRuc, url: l.opcional('CONSULTA_RUC_URL'), token: l.opcional('CONSULTA_RUC_TOKEN'), tiempoMs: l.entero('CONSULTA_RUC_TIMEOUT_MS', { porDefecto: 5000, min: 500, max: 30000 }) }
      : { origen: origenRuc },
    // Datos del emisor que salen impresos en los comprobantes (se ajustan con los reales del negocio).
    empresa: {
      ruc: l.texto('EMPRESA_RUC', RUC_DE_EJEMPLO),
      nombre: l.texto('EMPRESA_NOMBRE', 'EL ESTABLO DE YOGURT E.I.R.L.'),
      direccion: l.texto('EMPRESA_DIRECCION', 'Tingo María, Huánuco'),
    },
    reenvioMinutos: l.entero('REENVIO_MINUTOS', { porDefecto: entorno === 'test' ? 0 : 5, min: 0, max: 1440 }), // 0 desactiva el reintento automático
    jwtSecreto: l.texto('JWT_SECRET'),
    jwtExpiraHoras: l.entero('JWT_EXPIRA_HORAS', { porDefecto: 8, min: 1, max: 168 }),
    // Límite de intentos fallidos de ingreso (RNF-06).
    limite: {
      maxIntentos: l.entero('LOGIN_MAX_INTENTOS', { porDefecto: 5, min: 1, max: 100 }),
      ventanaMinutos: l.entero('LOGIN_VENTANA_MIN', { porDefecto: 15, min: 1, max: 1440 }),
    },
    // Cuánto tiempo se recuerda una Idempotency-Key (S26).
    idempotenciaMinutos: l.entero('IDEMPOTENCIA_TTL_MIN', { porDefecto: 15, min: 1, max: 1440 }),
    // Opcional: crea el primer administrador si todavía no existe ninguno.
    adminInicial: adminUsuario && adminClave
      ? { nombreUsuario: adminUsuario, clave: adminClave, nombre: l.opcional('ADMIN_NOMBRE') || 'Administrador' }
      : null,
  };
  validarReglas(config, env, problemas);
  if (problemas.length) throw new ConfigError(problemas);
  return config;
}

/** Copia de la configuración apta para el registro: los secretos salen como ***. */
function describirConfig(config) {
  const copia = JSON.parse(JSON.stringify(config));
  for (const ruta of SECRETOS) {
    const partes = ruta.split('.');
    let o = copia;
    for (const p of partes.slice(0, -1)) o = o && o[p];
    const ultimo = partes[partes.length - 1];
    if (o && o[ultimo] !== undefined && o[ultimo] !== null) o[ultimo] = '***';
  }
  return copia;
}

module.exports = { cargarConfig, cargarConfigBD, describirConfig, ConfigError, ENTORNOS };

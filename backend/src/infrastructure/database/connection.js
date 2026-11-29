'use strict';
const { Pool, types } = require('pg');
// DATE (oid 1082) se entrega como texto AAAA-MM-DD: sin conversión de zona horaria.
types.setTypeParser(1082, (v) => v);

/**
 * Crea el pool de conexiones a PostgreSQL con el rol indicado en la
 * configuración (establo_app en la aplicación, establo_admin en la migración).
 */
function crearPoolPostgres(configBD, opciones = {}) {
  return new Pool({
    host: configBD.host,
    port: configBD.port,
    database: configBD.database,
    user: configBD.user,
    password: configBD.password,
    max: opciones.max ?? 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: opciones.tiempoConexionMs ?? 10000,
  });
}

module.exports = { crearPoolPostgres };

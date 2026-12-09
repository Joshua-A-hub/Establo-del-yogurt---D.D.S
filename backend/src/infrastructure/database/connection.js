'use strict';
const { Pool, types } = require('pg');
// DATE (oid 1082) se entrega como texto AAAA-MM-DD: sin conversión de zona horaria.
types.setTypeParser(1082, (v) => v);

/**
 * Crea el pool de conexiones a PostgreSQL con el rol indicado en la
 * configuración (establo_app en la aplicación, establo_admin en la migración).
 */
function crearPoolPostgres(configBD, opciones = {}) {
  const pool = new Pool({
    host: configBD.host,
    port: configBD.port,
    database: configBD.database,
    user: configBD.user,
    password: configBD.password,
    max: opciones.max ?? 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: opciones.tiempoConexionMs ?? 10000,
  });
  // Si PostgreSQL se cae o se reinicia, las conexiones inactivas emiten 'error'. Sin este manejador
  // Node cierra todo el proceso; con él la aplicación sigue viva, /api/salud responde 503 y las
  // consultas siguientes fallan con un error genérico hasta que la base vuelve (el pool reconecta solo).
  pool.on('error', (e) => { (opciones.registrar || console.error)(`Conexión inactiva con la base de datos perdida (${e.code || e.name}).`); });
  return pool;
}

module.exports = { crearPoolPostgres };

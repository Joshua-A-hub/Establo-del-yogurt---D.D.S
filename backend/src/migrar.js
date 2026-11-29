'use strict';
/**
 * Migrador de esquema (servicio "migrate" de Docker Compose).
 *
 * - Aplica en orden los archivos database/migrations/NNN_nombre.sql que no
 *   estén registrados en migracion.version_esquema.
 * - Una migración ya aplicada no se edita: si cambia su contenido, el migrador
 *   se detiene (comparación por huella SHA-256).
 * - Usa el rol establo_admin; el esquema "migracion" queda separado de las
 *   quince tablas del dominio.
 * - Un lock asesor impide que dos migradores corran a la vez.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { cargarConfigBD } = require('./config/config');
const { crearPoolPostgres } = require('./infrastructure/database/connection');

const CARPETA = path.resolve(__dirname, '../../database/migrations');
const LOCK = 4242001;

function huella(texto) {
  return crypto.createHash('sha256').update(texto).digest('hex');
}

function listarMigraciones(carpeta = CARPETA) {
  return fs.readdirSync(carpeta)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .sort()
    .map((archivo) => {
      const contenido = fs.readFileSync(path.join(carpeta, archivo), 'utf8');
      return { version: archivo.slice(0, 3), archivo, contenido, huella: huella(contenido) };
    });
}

async function migrar(pool, { carpeta = CARPETA, log = console.log } = {}) {
  const cliente = await pool.connect();
  const aplicadas = [];
  try {
    await cliente.query('SELECT pg_advisory_lock($1)', [LOCK]);
    await cliente.query('CREATE SCHEMA IF NOT EXISTS migracion');
    await cliente.query(`
      CREATE TABLE IF NOT EXISTS migracion.version_esquema (
        version     CHAR(3)      PRIMARY KEY,
        archivo     VARCHAR(120) NOT NULL,
        huella      CHAR(64)     NOT NULL,
        aplicada_en TIMESTAMPTZ  NOT NULL DEFAULT now()
      )`);
    await cliente.query(`
      CREATE TABLE IF NOT EXISTS migracion.bitacora_mantenimiento (
        id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        fecha_hora  TIMESTAMPTZ  NOT NULL DEFAULT now(),
        tipo        VARCHAR(30)  NOT NULL,
        detalle     VARCHAR(500)
      )`);

    const { rows } = await cliente.query('SELECT version, huella FROM migracion.version_esquema');
    const registradas = new Map(rows.map((r) => [r.version, r.huella.trim()]));

    for (const m of listarMigraciones(carpeta)) {
      if (registradas.has(m.version)) {
        if (registradas.get(m.version) !== m.huella) {
          throw new Error(`La migración ${m.archivo} ya estaba aplicada y su contenido cambió. ` +
            'Las migraciones aplicadas no se editan: cree una nueva.');
        }
        continue;
      }
      log(`Aplicando ${m.archivo} ...`);
      try {
        await cliente.query(m.contenido); // cada archivo trae su propia transacción
      } catch (e) {
        await cliente.query('ROLLBACK').catch(() => {});
        throw new Error(`Falló ${m.archivo}: ${e.message}`);
      }
      await cliente.query(
        'INSERT INTO migracion.version_esquema (version, archivo, huella) VALUES ($1, $2, $3)',
        [m.version, m.archivo, m.huella]);
      aplicadas.push(m.archivo);
    }
    if (aplicadas.length === 0) log('El esquema ya está al día.');
    return aplicadas;
  } finally {
    await cliente.query('SELECT pg_advisory_unlock($1)', [LOCK]).catch(() => {});
    cliente.release();
  }
}

/** Espera a que la base acepte conexiones (en Docker puede tardar unos segundos). */
async function esperarBaseDeDatos(pool, { intentos = 20, pausaMs = 3000, log = console.log } = {}) {
  for (let i = 1; i <= intentos; i++) {
    try { await pool.query('SELECT 1'); return; } catch (e) {
      if (i === intentos) throw e;
      log(`Esperando a la base de datos (intento ${i}/${intentos})...`);
      await new Promise((r) => setTimeout(r, pausaMs));
    }
  }
}

module.exports = { migrar, listarMigraciones, esperarBaseDeDatos };

if (require.main === module) {
  const pool = crearPoolPostgres(cargarConfigBD(), { max: 1 });
  esperarBaseDeDatos(pool)
    .then(() => migrar(pool))
    .then(() => pool.end())
    .catch(async (e) => {
      console.error(e.message);
      await pool.end().catch(() => {});
      process.exit(1);
    });
}

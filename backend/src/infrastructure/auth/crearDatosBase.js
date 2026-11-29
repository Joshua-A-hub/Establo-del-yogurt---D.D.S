'use strict';
/**
 * Datos que el sistema necesita para funcionar y que no pueden faltar: el
 * servicio de ENVIO (se factura como línea del delivery, RN-04). Es idempotente:
 * si ya existe, no hace nada.
 */
async function crearDatosBase({ pool, log = console.log }) {
  // Series autorizadas (RN-23): F001, B001 y las notas de crédito FC01 y BC01. Solo se crean las que faltan.
  const creadas = await pool.query(`INSERT INTO serie_comprobante (tipo_comprobante, serie)
      VALUES ('FACTURA','F001'), ('BOLETA','B001'), ('NOTA_CREDITO','FC01'), ('NOTA_CREDITO','BC01')
      ON CONFLICT (serie) DO NOTHING RETURNING serie`);
  if (creadas.rowCount) log(`Se crearon las series de comprobantes: ${creadas.rows.map((r) => r.serie).join(', ')}.`);
  const { rows } = await pool.query("SELECT 1 FROM producto WHERE codigo = 'ENVIO'");
  if (rows.length) return false;
  await pool.query(`INSERT INTO categoria (nombre, descripcion) VALUES ('Complementos', 'Leche asada, miel, galletas, cereales, agua y servicios')
                    ON CONFLICT (nombre) DO NOTHING`);
  await pool.query(`INSERT INTO producto (codigo, nombre, presentacion, categoria_id, precio_unitario, controla_stock)
                    SELECT 'ENVIO', 'Servicio de delivery', 'servicio', id, 3.00, FALSE FROM categoria WHERE nombre = 'Complementos'`);
  log('Se creó el servicio ENVIO (precio inicial S/ 3.00; el administrador puede cambiarlo).');
  return true;
}
module.exports = crearDatosBase;

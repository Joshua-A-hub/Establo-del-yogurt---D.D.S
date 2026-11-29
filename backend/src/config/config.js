'use strict';
/**
 * Configuración de la aplicación. Todo llega por variables de entorno
 * (RNF-20): ninguna credencial se escribe en el código ni en la imagen.
 */
function leer(nombre, porDefecto) {
  const valor = process.env[nombre];
  if (valor !== undefined && valor !== '') return valor;
  if (porDefecto !== undefined) return porDefecto;
  throw new Error(`Falta la variable de entorno ${nombre} (revise .env.example).`);
}

/** Solo lo que necesita la base de datos (lo usa el servicio de migración). */
function cargarConfigBD() {
  return {
    host: leer('DB_HOST', 'localhost'),
    port: Number(leer('DB_PORT', '5432')),
    database: leer('DB_NAME'),
    user: leer('DB_USER'),
    password: leer('DB_PASSWORD'),
  };
}

function cargarConfig() {
  return {
    puerto: Number(leer('PORT', '3000')),
    entorno: leer('NODE_ENV', 'development'),
    baseDeDatos: cargarConfigBD(),
    emisor: leer('EMISOR', 'simulado'), // simulado | pse
    pse: leer('EMISOR', 'simulado') === 'pse' ? { url: leer('PSE_URL'), token: leer('PSE_TOKEN') } : null,
    // Datos del emisor que salen impresos en los comprobantes (se ajustan con los reales del negocio).
    empresa: { ruc: leer('EMPRESA_RUC', '20000000001'), nombre: leer('EMPRESA_NOMBRE', 'EL ESTABLO DE YOGURT E.I.R.L.'), direccion: leer('EMPRESA_DIRECCION', 'Tingo María, Huánuco') },
    reenvioMinutos: Number(leer('REENVIO_MINUTOS', '5')), // 0 desactiva el reintento automático de pendientes
    jwtSecreto: leer('JWT_SECRET'),
    jwtExpiraHoras: Number(leer('JWT_EXPIRA_HORAS', '8')),
    // Opcional: crea el primer administrador si todavía no existe ninguno.
    adminInicial: process.env.ADMIN_USUARIO && process.env.ADMIN_CLAVE
      ? { nombreUsuario: process.env.ADMIN_USUARIO, clave: process.env.ADMIN_CLAVE, nombre: process.env.ADMIN_NOMBRE || 'Administrador' }
      : null,
  };
}

module.exports = { cargarConfig, cargarConfigBD };

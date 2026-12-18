'use strict';
const path = require('node:path');
const express = require('express');
const { idOperacion, noEncontrado, manejadorErrores } = require('./middlewares/error.middleware');
const saludRoutes = require('./routes/salud.routes');
const authRoutes = require('./routes/auth.routes');
const catalogoRoutes = require('./routes/catalogo.routes');
const ventasRoutes = require('./routes/ventas.routes');
const comprobantesRoutes = require('./routes/comprobantes.routes');
const inventarioRoutes = require('./routes/inventario.routes');
const consultasRoutes = require('./routes/consultas.routes');
const administracionRoutes = require('./routes/administracion.routes');

/**
 * Construye la aplicación Express con las dependencias que recibe
 * (inyección de dependencias): así las pruebas pueden darle un pool o
 * repositorios falsos sin tocar este archivo.
 */
function crearApp(dependencias, { carpetaFrontend, log = console } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use(idOperacion);
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', saludRoutes(dependencias));
  if (dependencias.authService) app.use('/api', authRoutes(dependencias));
  if (dependencias.productoService) app.use('/api', catalogoRoutes(dependencias));
  if (dependencias.consultaService) app.use('/api', consultasRoutes(dependencias));
  if (dependencias.ventaService) app.use('/api', ventasRoutes(dependencias));
  if (dependencias.facturacionService) app.use('/api', comprobantesRoutes(dependencias));
  if (dependencias.loteService) app.use('/api', inventarioRoutes(dependencias));
  if (dependencias.usuarioService || dependencias.dashboardService || dependencias.auditoriaService) app.use('/api', administracionRoutes(dependencias));
  app.use('/api', noEncontrado);

  if (carpetaFrontend) app.use(express.static(path.resolve(carpetaFrontend), { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') })); // revalida siempre: los cambios de la interfaz se ven sin vaciar la caché

  app.use(manejadorErrores(log));
  return app;
}

module.exports = { crearApp };

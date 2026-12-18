'use strict';
/**
 * Raíz de composición: único lugar donde se crean las implementaciones
 * concretas y se inyectan en el resto (DIP). Aquí solo se conecta; la lógica
 * del negocio no vive en este archivo.
 */
const path = require('node:path');
const { cargarConfig, describirConfig } = require('./config/config');
const { verificarContratos } = require('./core/domain/interfaces/contratos');
const { crearPoolPostgres } = require('./infrastructure/database/connection');
const { esperarBaseDeDatos } = require('./migrar');
const PasswordService = require('./infrastructure/auth/PasswordService');
const JwtService = require('./infrastructure/auth/JwtService');
const crearAdminInicial = require('./infrastructure/auth/crearAdminInicial');
const PostgresUsuarioRepository = require('./infrastructure/repositories/PostgresUsuarioRepository');
const AuthService = require('./core/application/services/AuthService');
const CategoriaService = require('./core/application/services/CategoriaService');
const ProductoService = require('./core/application/services/ProductoService');
const ClienteService = require('./core/application/services/ClienteService');
const PostgresCategoriaRepository = require('./infrastructure/repositories/PostgresCategoriaRepository');
const PostgresProductoRepository = require('./infrastructure/repositories/PostgresProductoRepository');
const PostgresClienteRepository = require('./infrastructure/repositories/PostgresClienteRepository');
const PostgresUnitOfWork = require('./infrastructure/database/PostgresUnitOfWork');
const PostgresVentaRepository = require('./infrastructure/repositories/PostgresVentaRepository');
const PostgresMovimientoRepository = require('./infrastructure/repositories/PostgresMovimientoRepository');
const InventarioService = require('./core/application/services/InventarioService');
const InsumoService = require('./core/application/services/InsumoService');
const LoteService = require('./core/application/services/LoteService');
const PostgresInsumoRepository = require('./infrastructure/repositories/PostgresInsumoRepository');
const PostgresLoteRepository = require('./infrastructure/repositories/PostgresLoteRepository');
const UsuarioService = require('./core/application/services/UsuarioService');
const DashboardService = require('./core/application/services/DashboardService');
const AuditoriaService = require('./core/application/services/AuditoriaService');
const PostgresReporteRepository = require('./infrastructure/repositories/PostgresReporteRepository');
const PostgresAuditoriaRepository = require('./infrastructure/repositories/PostgresAuditoriaRepository');
const VentaService = require('./core/application/services/VentaService');
const PostgresSerieRepository = require('./infrastructure/repositories/PostgresSerieRepository');
const PostgresComprobanteRepository = require('./infrastructure/repositories/PostgresComprobanteRepository');
const EmisorSimulado = require('./infrastructure/facturacion/EmisorSimulado');
const EmisorPSE = require('./infrastructure/facturacion/EmisorPSE');
const ConsultaSimulada = require('./infrastructure/consulta/ConsultaSimulada');
const ConsultaHttp = require('./infrastructure/consulta/ConsultaHttp');
const ConsultaContribuyenteService = require('./core/application/services/ConsultaContribuyenteService');
const FacturacionService = require('./core/application/services/FacturacionService');
const SerieService = require('./core/application/services/SerieService');
const crearDatosBase = require('./infrastructure/auth/crearDatosBase');
const LimitadorIntentos = require('./api/middlewares/limitador');
const PostgresIdempotenciaStore = require('./infrastructure/idempotencia/PostgresIdempotenciaStore');
const { crearApp } = require('./api/app');

async function iniciar() {
  const config = cargarConfig();
  console.log(`Configuración cargada (perfil ${config.entorno}): ${JSON.stringify(describirConfig(config))}`); // los secretos salen como ***
  const pool = crearPoolPostgres(config.baseDeDatos); // usuario establo_app
  await esperarBaseDeDatos(pool);

  const hasher = new PasswordService();
  const tokens = new JwtService({ secreto: config.jwtSecreto, expiraHoras: config.jwtExpiraHoras });
  const uow = new PostgresUnitOfWork(pool);
  const idempotencia = new PostgresIdempotenciaStore(pool, { ttlMs: config.idempotenciaMinutos * 60 * 1000 });
  const usuarios = new PostgresUsuarioRepository(pool, uow);
  const authService = new AuthService({ usuarios, hasher, tokens });
  const limitador = new LimitadorIntentos({ max: config.limite.maxIntentos, ventanaMs: config.limite.ventanaMinutos * 60 * 1000 });
  await crearAdminInicial({ usuarios, hasher, adminInicial: config.adminInicial });
  await crearDatosBase({ pool });

  const categorias = new PostgresCategoriaRepository(pool);
  const categoriaService = new CategoriaService({ categorias });
  const productos = new PostgresProductoRepository(pool, uow);
  const productoService = new ProductoService({ productos, categorias, uow });
  const clientes = new PostgresClienteRepository(pool);
  const clienteService = new ClienteService({ clientes });
  const insumos = new PostgresInsumoRepository(pool, uow);
  const inventario = new InventarioService({ movimientos: new PostgresMovimientoRepository(pool, uow), productos, insumos, uow });
  const insumoService = new InsumoService({ insumos });
  const loteService = new LoteService({ uow, lotes: new PostgresLoteRepository(pool, uow), productos, insumos, inventario });
  const ventas = new PostgresVentaRepository(pool, uow);
  const series = new PostgresSerieRepository(pool, uow);
  // La variable EMISOR elige el adaptador: pasar del prototipo a la emisión real no cambia los servicios.
  const emisor = config.emisor === 'pse' ? new EmisorPSE(config.pse) : new EmisorSimulado();
  const comprobantes = new PostgresComprobanteRepository(pool, uow);
  const facturacionService = new FacturacionService({
    uow, comprobantes, series, ventas, emisor, empresa: config.empresa, simulado: config.emisor !== 'pse',
    generadorPdf: require('./infrastructure/facturacion/ComprobantePdf').generarPdf, // el PDF es infraestructura: se inyecta
  });
  const serieService = new SerieService({ series, uow });
  // S31: CONSULTA_RUC elige la fuente de datos de contribuyentes, igual que EMISOR elige el emisor.
  const consulta = config.consultaRuc.origen === 'http' ? new ConsultaHttp(config.consultaRuc) : new ConsultaSimulada();
  // S26: antes de aceptar solicitudes se comprueba que cada pieza cumpla el contrato que el core espera.
  verificarContratos({
    IPasswordHasher: hasher, ITokenService: tokens, IUnitOfWork: uow, IEmisorComprobantes: emisor, IConsultaContribuyente: consulta, IIdempotencia: idempotencia,
    IUsuarioRepository: usuarios, IProductoRepository: productos, IClienteRepository: clientes, IVentaRepository: ventas,
    IComprobanteRepository: comprobantes, ISerieRepository: series,
  });
  const usuarioService = new UsuarioService({ usuarios, hasher, uow });
  const dashboardService = new DashboardService({ reportes: new PostgresReporteRepository(pool), inventario });
  const auditoriaService = new AuditoriaService({ auditoria: new PostgresAuditoriaRepository(pool) });
  const ventaService = new VentaService({ uow, ventas, productos, clientes, inventario, facturacion: facturacionService });

  const consultaService = new ConsultaContribuyenteService({ consulta, clientes });
  const app = crearApp({ pool, config, consultaService, idempotencia, authService, limitador, categoriaService, productoService, clienteService, ventaService, facturacionService, serieService, insumoService, loteService, inventarioService: inventario, usuarioService, dashboardService, auditoriaService }, { carpetaFrontend: path.resolve(__dirname, '../../frontend') });
  const servidor = app.listen(config.puerto, () => {
    console.log(`El Establo de Yogurt escuchando en el puerto ${config.puerto}`);
  });
  let reintento = null;
  if (config.reenvioMinutos > 0) { // CU-11 A3/A6: el sistema reintenta solo los comprobantes pendientes
    reintento = setInterval(() => facturacionService.reenviarPendientes().catch((e) => console.error(`Reenvío automático: ${e.message}`)), config.reenvioMinutos * 60000);
    reintento.unref();
  }
  const cerrar = () => { clearInterval(reintento); servidor.close(() => pool.end().then(() => process.exit(0))); };
  process.on('SIGTERM', cerrar);
  process.on('SIGINT', cerrar);
}

if (require.main === module) {
  iniciar().catch((e) => { console.error(e.message); process.exit(1); });
}
module.exports = { iniciar };

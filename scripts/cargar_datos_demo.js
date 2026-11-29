'use strict';
/**
 * Carga datos de demostración (categorías, productos e insumos con stock, clientes y dos
 * usuarios de prueba). Es opcional, se pide a propósito y se puede repetir sin duplicar:
 *
 *     docker compose exec app node scripts/cargar_datos_demo.js
 *     docker compose exec app node scripts/cargar_datos_demo.js --reponer   (devuelve el stock inicial)
 *
 * Usuarios creados: "vendedor" y "produccion", con la clave de DEMO_CLAVE
 * (si no se define, Demo-Establo-2026). Cámbiela o desactive esos usuarios
 * antes de usar el sistema con datos reales.
 */
const { cargarConfig } = require('../backend/src/config/config');
const { crearPoolPostgres } = require('../backend/src/infrastructure/database/connection');
const PostgresUnitOfWork = require('../backend/src/infrastructure/database/PostgresUnitOfWork');
const PostgresUsuarioRepository = require('../backend/src/infrastructure/repositories/PostgresUsuarioRepository');
const PostgresCategoriaRepository = require('../backend/src/infrastructure/repositories/PostgresCategoriaRepository');
const PostgresProductoRepository = require('../backend/src/infrastructure/repositories/PostgresProductoRepository');
const PostgresClienteRepository = require('../backend/src/infrastructure/repositories/PostgresClienteRepository');
const PostgresInsumoRepository = require('../backend/src/infrastructure/repositories/PostgresInsumoRepository');
const InsumoService = require('../backend/src/core/application/services/InsumoService');
const PostgresMovimientoRepository = require('../backend/src/infrastructure/repositories/PostgresMovimientoRepository');
const PasswordService = require('../backend/src/infrastructure/auth/PasswordService');
const crearDatosBase = require('../backend/src/infrastructure/auth/crearDatosBase');
const CategoriaService = require('../backend/src/core/application/services/CategoriaService');
const ProductoService = require('../backend/src/core/application/services/ProductoService');
const ClienteService = require('../backend/src/core/application/services/ClienteService');
const InventarioService = require('../backend/src/core/application/services/InventarioService');
const { cargarDatosDemo, CLAVE_DEMO_POR_DEFECTO } = require('../backend/src/infrastructure/demo/cargarDatosDemo');

async function main() {
  const config = cargarConfig();
  const pool = crearPoolPostgres(config.baseDeDatos, { max: 2 });
  try {
    const usuarios = new PostgresUsuarioRepository(pool);
    const admin = config.adminInicial && await usuarios.buscarPorNombreUsuario(config.adminInicial.nombreUsuario);
    if (!admin) throw new Error('No se encontró el administrador (ADMIN_USUARIO). Inicie el sistema una vez con "docker compose up" y reintente.');
    await crearDatosBase({ pool }); // ENVIO y la categoría Complementos
    const uow = new PostgresUnitOfWork(pool);
    const categorias = new PostgresCategoriaRepository(pool);
    const productos = new PostgresProductoRepository(pool, uow);
    const clientes = new PostgresClienteRepository(pool);
    const insumos = new PostgresInsumoRepository(pool, uow);
    await cargarDatosDemo({
      categoriaService: new CategoriaService({ categorias }), categorias,
      productoService: new ProductoService({ productos, categorias }), productos,
      clienteService: new ClienteService({ clientes }), clientes,
      inventario: new InventarioService({ movimientos: new PostgresMovimientoRepository(pool, uow), productos, insumos, uow }), insumos, insumoService: new InsumoService({ insumos }),
      usuarios, hasher: new PasswordService(), idAdmin: Number(admin.usuario.id),
      claveDemo: process.env.DEMO_CLAVE || CLAVE_DEMO_POR_DEFECTO, reponer: process.argv.includes('--reponer'),
    });
    console.log(`Usuarios de demostración: vendedor y produccion (clave: ${process.env.DEMO_CLAVE ? 'la de DEMO_CLAVE' : CLAVE_DEMO_POR_DEFECTO}).`);
  } finally { await pool.end(); }
}
main().catch((e) => { console.error(`No se pudo cargar: ${e.message}`); process.exit(1); });

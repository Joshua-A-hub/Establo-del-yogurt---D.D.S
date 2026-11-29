'use strict';
const Dinero = require('../../domain/valores/Dinero');
const { productoPublico } = require('../../domain/entities/catalogo');
const { DuplicadoError, NoEncontradoError, ReglaNegocioError, errorCampo } = require('../../domain/errors/errores');

const CODIGO_SERVICIO_ENVIO = 'ENVIO';

/**
 * CU-05: catálogo de productos. El stock NO se edita aquí: solo cambia con
 * movimientos de kardex (RN-28). Los productos se desactivan, no se borran (RN-13).
 */
class ProductoService {
  constructor({ productos, categorias, uow = null }) { this.productos = productos; this.categorias = categorias; this.uow = uow; }

  /** Con unidad de trabajo, el cambio queda en una transacción que lleva el usuario para la auditoría (4.7.3). */
  _tx(fn, usuario) { return this.uow && usuario ? this.uow.ejecutar(fn, { usuarioId: usuario.id }) : fn(); }

  async listar({ categoriaId, q, incluirInactivos = false } = {}) {
    return (await this.productos.listar({ categoriaId, q, incluirInactivos })).map(productoPublico);
  }

  async obtener(id) { return productoPublico(await this._existente(id)); }

  async _existente(id) {
    const p = await this.productos.buscarPorId(id);
    if (!p) throw new NoEncontradoError('el producto');
    return p;
  }

  /** Normaliza y valida las reglas de negocio de los datos de un producto (RN-08, RN-11). */
  async _preparar(d, idPropio) {
    const codigo = d.codigo.trim().toUpperCase();
    const otro = await this.productos.buscarPorCodigo(codigo);
    if (otro && Number(otro.id) !== Number(idPropio)) throw new DuplicadoError('CODIGO_DUPLICADO', { campo: 'codigo', params: { codigo } });

    const categoria = await this.categorias.buscarPorId(d.categoriaId);
    if (!categoria || !categoria.activo) throw errorCampo('categoriaId', 'La categoría elegida no existe o está desactivada.', 'Elija una categoría de la lista.');

    const unitario = Dinero.de(d.precioUnitario, 'precioUnitario');
    const mayorista = d.precioMayorista == null ? null : Dinero.de(d.precioMayorista, 'precioMayorista');
    if (mayorista && mayorista.comparar(unitario) > 0) {
      throw errorCampo('precioMayorista', 'El precio mayorista no puede ser mayor que el precio unitario.', 'Ingrese un precio mayorista igual o menor al unitario.');
    }
    return {
      codigo, nombre: d.nombre, presentacion: d.presentacion, categoriaId: d.categoriaId,
      precioUnitario: unitario.aTexto(), precioMayorista: mayorista ? mayorista.aTexto() : null,
      afectacionIgv: d.afectacionIgv || 'GRAVADO', unidadesPorVenta: d.unidadesPorVenta ?? 1, stockMinimo: d.stockMinimo ?? 0,
    };
  }

  crear(datos, usuario) {
    return this._tx(async () => {
      const p = await this._preparar(datos);
      if (p.codigo === CODIGO_SERVICIO_ENVIO) throw errorCampo('codigo', 'ENVIO es un código reservado del sistema.', 'Use otro código.');
      return productoPublico(await this.productos.crear(p));
    }, usuario);
  }

  /** PUT: reemplaza los datos editables; `activo` permite reactivar el producto. */
  actualizar(id, datos, usuario) { return this._tx(() => this._actualizar(id, datos), usuario); }

  async _actualizar(id, datos) {
    const actual = await this._existente(id);
    const p = await this._preparar(datos, id);
    if (actual.codigo === CODIGO_SERVICIO_ENVIO) {
      if (p.codigo !== CODIGO_SERVICIO_ENVIO) throw errorCampo('codigo', 'El código del servicio ENVIO no se puede cambiar.', 'Mantenga el código ENVIO.');
      if (datos.activo === false) this._protegerEnvio();
    } else if (p.codigo === CODIGO_SERVICIO_ENVIO) {
      throw errorCampo('codigo', 'ENVIO es un código reservado del sistema.', 'Use otro código.');
    }
    if (datos.activo !== undefined) p.activo = datos.activo;
    return productoPublico(await this.productos.actualizar(id, p));
  }

  desactivar(id, usuario) {
    return this._tx(async () => {
      const actual = await this._existente(id);
      if (actual.codigo === CODIGO_SERVICIO_ENVIO) this._protegerEnvio();
      return productoPublico(await this.productos.actualizar(id, { activo: false }));
    }, usuario);
  }

  _protegerEnvio() {
    throw new ReglaNegocioError('El servicio ENVIO es necesario para las ventas delivery.', 'Puede cambiar su precio, pero no desactivarlo.');
  }
}
ProductoService.CODIGO_SERVICIO_ENVIO = CODIGO_SERVICIO_ENVIO;
module.exports = ProductoService;

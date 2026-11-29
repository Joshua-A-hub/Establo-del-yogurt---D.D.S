'use strict';
const Cantidad = require('../../domain/valores/Cantidad');
const { productoPublico } = require('../../domain/entities/catalogo');
const { insumoPublico, movimientoPublico } = require('../../domain/entities/inventario');
const { NoEncontradoError, StockInsuficienteError, errorCampo } = require('../../domain/errors/errores');

/** Signo permitido por tipo de movimiento (RN-28; el esquema lo vuelve a comprobar) y a qué ítem aplica. */
const REGLAS = {
  SALIDA_VENTA: { signo: -1, item: 'producto' }, ENTRADA_ANULACION: { signo: 1, item: 'producto' }, ENTRADA_PRODUCCION: { signo: 1, item: 'producto' },
  SALIDA_CONSUMO: { signo: -1, item: 'insumo' }, ENTRADA_COMPRA: { signo: 1, item: 'insumo' },
  AJUSTE: { signo: 0, item: 'ambos' },
};

/**
 * Kardex de productos e insumos: ÚNICA vía para cambiar existencias (RN-28). Cada cambio actualiza el
 * stock y deja un movimiento con signo y saldo; el saldo nunca es negativo. Los métodos de movimiento
 * deben llamarse dentro de una transacción (IUnitOfWork) cuando forman parte de un caso de uso mayor.
 */
class InventarioService {
  constructor({ movimientos, productos, insumos = null, uow = null }) { Object.assign(this, { movimientos, productos, insumos, uow }); }

  /** @param {object} m { tipo, productoId | insumoId, cantidad (con signo), ventaId?, loteId?, usuarioId, observacion? } */
  async registrarMovimiento(m) {
    const regla = REGLAS[m.tipo];
    const esInsumo = m.insumoId != null;
    if (!regla || (regla.item === 'producto' && esInsumo) || (regla.item === 'insumo' && !esInsumo)) throw new Error(`Movimiento ${m.tipo} no aplica a este ítem`);
    return esInsumo ? this._insumo(m, regla) : this._producto(m, regla);
  }

  /** Ajuste de un producto (cantidad entera con signo). Lo usan la carga de demostración y las pruebas. */
  ajustar({ productoId, cantidad, observacion, usuarioId }) {
    return this.registrarMovimiento({ tipo: 'AJUSTE', productoId, cantidad, observacion, usuarioId });
  }

  async _producto(m, { signo }) {
    if (!Number.isInteger(m.cantidad) || m.cantidad === 0 || (signo !== 0 && Math.sign(m.cantidad) !== signo)) {
      throw new Error(`Cantidad inconsistente para ${m.tipo}: ${m.cantidad}`); // error de programación, no del usuario
    }
    const r = await this.movimientos.aplicarAProducto({ ...m });
    if (!r) {
      const p = await this.productos.buscarPorId(m.productoId);
      if (!p) throw new NoEncontradoError('el producto');
      throw new StockInsuficienteError({ producto: `${p.nombre} (${p.presentacion})`, disponible: p.stock, pedido: Math.abs(m.cantidad) });
    }
    return r;
  }

  async _insumo(m, { signo }) {
    const c = m.cantidad instanceof Cantidad ? m.cantidad : Cantidad.de(m.cantidad, 'cantidad', { permiteNegativa: true });
    if (c.esCero() || (signo !== 0 && (c.esNegativa() ? -1 : 1) !== signo)) throw new Error(`Cantidad inconsistente para ${m.tipo}: ${c}`);
    const r = await this.movimientos.aplicarAInsumo({ ...m, cantidad: c.aTexto() });
    if (!r) {
      const i = await this.insumos.buscarPorId(m.insumoId);
      if (!i) throw new NoEncontradoError('el insumo');
      throw new StockInsuficienteError({ producto: `${i.nombre} (${i.unidad_medida})`, disponible: Cantidad.deBD(i.stock).aTexto(), pedido: c.negar().aTexto() });
    }
    return r;
  }

  /**
   * CU-12: compra de un insumo o ajuste de existencias (producto o insumo), solo administrador.
   * body: { tipo: 'COMPRA' | 'AJUSTE', productoId | insumoId, cantidad, observacion }
   */
  async registrarMovimientoManual(d, usuario) {
    const tieneP = d.productoId != null; const tieneI = d.insumoId != null;
    if (tieneP === tieneI) throw errorCampo(tieneP ? 'insumoId' : 'productoId', 'Indique un producto o un insumo (solo uno).', 'Elija qué existencia se modifica.');
    const observacion = d.observacion ? String(d.observacion).trim() : '';
    if (d.tipo === 'COMPRA' && !tieneI) throw errorCampo('insumoId', 'La compra es de un insumo.', 'Elija el insumo comprado; para un producto use un ajuste.');
    if (d.tipo === 'AJUSTE' && !observacion) throw errorCampo('observacion', 'Indique el motivo del ajuste.', 'Escriba, por ejemplo, "conteo físico".');
    const cant = Cantidad.de(d.cantidad, 'cantidad', { permiteNegativa: d.tipo === 'AJUSTE' });
    if (cant.esCero() || (d.tipo === 'COMPRA' && cant.esNegativa())) throw errorCampo('cantidad', 'La cantidad no es válida.', d.tipo === 'COMPRA' ? 'Escriba una cantidad mayor que cero.' : 'Escriba la cantidad a sumar o a restar (distinta de cero).');
    if (tieneP && cant.milesimas % 1000n !== 0n) throw errorCampo('cantidad', 'Los productos se cuentan en unidades enteras.', 'Escriba un número entero, por ejemplo 5 o -2.');

    const ejecutar = async () => {
      if (tieneP) {
        const p = await this.productos.buscarPorId(d.productoId);
        if (!p || !p.activo) throw errorCampo('productoId', 'El producto no existe o está desactivado.', 'Elija otro producto.');
        if (!p.controla_stock) throw errorCampo('productoId', 'Este producto es un servicio y no tiene stock.', 'Elija un producto con stock.');
        return { ...(await this.registrarMovimiento({ tipo: 'AJUSTE', productoId: Number(d.productoId), cantidad: Number(cant.milesimas / 1000n), usuarioId: usuario.id, observacion })), item: 'PRODUCTO' };
      }
      const i = await this.insumos.buscarPorId(d.insumoId);
      if (!i || !i.activo) throw errorCampo('insumoId', 'El insumo no existe o está desactivado.', 'Elija otro insumo.');
      return { ...(await this.registrarMovimiento({ tipo: d.tipo === 'COMPRA' ? 'ENTRADA_COMPRA' : 'AJUSTE', insumoId: Number(d.insumoId), cantidad: cant, usuarioId: usuario.id, observacion: observacion || null })), item: 'INSUMO' };
    };
    return this.uow ? this.uow.ejecutar(ejecutar, { usuarioId: usuario.id }) : ejecutar();
  }

  // ---- CU-08: consultas ----
  /** Productos con stock (los servicios como ENVIO no tienen). soloAlerta: solo los que están en el mínimo o debajo (RN-10). */
  async productosConStock({ categoriaId, q, soloAlerta = false } = {}) {
    return (await this.productos.listar({ categoriaId, q })).map(productoPublico).filter((p) => p.controlaStock && (!soloAlerta || p.alertaStock));
  }
  async insumosConStock({ q, soloAlerta = false, incluirInactivos = false } = {}) {
    return (await this.insumos.listar({ q, incluirInactivos })).map(insumoPublico).filter((i) => !soloAlerta || i.alertaStock);
  }
  /** Kardex de un producto o de un insumo (exactamente uno). */
  async obtenerKardex({ productoId, insumoId, desde, hasta, limite }) {
    if ((productoId == null) === (insumoId == null)) throw errorCampo('producto', 'Indique un producto o un insumo (solo uno).', 'Use ?producto=ID o ?insumo=ID.');
    const filtros = { desde, hasta, limite };
    let item; let filas;
    if (productoId != null) {
      const p = await this.productos.buscarPorId(productoId); if (!p) throw new NoEncontradoError('el producto');
      item = { tipo: 'PRODUCTO', id: Number(p.id), nombre: `${p.nombre} (${p.presentacion})`, stock: p.stock };
      filas = await this.movimientos.listarDeProducto(productoId, filtros);
    } else {
      const i = await this.insumos.buscarPorId(insumoId); if (!i) throw new NoEncontradoError('el insumo');
      item = { tipo: 'INSUMO', id: Number(i.id), nombre: `${i.nombre} (${i.unidad_medida})`, stock: Cantidad.deBD(i.stock).aTexto() };
      filas = await this.movimientos.listarDeInsumo(insumoId, filtros);
    }
    return { item, movimientos: filas.map(movimientoPublico) };
  }
}
module.exports = InventarioService;

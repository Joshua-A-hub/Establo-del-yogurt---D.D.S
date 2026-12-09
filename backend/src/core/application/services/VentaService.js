'use strict';
const Dinero = require('../../domain/valores/Dinero');
const VentaFactory = require('../../domain/factories/VentaFactory');
const { ventaPublica, ventaResumen } = require('../../domain/entities/venta');
const { comprobanteResumen } = require('../../domain/entities/comprobante');
const {
  NoEncontradoError, ReglaNegocioError, StockInsuficienteError, TransicionEntregaInvalidaError, errorCampo,
} = require('../../domain/errors/errores');

const CODIGO_ENVIO = 'ENVIO';
const MAX_TOTAL = Dinero.de('99999999.99');
/** RN-15: el estado de la entrega solo avanza; entregada y cancelada son finales. */
const TRANSICIONES = { PENDIENTE: ['EN_CAMINO', 'CANCELADA'], EN_CAMINO: ['ENTREGADA', 'CANCELADA'], ENTREGADA: [], CANCELADA: [] };

/**
 * CU-02, CU-03, CU-04 y CU-10: solo coordina el caso de uso. Delega los precios
 * en VentaFactory, la persistencia en IVentaRepository, las existencias en
 * InventarioService y la transacción en IUnitOfWork. El comprobante (CU-11) se
 * emite dentro de la misma transacción cuando hay un servicio de facturación.
 */
class VentaService {
  constructor({ uow, ventas, productos, clientes, inventario, factory = new VentaFactory(), facturacion = null, ahora = () => new Date() }) {
    Object.assign(this, { uow, ventas, productos, clientes, inventario, factory, facturacion, ahora });
    this.log = console.error;
  }

  /**
   * Registra la venta de punta a punta o no registra nada (RN-02).
   * comando: { canal, clienteId?, metodoPago, items: [{ productoId, cantidad }], entrega?, tipoComprobante? }
   * Tres pasos, cada uno con una sola responsabilidad: preparar (reglas que no necesitan bloqueo),
   * guardar (todo dentro de UNA transacción) y enviar el comprobante (ya confirmada la venta).
   */
  async registrarVenta(datos, usuario) {
    const preparada = await this._prepararVenta(datos);
    const { ventaId, comprobanteId } = await this.uow.ejecutar(() => this._guardarVenta(datos, preparada, usuario), { usuarioId: usuario.id });
    await this._enviarSinFallar(comprobanteId, usuario); // CU-11 pasos 7 y 8, ya confirmada la venta
    return this.obtener(ventaId);
  }

  /** Reglas previas a la transacción: líneas unificadas, cliente válido y datos de entrega armados. */
  async _prepararVenta(datos) {
    const items = this._unificarItems(datos.items);
    if (datos.canal !== 'DELIVERY' && datos.entrega) {
      throw errorCampo('entrega', 'Los datos de entrega solo se usan en pedidos delivery.', 'Quite la entrega o elija el canal delivery.');
    }
    const cliente = await this._validarCliente(datos);
    const envio = datos.canal === 'DELIVERY' ? await this.productos.buscarPorCodigo(CODIGO_ENVIO) : null;
    if (datos.canal === 'DELIVERY' && !envio) throw new ReglaNegocioError('El servicio de envío no está configurado.', 'Avise al administrador.');
    const entrega = envio ? this._armarEntrega(datos.entrega || {}, cliente, envio) : null;
    return { items, cliente, envio, entrega };
  }

  /** Dentro de la transacción: bloquea productos, valida stock, arma y guarda la venta, kardex y comprobante pendiente. */
  async _guardarVenta(datos, { items, cliente, envio, entrega }, usuario) {
    const filas = await this.productos.bloquearPorIds(items.map((i) => i.productoId)); // FOR UPDATE
    const productos = this._resolverProductos(items, filas);
    this._validarStock(items, productos); // todo o nada
    const venta = this.factory.crearVenta({
      canal: datos.canal, cliente, metodoPago: datos.metodoPago, usuarioId: usuario.id,
      items: items.map((i) => ({ producto: productos.get(i.productoId), cantidad: i.cantidad })),
      entrega, productoEnvio: envio,
    });
    if (venta.total.comparar(MAX_TOTAL) > 0) throw errorCampo('items', 'El total de la venta es demasiado grande.', 'Divida la venta en dos.');
    // RN-31: en efectivo se cobra el total redondeado hacia abajo al múltiplo de S/ 0.10; el total de la venta y del comprobante no cambia.
    venta.redondeo = datos.metodoPago === 'EFECTIVO' ? venta.total.restar(venta.total.redondearEfectivo()) : Dinero.cero();
    const ventaId = await this.ventas.guardar(venta);
    for (const l of venta.lineas.filter((x) => x.controlaStock)) { // kardex, en orden de id
      await this.inventario.registrarMovimiento({ tipo: 'SALIDA_VENTA', productoId: l.productoId, cantidad: -l.unidadesStock, ventaId, usuarioId: usuario.id });
    }
    let comprobanteId = null;
    if (this.facturacion) { // CU-11 pasos 1 a 6: el comprobante nace pendiente dentro de la misma transacción
      comprobanteId = await this.facturacion.emitirParaVenta({ ventaId, venta, cliente, tipoComprobante: datos.tipoComprobante, usuario });
    }
    return { ventaId, comprobanteId };
  }

  async obtener(id) {
    const v = await this.ventas.buscarPorId(id);
    if (!v) throw new NoEncontradoError('la venta');
    if (this.facturacion) v.comprobantes = (await this.facturacion.listarDeVenta(id)).map(comprobanteResumen);
    return ventaPublica(v);
  }

  /** El envío al emisor ocurre después de confirmar la venta; si falla, la venta se conserva (RN-25). */
  async _enviarSinFallar(comprobanteId, usuario) {
    if (!comprobanteId) return;
    try { await this.facturacion.enviar(comprobanteId, { usuarioId: usuario.id }); } catch (e) { this.log(`Envío del comprobante ${comprobanteId} pendiente: ${e.message}`); }
  }

  /** RN-25: emite un comprobante nuevo para una venta cuyo comprobante fue rechazado o corregido con nota. */
  async emitirComprobante(ventaId, tipoComprobante, usuario) {
    let comprobanteId;
    await this.uow.ejecutar(async () => {
      const venta = await this.ventas.bloquearVenta(ventaId);
      if (!venta) throw new NoEncontradoError('la venta');
      if (venta.estado === 'ANULADA') throw new ReglaNegocioError('La venta está anulada.', 'No se emiten comprobantes de una venta anulada.');
      if (await this.facturacion.vigenteDeVenta(ventaId)) throw new ReglaNegocioError('La venta ya tiene un comprobante vigente.', 'Solo se emite uno nuevo si el anterior fue rechazado o corregido con una nota de crédito.');
      const completa = await this.ventas.buscarPorId(ventaId);
      const lineas = completa.lineas.map((l) => ({ afectacionIgv: l.afectacion_igv, subtotal: Dinero.de(l.subtotal) }));
      const cliente = completa.cliente_id == null ? null : await this.clientes.buscarPorId(completa.cliente_id);
      comprobanteId = await this.facturacion.emitirParaVenta({ ventaId, venta: { lineas, total: Dinero.de(completa.total) }, cliente, tipoComprobante, usuario });
    }, { usuarioId: usuario.id });
    await this._enviarSinFallar(comprobanteId, usuario);
    return this.obtener(ventaId);
  }

  /** CU-10 A2 (RN-16): cancela un pedido delivery pendiente o en camino. Anula la venta, devuelve el stock y emite la nota de crédito. */
  async cancelarPedido(ventaId, usuario) {
    return this._anular(ventaId, usuario, { motivo: 'ANULACION_OPERACION', soloDelivery: true });
  }

  /**
   * CU-11 A5 (RN-27): nota de crédito de un comprobante. Con ANULACION_OPERACION o DEVOLUCION_TOTAL la venta
   * también queda anulada y el stock vuelve (un crédito total deja sin efecto la venta); con ERROR_EN_RUC solo se
   * anula el comprobante y luego se emite uno nuevo con el RUC correcto (POST /ventas/:id/comprobante).
   */
  async emitirNotaCredito(comprobanteId, motivo, usuario) {
    const c = await this.facturacion.comprobantes.buscarPorId(comprobanteId);
    if (!c) throw new NoEncontradoError('el comprobante');
    const ventaId = Number(c.venta_id);
    if (motivo === 'ERROR_EN_RUC') {
      let notaId;
      await this.uow.ejecutar(async () => {
        await this.ventas.bloquearVenta(ventaId);
        notaId = await this.facturacion.emitirNotaCredito({ comprobanteId, motivo, usuario });
      }, { usuarioId: usuario.id });
      await this._enviarSinFallar(notaId, usuario);
      return this.facturacion.obtener(notaId);
    }
    const vigente = await this.facturacion.vigenteDeVenta(ventaId);
    if (c.comprobante_ref_id || !vigente || Number(vigente.id) !== Number(comprobanteId)) {
      throw new ReglaNegocioError('Este comprobante no se puede anular con una nota de crédito.', 'Solo se anula el comprobante vigente de la venta, si no es una nota ni fue rechazado.');
    }
    await this._anular(ventaId, usuario, { motivo, soloDelivery: false });
    return this.facturacion.obtener(Number((await this.facturacion.comprobantes.buscarNotaDe(comprobanteId)).id));
  }

  async _anular(ventaId, usuario, { motivo, soloDelivery }) {
    let notaId = null;
    await this.uow.ejecutar(async () => {
      const v = await this.ventas.bloquearVenta(ventaId);
      if (!v) throw new NoEncontradoError('la venta');
      if (v.estado === 'ANULADA') throw new ReglaNegocioError('La venta ya está anulada.', 'No se puede anular dos veces.');
      const e = await this.ventas.bloquearEntrega(ventaId);
      const activa = e && ['PENDIENTE', 'EN_CAMINO'].includes(e.estado);
      if (soloDelivery) {
        if (!e) throw new ReglaNegocioError('Solo se cancelan pedidos delivery.', 'Para otra venta, emita una nota de crédito sobre su comprobante.');
        if (!activa) throw new TransicionEntregaInvalidaError({ desde: e.estado, hasta: 'CANCELADA', permitidos: [] });
      }
      for (const l of await this.ventas.lineasDeStock(ventaId)) { // RN-16: el stock vuelve, con su movimiento de kardex
        await this.inventario.registrarMovimiento({ tipo: 'ENTRADA_ANULACION', productoId: l.producto_id, cantidad: l.cantidad * l.unidades_por_venta, ventaId, usuarioId: usuario.id });
      }
      if (this.facturacion) {
        const vigente = await this.facturacion.vigenteDeVenta(ventaId);
        if (vigente) notaId = await this.facturacion.emitirNotaCredito({ comprobanteId: Number(vigente.id), motivo, usuario });
      }
      await this.ventas.marcarAnulada(ventaId);
      if (activa) await this.ventas.actualizarEstadoEntrega(ventaId, 'CANCELADA');
    }, { usuarioId: usuario.id });
    await this._enviarSinFallar(notaId, usuario);
    return this.obtener(ventaId);
  }

  async listar(filtros) { return (await this.ventas.listar(filtros)).map(ventaResumen); }

  /** CU-10: cambia el estado de la entrega respetando RN-15. La cancelación es otra operación (RN-16). */
  async actualizarEstadoEntrega(ventaId, estado, usuario) {
    await this.uow.ejecutar(async () => {
      const e = await this.ventas.bloquearEntrega(ventaId);
      if (!e) {
        if (!(await this.ventas.buscarPorId(ventaId))) throw new NoEncontradoError('la venta');
        throw new ReglaNegocioError('Esta venta no tiene entrega.', 'Solo los pedidos delivery tienen estado de entrega.');
      }
      if (e.estado_venta === 'ANULADA') throw new ReglaNegocioError('La venta está anulada.', 'Un pedido anulado ya no se puede modificar.');
      if (estado === 'CANCELADA') {
        throw new ReglaNegocioError('Para cancelar un pedido use la opción de cancelación.', 'La cancelación anula la venta y devuelve el stock.', 'estado');
      }
      const permitidos = TRANSICIONES[e.estado] || [];
      if (!permitidos.includes(estado)) throw new TransicionEntregaInvalidaError({ desde: e.estado, hasta: estado, permitidos });
      await this.ventas.actualizarEstadoEntrega(ventaId, estado);
    }, { usuarioId: usuario.id });
    return this.obtener(ventaId);
  }

  // ---- validaciones previas (no necesitan bloqueo) ----

  /** Une líneas repetidas del mismo producto: una venta tiene una línea por producto. */
  _unificarItems(items) {
    const mapa = new Map();
    for (const { productoId, cantidad } of items) mapa.set(productoId, (mapa.get(productoId) || 0) + cantidad);
    return [...mapa].map(([productoId, cantidad]) => ({ productoId, cantidad })).sort((a, b) => a.productoId - b.productoId);
  }

  /** RN-04: dirección obligatoria (la del cliente si no se escribe otra), hora opcional y costo de envío. */
  _armarEntrega(e, cliente, productoEnvio) {
    const direccion = (e.direccion && String(e.direccion).trim()) || cliente.direccion;
    if (!direccion) throw errorCampo('entrega.direccion', 'Falta la dirección de entrega.', 'Escriba la dirección del pedido.');
    let horaProgramada = null;
    if (e.horaProgramada) {
      const h = new Date(e.horaProgramada);
      if (Number.isNaN(h.getTime())) throw errorCampo('entrega.horaProgramada', 'La hora programada no es válida.', 'Use el formato 2026-12-01T15:30:00-05:00.');
      if (h.getTime() < this.ahora().getTime() - 5 * 60 * 1000) throw errorCampo('entrega.horaProgramada', 'La hora programada ya pasó.', 'Elija una hora futura.');
      horaProgramada = h.toISOString();
    }
    return { direccion, referencia: e.referencia || null, horaProgramada, costoEnvio: this._costoEnvio(e, productoEnvio) };
  }

  async _validarCliente(datos) {
    const exige = datos.canal !== 'LOCAL'; // RN-03, RN-04, RN-05
    if (datos.clienteId == null) {
      if (exige) {
        const motivo = datos.canal === 'DELIVERY' ? 'Un pedido delivery necesita un cliente registrado.' : 'Una venta mayorista necesita un cliente distribuidor.';
        throw errorCampo('clienteId', motivo, 'Busque o registre al cliente e inténtelo de nuevo.');
      }
      return null;
    }
    const c = await this.clientes.buscarPorId(datos.clienteId);
    if (!c || !c.activo) throw errorCampo('clienteId', 'El cliente elegido no existe o está desactivado.', 'Elija otro cliente o regístrelo.');
    if (datos.canal === 'MAYORISTA' && c.tipo !== 'DISTRIBUIDOR') {
      throw errorCampo('clienteId', 'La venta mayorista solo se registra a un distribuidor.', 'Elija un cliente distribuidor o cambie el canal.');
    }
    return c;
  }

  _costoEnvio(entrega, productoEnvio) {
    const costo = entrega && entrega.costoEnvio != null ? Dinero.de(entrega.costoEnvio, 'entrega.costoEnvio') : Dinero.de(productoEnvio.precio_unitario);
    if (costo.esNegativo()) throw errorCampo('entrega.costoEnvio', 'El costo de envío no puede ser negativo.', 'Escriba 0 si no se cobra envío.');
    return costo;
  }

  _resolverProductos(items, filas) {
    const mapa = new Map(filas.map((f) => [Number(f.id), f]));
    items.forEach((i, n) => {
      const p = mapa.get(i.productoId);
      if (!p || !p.activo) throw errorCampo(`items[${n}].productoId`, 'Uno de los productos no existe o está desactivado.', 'Quítelo de la venta o elija otro producto.');
      if (p.codigo === CODIGO_ENVIO) throw errorCampo(`items[${n}].productoId`, 'El envío no se agrega como producto.', 'Use los datos de entrega del pedido delivery.');
    });
    return mapa;
  }

  /** RN-02: si algún producto no alcanza, no se registra la venta. Informa todos los faltantes juntos. */
  _validarStock(items, productos) {
    const faltantes = [];
    for (const i of items) {
      const p = productos.get(i.productoId);
      if (!p.controla_stock) continue;
      const necesita = i.cantidad * p.unidades_por_venta;
      if (necesita > p.stock) {
        faltantes.push({ productoId: i.productoId, producto: `${p.nombre} (${p.presentacion})`, disponible: p.stock, pedido: necesita });
      }
    }
    if (faltantes.length) throw new StockInsuficienteError({ ...faltantes[0], faltantes });
  }
}
module.exports = VentaService;

'use strict';
const Cantidad = require('../../domain/valores/Cantidad');
const { lotePublico } = require('../../domain/entities/inventario');
const { NoEncontradoError, StockInsuficienteError, errorCampo } = require('../../domain/errors/errores');

const esFecha = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t) && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const hoyEnLima = (ahora) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(ahora);

/** CU-07: lotes de producción (RN-18, RN-19). El lote, el consumo de insumos y la entrada del producto ocurren en una sola transacción. */
class LoteService {
  constructor({ uow, lotes, productos, insumos, inventario, ahora = () => new Date() }) { Object.assign(this, { uow, lotes, productos, insumos, inventario, ahora }); }

  /** datos: { productoId, cantidadProducida, fechaElaboracion?, fechaVencimiento, observaciones?, consumos: [{ insumoId, cantidadUsada }] } */
  async registrarLote(datos, usuario) {
    const hoy = hoyEnLima(this.ahora());
    const fechaElaboracion = datos.fechaElaboracion || hoy;
    if (!esFecha(fechaElaboracion)) throw errorCampo('fechaElaboracion', 'La fecha de elaboración no es válida.', 'Use el formato AAAA-MM-DD.');
    if (!esFecha(datos.fechaVencimiento)) throw errorCampo('fechaVencimiento', 'La fecha de vencimiento no es válida.', 'Use el formato AAAA-MM-DD.');
    if (fechaElaboracion > hoy) throw errorCampo('fechaElaboracion', 'La fecha de elaboración no puede ser futura.', 'Escriba la fecha en que se elaboró el lote.');
    if (datos.fechaVencimiento < fechaElaboracion) throw errorCampo('fechaVencimiento', 'El vencimiento no puede ser anterior a la elaboración.', 'Corrija las fechas.'); // RN-18

    const consumos = this._unificarConsumos(datos.consumos);
    const ids = consumos.map((c) => c.insumoId);

    const id = await this.uow.ejecutar(async () => {
      const producto = await this.productos.buscarPorId(datos.productoId);
      if (!producto || !producto.activo) throw errorCampo('productoId', 'El producto no existe o está desactivado.', 'Elija otro producto.');
      if (!producto.controla_stock) throw errorCampo('productoId', 'Un servicio no se produce.', 'Elija un producto con stock.');
      const filas = new Map((await this.insumos.bloquearPorIds(ids)).map((i) => [Number(i.id), i])); // FOR UPDATE
      const faltantes = [];
      consumos.forEach((c, n) => {
        const i = filas.get(c.insumoId);
        if (!i || !i.activo) throw errorCampo(`consumos[${n}].insumoId`, 'Uno de los insumos no existe o está desactivado.', 'Quítelo o elija otro insumo.');
        const disponible = Cantidad.deBD(i.stock);
        if (c.cantidadUsada.comparar(disponible) > 0) faltantes.push({ insumoId: c.insumoId, producto: `${i.nombre} (${i.unidad_medida})`, disponible: disponible.aTexto(), pedido: c.cantidadUsada.aTexto() });
      });
      if (faltantes.length) throw new StockInsuficienteError({ ...faltantes[0], faltantes }); // RN-19: todo o nada

      const loteId = await this.lotes.guardar({
        productoId: Number(datos.productoId), usuarioId: usuario.id, cantidadProducida: datos.cantidadProducida,
        fechaElaboracion, fechaVencimiento: datos.fechaVencimiento, observaciones: datos.observaciones, consumos,
      });
      for (const c of consumos) { // consumo de insumos y entrada del producto, todo en el kardex
        await this.inventario.registrarMovimiento({ tipo: 'SALIDA_CONSUMO', insumoId: c.insumoId, cantidad: c.cantidadUsada.negar(), loteId, usuarioId: usuario.id });
      }
      await this.inventario.registrarMovimiento({ tipo: 'ENTRADA_PRODUCCION', productoId: Number(datos.productoId), cantidad: datos.cantidadProducida, loteId, usuarioId: usuario.id });
      return loteId;
    }, { usuarioId: usuario.id });
    return this.obtener(id);
  }

  /** RN-18: al menos un insumo, cantidades mayores que cero; un mismo insumo repetido se suma. */
  _unificarConsumos(lista) {
    if (!Array.isArray(lista) || !lista.length) throw errorCampo('consumos', 'Agregue al menos un insumo consumido.', 'Elija el insumo y la cantidad usada.');
    const mapa = new Map();
    lista.forEach((c, n) => {
      const cantidad = Cantidad.de(c.cantidadUsada, `consumos[${n}].cantidadUsada`);
      if (cantidad.esCero()) throw errorCampo(`consumos[${n}].cantidadUsada`, 'La cantidad usada debe ser mayor que cero.', 'Escriba una cantidad, por ejemplo 2.5.');
      mapa.set(c.insumoId, (mapa.get(c.insumoId) || Cantidad.cero()).sumar(cantidad));
    });
    return [...mapa].map(([insumoId, cantidadUsada]) => ({ insumoId, cantidadUsada })).sort((a, b) => a.insumoId - b.insumoId);
  }

  async obtener(id) {
    const l = await this.lotes.buscarPorId(id);
    if (!l) throw new NoEncontradoError('el lote');
    return lotePublico(l);
  }
  async listar(filtros) { return (await this.lotes.listar(filtros)).map(lotePublico); }

  /** Un lote registrado no se edita: solo se corrigen sus observaciones. El resto se corrige con un ajuste de inventario (RN-28). */
  async actualizarObservaciones(id, observaciones, usuario) {
    await this.obtener(id);
    await this.uow.ejecutar(() => this.lotes.actualizarObservaciones(id, observaciones || null), { usuarioId: usuario.id });
    return this.obtener(id);
  }
}
module.exports = LoteService;

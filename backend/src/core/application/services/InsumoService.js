'use strict';
const Cantidad = require('../../domain/valores/Cantidad');
const { insumoPublico } = require('../../domain/entities/inventario');
const { NoEncontradoError, ReglaNegocioError } = require('../../domain/errors/errores');

/** CU-07/CU-08: insumos (materia prima). El stock NO se edita aquí: cambia con compras, ajustes y consumos del kardex (RN-28). Se desactivan, no se borran. */
class InsumoService {
  constructor({ insumos }) { this.insumos = insumos; }

  async listar(f = {}) { return (await this.insumos.listar(f)).map(insumoPublico); }
  async obtener(id) { return insumoPublico(await this._existente(id)); }
  async _existente(id) {
    const i = await this.insumos.buscarPorId(id);
    if (!i) throw new NoEncontradoError('el insumo');
    return i;
  }
  async _preparar(d, idPropio) {
    const nombre = d.nombre.trim(); const unidadMedida = d.unidadMedida.trim();
    const otro = await this.insumos.buscarPorNombre(nombre, unidadMedida);
    if (otro && Number(otro.id) !== Number(idPropio)) throw new ReglaNegocioError(`Ya existe el insumo ${nombre} en ${unidadMedida}.`, 'Use el insumo existente o cambie el nombre.', 'nombre');
    const minimo = d.stockMinimo == null ? Cantidad.cero() : Cantidad.de(d.stockMinimo, 'stockMinimo');
    return { nombre, unidadMedida, stockMinimo: minimo.aTexto() };
  }
  async crear(datos) { return insumoPublico(await this.insumos.crear(await this._preparar(datos))); }
  /** PUT: reemplaza los datos editables; `activo` permite reactivar. */
  async actualizar(id, datos) {
    await this._existente(id);
    const c = await this._preparar(datos, id);
    if (datos.activo !== undefined) c.activo = datos.activo;
    return insumoPublico(await this.insumos.actualizar(id, c));
  }
  async desactivar(id) {
    await this._existente(id);
    return insumoPublico(await this.insumos.actualizar(id, { activo: false }));
  }
}
module.exports = InsumoService;

'use strict';
const { categoriaPublica } = require('../../domain/entities/catalogo');
const { DuplicadoError, NoEncontradoError, ReglaNegocioError } = require('../../domain/errors/errores');

/** CU-05: categorías del catálogo. Se desactivan, no se borran (RN-13). */
class CategoriaService {
  constructor({ categorias }) { this.categorias = categorias; }

  async listar({ incluirInactivas = false } = {}) {
    return (await this.categorias.listar({ incluirInactivas })).map(categoriaPublica);
  }

  async _existente(id) {
    const c = await this.categorias.buscarPorId(id);
    if (!c) throw new NoEncontradoError('la categoría');
    return c;
  }

  async _verificarNombre(nombre, idPropio) {
    const otra = await this.categorias.buscarPorNombre(nombre);
    if (otra && Number(otra.id) !== Number(idPropio)) throw new DuplicadoError('CATEGORIA_DUPLICADA', { campo: 'nombre', params: { nombre: otra.nombre } });
  }

  async crear({ nombre, descripcion }) {
    await this._verificarNombre(nombre);
    return categoriaPublica(await this.categorias.crear({ nombre, descripcion }));
  }

  /** PUT: reemplaza nombre y descripción; `activo` permite reactivarla. */
  async actualizar(id, { nombre, descripcion, activo }) {
    await this._existente(id);
    await this._verificarNombre(nombre, id);
    const cambios = { nombre, descripcion: descripcion ?? null };
    if (activo !== undefined) cambios.activo = activo;
    if (activo === false) await this._puedeDesactivar(id);
    return categoriaPublica(await this.categorias.actualizar(id, cambios));
  }

  async desactivar(id) {
    await this._existente(id);
    await this._puedeDesactivar(id);
    return categoriaPublica(await this.categorias.actualizar(id, { activo: false }));
  }

  async _puedeDesactivar(id) {
    if ((await this.categorias.contarProductosActivos(id)) > 0) {
      throw new ReglaNegocioError('La categoría tiene productos activos.', 'Mueva o desactive primero esos productos.');
    }
  }
}
module.exports = CategoriaService;

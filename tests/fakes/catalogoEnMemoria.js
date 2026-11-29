'use strict';
/** Repositorios falsos del catálogo (mismo contrato que los de PostgreSQL, filas en snake_case). */
const crearTabla = () => ({ filas: [], sig: 1 });

class CategoriaRepoMem {
  constructor() { this.t = crearTabla(); this.productos = null; }
  async listar({ incluirInactivas } = {}) { return this.t.filas.filter((f) => incluirInactivas || f.activo).sort((a, b) => a.nombre.localeCompare(b.nombre)); }
  async buscarPorId(id) { return this.t.filas.find((f) => f.id === Number(id)) || null; }
  async buscarPorNombre(n) { return this.t.filas.find((f) => f.nombre.toLowerCase() === n.toLowerCase()) || null; }
  async crear({ nombre, descripcion }) { const f = { id: this.t.sig++, nombre, descripcion: descripcion ?? null, activo: true }; this.t.filas.push(f); return f; }
  async actualizar(id, c) { Object.assign(await this.buscarPorId(id), c); return this.buscarPorId(id); }
  async contarProductosActivos(id) { return this.productos.t.filas.filter((p) => p.categoria_id === Number(id) && p.activo).length; }
}

class ProductoRepoMem {
  constructor(categorias) { this.t = crearTabla(); this.categorias = categorias; categorias.productos = this; }
  _vista(f) { return { ...f, categoria: this.categorias.t.filas.find((c) => c.id === f.categoria_id).nombre }; }
  async listar({ categoriaId, q, incluirInactivos } = {}) {
    return this.t.filas.filter((f) => (incluirInactivos || f.activo) && (!categoriaId || f.categoria_id === categoriaId)
      && (!q || `${f.nombre} ${f.codigo} ${f.presentacion}`.toLowerCase().includes(q.toLowerCase()))).map((f) => this._vista(f));
  }
  async buscarPorId(id) { const f = this.t.filas.find((x) => x.id === Number(id)); return f ? this._vista(f) : null; }
  async buscarPorCodigo(c) { const f = this.t.filas.find((x) => x.codigo === c); return f ? this._vista(f) : null; }
  async crear(d) {
    const f = { id: this.t.sig++, codigo: d.codigo, nombre: d.nombre, presentacion: d.presentacion, categoria_id: d.categoriaId,
      precio_unitario: d.precioUnitario, precio_mayorista: d.precioMayorista ?? null, afectacion_igv: d.afectacionIgv,
      unidades_por_venta: d.unidadesPorVenta, controla_stock: d.controlaStock !== false, stock: 0, stock_minimo: d.stockMinimo, activo: true };
    this.t.filas.push(f); return this._vista(f);
  }
  async actualizar(id, c) {
    const f = this.t.filas.find((x) => x.id === Number(id));
    const mapa = { categoriaId: 'categoria_id', precioUnitario: 'precio_unitario', precioMayorista: 'precio_mayorista', afectacionIgv: 'afectacion_igv', unidadesPorVenta: 'unidades_por_venta', stockMinimo: 'stock_minimo' };
    for (const [k, v] of Object.entries(c)) f[mapa[k] || k] = v;
    return this._vista(f);
  }
}

class ClienteRepoMem {
  constructor() { this.t = crearTabla(); }
  async buscar({ telefono, documento, q, incluirInactivos } = {}) {
    return this.t.filas.filter((f) => (incluirInactivos || f.activo) && (!telefono || f.telefono === telefono)
      && (!documento || f.numero_documento === documento) && (!q || f.nombre.toLowerCase().includes(q.toLowerCase())));
  }
  async buscarPorId(id) { return this.t.filas.find((f) => f.id === Number(id)) || null; }
  async buscarPorDocumento(t, n) { return this.t.filas.find((f) => f.tipo_documento === t && f.numero_documento === n) || null; }
  async crear(d) {
    const f = { id: this.t.sig++, tipo: d.tipo, tipo_documento: d.tipoDocumento, numero_documento: d.numeroDocumento ?? null, nombre: d.nombre,
      telefono: d.telefono ?? null, direccion: d.direccion ?? null, correo: d.correo ?? null, activo: true };
    this.t.filas.push(f); return f;
  }
  async actualizar(id, c) {
    const f = await this.buscarPorId(id);
    const mapa = { tipoDocumento: 'tipo_documento', numeroDocumento: 'numero_documento' };
    for (const [k, v] of Object.entries(c)) f[mapa[k] || k] = v;
    return f;
  }
}
module.exports = { CategoriaRepoMem, ProductoRepoMem, ClienteRepoMem };

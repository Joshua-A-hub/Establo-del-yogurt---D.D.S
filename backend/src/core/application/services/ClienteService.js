'use strict';
const { clientePublico } = require('../../domain/entities/catalogo');
const { esDNI, esRUC } = require('../../domain/valores/documentos');
const { DuplicadoError, NoEncontradoError, errorCampo } = require('../../domain/errors/errores');

const VALIDADORES = {
  DNI: [esDNI, 'El DNI tiene 8 dígitos.'],
  RUC: [esRUC, 'El RUC tiene 11 dígitos y empieza con 10, 15, 16, 17 o 20. Revíselo.'],
  CE: [(n) => /^[A-Z0-9]{9,12}$/.test(n), 'El carnet de extranjería tiene entre 9 y 12 letras o números.'],
};

/** CU-06: clientes. Se identifican por tipo y número de documento, que no se repite (RN-12). */
class ClienteService {
  constructor({ clientes }) { this.clientes = clientes; }

  async buscar({ telefono, documento, q, incluirInactivos = false } = {}) {
    return (await this.clientes.buscar({ telefono, documento, q, incluirInactivos })).map(clientePublico);
  }

  async obtener(id) { return clientePublico(await this._existente(id)); }

  async _existente(id) {
    const c = await this.clientes.buscarPorId(id);
    if (!c) throw new NoEncontradoError('el cliente');
    return c;
  }

  async _preparar(d, idPropio) {
    const tipo = d.tipo || 'FINAL';
    const tipoDocumento = d.tipoDocumento || 'SIN_DOC';
    let numero = d.numeroDocumento ? String(d.numeroDocumento).toUpperCase() : null;
    if (tipoDocumento === 'SIN_DOC') {
      if (numero) throw errorCampo('numeroDocumento', 'Indicó "sin documento" pero escribió un número.', 'Elija el tipo de documento o borre el número.');
      if (tipo === 'DISTRIBUIDOR') throw errorCampo('tipoDocumento', 'Un distribuidor siempre debe tener documento.', 'Elija RUC o DNI e ingrese el número.');
      numero = null;
    } else {
      if (!numero) throw errorCampo('numeroDocumento', `Ingrese el número de ${tipoDocumento}.`, 'Complete el campo e intente de nuevo.');
      const [valido, ayuda] = VALIDADORES[tipoDocumento];
      if (!valido(numero)) throw errorCampo('numeroDocumento', `El ${tipoDocumento} ingresado no es válido.`, ayuda);
      const otro = await this.clientes.buscarPorDocumento(tipoDocumento, numero);
      if (otro && Number(otro.id) !== Number(idPropio)) {
        throw new DuplicadoError('DOCUMENTO_REGISTRADO', { campo: 'numeroDocumento', params: { nombre: otro.nombre }, existente: { id: Number(otro.id), nombre: otro.nombre } });
      }
    }
    return { tipo, tipoDocumento, numeroDocumento: numero, nombre: d.nombre, telefono: d.telefono ?? null, direccion: d.direccion ?? null, correo: d.correo ?? null };
  }

  async crear(datos) { return clientePublico(await this.clientes.crear(await this._preparar(datos))); }

  /** PUT: reemplaza los datos; `activo` permite reactivar al cliente. */
  async actualizar(id, datos) {
    await this._existente(id);
    const c = await this._preparar(datos, id);
    if (datos.activo !== undefined) c.activo = datos.activo;
    return clientePublico(await this.clientes.actualizar(id, c));
  }

  /** "Eliminar" desactiva: el cliente con ventas conserva su historial (RN-13). */
  async desactivar(id) {
    await this._existente(id);
    return clientePublico(await this.clientes.actualizar(id, { activo: false }));
  }
}
module.exports = ClienteService;

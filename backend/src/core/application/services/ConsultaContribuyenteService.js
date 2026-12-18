'use strict';
const AppError = require('../../domain/errors/AppError');
const { errorCampo } = require('../../domain/errors/errores');
const { esRUC } = require('../../domain/valores/documentos');

const recortar = (v, max) => (v == null ? null : String(v).slice(0, max)); // la tabla cliente limita nombre y dirección a 150

/**
 * S31: consulta de RUC para llenar los datos de un cliente. Solo ayuda a escribir: nunca guarda nada
 * y, si la fuente falla, el vendedor siempre puede llenar el formulario a mano.
 *  1. Revisa el RUC (11 dígitos y dígito verificador) SIN salir a ninguna fuente.
 *  2. Pregunta a la fuente (IConsultaContribuyente: simulada o real).
 *  3. Avisa si ese RUC ya está registrado como cliente, para usar el existente y no duplicarlo.
 */
class ConsultaContribuyenteService {
  constructor({ consulta, clientes, log = console }) { Object.assign(this, { consulta, clientes, log }); }

  async consultarRuc(valor) {
    const ruc = String(valor ?? '').trim();
    if (!esRUC(ruc)) {
      throw errorCampo('ruc', 'El RUC ingresado no es válido.', 'El RUC tiene 11 dígitos y empieza con 10, 15, 16, 17 o 20. Revíselo.');
    }
    let datos;
    try {
      datos = await this.consulta.consultarRuc(ruc);
    } catch (e) {
      this.log.error(`Consulta de RUC: ${e.message}`); // sin el RUC completo ni el token
      throw new AppError('CONSULTA_NO_DISPONIBLE');
    }
    if (!datos) throw new AppError('RUC_NO_ENCONTRADO', { campo: 'numeroDocumento' });
    const existente = await this.clientes.buscarPorDocumento('RUC', ruc);
    return {
      ruc,
      nombre: recortar(datos.nombre, 150),
      direccion: recortar(datos.direccion, 150),
      estado: datos.estado ?? null,
      condicion: datos.condicion ?? null,
      personaNatural: ruc.startsWith('10'),
      origen: this.consulta.origen || 'desconocido',
      clienteExistente: existente ? { id: Number(existente.id), nombre: existente.nombre, activo: existente.activo !== false } : null,
    };
  }
}
module.exports = ConsultaContribuyenteService;

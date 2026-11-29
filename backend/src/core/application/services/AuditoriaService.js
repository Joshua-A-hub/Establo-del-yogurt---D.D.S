'use strict';

/** Consulta de incidentes (informe 4.7.3): quién hizo qué y cuándo. Solo administrador. */
class AuditoriaService {
  constructor({ auditoria }) { this.auditoria = auditoria; }
  async listar(filtros) {
    const filas = await this.auditoria.listar(filtros);
    return filas.map((f) => ({
      id: Number(f.id), fechaHora: f.fecha_hora.toISOString(), tabla: f.tabla, registroId: f.registro_id, operacion: f.operacion,
      usuario: f.nombre_usuario || null, rol: f.rol || null, datos: f.datos,
    }));
  }
}
module.exports = AuditoriaService;

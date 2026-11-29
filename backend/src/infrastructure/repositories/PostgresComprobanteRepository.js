'use strict';

const SELECT = `
  SELECT c.*, s.serie, s.tipo_comprobante, r.numero_ref
    FROM comprobante c
    JOIN serie_comprobante s ON s.id = c.serie_id
    LEFT JOIN LATERAL (SELECT s2.serie || '-' || lpad(c2.correlativo::text, 8, '0') AS numero_ref
                         FROM comprobante c2 JOIN serie_comprobante s2 ON s2.id = c2.serie_id
                        WHERE c2.id = c.comprobante_ref_id) r ON TRUE`;

/** Comprobantes: una vez emitidos solo cambia la respuesta de la SUNAT (RN-25). */
class PostgresComprobanteRepository {
  constructor(pool, uow) { this.pool = pool; this.uow = uow; }
  get db() { return this.uow ? this.uow.conexion() : this.pool; }

  async crear(c) {
    const { rows } = await this.db.query(
      `INSERT INTO comprobante (venta_id, serie_id, correlativo, receptor_tipo_documento, receptor_numero_documento, receptor_nombre,
          receptor_direccion, op_gravada, op_exonerada, op_inafecta, igv, total, comprobante_ref_id, motivo_nota, usuario_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [c.ventaId, c.serieId, c.correlativo, c.receptor.tipoDocumento, c.receptor.numeroDocumento, c.receptor.nombre, c.receptor.direccion,
        c.opGravada.aTexto(), c.opExonerada.aTexto(), c.opInafecta.aTexto(), c.igv.aTexto(), c.total.aTexto(), c.referenciaId ?? null, c.motivoNota ?? null, c.usuarioId]);
    return Number(rows[0].id);
  }
  async buscarPorId(id) { return (await this.db.query(`${SELECT} WHERE c.id = $1`, [id])).rows[0] || null; }
  /** Bloquea la fila (FOR UPDATE) para decidir sobre ella sin carreras. */
  async bloquearPorId(id) {
    const r = (await this.db.query('SELECT id FROM comprobante WHERE id = $1 FOR UPDATE', [id])).rows[0];
    return r ? this.buscarPorId(id) : null;
  }
  async listarDeVenta(ventaId) { return (await this.db.query(`${SELECT} WHERE c.venta_id = $1 ORDER BY c.id`, [ventaId])).rows; }
  async buscarNotaDe(id) { return (await this.db.query(`${SELECT} WHERE c.comprobante_ref_id = $1`, [id])).rows[0] || null; }

  async listar({ desde, hasta, tipo, estado, ventaId, limite = 50 } = {}) {
    const val = []; const cond = [];
    const agregar = (v, sql) => { val.push(v); cond.push(sql.replace('?', `$${val.length}`)); };
    if (tipo) agregar(tipo, 's.tipo_comprobante = ?');
    if (estado) agregar(estado, 'c.estado_sunat = ?');
    if (ventaId) agregar(ventaId, 'c.venta_id = ?');
    if (desde) agregar(desde, "c.fecha_emision >= (?::date)::timestamp AT TIME ZONE 'America/Lima'");
    if (hasta) agregar(hasta, "c.fecha_emision < ((?::date) + 1)::timestamp AT TIME ZONE 'America/Lima'");
    val.push(limite);
    return (await this.db.query(`${SELECT} ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY c.id DESC LIMIT $${val.length}`, val)).rows;
  }
  async listarPendientes() { return (await this.db.query(`${SELECT} WHERE c.estado_sunat = 'PENDIENTE' ORDER BY c.id`)).rows; }

  /** Única modificación permitida: el resultado del envío (y el número de intentos). */
  async actualizarRespuesta(id, r) {
    await this.db.query(
      `UPDATE comprobante SET estado_sunat = $2, codigo_respuesta = $3, mensaje_sunat = $4, hash_cpe = COALESCE($5, hash_cpe),
              url_pdf = COALESCE($6, url_pdf), url_xml = COALESCE($7, url_xml), intentos_envio = intentos_envio + 1 WHERE id = $1`,
      [id, r.estado, r.codigo ?? null, r.mensaje ?? null, r.hash ?? null, r.urlPdf ?? null, r.urlXml ?? null]);
  }
  async registrarIntentoFallido(id, mensaje) {
    await this.db.query('UPDATE comprobante SET intentos_envio = intentos_envio + 1, mensaje_sunat = $2 WHERE id = $1', [id, String(mensaje).slice(0, 250)]);
  }
}
module.exports = PostgresComprobanteRepository;

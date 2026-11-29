'use strict';
const PDFDocument = require('pdfkit');

const TIPOS = { FACTURA: 'FACTURA ELECTRÓNICA', BOLETA: 'BOLETA DE VENTA ELECTRÓNICA', NOTA_CREDITO: 'NOTA DE CRÉDITO ELECTRÓNICA' };
const DOCS = { DNI: 'DNI', RUC: 'RUC', CE: 'C.E.', SIN_DOC: '-' };
const MOTIVOS = { ANULACION_OPERACION: 'Anulación de la operación', ERROR_EN_RUC: 'Error en el RUC', DEVOLUCION_TOTAL: 'Devolución total' };

/**
 * Representación impresa (PDF) del comprobante. Devuelve un Buffer.
 * `empresa`: { ruc, nombre, direccion }. Si el emisor es el simulado, la hoja lo advierte.
 */
function generarPdf({ comprobante: c, lineas, empresa, simulado }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: c.numero } });
    const partes = [];
    doc.on('data', (p) => partes.push(p)); doc.on('end', () => resolve(Buffer.concat(partes))); doc.on('error', reject);
    const s = (v) => `S/ ${v}`;

    doc.fontSize(15).font('Helvetica-Bold').text(empresa.nombre, 40, 40, { width: 340 });
    doc.fontSize(9).font('Helvetica').text(empresa.direccion || '', { width: 340 });
    doc.rect(390, 40, 165, 70).stroke();
    doc.fontSize(10).font('Helvetica-Bold').text(`RUC ${empresa.ruc}`, 395, 48, { width: 155, align: 'center' });
    doc.text(TIPOS[c.tipo], 395, 64, { width: 155, align: 'center' });
    doc.text(c.numero, 395, 92, { width: 155, align: 'center' });

    doc.font('Helvetica').fontSize(10).text(`Fecha de emisión: ${new Date(c.fechaEmision).toLocaleString('es-PE', { timeZone: 'America/Lima' })}`, 40, 130);
    doc.text(`Cliente: ${c.receptor.nombre}`);
    doc.text(`${DOCS[c.receptor.tipoDocumento]}: ${c.receptor.numeroDocumento || '-'}`);
    if (c.receptor.direccion) doc.text(`Dirección: ${c.receptor.direccion}`);
    if (c.referencia) doc.text(`Modifica: ${c.referencia.numero}   Motivo: ${MOTIVOS[c.motivoNota]}`);

    let y = 215;
    doc.font('Helvetica-Bold').fontSize(9);
    doc.text('Cant.', 40, y); doc.text('Descripción', 85, y); doc.text('P. unit.', 380, y, { width: 70, align: 'right' }); doc.text('Importe', 470, y, { width: 85, align: 'right' });
    doc.moveTo(40, y + 14).lineTo(555, y + 14).stroke();
    doc.font('Helvetica'); y += 22;
    for (const l of lineas) {
      doc.text(String(l.cantidad), 40, y); doc.text(`${l.nombre} - ${l.presentacion}`, 85, y, { width: 290 });
      doc.text(l.precioAplicado, 380, y, { width: 70, align: 'right' }); doc.text(l.subtotal, 470, y, { width: 85, align: 'right' });
      y += 16;
    }
    y += 10; doc.moveTo(40, y).lineTo(555, y).stroke(); y += 8;
    const fila = (t, v, neg) => { doc.font(neg ? 'Helvetica-Bold' : 'Helvetica').text(t, 350, y, { width: 100, align: 'right' }); doc.text(s(v), 470, y, { width: 85, align: 'right' }); y += 15; };
    if (Number(c.opGravada)) fila('Op. gravada', c.opGravada);
    if (Number(c.opExonerada)) fila('Op. exonerada', c.opExonerada);
    if (Number(c.opInafecta)) fila('Op. inafecta', c.opInafecta);
    fila(`IGV (${c.tasaIgv} %)`, c.igv); fila('TOTAL', c.total, true);

    y += 15;
    doc.font('Helvetica').fontSize(8).text(`Estado ante la SUNAT: ${c.estadoSunat}${c.mensajeSunat ? ` - ${c.mensajeSunat}` : ''}`, 40, y, { width: 515 });
    if (c.hash) doc.text(`Código hash: ${c.hash}`, { width: 515 });
    if (simulado) doc.fillColor('#b00020').fontSize(9).text('REPRESENTACIÓN DE PRUEBA: emitida por el emisor simulado, sin validez tributaria.', 40, y + 30, { width: 515 });
    doc.end();
  });
}
module.exports = { generarPdf };

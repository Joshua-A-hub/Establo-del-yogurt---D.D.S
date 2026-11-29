'use strict';
const { ValidacionError } = require('../../core/domain/errors/errores');
const { esDNI, esRUC } = require('../../core/domain/valores/documentos');
const Dinero = require('../../core/domain/valores/Dinero');

/**
 * Validación en el servidor (nunca se confía solo en el navegador).
 * Un esquema describe cada campo: { tipo, obligatorio, etiqueta, min, max, ayuda }.
 * Devuelve TODOS los errores a la vez, cada uno con su campo y qué hacer.
 *
 * Tipos: texto, entero, decimal, dinero, correo, telefono, dni, ruc, booleano, uuid.
 */
const comprobadores = {
  texto: (v, d) => typeof v === 'string' && (d.min == null || v.trim().length >= d.min) && (d.max == null || v.trim().length <= d.max) && (!d.patron || d.patron.test(v)),
  enumerado: (v, d) => d.valores.includes(v),
  entero: (v, d) => Number.isInteger(v) && (d.min == null || v >= d.min) && (d.max == null || v <= d.max),
  decimal: (v, d) => typeof v === 'number' && Number.isFinite(v) && (d.min == null || v >= d.min) && (d.max == null || v <= d.max),
  dinero: (v, d) => { try { const m = Dinero.de(v); return !d.positivo || m.comparar(Dinero.cero()) > 0; } catch { return false; } },
  correo: (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v),
  telefono: (v) => typeof v === 'string' && /^9\d{8}$/.test(v),
  dni: (v) => esDNI(v),
  ruc: (v) => esRUC(v),
  booleano: (v) => typeof v === 'boolean',
  uuid: (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),
};

const ayudas = {
  enumerado: (d) => `Elija una de las opciones: ${d.valores.join(', ')}.`,
  texto: (d) => d.min ? `Escriba al menos ${d.min} caracteres.` : 'Revise el texto ingresado.',
  entero: () => 'Escriba un número entero.',
  decimal: () => 'Escriba un número.',
  dinero: (d) => `Escriba un monto ${d.positivo ? 'mayor que cero ' : ''}en soles con hasta 2 decimales, por ejemplo 12.50.`,
  correo: () => 'Use el formato nombre@dominio.com.',
  telefono: () => 'Escriba 9 dígitos que empiecen con 9, por ejemplo 987654321.',
  dni: () => 'El DNI tiene 8 dígitos.',
  ruc: () => 'El RUC tiene 11 dígitos y empieza con 10 o 20. Revíselo.',
  booleano: () => 'Elija sí o no.',
  uuid: () => 'Identificador no reconocido.',
};

function validarObjeto(datos, esquema) {
  const detalles = [];
  const limpio = {};
  const origen = datos && typeof datos === 'object' ? datos : {};
  for (const [campo, def] of Object.entries(esquema)) {
    const etiqueta = def.etiqueta || campo;
    let valor = origen[campo];
    if (typeof valor === 'string') valor = valor.trim();
    if (valor === undefined || valor === null || valor === '') {
      if (def.obligatorio) {
        detalles.push({ campo, codigo: 'CAMPO_OBLIGATORIO', mensaje: `Ingrese ${etiqueta} para continuar.`, accion: 'Complete el campo e intente de nuevo.' });
      }
      continue;
    }
    if (!comprobadores[def.tipo](valor, def)) {
      const ayuda = def.ayuda || ayudas[def.tipo](def);
      const esDoc = def.tipo === 'dni' || def.tipo === 'ruc';
      detalles.push({
        campo,
        codigo: esDoc ? 'DOCUMENTO_INVALIDO' : 'VALOR_INVALIDO',
        mensaje: esDoc ? `El ${def.tipo.toUpperCase()} ingresado no es válido.` : `${etiqueta[0].toUpperCase()}${etiqueta.slice(1)} no tiene un valor válido.`,
        accion: ayuda,
      });
      continue;
    }
    limpio[campo] = valor;
  }
  if (detalles.length) throw new ValidacionError(detalles);
  return limpio;
}

/** Middleware: valida req[donde] y deja el resultado limpio en req.datos. */
function validar(esquema, donde = 'body') {
  return (req, res, next) => {
    try { req.datos = validarObjeto(req[donde], esquema); next(); } catch (e) { next(e); }
  };
}

module.exports = { validar, validarObjeto };

'use strict';

/**
 * IConsultaContribuyente de demostración (S31): no sale a internet. Conoce unos pocos RUC
 * INVENTADOS (con dígito verificador válido) para poder mostrar el formulario de clientes sin
 * depender de ningún proveedor ni de una cuenta. Es el valor por defecto (CONSULTA_RUC=simulada).
 *
 *   20600000013, 20600000021, 20600000030, 20600000048 y 10123456781: datos de prueba.
 *   El 20600000048 sale NO HABIDO, para ver cómo avisa la pantalla.
 *   Un RUC válido que no esté en la lista: no se encuentra (null).
 *   Un RUC que empieza con 2088: simula que la fuente no responde (lanza un error).
 */
const DATOS = {
  '20600000013': { nombre: 'LÁCTEOS EL VALLE S.A.C.', direccion: 'AV. ALAMEDA PERÚ 120 - RUPA RUPA, LEONCIO PRADO, HUÁNUCO', estado: 'ACTIVO', condicion: 'HABIDO' },
  '20600000021': { nombre: 'BODEGA SANTA ROSA E.I.R.L.', direccion: 'JR. RAIMONDI 345 - RUPA RUPA, LEONCIO PRADO, HUÁNUCO', estado: 'ACTIVO', condicion: 'HABIDO' },
  '20600000030': { nombre: 'DISTRIBUIDORA SELVA CENTRAL S.A.C.', direccion: 'AV. ENRIQUE PIMENTEL 560 - RUPA RUPA, LEONCIO PRADO, HUÁNUCO', estado: 'ACTIVO', condicion: 'HABIDO' },
  '20600000048': { nombre: 'MINIMARKET LA ESQUINA E.I.R.L.', direccion: 'JR. CASTILLO 78 - RUPA RUPA, LEONCIO PRADO, HUÁNUCO', estado: 'ACTIVO', condicion: 'NO HABIDO' },
  '10123456781': { nombre: 'QUISPE TORRES MARIA ELENA', direccion: 'AV. UNIVERSITARIA S/N - RUPA RUPA, LEONCIO PRADO, HUÁNUCO', estado: 'ACTIVO', condicion: 'HABIDO' },
};

class ConsultaSimulada {
  get origen() { return 'simulado'; }

  async consultarRuc(ruc) {
    if (String(ruc).startsWith('2088')) throw new Error('La fuente simulada no responde.');
    const d = DATOS[ruc];
    return d ? { ruc, ...d } : null;
  }
}
ConsultaSimulada.RUC_DE_PRUEBA = Object.keys(DATOS);
module.exports = ConsultaSimulada;

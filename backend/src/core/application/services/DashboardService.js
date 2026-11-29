'use strict';
const Dinero = require('../../domain/valores/Dinero');
const { errorCampo } = require('../../domain/errors/errores');

const CANALES = ['LOCAL', 'DELIVERY', 'MAYORISTA'];
const hoyEnLima = (ahora) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(ahora);
const aFecha = (d) => d.toISOString().slice(0, 10);
const esFecha = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t) && aFecha(new Date(`${t}T00:00:00Z`)) === t;

/** Promedio en céntimos, redondeado al más cercano (aritmética entera, sin decimales flotantes). */
function promedio(total, n) {
  const c = Dinero.de(total).centimos; const d = BigInt(n);
  return Dinero.deCentimos((c * 2n + d) / (2n * d)).aTexto();
}

/** Rango de fechas (inclusive) del día, la semana (lunes a domingo) o el mes que contiene la fecha dada. */
function rangoDe(periodo, fecha) {
  const d = new Date(`${fecha}T00:00:00Z`);
  if (periodo === 'dia') return { desde: fecha, hasta: fecha };
  if (periodo === 'semana') {
    const atras = (d.getUTCDay() + 6) % 7; // lunes = 0
    const lunes = new Date(d.getTime() - atras * 86400000);
    return { desde: aFecha(lunes), hasta: aFecha(new Date(lunes.getTime() + 6 * 86400000)) };
  }
  return { desde: aFecha(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))), hasta: aFecha(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))) };
}

/** CU-08 y CU-09: indicadores de ventas e inventario. No modifica datos. */
class DashboardService {
  constructor({ reportes, inventario, ahora = () => new Date() }) { Object.assign(this, { reportes, inventario, ahora }); }

  /** params: { periodo: dia|semana|mes (dia por defecto), fecha (hoy por defecto), canal?, productoId? } */
  async resumen({ periodo = 'dia', fecha, canal, productoId } = {}) {
    fecha = fecha || hoyEnLima(this.ahora());
    if (!esFecha(fecha)) throw errorCampo('fecha', 'La fecha no es válida.', 'Use el formato AAAA-MM-DD.');
    const filtro = { ...rangoDe(periodo, fecha), canal, productoId };
    const [tot, canales, masVendidos, productosBajos, insumosBajos] = await Promise.all([
      this.reportes.totales(filtro), this.reportes.porCanal(filtro), this.reportes.masVendidos(filtro),
      this.inventario.productosConStock({ soloAlerta: true }), this.inventario.insumosConStock({ soloAlerta: true }),
    ]);
    const m = (x) => Dinero.de(x).aTexto();
    const porCanal = new Map(canales.map((c) => [c.canal, c]));
    return {
      periodo, desde: filtro.desde, hasta: filtro.hasta, filtros: { canal: canal || null, productoId: productoId || null },
      sinDatos: tot.ventas === 0, // A1: la pantalla muestra "sin datos para el periodo"
      totalVendido: m(tot.total), numeroVentas: tot.ventas,
      ticketPromedio: tot.ventas ? promedio(tot.total, tot.ventas) : '0.00',
      ventasPorCanal: CANALES.map((c) => ({ canal: c, ventas: porCanal.get(c) ? porCanal.get(c).ventas : 0, total: m(porCanal.get(c) ? porCanal.get(c).total : 0) })),
      masVendidos: masVendidos.map((p) => ({ ...p, importe: m(p.importe) })),
      stockBajo: { productos: productosBajos, insumos: insumosBajos }, // existencias actuales, no del periodo
    };
  }

  /** CU-08/CU-09: productos e insumos en el mínimo o por debajo (RN-10). */
  async alertasStock() {
    const [productos, insumos] = await Promise.all([this.inventario.productosConStock({ soloAlerta: true }), this.inventario.insumosConStock({ soloAlerta: true })]);
    return { productos, insumos };
  }
}
module.exports = DashboardService;

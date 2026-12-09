// Bandeja de pedidos y ventas con detalle (CU-10 y consulta de ventas). Escritorio: lista + detalle; móvil: una vista a la vez.
import { t, fecha, dinero } from '../i18n/index.js';
import { api } from '../api.js';
import { esc, $, $$, chip, anunciar, textoError, confirmar } from '../ui.js';

const CANALES = ['LOCAL', 'DELIVERY', 'MAYORISTA'];
const ENTREGAS = ['PENDIENTE', 'EN_CAMINO', 'ENTREGADA', 'CANCELADA'];
const ESTADOS_VENTA = ['REGISTRADA', 'ANULADA'];

export function montarBandeja(contenedor, { usuario, id }) {
  const e = { filtros: { canal: '', entrega: '', estado: '' }, ventas: null, errorLista: null, cargando: true, id: id || null, detalle: null, errorDetalle: null, cargandoDetalle: false, aviso: null };
  const puedeOperar = usuario.rol === 'VENDEDOR';

  const estadoDeVenta = (v) => (v.estado === 'ANULADA' ? 'ANULADA' : (v.estadoEntrega || v.estado));

  function opciones(lista, clavesT, actual, todos) {
    return `<option value="">${esc(t(todos))}</option>` + lista.map((k) => `<option value="${k}" ${k === actual ? 'selected' : ''}>${esc(t(`${clavesT}.${k}`))}</option>`).join('');
  }

  const LIMITE_LISTA = 50; // el servidor devuelve como máximo 50 ventas (las más recientes)
  function pintarLista() {
    if (e.cargando) return `<p class="vacio" role="status">${esc(t('bandeja.cargando'))}</p>`;
    if (e.errorLista) {
      const m = textoError(e.errorLista);
      return `<div class="aviso aviso--error" role="alert"><h2>${esc(t('bandeja.errorLista'))}</h2><p>${esc(m.mensaje)} ${esc(m.accion)}</p><button class="btn btn--secundario" data-accion="recargar" type="button">${esc(t('bandeja.reintentar'))}</button></div>`;
    }
    if (!e.ventas.length) return `<div class="vacio"><p><strong>${esc(t('bandeja.vacio'))}</strong></p><p>${esc(t('bandeja.vacioAyuda'))}</p></div>`;
    return `<ul class="lista">${e.ventas.map((v) => `
      <li><a class="tarjeta pedido" href="#/pedidos/${v.id}" ${String(v.id) === String(e.id) ? 'aria-current="true"' : ''}>
        <span class="pedido__linea"><span class="pedido__titulo">${esc(t('bandeja.ventaN', { id: v.id }))}</span>${chip(estadoDeVenta(v))}</span>
        <span class="pedido__linea"><span>${esc(v.cliente ? v.cliente.nombre : t('bandeja.anonimo'))}</span><span class="pedido__total">${esc(dinero(v.total))}</span></span>
        <span class="suave">${esc(t(`canal.${v.canal}`))} · ${esc(t(`pago.${v.metodoPago}`))} · ${esc(fecha(v.fechaHora))}</span>
      </a></li>`).join('')}</ul>${e.ventas.length >= LIMITE_LISTA ? `<p class="suave" id="aviso-limite">${esc(t('bandeja.limite', { n: LIMITE_LISTA }))}</p>` : ''}`;
  }

  function pintarDetalle() {
    if (!e.id) return `<div class="tarjeta vacio">${esc(t('bandeja.seleccione'))}</div>`;
    if (e.cargandoDetalle) return `<div class="tarjeta vacio" role="status">${esc(t('bandeja.cargando'))}</div>`;
    if (e.errorDetalle) {
      const m = e.errorDetalle.estado === 404 ? { mensaje: t('ventaNoEncontrada'), accion: '' } : textoError(e.errorDetalle);
      return `<a class="volver btn btn--secundario" href="#/pedidos" style="margin-bottom:1rem">${esc(t('detalle.volver'))}</a>
        <div class="aviso aviso--error" role="alert"><p>${esc(m.mensaje)} ${esc(m.accion)}</p></div>`;
    }
    const v = e.detalle; if (!v) return '';
    const en = v.entrega; const est = v.estado === 'ANULADA' ? 'ANULADA' : (en ? en.estado : v.estado);
    const hayRedondeo = Number(v.redondeo) > 0;
    const puedeAvanzar = puedeOperar && en && v.estado !== 'ANULADA';
    return `
      <article class="tarjeta" aria-labelledby="titulo-detalle">
        <a class="volver btn btn--secundario" href="#/pedidos" style="margin-bottom:1rem">${esc(t('detalle.volver'))}</a>
        <div class="barra-titulo"><h2 id="titulo-detalle" style="margin:0">${esc(t('bandeja.ventaN', { id: v.id }))}</h2>${chip(est)}</div>
        <div id="aviso-detalle" role="status">${e.aviso ? `<div class="aviso aviso--${e.aviso.tipo}">${esc(e.aviso.texto)}</div>` : ''}</div>
        <dl class="datos">
          <div><dt>${esc(t('detalle.fecha'))}</dt><dd>${esc(fecha(v.fechaHora))}</dd></div>
          <div><dt>${esc(t('detalle.canal'))}</dt><dd>${esc(t(`canal.${v.canal}`))}</dd></div>
          <div><dt>${esc(t('detalle.pago'))}</dt><dd>${esc(t(`pago.${v.metodoPago}`))}</dd></div>
          <div><dt>${esc(t('detalle.cliente'))}</dt><dd>${esc(v.cliente ? v.cliente.nombre : t('bandeja.anonimo'))}</dd></div>
          <div><dt>${esc(t('detalle.vendedor'))}</dt><dd>${esc(v.vendedor.nombre)}</dd></div>
        </dl>
        ${en ? `<h3>${esc(t('detalle.entrega'))}</h3>
          <dl class="datos">
            <div><dt>${esc(t('detalle.direccion'))}</dt><dd>${esc(en.direccion)}</dd></div>
            ${en.referencia ? `<div><dt>${esc(t('detalle.referencia'))}</dt><dd>${esc(en.referencia)}</dd></div>` : ''}
            ${en.horaProgramada ? `<div><dt>${esc(t('detalle.hora'))}</dt><dd>${esc(en.horaProgramada)}</dd></div>` : ''}
            <div><dt>${esc(t('detalle.envio'))}</dt><dd>${esc(dinero(en.costoEnvio))}</dd></div>
          </dl>` : ''}
        <h3>${esc(t('detalle.productos'))}</h3>
        <table class="lineas">
          <thead><tr><th scope="col">${esc(t('detalle.producto'))}</th><th scope="col" class="num">${esc(t('detalle.cantidad'))}</th><th scope="col" class="num">${esc(t('detalle.precio'))}</th><th scope="col" class="num">${esc(t('detalle.subtotal'))}</th></tr></thead>
          <tbody>${v.lineas.map((l) => `<tr>
            <td data-etiqueta="${esc(t('detalle.producto'))}"><span class="producto-nombre">${esc(l.nombre)}${l.presentacion ? ` <span class="suave">(${esc(l.presentacion)})</span>` : ''}</span></td>
            <td class="num" data-etiqueta="${esc(t('detalle.cantidad'))}">${esc(l.cantidad)}</td>
            <td class="num" data-etiqueta="${esc(t('detalle.precio'))}">${esc(dinero(l.precioAplicado))}</td>
            <td class="num" data-etiqueta="${esc(t('detalle.subtotal'))}">${esc(dinero(l.subtotal))}</td></tr>`).join('')}</tbody>
        </table>
        <div class="totales">
          <div><span>${esc(t('detalle.gravada'))}</span><span>${esc(dinero(v.desglose.opGravada))}</span></div>
          <div><span>${esc(t('detalle.igv'))}</span><span>${esc(dinero(v.desglose.igv))}</span></div>
          <div class="total"><span>${esc(t('detalle.total'))}</span><span>${esc(dinero(v.total))}</span></div>
          ${hayRedondeo ? `<div><span>${esc(t('detalle.redondeo'))}</span><span>− ${esc(dinero(v.redondeo))}</span></div>
          <div class="total"><span>${esc(t('detalle.cobrar'))}</span><span>${esc(dinero(v.totalCobrado))}</span></div>` : ''}
        </div>
        <h3 style="margin-top:1rem">${esc(t('detalle.comprobantes'))}</h3>
        ${v.comprobantes && v.comprobantes.length
          ? `<ul>${v.comprobantes.map((c) => `<li>${esc(c.numero)} · ${esc(t(`comprobante.${c.tipo}`))} · ${esc(t(`sunat.${c.estadoSunat}`))} <button class="btn btn--secundario" type="button" data-pdf="${esc(c.id)}" data-numero="${esc(c.numero)}" aria-label="${esc(t('detalle.descargarPdfDe', { numero: c.numero }))}" style="margin-left:.5rem;padding:.2rem .7rem">${esc(t('detalle.descargarPdf'))}</button></li>`).join('')}</ul>`
          : `<p class="suave">${esc(t('detalle.sinComprobantes'))}</p>`}
        ${puedeAvanzar && ['PENDIENTE', 'EN_CAMINO'].includes(en.estado) ? `<div class="acciones">
          ${en.estado === 'PENDIENTE' ? `<button class="btn" type="button" data-avanzar="EN_CAMINO">${esc(t('detalle.enCamino'))}</button>` : ''}
          ${en.estado === 'EN_CAMINO' ? `<button class="btn" type="button" data-avanzar="ENTREGADA">${esc(t('detalle.entregada'))}</button>` : ''}
          <button class="btn btn--peligro" type="button" data-cancelar>${esc(t('detalle.cancelar'))}</button></div>` : ''}
      </article>`;
  }

  function esqueleto() {
    contenedor.innerHTML = `
      <div class="barra-titulo"><h1>${esc(t('bandeja.titulo'))}</h1>
        ${puedeOperar ? `<a class="btn" href="#/nueva">+ ${esc(t('bandeja.nueva'))}</a>` : ''}</div>
      <form class="filtros" id="filtros" aria-label="${esc(t('bandeja.titulo'))}">
        <div><label for="f-canal">${esc(t('bandeja.canal'))}</label><select id="f-canal" name="canal" class="control">${opciones(CANALES, 'canal', e.filtros.canal, 'bandeja.todos')}</select></div>
        <div><label for="f-entrega">${esc(t('bandeja.entrega'))}</label><select id="f-entrega" name="entrega" class="control">${opciones(ENTREGAS, 'estado', e.filtros.entrega, 'bandeja.todos')}</select></div>
        <div><label for="f-estado">${esc(t('bandeja.estadoVenta'))}</label><select id="f-estado" name="estado" class="control">${opciones(ESTADOS_VENTA, 'estado', e.filtros.estado, 'bandeja.todas')}</select></div>
        <button class="btn btn--secundario" type="button" data-accion="recargar">${esc(t('bandeja.actualizar'))}</button>
      </form>
      <div class="bandeja" id="bandeja" data-vista="${e.id ? 'detalle' : 'lista'}">
        <section class="bandeja__lista" id="zona-lista" aria-label="${esc(t('bandeja.titulo'))}"></section>
        <section class="bandeja__detalle" id="zona-detalle"></section>
      </div>`;
    zonas();
  }

  // Solo se vuelven a pintar la lista y el detalle: los filtros conservan el foco del teclado.
  function zonas() {
    const previo = document.activeElement && document.activeElement.closest && document.activeElement.closest('#zona-lista') ? document.activeElement.getAttribute('href') : null;
    $('#bandeja').dataset.vista = e.id ? 'detalle' : 'lista';
    $('#zona-lista').innerHTML = pintarLista();
    $('#zona-detalle').innerHTML = pintarDetalle();
    if (previo) { const a = $$(`#zona-lista a`).find((x) => x.getAttribute('href') === previo); if (a) a.focus(); }
  }
  const pintar = zonas;

  async function cargarLista() {
    e.cargando = true; e.errorLista = null; pintar();
    try {
      const f = { canal: e.filtros.canal, entrega: e.filtros.entrega, estado: e.filtros.estado };
      e.ventas = (await api.ventas(f)).ventas;
      anunciar(e.ventas.length === 1 ? t('bandeja.resultado1') : t('bandeja.resultados', { n: e.ventas.length }));
    } catch (err) { e.errorLista = err; }
    e.cargando = false; pintar();
  }

  async function cargarDetalle() {
    if (!e.id) { e.detalle = null; return; }
    e.cargandoDetalle = true; e.errorDetalle = null; e.aviso = null; pintar();
    try { e.detalle = await api.venta(e.id); } catch (err) { e.errorDetalle = err; e.detalle = null; }
    e.cargandoDetalle = false; pintar();
    if (window.matchMedia('(max-width: 719px)').matches) { const h = $('#titulo-detalle'); if (h) { h.setAttribute('tabindex', '-1'); h.focus(); } }
  }

  function enfocarDetalle() { const h = $('#titulo-detalle'); if (h) { h.setAttribute('tabindex', '-1'); h.focus(); } }

  async function avanzar(estado) {
    try {
      e.detalle = await api.estadoEntrega(e.id, estado);
      e.aviso = { tipo: 'ok', texto: t('detalle.actualizado', { estado: t(`estado.${estado}`) }) };
      pintar(); enfocarDetalle(); refrescarFila();
    } catch (err) { const m = textoError(err); e.aviso = { tipo: 'error', texto: `${t('detalle.errorAccion')} ${m.mensaje} ${m.accion}` }; pintar(); enfocarDetalle(); }
  }

  async function cancelar() {
    const si = await confirmar({ titulo: t('detalle.confirmarCancelarTitulo'), texto: t('detalle.confirmarCancelarTexto'), si: t('detalle.confirmarCancelar'), no: t('detalle.noCancelar'), peligro: true });
    if (!si) return;
    try {
      await api.cancelarPedido(e.id);
      e.detalle = await api.venta(e.id);
      e.aviso = { tipo: 'ok', texto: t('detalle.cancelado') };
      pintar(); enfocarDetalle(); refrescarFila();
    } catch (err) { const m = textoError(err); e.aviso = { tipo: 'error', texto: `${t('detalle.errorAccion')} ${m.mensaje} ${m.accion}` }; pintar(); enfocarDetalle(); }
  }

  async function descargarPdf(id, numero) {
    try {
      const blob = await api.pdfComprobante(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `${numero}.pdf`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      e.aviso = { tipo: 'ok', texto: t('detalle.pdfListo', { numero }) };
    } catch (err) { const m = textoError(err); e.aviso = { tipo: 'error', texto: `${t('detalle.errorAccion')} ${m.mensaje} ${m.accion}` }; }
    pintar(); enfocarDetalle();
  }

  async function refrescarFila() {
    try { e.ventas = (await api.ventas({ canal: e.filtros.canal, entrega: e.filtros.entrega, estado: e.filtros.estado })).ventas; pintar(); } catch { /* la lista se actualizará con el botón */ }
  }

  contenedor.addEventListener('change', (ev) => {
    if (ev.target.closest('#filtros')) {
      e.filtros = { canal: $('#f-canal').value, entrega: $('#f-entrega').value, estado: $('#f-estado').value };
      cargarLista();
    }
  });
  contenedor.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.accion === 'recargar') cargarLista();
    if (b.dataset.avanzar) avanzar(b.dataset.avanzar);
    if (b.hasAttribute('data-cancelar')) cancelar();
    if (b.dataset.pdf) descargarPdf(b.dataset.pdf, b.dataset.numero);
  });

  esqueleto();
  cargarLista();
  if (e.id) cargarDetalle();

  return {
    irA(nuevoId) { e.id = nuevoId || null; e.aviso = null; if (e.id) cargarDetalle(); else { e.detalle = null; pintar(); } },
    repintar: esqueleto,
    destruir() {},
  };
}

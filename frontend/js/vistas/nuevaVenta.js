// Registro de una venta (CU-02, CU-03, CU-04). Estados de la interfaz (Sesión 18):
// cargando → editando → (validación con errores) → enviando → éxito | fallo técnico | rechazo del servidor.
// Los datos escritos NUNCA se pierden al fallar una validación (RNF-UX).
import { t, dinero } from '../i18n/index.js';
import { api } from '../api.js';
import { esc, $, $$, anunciar, textoError, referenciaDe, confirmar, leyendaObligatorios } from '../ui.js';
import { crearClienteRapido, clienteVacio } from './clienteRapido.js';

const CANALES = ['LOCAL', 'DELIVERY', 'MAYORISTA'];
const PAGOS = ['EFECTIVO', 'YAPE', 'PLIN'];
const claveNueva = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);

export function montarNuevaVenta(contenedor, borrador = null) {
  const vacio = () => ({ canal: '', clienteId: '', pago: '', items: [{ productoId: '', cantidad: '1' }], entrega: { direccion: '', referencia: '', hora: '' } });
  const e = { fase: 'cargando', datos: borrador ? JSON.parse(JSON.stringify(borrador)) : vacio(), productos: [], clientes: [], envio: null, errores: {}, resumen: [], aviso: null, resultado: null, clave: null, sucio: !!borrador, cli: clienteVacio() };

  // S31: «Nuevo cliente» con búsqueda de RUC. Al crearlo (o elegir uno ya existente) queda elegido en esta venta.
  const clienteRapido = crearClienteRapido({
    estado: () => e,
    repintar: () => pintar(),
    alElegir: (c, { existente = false } = {}) => {
      if (!existente) e.clientes.push(c);
      e.datos.clienteId = String(c.id); e.sucio = true; e.clave = null; delete e.errores.cliente;
      e.resumen = e.resumen.filter((x) => x.id !== 'f-cliente');
      if (e.datos.canal === 'DELIVERY' && !e.datos.entrega.direccion && c.direccion) e.datos.entrega.direccion = c.direccion;
    },
  });
  const requiereCliente = () => ['DELIVERY', 'MAYORISTA'].includes(e.datos.canal);
  const productoPorId = (id) => e.productos.find((p) => String(p.id) === String(id));

  // ---------- validación en el cliente (mensajes localizados). El servidor vuelve a validar todo. ----------
  function validar() {
    const d = e.datos; const err = {}; const orden = [];
    const mal = (campo, id, msg) => { err[campo] = { id, msg }; orden.push(campo); };
    if (!d.canal) mal('canal', 'f-canal', t('venta.faltaCanal'));
    if (requiereCliente() && !d.clienteId) mal('cliente', 'f-cliente', t('venta.faltaCliente'));
    if (d.canal === 'DELIVERY' && d.entrega.direccion.trim().length < 3) mal('direccion', 'f-direccion', t('venta.faltaDireccion'));
    if (!d.pago) mal('pago', 'f-pago', t('venta.faltaPago'));
    d.items.forEach((it, n) => {
      if (!it.productoId) mal(`producto${n}`, `f-item-${n}-producto`, t('venta.faltaProducto'));
      const c = Number(it.cantidad);
      if (!/^\d+$/.test(String(it.cantidad).trim()) || c < 1 || c > 9999) mal(`cantidad${n}`, `f-item-${n}-cantidad`, t('venta.cantidadInvalida'));
    });
    return { err, orden };
  }

  function cuerpo() {
    const d = e.datos;
    const c = { canal: d.canal, metodoPago: d.pago, items: d.items.map((it) => ({ productoId: Number(it.productoId), cantidad: Number(it.cantidad) })) };
    if (d.clienteId) c.clienteId = Number(d.clienteId);
    if (d.canal === 'DELIVERY') {
      c.entrega = { direccion: d.entrega.direccion.trim() };
      if (d.entrega.referencia.trim()) c.entrega.referencia = d.entrega.referencia.trim();
      if (d.entrega.hora.trim()) c.entrega.horaProgramada = d.entrega.hora.trim();
    }
    return c;
  }

  // Convierte los errores del servidor ({campo, mensaje, accion}) en errores por campo cuando se puede ubicar el campo.
  function mapearServidor(detalles) {
    const err = {}; const orden = []; const sueltos = [];
    for (const dt of detalles || []) {
      const msg = `${dt.mensaje}${dt.accion ? ' ' + dt.accion : ''}`;
      let m;
      if (dt.campo === 'canal') { err.canal = { id: 'f-canal', msg }; orden.push('canal'); }
      else if (dt.campo === 'clienteId') { err.cliente = { id: 'f-cliente', msg }; orden.push('cliente'); }
      else if (dt.campo === 'metodoPago') { err.pago = { id: 'f-pago', msg }; orden.push('pago'); }
      else if (dt.campo === 'entrega.direccion') { err.direccion = { id: 'f-direccion', msg }; orden.push('direccion'); }
      else if ((m = /^items\[(\d+)\]\.(productoId|cantidad)$/.exec(dt.campo || ''))) {
        const k = m[2] === 'productoId' ? `producto${m[1]}` : `cantidad${m[1]}`;
        err[k] = { id: `f-item-${m[1]}-${m[2] === 'productoId' ? 'producto' : 'cantidad'}`, msg }; orden.push(k);
      } else sueltos.push(msg);
    }
    return { err, orden, sueltos };
  }

  // ---------- estimado ----------
  function estimado() {
    let total = 0;
    for (const it of e.datos.items) {
      const p = productoPorId(it.productoId); const c = Number(it.cantidad);
      if (!p || !Number.isInteger(c) || c < 1) continue;
      const precio = e.datos.canal === 'MAYORISTA' && p.precioMayorista ? p.precioMayorista : p.precioUnitario;
      total += Number(precio) * c;
    }
    if (e.datos.canal === 'DELIVERY' && e.envio) total += Number(e.envio.precioUnitario);
    return total;
  }

  // ---------- pintado ----------
  const msg = (clave, id) => (e.errores[clave] ? `<p class="mensaje-error" id="err-${id}">${esc(e.errores[clave].msg)}</p>` : '');
  const inv = (clave, id, extra = '') => (e.errores[clave] ? `aria-invalid="true" aria-describedby="err-${id} ${extra}"` : (extra ? `aria-describedby="${extra}"` : ''));

  function opcionesProducto(sel) {
    return `<option value="">${esc(t('venta.elegirProducto'))}</option>` + e.productos.map((p) => {
      const agotado = p.controlaStock && p.stock <= 0;
      const stock = p.controlaStock ? ` · ${agotado ? t('venta.sinStock') : t('venta.stock', { n: p.stock })}` : '';
      return `<option value="${p.id}" ${String(p.id) === String(sel) ? 'selected' : ''} ${agotado ? 'disabled' : ''}>${esc(p.nombre)}${p.presentacion ? ` (${esc(p.presentacion)})` : ''} — ${esc(dinero(p.precioUnitario))}${esc(stock)}</option>`;
    }).join('');
  }

  function pintarResumenErrores() {
    if (!e.resumen.length) return '';
    const n = e.resumen.length;
    return `<div class="aviso aviso--error" role="alert" tabindex="-1" id="resumen-errores">
      <h2>${esc(n === 1 ? t('venta.resumenError1') : t('venta.resumenErrores', { n }))}</h2>
      <ul>${e.resumen.map((r) => `<li><a href="#" data-foco="${esc(r.id)}">${esc(r.msg)}</a></li>`).join('')}</ul>${e.referencia ? `<p class="suave">${esc(e.referencia)}</p>` : ''}</div>`;
  }

  function pintarExito() {
    const r = e.resultado; const efectivo = r.metodoPago === 'EFECTIVO';
    contenedor.innerHTML = `
      <div class="barra-titulo"><h1>${esc(t('venta.titulo'))}</h1></div>
      <div class="aviso aviso--ok" role="status">
        <h2>✓ ${esc(t('venta.exitoTitulo'))}</h2>
        <p>${esc(t('venta.exitoTexto', { id: r.id, total: dinero(r.total) }))}</p>
        ${efectivo ? `<p><strong>${esc(t('venta.cobrar', { monto: dinero(r.totalCobrado) }))}</strong></p>` : ''}
      </div>
      <div class="acciones">
        <a class="btn" href="#/pedidos/${r.id}">${esc(t('venta.verDetalle'))}</a>
        <button class="btn btn--secundario" type="button" data-accion="otra">${esc(t('venta.otra'))}</button>
      </div>`;
    const h = $('h1'); if (h) { h.setAttribute('tabindex', '-1'); h.focus(); }
    anunciar(t('venta.exitoTexto', { id: r.id, total: dinero(r.total) }));
  }

  function pintar() {
    if (e.fase === 'exito') return pintarExito();
    if (e.fase === 'cargando') { contenedor.innerHTML = `<h1>${esc(t('venta.titulo'))}</h1><p class="vacio" role="status">${esc(t('venta.cargandoDatos'))}</p>`; return; }
    const d = e.datos; const enviando = e.fase === 'enviando';
    const radios = (nombre, lista, clavesT, actual, error) => `<div class="opciones">${lista.map((k) => `
      <label class="opcion"><input type="radio" name="${nombre}" value="${k}" ${k === actual ? 'checked' : ''} ${error ? 'aria-invalid="true"' : ''}><span>${esc(t(`${clavesT}.${k}`))}</span></label>`).join('')}</div>`;

    contenedor.innerHTML = `
      <div class="barra-titulo"><h1>${esc(t('venta.titulo'))}</h1></div>
      ${leyendaObligatorios(t('venta.leyendaObligatorios'))}
      <div id="avisos-venta">${pintarResumenErrores()}${e.aviso ? `<div class="aviso aviso--error" role="alert" tabindex="-1" id="aviso-venta"><h2>${esc(e.aviso.titulo)}</h2><p>${esc(e.aviso.texto)}</p></div>` : ''}</div>
      <form id="form-venta" novalidate>
        <div class="formulario">
          <fieldset class="campo" id="f-canal" tabindex="-1" ${e.errores.canal ? `aria-describedby="err-f-canal"` : ''}>
            <legend>${esc(t('venta.canal'))} <span class="requerido" aria-hidden="true">*</span></legend>
            ${radios('canal', CANALES, 'canal', d.canal, e.errores.canal)}${msg('canal', 'f-canal')}
          </fieldset>
          <fieldset class="campo" id="f-pago" tabindex="-1" ${e.errores.pago ? `aria-describedby="err-f-pago"` : ''}>
            <legend>${esc(t('venta.pago'))} <span class="requerido" aria-hidden="true">*</span></legend>
            ${radios('pago', PAGOS, 'pago', d.pago, e.errores.pago)}${msg('pago', 'f-pago')}
          </fieldset>
          <div class="campo completo">
            <label for="f-cliente">${esc(t('venta.cliente'))}${requiereCliente() ? ' <span class="requerido" aria-hidden="true">*</span>' : ''}</label>
            <select id="f-cliente" class="control" ${requiereCliente() ? 'required' : ''} ${inv('cliente', 'f-cliente')}>
              <option value="">${esc(requiereCliente() ? t('venta.elegirCliente') : t('venta.clienteOpcional'))}</option>
              ${e.clientes.map((c) => `<option value="${c.id}" ${String(c.id) === String(d.clienteId) ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}
            </select>${msg('cliente', 'f-cliente')}
          </div>
          ${clienteRapido.html()}
          ${d.canal === 'DELIVERY' ? `
          <fieldset class="completo">
            <legend class="etiqueta" style="font-size:1.05rem">${esc(t('venta.entrega'))}</legend>
            <div class="campo"><label for="f-direccion">${esc(t('venta.direccion'))} <span class="requerido" aria-hidden="true">*</span></label>
              <input id="f-direccion" class="control" autocomplete="street-address" value="${esc(d.entrega.direccion)}" required ${inv('direccion', 'f-direccion')}>${msg('direccion', 'f-direccion')}</div>
            <div class="campo"><label for="f-referencia">${esc(t('venta.referencia'))}</label><input id="f-referencia" class="control" value="${esc(d.entrega.referencia)}"></div>
            <div class="campo"><label for="f-hora">${esc(t('venta.hora'))}</label><input id="f-hora" class="control" value="${esc(d.entrega.hora)}" aria-describedby="ayuda-hora"><p class="ayuda" id="ayuda-hora">${esc(t('venta.horaAyuda'))}</p></div>
          </fieldset>` : ''}
          <fieldset class="completo" id="f-items" tabindex="-1">
            <legend class="etiqueta" style="font-size:1.05rem">${esc(t('venta.productos'))}</legend>
            ${d.items.map((it, n) => `
              <div class="item" data-n="${n}">
                <div><label for="f-item-${n}-producto">${esc(t('venta.producto'))} ${n + 1} <span class="requerido" aria-hidden="true">*</span></label>
                  <select id="f-item-${n}-producto" class="control" data-campo="producto" required ${inv(`producto${n}`, `f-item-${n}-producto`)}>${opcionesProducto(it.productoId)}</select>${msg(`producto${n}`, `f-item-${n}-producto`)}</div>
                <div class="item__cantidad"><label for="f-item-${n}-cantidad">${esc(t('venta.cantidad'))} <span class="requerido" aria-hidden="true">*</span></label>
                  <input id="f-item-${n}-cantidad" class="control" data-campo="cantidad" type="text" inputmode="numeric" autocomplete="off" value="${esc(it.cantidad)}" required ${inv(`cantidad${n}`, `f-item-${n}-cantidad`)}>${msg(`cantidad${n}`, `f-item-${n}-cantidad`)}</div>
                ${d.items.length > 1 ? `<button type="button" class="btn btn--peligro" data-quitar="${n}" aria-label="${esc(t('venta.quitar', { n: n + 1 }))}">✕</button>` : ''}
              </div>`).join('')}
            <button type="button" class="btn btn--secundario" data-accion="agregar">+ ${esc(t('venta.agregar'))}</button>
          </fieldset>
        </div>
        <div class="resumen-venta">
          <div class="fila">
            <div><span class="suave">${esc(t('venta.estimado'))}</span><br><strong id="total-estimado" style="font-size:1.25rem">${esc(dinero(estimado()))}</strong>
              <span class="suave" style="display:block">${esc(t('venta.estimadoAyuda'))}</span></div>
            <div class="acciones" style="margin:0">
              <button type="button" class="btn btn--secundario" data-accion="cancelar" ${enviando ? 'disabled' : ''}>${esc(t('venta.cancelar'))}</button>
              <button type="submit" class="btn" ${enviando ? 'disabled aria-disabled="true"' : ''}>${esc(enviando ? t('venta.registrando') : t('venta.registrar'))}</button>
            </div>
          </div>
        </div>
      </form>`;
  }

  // ---------- eventos ----------
  function leer(ev) {
    if (clienteRapido.leer(ev)) return; // lo escrito en «Nuevo cliente» no cambia la venta hasta guardar el cliente
    const el = ev.target; const d = e.datos; e.sucio = true; e.clave = null; // cambió el contenido: otra operación
    if (el.name === 'canal') {
      d.canal = el.value;
      // Solo se quita el error resuelto y los que dejan de aplicar con el nuevo canal; los demás siguen visibles.
      const quitar = ['canal'];
      if (!requiereCliente()) quitar.push('cliente');
      if (d.canal !== 'DELIVERY') quitar.push('direccion');
      quitar.forEach((k) => delete e.errores[k]);
      const vigentes = new Set(Object.values(e.errores).map((x) => x.id));
      e.resumen = e.resumen.filter((x) => vigentes.has(x.id));
      pintar(); const r = $(`input[name="canal"][value="${el.value}"]`); r && r.focus(); return; }
    if (el.name === 'pago') { d.pago = el.value; delete e.errores.pago; e.resumen = e.resumen.filter((x) => x.id !== 'f-pago'); pintar(); const r = $(`input[name="pago"][value="${el.value}"]`); r && r.focus(); return; }
    if (el.id === 'f-cliente') {
      d.clienteId = el.value;
      const c = e.clientes.find((x) => String(x.id) === String(el.value));
      if (c && c.direccion && d.canal === 'DELIVERY' && !d.entrega.direccion) { d.entrega.direccion = c.direccion; pintar(); $('#f-cliente').focus(); }
      return;
    }
    if (el.id === 'f-direccion') d.entrega.direccion = el.value;
    if (el.id === 'f-referencia') d.entrega.referencia = el.value;
    if (el.id === 'f-hora') d.entrega.hora = el.value;
    const fila = el.closest('.item');
    if (fila) { const it = d.items[Number(fila.dataset.n)]; if (el.dataset.campo === 'producto') it.productoId = el.value; if (el.dataset.campo === 'cantidad') it.cantidad = el.value; pintarSoloEstimado(); }
  }
  const pintarSoloEstimado = () => { const x = $('#total-estimado'); if (x) x.textContent = dinero(estimado()); };

  contenedor.addEventListener('input', leer);
  contenedor.addEventListener('change', leer);

  contenedor.addEventListener('click', async (ev) => {
    if (clienteRapido.click(ev)) return;
    const foco = ev.target.closest('[data-foco]');
    if (foco) { ev.preventDefault(); const el = document.getElementById(foco.dataset.foco); if (el) { el.scrollIntoView({ block: 'center' }); (el.matches('fieldset') ? el.querySelector('input') : el).focus(); } return; }
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.accion === 'agregar') { e.datos.items.push({ productoId: '', cantidad: '1' }); e.sucio = true; e.clave = null; pintar(); $(`#f-item-${e.datos.items.length - 1}-producto`).focus(); }
    else if (b.dataset.quitar !== undefined) { const n = Number(b.dataset.quitar); e.datos.items.splice(n, 1); e.errores = {}; e.resumen = []; e.clave = null; pintar(); (($(`#f-item-${Math.max(0, n - 1)}-producto`)) || $('#form-venta')).focus(); }
    else if (b.dataset.accion === 'cancelar') {
      if (e.sucio) { const si = await confirmar({ titulo: t('venta.descartarTitulo'), texto: t('venta.descartarTexto'), si: t('venta.descartar'), no: t('venta.seguir'), peligro: true }); if (!si) return; }
      location.hash = '#/pedidos';
    }
    else if (b.dataset.accion === 'otra') { e.datos = vacio(); e.errores = {}; e.resumen = []; e.aviso = null; e.resultado = null; e.sucio = false; e.clave = null; e.fase = 'editando'; pintar(); const h = $('h1'); h && (h.setAttribute('tabindex', '-1'), h.focus()); }
  });

  contenedor.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (e.fase === 'enviando') return; // evita el doble envío
    e.aviso = null; e.referencia = '';
    const { err, orden } = validar();
    e.errores = err; e.resumen = orden.map((k) => err[k]);
    if (orden.length) { e.fase = 'editando'; pintar(); const r = $('#resumen-errores'); r && r.focus(); return; }

    e.fase = 'enviando'; pintar(); anunciar(t('venta.registrando'));
    e.clave = e.clave || claveNueva(); // la misma clave al reintentar sin cambios: el servidor no duplica la venta
    try {
      e.resultado = await api.registrarVenta(cuerpo(), e.clave);
      e.fase = 'exito'; pintar();
    } catch (er) {
      e.fase = 'editando';
      if (er.estado === 422 && er.error && er.error.detalles) {
        const m = mapearServidor(er.error.detalles); e.referencia = referenciaDe(er);
        e.errores = m.err; e.resumen = [...m.orden.map((k) => m.err[k]), ...m.sueltos.map((s) => ({ id: 'form-venta', msg: s }))];
        pintar(); const r = $('#resumen-errores'); r && r.focus();
      } else if (er.estado === 0 || er.estado >= 500) {
        const mm = textoError(er); e.aviso = { titulo: t('venta.fallaTitulo'), texto: er.estado === 0 ? `${t('venta.fallaServidor')} ${t('venta.fallaAccion')}` : `${mm.mensaje} ${t('venta.fallaAccion')} ${referenciaDe(er)}`.trim() };
        pintar(); const a = $('#aviso-venta'); a && a.focus();
      } else if (er.estado === 401) { /* la sesión expiró: main.js muestra el acceso */ }
      else {
        const mm = textoError(er); e.aviso = { titulo: t('venta.rechazoTitulo'), texto: `${mm.mensaje} ${mm.accion}` };
        pintar(); const a = $('#aviso-venta'); a && a.focus();
      }
    }
  });

  // ---------- carga inicial ----------
  pintar();
  Promise.all([api.productos(), api.clientes()]).then(([p, c]) => {
    e.envio = p.productos.find((x) => x.codigo === 'ENVIO') || null;
    e.productos = p.productos.filter((x) => x.activo && x.codigo !== 'ENVIO');
    e.clientes = c.clientes.filter((x) => x.activo);
    e.fase = 'editando'; pintar();
    const h = $('h1'); h && (h.setAttribute('tabindex', '-1'), h.focus());
  }).catch((er) => {
    const mm = textoError(er);
    contenedor.innerHTML = `<h1>${esc(t('venta.titulo'))}</h1><div class="aviso aviso--error" role="alert"><p><strong>${esc(t('venta.errorDatos'))}</strong> ${esc(mm.mensaje)} ${esc(mm.accion)}</p></div>`;
  });

  return { repintar: pintar, destruir() {}, haySinGuardar: () => e.sucio && e.fase !== 'exito', borrador: () => (e.sucio && e.fase !== 'exito' ? e.datos : null) };
}

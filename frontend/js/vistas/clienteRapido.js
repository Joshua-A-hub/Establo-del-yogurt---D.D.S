// S31: «Nuevo cliente» dentro de la pantalla Nueva venta. Permite registrar un cliente sin salir de la venta y,
// para un RUC, pedirle al servidor que busque la razón social y la dirección (botón «Buscar»).
// Regla de diseño: la búsqueda solo AYUDA a escribir. Si falla, el vendedor llena los datos a mano y la venta
// nunca se bloquea. Todo lo escrito queda en `cli`, que vive en el estado de la venta (no se pierde al repintar).
import { t } from '../i18n/index.js';
import { api } from '../api.js';
import { esc, $, anunciar, textoError } from '../ui.js';

const TIPOS_DOC = ['RUC', 'DNI', 'SIN_DOC'];
const TIPOS_CLIENTE = ['FINAL', 'DISTRIBUIDOR'];
const LARGO_DOC = { RUC: 11, DNI: 8 };
/** Un nombre como «S.A.C.» seguido del punto final de la frase dejaría «S.A.C..»: se deja un solo punto. */
const unPunto = (texto) => String(texto).replace(/\.\.(?=\s|$)/g, '.');

export const clienteVacio = () => ({
  abierto: false, tipo: 'FINAL', tipoDoc: 'RUC', numero: '', nombre: '', direccion: '', telefono: '',
  errores: {}, busqueda: null, existente: null, guardando: false, aviso: null, buscaNro: 0,
});

/**
 * ctx: { estado: () => e (estado de la venta), repintar(), alElegir(cliente) }
 * Devuelve { html(), leer(ev), click(ev), submit(ev) }.
 */
export function crearClienteRapido(ctx) {
  const cli = () => ctx.estado().cli;
  const enfocar = (id) => {
    const el = document.getElementById(id); if (!el) return false;
    el.focus();
    if (el.tagName === 'INPUT' && el.type !== 'radio' && el.setSelectionRange) { const n = el.value.length; el.setSelectionRange(n, n); } // el cursor al final, no al principio
    return true;
  };

  // ---------- pintado ----------
  function campoMsg(clave, id) { const er = cli().errores[clave]; return er ? `<p class="mensaje-error" id="err-${id}">${esc(er)}</p>` : ''; }
  const inv = (clave, id, extra = '') => {
    const hay = !!cli().errores[clave]; const desc = [hay ? `err-${id}` : '', extra].filter(Boolean).join(' ');
    return `${hay ? 'aria-invalid="true"' : ''} ${desc ? `aria-describedby="${desc}"` : ''}`;
  };

  function estadoBusqueda() {
    const b = cli().busqueda; if (!b) return '';
    const clase = { buscando: 'aviso--info', ok: 'aviso--ok', noencontrado: 'aviso--info', fallo: 'aviso--error', invalido: 'aviso--error' }[b.fase] || 'aviso--info';
    return `<div class="aviso ${clase} aviso--compacto" role="status" id="cr-estado"><p>${esc(b.texto)}</p>${b.extra ? `<p class="suave">${esc(b.extra)}</p>` : ''}</div>`;
  }

  function avisoExistente() {
    const x = cli().existente; if (!x) return '';
    const puede = x.activo;
    return `<div class="aviso aviso--info aviso--compacto" role="status">
      <p>${esc(unPunto(t(puede ? 'clienteRapido.yaExiste' : 'clienteRapido.yaExisteInactivo', { nombre: x.nombre })))}</p>
      ${puede ? `<button type="button" class="btn btn--secundario" data-cr="usar-existente">${esc(t('clienteRapido.usarExistente'))}</button>` : ''}</div>`;
  }

  function html() {
    const c = cli(); const e = ctx.estado();
    const mensajeOk = c.aviso && c.aviso.tipo === 'ok' ? `<div class="aviso aviso--ok aviso--compacto" role="status" id="cr-ok"><p>${esc(c.aviso.texto)}</p></div>` : '';
    if (!c.abierto) {
      return `<div class="campo completo" id="cliente-rapido">${mensajeOk}
        <button type="button" class="btn btn--secundario" data-cr="abrir" aria-expanded="false" aria-controls="cr-panel">+ ${esc(t('clienteRapido.abrir'))}</button></div>`;
    }
    const sinDoc = c.tipoDoc === 'SIN_DOC';
    const puedeBuscar = c.tipoDoc === 'RUC';
    const buscando = !!c.busqueda && c.busqueda.fase === 'buscando';
    const radios = (nombre, lista, clavesT, actual) => `<div class="opciones">${lista.map((k) => `
      <label class="opcion"><input type="radio" name="${nombre}" value="${k}" ${k === actual ? 'checked' : ''}><span>${esc(t(`${clavesT}.${k}`))}</span></label>`).join('')}</div>`;
    const errorGeneral = c.aviso && c.aviso.tipo === 'error' ? `<div class="aviso aviso--error aviso--compacto" role="alert" tabindex="-1" id="cr-error"><p>${esc(c.aviso.texto)}</p></div>` : '';
    return `<div class="campo completo" id="cliente-rapido">
      <button type="button" class="btn btn--secundario" data-cr="cerrar" aria-expanded="true" aria-controls="cr-panel">− ${esc(t('clienteRapido.cerrar'))}</button>
      <fieldset class="panel-cliente" id="cr-panel">
        <legend class="etiqueta" style="font-size:1.05rem">${esc(t('clienteRapido.titulo'))}</legend>
        ${errorGeneral}
        <fieldset class="campo" id="cr-tipo-doc"><legend>${esc(t('clienteRapido.tipoDoc'))}</legend>${radios('cr-tipodoc', TIPOS_DOC, 'clienteRapido.doc', c.tipoDoc)}</fieldset>
        ${sinDoc ? '' : `<div class="campo"><label for="cr-numero">${esc(t('clienteRapido.numero'))} <span class="requerido" aria-hidden="true">*</span></label>
          <div class="fila-buscar">
            <input id="cr-numero" class="control" inputmode="numeric" autocomplete="off" maxlength="15" value="${esc(c.numero)}" required ${inv('numero', 'cr-numero', 'ayuda-cr-numero')}>
            ${puedeBuscar ? `<button type="button" class="btn" data-cr="buscar" ${buscando ? 'disabled aria-disabled="true"' : ''}>${esc(buscando ? t('clienteRapido.buscando') : t('clienteRapido.buscar'))}</button>` : ''}
          </div>
          <p class="ayuda" id="ayuda-cr-numero">${esc(t(puedeBuscar ? 'clienteRapido.ayudaRuc' : 'clienteRapido.ayudaDni'))}</p>${campoMsg('numero', 'cr-numero')}</div>`}
        ${estadoBusqueda()}${avisoExistente()}
        <div class="campo"><label for="cr-nombre">${esc(t('clienteRapido.nombre'))} <span class="requerido" aria-hidden="true">*</span></label>
          <input id="cr-nombre" class="control" autocomplete="off" maxlength="150" value="${esc(c.nombre)}" required ${inv('nombre', 'cr-nombre')}>${campoMsg('nombre', 'cr-nombre')}</div>
        <div class="campo"><label for="cr-direccion">${esc(t('clienteRapido.direccion'))}</label>
          <input id="cr-direccion" class="control" autocomplete="off" maxlength="150" value="${esc(c.direccion)}" ${inv('direccion', 'cr-direccion')}>${campoMsg('direccion', 'cr-direccion')}</div>
        <div class="campo"><label for="cr-telefono">${esc(t('clienteRapido.telefono'))}</label>
          <input id="cr-telefono" class="control" inputmode="numeric" autocomplete="off" maxlength="15" value="${esc(c.telefono)}" ${inv('telefono', 'cr-telefono', 'ayuda-cr-tel')}>
          <p class="ayuda" id="ayuda-cr-tel">${esc(t('clienteRapido.ayudaTelefono'))}</p>${campoMsg('telefono', 'cr-telefono')}</div>
        <fieldset class="campo" id="cr-tipo"><legend>${esc(t('clienteRapido.tipo'))}</legend>${radios('cr-tipo', TIPOS_CLIENTE, 'clienteRapido.tipoCli', c.tipo)}
          <p class="ayuda">${esc(t('clienteRapido.ayudaTipo'))}</p>${campoMsg('tipo', 'cr-tipo')}</fieldset>
        <div class="acciones"><button type="button" class="btn" data-cr="guardar" ${c.guardando ? 'disabled aria-disabled="true"' : ''}>${esc(c.guardando ? t('clienteRapido.guardando') : t('clienteRapido.guardar'))}</button></div>
      </fieldset></div>`;
  }

  // ---------- acciones ----------
  function validar() {
    const c = cli(); const err = {};
    const n = c.numero.trim();
    if (c.tipoDoc !== 'SIN_DOC') {
      if (!n) err.numero = t('clienteRapido.faltaNumero');
      else if (!/^\d+$/.test(n) || n.length !== LARGO_DOC[c.tipoDoc]) err.numero = t(`clienteRapido.numero${c.tipoDoc}Mal`);
    }
    if (c.nombre.trim().length < 2) err.nombre = t('clienteRapido.faltaNombre');
    if (c.telefono.trim() && !/^\d{6,15}$/.test(c.telefono.trim())) err.telefono = t('clienteRapido.telefonoMal');
    if (c.tipo === 'DISTRIBUIDOR' && c.tipoDoc === 'SIN_DOC') err.tipo = t('clienteRapido.distribuidorSinDoc');
    return err;
  }

  async function buscar() {
    const c = cli(); const n = c.numero.trim();
    c.existente = null; c.aviso = null; c.errores = {};
    if (!/^\d{11}$/.test(n)) {
      c.errores.numero = n ? t('clienteRapido.numeroRUCMal') : t('clienteRapido.faltaNumero');
      c.busqueda = null; ctx.repintar(); enfocar('cr-numero'); return;
    }
    const mio = ++c.buscaNro; // si el vendedor cambia el RUC mientras tanto, la respuesta vieja se descarta
    c.busqueda = { fase: 'buscando', texto: t('clienteRapido.buscandoTexto') };
    ctx.repintar(); enfocar('cr-numero'); anunciar(t('clienteRapido.buscandoTexto'));
    let r;
    try { r = await api.consultarRuc(n); } catch (er) {
      if (mio !== c.buscaNro) return;
      if (er.estado === 401) return; // la sesión expiró: main.js muestra el acceso
      if (er.estado === 422) {
        const dt = er.error && er.error.detalles && er.error.detalles[0];
        c.errores.numero = dt ? unPunto(`${dt.mensaje}${dt.accion ? ' ' + dt.accion : ''}`) : t('clienteRapido.rucInvalido'); c.busqueda = null;
      }
      else if (er.estado === 404) c.busqueda = { fase: 'noencontrado', texto: t('clienteRapido.noEncontrado'), extra: t('clienteRapido.escribaManual') };
      else { const m = textoError(er); c.busqueda = { fase: 'fallo', texto: er.estado === 503 ? t('clienteRapido.noDisponible') : m.mensaje, extra: t('clienteRapido.escribaManual') }; }
      ctx.repintar(); enfocar('cr-numero'); if (c.busqueda) anunciar(`${c.busqueda.texto} ${c.busqueda.extra || ''}`); return;
    }
    if (mio !== c.buscaNro) return;
    c.nombre = r.nombre || c.nombre; c.direccion = r.direccion || c.direccion;
    c.auto = { nombre: r.nombre || null, direccion: r.direccion || null }; // lo que llenó la búsqueda: se limpia si cambian el RUC
    if (r.personaNatural === false && ctx.estado().datos.canal === 'MAYORISTA') c.tipo = 'DISTRIBUIDOR';
    c.existente = r.clienteExistente || null;
    const aviso = [r.origen === 'simulado' ? t('clienteRapido.datosSimulados') : '', r.condicion && r.condicion !== 'HABIDO' ? t('clienteRapido.condicion', { condicion: r.condicion }) : '', r.estado && r.estado !== 'ACTIVO' ? t('clienteRapido.estadoRuc', { estado: r.estado }) : ''].filter(Boolean).join(' ');
    c.busqueda = { fase: 'ok', texto: t('clienteRapido.encontrado'), extra: [t('clienteRapido.revise'), aviso].filter(Boolean).join(' ') };
    ctx.repintar(); enfocar('cr-nombre'); anunciar(`${t('clienteRapido.encontrado')} ${r.nombre}`);
  }

  async function guardar() {
    const c = cli(); if (c.guardando) return;
    c.aviso = null; c.errores = validar();
    if (Object.keys(c.errores).length) {
      ctx.repintar();
      const primero = ['numero', 'nombre', 'telefono', 'tipo'].find((k) => c.errores[k]);
      enfocar({ numero: 'cr-numero', nombre: 'cr-nombre', telefono: 'cr-telefono', tipo: 'cr-tipo' }[primero]); return;
    }
    c.guardando = true; ctx.repintar(); anunciar(t('clienteRapido.guardando'));
    const cuerpo = { tipo: c.tipo, tipoDocumento: c.tipoDoc, nombre: c.nombre.trim() };
    if (c.tipoDoc !== 'SIN_DOC') cuerpo.numeroDocumento = c.numero.trim();
    if (c.direccion.trim()) cuerpo.direccion = c.direccion.trim();
    if (c.telefono.trim()) cuerpo.telefono = c.telefono.trim();
    try {
      const creado = await api.crearCliente(cuerpo);
      const nuevo = { ...cuerpo, ...creado, activo: creado.activo !== false };
      ctx.alElegir(nuevo);
      const sin = clienteVacio(); sin.aviso = { tipo: 'ok', texto: t('clienteRapido.creado', { nombre: nuevo.nombre }) };
      ctx.estado().cli = sin;
      ctx.repintar(); enfocar('f-cliente'); anunciar(sin.aviso.texto);
    } catch (er) {
      c.guardando = false;
      if (er.estado === 401) { ctx.repintar(); return; }
      const mapa = { numeroDocumento: 'numero', tipoDocumento: 'numero', nombre: 'nombre', telefono: 'telefono', direccion: 'direccion', tipo: 'tipo' };
      let ubicado = false;
      for (const dt of (er.error && er.error.detalles) || []) {
        const k = mapa[dt.campo]; if (k) { c.errores[k] = unPunto(`${dt.mensaje}${dt.accion ? ' ' + dt.accion : ''}`); ubicado = true; }
      }
      if (er.estado === 409 && er.error && er.error.codigo === 'DOCUMENTO_REGISTRADO') {
        const m = textoError(er); c.errores.numero = unPunto(`${m.mensaje} ${m.accion}`); ubicado = true;
      }
      if (!ubicado) { const m = textoError(er); c.aviso = { tipo: 'error', texto: `${m.mensaje} ${m.accion}` }; }
      ctx.repintar();
      if (!ubicado) enfocar('cr-error'); else enfocar(c.errores.numero ? 'cr-numero' : c.errores.nombre ? 'cr-nombre' : c.errores.telefono ? 'cr-telefono' : 'cr-panel');
    }
  }

  function click(ev) {
    const b = ev.target.closest('[data-cr]'); if (!b) return false;
    const c = cli(); const a = b.dataset.cr;
    if (a === 'abrir') {
      c.abierto = true; c.aviso = null;
      if (ctx.estado().datos.canal === 'MAYORISTA') c.tipo = 'DISTRIBUIDOR';
      ctx.repintar(); enfocar('cr-numero') || enfocar('cr-nombre');
    } else if (a === 'cerrar') { c.abierto = false; ctx.repintar(); const x = document.querySelector('[data-cr="abrir"]'); x && x.focus(); }
    else if (a === 'buscar') buscar();
    else if (a === 'guardar') guardar();
    else if (a === 'usar-existente') { ctx.alElegir({ id: c.existente.id, nombre: c.existente.nombre, activo: true }, { existente: true }); const sin = clienteVacio(); sin.aviso = { tipo: 'ok', texto: t('clienteRapido.elegido', { nombre: c.existente.nombre }) }; ctx.estado().cli = sin; ctx.repintar(); enfocar('f-cliente'); anunciar(sin.aviso.texto); }
    return true;
  }

  /** Eventos input/change dentro del panel. Devuelve true si el evento era de este panel. */
  function leer(ev) {
    const el = ev.target; if (!el.closest || !el.closest('#cliente-rapido')) return false;
    const c = cli();
    if (el.name === 'cr-tipodoc') {
      c.tipoDoc = el.value; c.errores = {}; c.busqueda = null; c.existente = null; c.buscaNro += 1;
      if (c.tipoDoc === 'SIN_DOC' && c.tipo === 'DISTRIBUIDOR') c.tipo = 'FINAL';
      if (c.tipoDoc === 'SIN_DOC') c.numero = '';
      ctx.repintar(); const r = $(`input[name="cr-tipodoc"][value="${el.value}"]`); r && r.focus(); return true;
    }
    if (el.name === 'cr-tipo') { c.tipo = el.value; delete c.errores.tipo; return true; }
    if (el.id === 'cr-numero') { c.numero = el.value.replace(/\D/g, ''); if (c.numero !== el.value) el.value = c.numero; c.buscaNro += 1;
      if (c.auto) { if (c.auto.nombre && c.nombre === c.auto.nombre) c.nombre = ''; if (c.auto.direccion && c.direccion === c.auto.direccion) c.direccion = ''; c.auto = null; c.busqueda = null; c.existente = null; ctx.repintar(); enfocar('cr-numero'); delete c.errores.numero; return true; }
      if (c.busqueda || c.existente) { c.busqueda = null; c.existente = null; ctx.repintar(); enfocar('cr-numero'); } delete c.errores.numero; return true; }
    if (el.id === 'cr-nombre') { c.nombre = el.value; delete c.errores.nombre; return true; }
    if (el.id === 'cr-direccion') { c.direccion = el.value; return true; }
    if (el.id === 'cr-telefono') { c.telefono = el.value; delete c.errores.telefono; return true; }
    return true;
  }

  return { html, click, leer };
}

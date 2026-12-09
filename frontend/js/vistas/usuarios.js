// Gestión de usuarios (CU-13, solo administrador): lista, alta, cambio de rol y activar o desactivar.
import { t } from '../i18n/index.js';
import { api } from '../api.js';
import { esc, $, $$, textoError, anunciar, leyendaObligatorios } from '../ui.js';

const ROLES = ['ADMINISTRADOR', 'VENDEDOR', 'PRODUCCION'];

export function montarUsuarios(contenedor, { usuario }) {
  const e = { lista: null, error: null, aviso: null, errores: [], valores: { nombre: '', nombreUsuario: '', clave: '', rol: 'VENDEDOR' }, enviando: false };

  function campoError(campo) { return e.errores.find((x) => x.campo === campo); }
  function campo(id, etiqueta, valorId, extra = '', ayuda = '') {
    const err = campoError(id);
    return `<div class="campo">
      <label for="u-${id}">${esc(etiqueta)} <span class="requerido" aria-hidden="true">*</span></label>
      <input id="u-${id}" name="${id}" class="control" value="${id === 'clave' ? '' : esc(e.valores[id])}" ${extra} ${err ? 'aria-invalid="true"' : ''} aria-describedby="${id}-ayuda">
      <p id="${id}-ayuda" class="${err ? 'mensaje-error' : 'ayuda'}">${err ? `${esc(err.mensaje)} ${esc(err.accion || '')}` : esc(ayuda)}</p></div>`;
  }

  function pintar() {
    const aviso = e.aviso ? `<div class="aviso aviso--${e.aviso.tipo}" role="${e.aviso.tipo === 'error' ? 'alert' : 'status'}">${esc(e.aviso.texto)}</div>` : '';
    contenedor.innerHTML = `
      <div class="barra-titulo"><h1 id="titulo-usuarios" tabindex="-1">${esc(t('usuarios.titulo'))}</h1></div>
      ${aviso}
      <section class="tarjeta" aria-labelledby="titulo-nuevo">
        <h2 id="titulo-nuevo">${esc(t('usuarios.nuevo'))}</h2>
        ${leyendaObligatorios(t('login.leyendaObligatorios'))}
        <form id="form-usuario" novalidate>
          ${campo('nombre', t('usuarios.nombre'), 'nombre', 'autocomplete="off" required')}
          ${campo('nombreUsuario', t('usuarios.nombreUsuario'), 'nombreUsuario', 'autocomplete="off" autocapitalize="none" spellcheck="false" required', t('usuarios.ayudaUsuario'))}
          ${campo('clave', t('usuarios.clave'), 'clave', 'type="password" autocomplete="new-password" required', t('usuarios.ayudaClave'))}
          <div class="campo"><label for="u-rol">${esc(t('usuarios.rol'))} <span class="requerido" aria-hidden="true">*</span></label>
            <select id="u-rol" name="rol" class="control">${ROLES.map((r) => `<option value="${r}" ${e.valores.rol === r ? 'selected' : ''}>${esc(t(`roles.${r}`))}</option>`).join('')}</select></div>
          <button class="btn" type="submit" ${e.enviando ? 'disabled' : ''}>${esc(t('usuarios.crear'))}</button>
        </form>
      </section>
      <section aria-labelledby="titulo-lista" style="margin-top:1.5rem">
        <h2 id="titulo-lista">${esc(t('usuarios.lista'))}</h2>
        ${e.error ? `<div class="aviso aviso--error" role="alert">${esc(textoError(e.error).mensaje)} ${esc(textoError(e.error).accion)}</div>`
          : e.lista === null ? `<p role="status">${esc(t('usuarios.cargando'))}</p>`
          : e.lista.length === 0 ? `<p class="suave">${esc(t('usuarios.vacio'))}</p>`
          : `<table class="lineas"><thead><tr><th scope="col">${esc(t('usuarios.nombre'))}</th><th scope="col">${esc(t('usuarios.nombreUsuario'))}</th><th scope="col">${esc(t('usuarios.rol'))}</th><th scope="col">${esc(t('usuarios.estado'))}</th><th scope="col">${esc(t('usuarios.acciones'))}</th></tr></thead>
            <tbody>${e.lista.map((u) => `<tr>
              <td data-etiqueta="${esc(t('usuarios.nombre'))}">${esc(u.nombre)}</td>
              <td data-etiqueta="${esc(t('usuarios.nombreUsuario'))}">${esc(u.nombreUsuario)}</td>
              <td data-etiqueta="${esc(t('usuarios.rol'))}"><select class="control" data-rol="${esc(u.id)}" aria-label="${esc(t('usuarios.rolDe', { nombreUsuario: u.nombreUsuario }))}" style="width:auto">${ROLES.map((r) => `<option value="${r}" ${u.rol === r ? 'selected' : ''}>${esc(t(`roles.${r}`))}</option>`).join('')}</select></td>
              <td data-etiqueta="${esc(t('usuarios.estado'))}">${esc(u.activo ? t('usuarios.activo') : t('usuarios.inactivo'))}</td>
              <td data-etiqueta="${esc(t('usuarios.acciones'))}"><button class="btn btn--secundario" type="button" data-activo="${esc(u.id)}" data-valor="${u.activo ? '0' : '1'}">${esc(u.activo ? t('usuarios.desactivar') : t('usuarios.activar'))}</button></td></tr>`).join('')}</tbody></table>`}
      </section>`;
  }

  async function cargar() {
    try { e.lista = (await api.usuarios()).usuarios; e.error = null; } catch (err) { e.error = err; }
    pintar();
  }

  function aviso(tipo, texto) { e.aviso = { tipo, texto }; pintar(); anunciar(texto); const h = $('#titulo-usuarios'); if (h) h.focus(); }

  async function crear(ev) {
    ev.preventDefault();
    if (e.enviando) return;
    const f = new FormData(ev.target);
    e.valores = { nombre: f.get('nombre'), nombreUsuario: f.get('nombreUsuario'), clave: '', rol: f.get('rol') };
    e.enviando = true; e.errores = []; e.aviso = null;
    try {
      const nuevo = await api.crearUsuario({ ...e.valores, clave: f.get('clave') });
      e.valores = { nombre: '', nombreUsuario: '', clave: '', rol: 'VENDEDOR' };
      e.enviando = false; await cargar();
      aviso('ok', t('usuarios.creado', { nombreUsuario: nuevo.nombreUsuario }));
    } catch (err) {
      e.enviando = false;
      const m = textoError(err);
      e.errores = (err.error?.detalles || []).map((d) => ({ campo: d.campo, mensaje: d.mensaje, accion: d.accion }));
      if (!e.errores.length && err.error?.campo) e.errores = [{ campo: err.error.campo, mensaje: m.mensaje, accion: m.accion }];
      pintar();
      const primero = e.errores.length ? $(`#u-${e.errores[0].campo}`) : null;
      if (primero) { primero.focus(); anunciar(`${t('usuarios.revise')} ${e.errores[0].mensaje}`); }
      else aviso('error', `${t('usuarios.errorAccion')} ${m.mensaje} ${m.accion}`);
    }
  }

  async function cambiar(id, cambios) {
    const u = e.lista.find((x) => String(x.id) === String(id));
    try {
      await api.actualizarUsuario(id, { nombre: u.nombre, rol: u.rol, activo: u.activo, ...cambios });
      await cargar(); aviso('ok', t('usuarios.actualizado', { nombreUsuario: u.nombreUsuario }));
    } catch (err) { const m = textoError(err); await cargar(); aviso('error', `${t('usuarios.errorAccion')} ${m.mensaje} ${m.accion}`); }
  }

  contenedor.addEventListener('submit', (ev) => { if (ev.target.id === 'form-usuario') crear(ev); });
  contenedor.addEventListener('change', (ev) => { if (ev.target.dataset.rol) cambiar(ev.target.dataset.rol, { rol: ev.target.value }); });
  contenedor.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (b && b.dataset.activo) cambiar(b.dataset.activo, { activo: b.dataset.valor === '1' });
  });

  pintar(); cargar();
  return { repintar: pintar, destruir() {} };
}

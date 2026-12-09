// Pantalla de acceso (CU-01). Estados: vacío, editando, validando, enviando, error, bloqueado por intentos.
import { t, idioma, IDIOMAS, NOMBRES } from '../i18n/index.js';
import { api, guardarToken } from '../api.js';
import { esc, $, textoError, anunciar, leyendaObligatorios } from '../ui.js';

export function montarLogin(raiz, { aviso, alEntrar, alCambiarIdioma }) {
  let temporizador = null;
  let enviando = false;

  function pintar() {
    clearInterval(temporizador);
    raiz.innerHTML = `
      <div class="acceso">
        <div class="selector-idioma">
          <label for="idioma-login">${esc(t('idioma'))}</label>
          <select id="idioma-login" class="control" style="width:auto">
            ${Object.keys(IDIOMAS).map((k) => `<option value="${k}" lang="${k}" ${k === idioma() ? 'selected' : ''}>${esc(NOMBRES[k])}</option>`).join('')}
          </select>
        </div>
        <main id="principal" class="tarjeta" tabindex="-1">
          <h1>${esc(t('marca'))}</h1>
          <p class="suave">${esc(t('login.titulo'))}</p>
          ${leyendaObligatorios(t('login.leyendaObligatorios'))}
          <div id="aviso-login">${aviso ? `<div class="aviso aviso--${aviso.tipo}" role="status">${esc(t(aviso.clave))}</div>` : ''}</div>
          <div id="error-login" role="alert"></div>
          <form id="form-login" novalidate>
            <div class="campo">
              <label for="usuario">${esc(t('login.usuario'))} <span class="requerido" aria-hidden="true">*</span></label>
              <input id="usuario" class="control" autocomplete="username" autocapitalize="none" spellcheck="false" required aria-describedby="ayuda-usuario">
              <p id="ayuda-usuario" class="ayuda">${esc(t('login.ayudaUsuario'))}</p>
              <p id="err-usuario" class="mensaje-error" hidden></p>
            </div>
            <div class="campo">
              <label for="clave">${esc(t('login.clave'))} <span class="requerido" aria-hidden="true">*</span></label>
              <input id="clave" type="password" class="control" autocomplete="current-password" required>
              <p id="err-clave" class="mensaje-error" hidden></p>
              <label style="font-weight:400;margin-top:.5rem;display:flex;gap:.5rem;align-items:center;min-height:44px">
                <input id="mostrar" type="checkbox" style="width:1.25rem;height:1.25rem"> ${esc(t('login.mostrar'))}
              </label>
            </div>
            <button id="entrar" class="btn" type="submit" style="width:100%">${esc(t('login.entrar'))}</button>
          </form>
          <p id="cuenta" class="mensaje-error" aria-hidden="true" hidden></p>
          <p id="estado-login" class="solo-lectores" role="status"></p>
        </main>
      </div>`;
    $('#idioma-login').addEventListener('change', (e) => alCambiarIdioma(e.target.value));
    $('#mostrar').addEventListener('change', (e) => { $('#clave').type = e.target.checked ? 'text' : 'password'; });
    $('#form-login').addEventListener('submit', enviar);
    $('#usuario').focus();
  }

  function marcar(id, mensaje) {
    const campo = $(`#${id}`), err = $(`#err-${id}`);
    err.hidden = !mensaje; err.textContent = mensaje || '';
    campo.setAttribute('aria-invalid', mensaje ? 'true' : 'false');
    campo.setAttribute('aria-describedby', [id === 'usuario' ? 'ayuda-usuario' : '', mensaje ? `err-${id}` : ''].filter(Boolean).join(' '));
  }

  async function enviar(ev) {
    ev.preventDefault();
    if (enviando) return;
    $('#error-login').innerHTML = '';
    const usuario = $('#usuario').value.trim(), clave = $('#clave').value;
    marcar('usuario', usuario ? '' : t('login.faltaUsuario'));
    marcar('clave', clave ? '' : t('login.faltaClave'));
    if (!usuario) return $('#usuario').focus();
    if (!clave) return $('#clave').focus();

    enviando = true;
    const boton = $('#entrar'); boton.disabled = true; boton.textContent = t('login.entrando');
    try {
      const r = await api.login(usuario, clave);
      guardarToken(r.token);
      alEntrar(r.usuario);
    } catch (e) {
      enviando = false; boton.disabled = false; boton.textContent = t('login.entrar');
      const seg = e.error && (e.error.reintentarEnSegundos ?? e.error.extra?.reintentarEnSegundos);
      const { mensaje, accion } = textoError(e);
      $('#error-login').innerHTML = `<div class="aviso aviso--error"><strong>${esc(mensaje)}</strong> ${esc(accion)}</div>`;
      $('#clave').value = '';
      if (e.estado === 429 && seg) bloquear(Number(seg)); else $('#clave').focus();
    }
  }

  const tiempoLegible = (s) => (s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`);
  // Bloqueo por intentos fallidos (RN-21): cuenta regresiva visible; los lectores de pantalla oyen solo el inicio y el fin.
  function bloquear(segundos) {
    const boton = $('#entrar'), cuenta = $('#cuenta');
    boton.disabled = true; cuenta.hidden = false;
    $('#estado-login').textContent = t('login.bloqueado', { tiempo: tiempoLegible(segundos) });
    let resto = segundos;
    const pintarCuenta = () => { cuenta.textContent = t('login.bloqueado', { tiempo: tiempoLegible(resto) }); };
    pintarCuenta();
    clearInterval(temporizador);
    temporizador = setInterval(() => {
      resto -= 1;
      if (resto <= 0) {
        clearInterval(temporizador); cuenta.hidden = true; boton.disabled = false;
        $('#estado-login').textContent = t('login.desbloqueado'); $('#usuario').focus();
      } else pintarCuenta();
    }, 1000);
  }

  pintar();
  return { repintar: pintar, destruir: () => clearInterval(temporizador) };
}

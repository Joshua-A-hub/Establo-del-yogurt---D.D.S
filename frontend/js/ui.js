// Utilidades de interfaz compartidas.
import { t, idioma, IDIOMAS } from './i18n/index.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

const ICONOS = { PENDIENTE: '◷', EN_CAMINO: '➜', ENTREGADA: '✓', CANCELADA: '✕', ANULADA: '✕', REGISTRADA: '●' };

/** Chip de estado: siempre texto + icono (no depende del color, WCAG 1.4.1). */
export function chip(estado) {
  return `<span class="chip chip--${esc(String(estado).toLowerCase())}"><span aria-hidden="true">${ICONOS[estado] || '●'}</span> ${esc(t(`estado.${estado}`))}</span>`;
}

/** Anuncia un mensaje a lectores de pantalla sin mover el foco. */
export function anunciar(texto) {
  const zona = document.getElementById('avisos');
  if (!zona) return;
  zona.textContent = '';
  setTimeout(() => { zona.textContent = texto; }, 50);
}

/** Mueve el foco al título de la vista nueva (WCAG 2.4.3). */
export function enfocarTitulo() {
  const h1 = document.querySelector('main h1');
  if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus(); }
}

/** Diálogo de confirmación accesible con <dialog>. Devuelve una promesa<boolean>. */
export function confirmar({ titulo, texto, si, no, peligro = false }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.setAttribute('aria-labelledby', 'dlg-titulo');
    d.innerHTML = `<h2 id="dlg-titulo">${esc(titulo)}</h2><p>${esc(texto)}</p>
      <div class="acciones"><button type="button" class="btn btn--secundario" data-r="no">${esc(no)}</button>
      <button type="button" class="btn ${peligro ? 'btn--peligro' : ''}" data-r="si">${esc(si)}</button></div>`;
    const previo = document.activeElement;
    d.addEventListener('click', (e) => { const r = e.target.closest('[data-r]'); if (r) d.close(r.dataset.r); });
    d.addEventListener('close', () => { d.remove(); previo?.focus?.(); resolve(d.returnValue === 'si'); });
    document.body.appendChild(d);
    d.showModal();
    d.querySelector('[data-r="no"]').focus();
  });
}

/** «Código de referencia: xxxxxxxx» del error del servidor (vacío si no lo trae, por ejemplo sin conexión). */
export function referenciaDe(e) {
  const id = e && e.error && e.error.idOperacion;
  return id ? `${t('errores.referencia')}: ${String(id).slice(0, 8)}` : '';
}

/** Texto de un error del servidor o de red, ya en forma de { mensaje, accion }. */
export function textoError(e) {
  if (e && e.error) {
    // El servidor redacta en español; en otro idioma se usa la traducción de su código, si existe (S22).
    const c = e.error.codigo; const dic = IDIOMAS[idioma()].servidor;
    // La referencia (idOperacion) permite ubicar el caso en el registro del servidor.
    const ref = referenciaDe(e);
    const unir = (a) => [a, ref].filter(Boolean).join(' ');
    if (c && idioma() !== 'es-PE' && dic && dic[c]) return { mensaje: t(`servidor.${c}.mensaje`, e.error.params || {}), accion: unir(t(`servidor.${c}.accion`, e.error.params || {})) };
    return { mensaje: e.error.mensaje, accion: unir(e.error.accion || '') };
  }
  return { mensaje: t('errores.red'), accion: t('errores.redAccion') };
}

/** Leyenda de campos obligatorios: el asterisco del texto se pinta del mismo color que el de las etiquetas. */
export function leyendaObligatorios(texto) {
  return `<p class="leyenda-obligatorios" id="leyenda-obligatorios">${esc(texto).replace(/\*/g, '<span class="requerido" aria-hidden="true">*</span>')}</p>`;
}

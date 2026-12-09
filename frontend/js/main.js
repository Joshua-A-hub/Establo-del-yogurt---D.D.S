// Punto de entrada: sesión, cabecera (menú, idioma, salir) y enrutamiento por hash (#/pedidos, #/pedidos/12, #/nueva).
import { t, idioma, cambiarIdioma, IDIOMAS, NOMBRES } from './i18n/index.js';
import { api, hayToken, guardarToken, alSesionExpirada } from './api.js';
import { esc, $, enfocarTitulo } from './ui.js';
import { montarLogin } from './vistas/login.js';
import { montarBandeja } from './vistas/bandeja.js';
import { montarNuevaVenta } from './vistas/nuevaVenta.js';
import { montarUsuarios } from './vistas/usuarios.js';

const raiz = document.getElementById('raiz');
let usuario = null;
let avisoLogin = null;
let vista = null;      // { nombre, instancia }
let primeraVez = true;

function ruta() {
  const h = location.hash.replace(/^#\/?/, '');
  const [seccion, id] = h.split('/');
  if (seccion === 'nueva') return { nombre: 'nueva' };
  if (seccion === 'usuarios') return { nombre: 'usuarios' };
  return { nombre: 'pedidos', id: id || null };
}

let volverA = null; // pantalla a la que se vuelve tras ingresar de nuevo
let borradorVenta = null; // venta en curso cuando terminó la sesión: { uid, datos }
function limpiarVista() { vista?.instancia?.destruir?.(); vista = null; }

function pintarCabecera() {
  const puedeVender = usuario.rol === 'VENDEDOR';
  const r = ruta();
  document.title = `${t(r.nombre === 'nueva' ? 'nav.nueva' : r.nombre === 'usuarios' ? 'nav.usuarios' : 'nav.pedidos')} — ${t('marca')}`; // título distinto por pantalla (WCAG 2.4.2)
  $('#cabecera').innerHTML = `
    <div class="cabecera__fila">
      <a class="marca" href="#/pedidos">${esc(t('marca'))}</a>
      <button class="btn btn--secundario btn-menu" type="button" id="btn-menu" aria-expanded="false" aria-controls="nav">☰ ${esc(t('menu'))}</button>
      <nav class="nav" id="nav" aria-label="${esc(t('nav.principal'))}">
        <a href="#/pedidos" ${r.nombre === 'pedidos' ? 'aria-current="page"' : ''}>${esc(t('nav.pedidos'))}</a>
        ${puedeVender ? `<a href="#/nueva" ${r.nombre === 'nueva' ? 'aria-current="page"' : ''}>${esc(t('nav.nueva'))}</a>` : ''}
        ${usuario.rol === 'ADMINISTRADOR' ? `<a href="#/usuarios" ${r.nombre === 'usuarios' ? 'aria-current="page"' : ''}>${esc(t('nav.usuarios'))}</a>` : ''}
      </nav>
      <div class="herramientas" id="herramientas">
        <span class="usuario">${esc(usuario.nombre === t(`roles.${usuario.rol}`) ? usuario.nombre : t('usuario', { nombre: usuario.nombre, rol: t(`roles.${usuario.rol}`) }))}</span>
        <label class="solo-lectores" for="idioma">${esc(t('idioma'))}</label>
        <select id="idioma" class="control" aria-label="${esc(t('idioma'))}">
          ${Object.keys(IDIOMAS).map((k) => `<option value="${k}" lang="${k}" ${k === idioma() ? 'selected' : ''}>${esc(NOMBRES[k])}</option>`).join('')}
        </select>
        <button class="btn btn--secundario" type="button" id="btn-salir">${esc(t('salir'))}</button>
      </div>
    </div>`;
  $('#btn-menu').addEventListener('click', () => {
    const abierto = $('#nav').classList.toggle('abierto');
    $('#herramientas').classList.toggle('abierto', abierto);
    $('#btn-menu').setAttribute('aria-expanded', String(abierto));
  });
  $('#cabecera').addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !$('#nav').classList.contains('abierto')) return;
    $('#nav').classList.remove('abierto'); $('#herramientas').classList.remove('abierto');
    $('#btn-menu').setAttribute('aria-expanded', 'false'); $('#btn-menu').focus();
  });
  $('#nav').addEventListener('click', () => { $('#nav').classList.remove('abierto'); $('#herramientas').classList.remove('abierto'); $('#btn-menu').setAttribute('aria-expanded', 'false'); });
  $('#idioma').addEventListener('change', (e) => { cambiarIdioma(e.target.value); pintarApp(true); });
  $('#btn-salir').addEventListener('click', salir);
}

function esqueletoApp() {
  raiz.innerHTML = `
    <a class="saltar" href="#principal" data-saltar>${esc(t('saltar'))}</a>
    <header id="cabecera" class="cabecera"></header>
    <main id="principal" class="contenido" tabindex="-1"></main>
    <div id="avisos" class="solo-lectores" role="status" aria-live="polite"></div>`;
  // El enlace de salto no debe cambiar la ruta del hash.
  $('[data-saltar]').addEventListener('click', (e) => { e.preventDefault(); $('#principal').focus(); });
}

async function salir() {
  try { await api.logout(); } catch { /* aunque falle, se cierra localmente */ }
  guardarToken(null); usuario = null; avisoLogin = { tipo: 'ok', clave: 'login.sesionCerrada' }; location.hash = ''; pintar();
}

// Pinta (o repinta tras cambiar de idioma) la aplicación autenticada.
function pintarApp(soloIdioma = false) {
  if (!$('#cabecera')) esqueletoApp();
  pintarCabecera();
  document.documentElement.lang = idioma();
  if (soloIdioma && vista) { vista.instancia.repintar?.(); return; }
  montarRuta();
}

function montarRuta() {
  const r = ruta();
  const contenedor = $('#principal');
  if (r.nombre === 'nueva' && usuario.rol !== 'VENDEDOR') { location.hash = '#/pedidos'; return; }
  if (r.nombre === 'usuarios' && usuario.rol !== 'ADMINISTRADOR') { location.hash = '#/pedidos'; return; }
  if (vista && vista.nombre === 'pedidos' && r.nombre === 'pedidos') { vista.instancia.irA(r.id); return; } // misma bandeja: solo cambia el detalle
  limpiarVista();
  const div = document.createElement('div');
  contenedor.replaceChildren(div);
  if (r.nombre === 'nueva') {
    const b = borradorVenta && borradorVenta.uid === usuario.id ? borradorVenta.datos : null;
    borradorVenta = null;
    vista = { nombre: 'nueva', instancia: montarNuevaVenta(div, b) };
  }
  else if (r.nombre === 'usuarios') vista = { nombre: 'usuarios', instancia: montarUsuarios(div, { usuario }) };
  else vista = { nombre: 'pedidos', instancia: montarBandeja(div, { usuario, id: r.id }) };
}

function pintar() {
  limpiarVista();
  if (!usuario) {
    if (/^#\/(nueva|pedidos)/.test(location.hash)) volverA = location.hash; // recuerda a dónde quería ir antes de ingresar
    raiz.innerHTML = '';
    document.title = `${t('login.titulo')} — ${t('marca')}`;
    const aviso = avisoLogin; avisoLogin = null;
    vista = { nombre: 'login', instancia: montarLogin(raiz, {
      aviso,
      alEntrar: (u) => {
        usuario = u;
        if (borradorVenta && borradorVenta.uid !== u.id) borradorVenta = null;
        location.hash = volverA || '#/pedidos'; volverA = null;
        pintar(); enfocarTitulo();
      },
      alCambiarIdioma: (c) => { cambiarIdioma(c); vista.instancia.repintar(); document.documentElement.lang = c; document.title = `${t('login.titulo')} — ${t('marca')}`; },
    }) };
    return;
  }
  raiz.innerHTML = ''; // esqueleto nuevo tras iniciar sesión
  pintarApp();
}

window.addEventListener('hashchange', () => {
  if (!usuario) { if (/^#\/(nueva|pedidos)/.test(location.hash)) volverA = location.hash; return; } // sin sesión solo se recuerda el destino
  // No se descarta una venta a medias sin avisar: el formulario ya pide confirmación al cancelar; aquí solo se enruta.
  pintarCabecera(); montarRuta();
  if (vista && vista.nombre !== 'pedidos') enfocarTitulo();
});

alSesionExpirada(() => {
  volverA = location.hash;
  const b = vista?.instancia?.borrador?.();
  borradorVenta = b && usuario ? { uid: usuario.id, datos: b } : null;
  usuario = null; avisoLogin = { tipo: 'info', clave: 'login.sesionExpirada' }; pintar(); });

(async function iniciar() {
  document.documentElement.lang = idioma();
  if (hayToken()) await recuperarSesion();
  pintar();
})();

/**
 * Al abrir la página con una sesión guardada se verifica con el servidor. Solo un 401 (sesión
 * inválida) cierra la sesión: si el sistema no está disponible (503, caída de la base de datos o
 * de la red) se conserva la sesión, se avisa con claridad y se reintenta solo cada 5 segundos.
 */
async function recuperarSesion() {
  raiz.innerHTML = `<main class="contenedor" id="espera"><p role="status">${esc(t('sistema.cargando'))}</p></main>`;
  for (;;) {
    try { usuario = (await api.yo()).usuario; return; } catch (e) {
      if (e.estado === 401) { guardarToken(null); return; }
      raiz.innerHTML = `<main class="contenedor" id="espera"><div class="aviso aviso--info" role="status">
        <h2>${esc(t('sistema.noDisponibleTitulo'))}</h2><p>${esc(t('sistema.noDisponible'))}</p></div>
        <button class="btn" type="button" id="btn-reintentar">${esc(t('sistema.reintentar'))}</button></main>`;
      await new Promise((ok) => {
        const id = setTimeout(ok, 5000);
        $('#btn-reintentar').addEventListener('click', () => { clearTimeout(id); ok(); });
      });
      raiz.innerHTML = `<main class="contenedor" id="espera"><p role="status">${esc(t('sistema.cargando'))}</p></main>`;
    }
  }
}

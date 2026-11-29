// Punto de entrada: sesión, cabecera (menú, idioma, salir) y enrutamiento por hash (#/pedidos, #/pedidos/12, #/nueva).
import { t, idioma, cambiarIdioma, IDIOMAS, NOMBRES } from './i18n/index.js';
import { api, hayToken, guardarToken, alSesionExpirada } from './api.js';
import { esc, $, enfocarTitulo } from './ui.js';
import { montarLogin } from './vistas/login.js';
import { montarBandeja } from './vistas/bandeja.js';
import { montarNuevaVenta } from './vistas/nuevaVenta.js';

const raiz = document.getElementById('raiz');
let usuario = null;
let avisoLogin = null;
let vista = null;      // { nombre, instancia }
let primeraVez = true;

function ruta() {
  const h = location.hash.replace(/^#\/?/, '');
  const [seccion, id] = h.split('/');
  if (seccion === 'nueva') return { nombre: 'nueva' };
  return { nombre: 'pedidos', id: id || null };
}

function limpiarVista() { vista?.instancia?.destruir?.(); vista = null; }

function pintarCabecera() {
  const puedeVender = usuario.rol === 'VENDEDOR';
  const r = ruta();
  document.title = usuario.rol === 'PRODUCCION' ? t('marca') : `${t(r.nombre === 'nueva' ? 'nav.nueva' : 'nav.pedidos')} — ${t('marca')}`; // título distinto por pantalla (WCAG 2.4.2)
  $('#cabecera').innerHTML = `
    <div class="cabecera__fila">
      <a class="marca" href="#/pedidos">${esc(t('marca'))}</a>
      <button class="btn btn--secundario btn-menu" type="button" id="btn-menu" aria-expanded="false" aria-controls="nav">☰ ${esc(t('menu'))}</button>
      <nav class="nav" id="nav" aria-label="${esc(t('nav.principal'))}">
        <a href="#/pedidos" ${r.nombre === 'pedidos' ? 'aria-current="page"' : ''}>${esc(t('nav.pedidos'))}</a>
        ${puedeVender ? `<a href="#/nueva" ${r.nombre === 'nueva' ? 'aria-current="page"' : ''}>${esc(t('nav.nueva'))}</a>` : ''}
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
  if (usuario.rol === 'PRODUCCION') {
    limpiarVista();
    contenedor.innerHTML = `<h1>${esc(t('marca'))}</h1><div class="aviso aviso--info"><p>${esc(t('errores.sinPantallas'))}</p></div>`;
    return;
  }
  if (r.nombre === 'nueva' && usuario.rol !== 'VENDEDOR') { location.hash = '#/pedidos'; return; }
  if (vista && vista.nombre === 'pedidos' && r.nombre === 'pedidos') { vista.instancia.irA(r.id); return; } // misma bandeja: solo cambia el detalle
  limpiarVista();
  const div = document.createElement('div');
  contenedor.replaceChildren(div);
  if (r.nombre === 'nueva') vista = { nombre: 'nueva', instancia: montarNuevaVenta(div) };
  else vista = { nombre: 'pedidos', instancia: montarBandeja(div, { usuario, id: r.id }) };
}

function pintar() {
  limpiarVista();
  if (!usuario) {
    raiz.innerHTML = '';
    document.title = `${t('login.titulo')} — ${t('marca')}`;
    const aviso = avisoLogin; avisoLogin = null;
    vista = { nombre: 'login', instancia: montarLogin(raiz, {
      aviso,
      alEntrar: (u) => { usuario = u; location.hash = '#/pedidos'; pintar(); enfocarTitulo(); },
      alCambiarIdioma: (c) => { cambiarIdioma(c); vista.instancia.repintar(); document.documentElement.lang = c; document.title = `${t('login.titulo')} — ${t('marca')}`; },
    }) };
    return;
  }
  raiz.innerHTML = ''; // esqueleto nuevo tras iniciar sesión
  pintarApp();
}

window.addEventListener('hashchange', () => {
  if (!usuario) return;
  // No se descarta una venta a medias sin avisar: el formulario ya pide confirmación al cancelar; aquí solo se enruta.
  pintarCabecera(); montarRuta();
  if (vista && vista.nombre !== 'pedidos') enfocarTitulo();
});

alSesionExpirada(() => { usuario = null; avisoLogin = { tipo: 'info', clave: 'login.sesionExpirada' }; pintar(); });

(async function iniciar() {
  document.documentElement.lang = idioma();
  if (hayToken()) { try { usuario = (await api.yo()).usuario; } catch { guardarToken(null); } }
  pintar();
})();

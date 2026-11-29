// Internacionalización (i18n) y localización (l10n). El dato canónico (ISO 8601, "29.00", códigos como EN_CAMINO)
// nunca cambia: solo cambia su presentación según el idioma (Sesión 22).
import esPE from './es-PE.js';
import enUS from './en-US.js';

export const IDIOMAS = { 'es-PE': esPE, 'en-US': enUS };
export const NOMBRES = { 'es-PE': 'Español (Perú)', 'en-US': 'English (US)' };
const MONEDA = 'PEN';
const ZONA = 'America/Lima';

let actual = 'es-PE';
try { const g = localStorage.getItem('establo.idioma'); if (IDIOMAS[g]) actual = g; } catch { /* almacenamiento no disponible */ }

export const idioma = () => actual;

export function cambiarIdioma(nuevo) {
  if (!IDIOMAS[nuevo]) return;
  actual = nuevo;
  try { localStorage.setItem('establo.idioma', nuevo); } catch { /* se ignora */ }
  document.documentElement.lang = nuevo;
}

/** t('venta.exitoTexto', { id: 3 }) → texto del idioma actual con los {parámetros} reemplazados. */
export function t(clave, params = {}) {
  const buscar = (dic) => clave.split('.').reduce((o, k) => (o == null ? undefined : o[k]), dic);
  const texto = buscar(IDIOMAS[actual]) ?? buscar(IDIOMAS['es-PE']) ?? clave;
  return String(texto).replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? `{${k}}`));
}

export const fecha = (iso) => iso ? new Intl.DateTimeFormat(actual, { dateStyle: 'medium', timeStyle: 'short', hour12: true, timeZone: ZONA }).format(new Date(iso)) : '—';
export const dinero = (texto) => new Intl.NumberFormat(actual, { style: 'currency', currency: MONEDA }).format(Number(texto));
export const numero = (n) => new Intl.NumberFormat(actual).format(n);

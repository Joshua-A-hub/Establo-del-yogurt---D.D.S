// Cliente de la API REST. Convierte los errores del servidor ({error:{codigo,mensaje,accion,detalles}}) en ApiError.
export class ApiError extends Error {
  constructor(estado, error) { super(error?.mensaje || 'Error'); this.estado = estado; this.error = error || null; }
}

let token = null;
try { token = sessionStorage.getItem('establo.token'); } catch { /* se ignora */ }
let alExpirar = () => {};

export const hayToken = () => !!token;
export const alSesionExpirada = (fn) => { alExpirar = fn; };
export function guardarToken(nuevo) {
  token = nuevo;
  try { nuevo ? sessionStorage.setItem('establo.token', nuevo) : sessionStorage.removeItem('establo.token'); } catch { /* se ignora */ }
}

async function pedir(ruta, { metodo = 'GET', cuerpo, cabeceras = {} } = {}) {
  const h = { accept: 'application/json', ...cabeceras };
  if (cuerpo !== undefined) h['content-type'] = 'application/json';
  if (token) h.authorization = `Bearer ${token}`;
  let r;
  try { r = await fetch(`/api${ruta}`, { method: metodo, headers: h, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) }); }
  catch { throw new ApiError(0, null); } // sin conexión o servidor caído
  if (r.status === 204) return null;
  let json = null;
  try { json = await r.json(); } catch { /* respuesta sin JSON */ }
  if (!r.ok) {
    if (r.status === 401 && token && !ruta.startsWith('/auth/login')) { guardarToken(null); alExpirar(); }
    throw new ApiError(r.status, json?.error);
  }
  return json;
}

export const api = {
  login: (nombreUsuario, clave) => pedir('/auth/login', { metodo: 'POST', cuerpo: { nombreUsuario, clave } }),
  logout: () => pedir('/auth/logout', { metodo: 'POST' }),
  yo: () => pedir('/auth/yo'),
  ventas: (filtros = {}) => {
    const q = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v)).toString();
    return pedir(`/ventas${q ? `?${q}` : ''}`);
  },
  venta: (id) => pedir(`/ventas/${id}`),
  registrarVenta: (cuerpo, clave) => pedir('/ventas', { metodo: 'POST', cuerpo, cabeceras: { 'Idempotency-Key': clave } }),
  estadoEntrega: (id, estado) => pedir(`/ventas/${id}/entrega`, { metodo: 'PATCH', cuerpo: { estado } }),
  cancelarPedido: (id) => pedir(`/ventas/${id}/cancelacion`, { metodo: 'POST' }),
  /** Descarga el PDF de un comprobante (necesita la sesión, por eso no es un enlace simple). */
  pdfComprobante: async (id) => {
    let r;
    try { r = await fetch(`/api/comprobantes/${id}/pdf`, { headers: token ? { authorization: `Bearer ${token}` } : {} }); }
    catch { throw new ApiError(0, null); }
    if (!r.ok) {
      let json = null; try { json = await r.json(); } catch { /* sin JSON */ }
      if (r.status === 401 && token) { guardarToken(null); alExpirar(); }
      throw new ApiError(r.status, json?.error);
    }
    return r.blob();
  },
  usuarios: () => pedir('/usuarios'),
  crearUsuario: (cuerpo) => pedir('/usuarios', { metodo: 'POST', cuerpo }),
  actualizarUsuario: (id, cuerpo) => pedir(`/usuarios/${id}`, { metodo: 'PUT', cuerpo }),
  productos: () => pedir('/productos'),
  clientes: () => pedir('/clientes'),
  crearCliente: (cuerpo) => pedir('/clientes', { metodo: 'POST', cuerpo }),
  /** S31: busca un RUC y devuelve nombre, dirección y condición; solo ayuda a llenar el formulario (no guarda). */
  consultarRuc: (ruc) => pedir(`/consultas/ruc/${encodeURIComponent(ruc)}`),
};

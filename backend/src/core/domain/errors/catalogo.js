'use strict';
/**
 * Catálogo de mensajes de error, por código.
 *
 * Criterios de la clase de interfaz (Nielsen, heurísticas 2 y 9): el mensaje
 * está en lenguaje del usuario, dice qué pasó y qué hacer; nunca muestra
 * códigos internos ni detalles técnicos. Los textos viven aquí, separados de
 * la lógica, para poder agregar otro idioma sin tocar el código (i18n).
 *
 * Las plantillas usan {nombre} para insertar parámetros.
 */
const es = {
  ERROR_INTERNO: {
    estado: 500,
    mensaje: 'No pudimos completar la operación por un problema nuestro.',
    accion: 'No se perdió información que usted haya ingresado. Intente de nuevo en unos minutos; si continúa, avise al administrador.',
  },
  RUTA_NO_ENCONTRADA: {
    estado: 404,
    mensaje: 'No existe lo que busca.',
    accion: 'Revise la dirección o vuelva a la pantalla de inicio.',
  },
  JSON_INVALIDO: {
    estado: 400,
    mensaje: 'No pudimos leer los datos enviados.',
    accion: 'Recargue la página e intente de nuevo.',
  },
  DATOS_INVALIDOS: {
    estado: 422,
    mensaje: 'Hay datos que corregir antes de continuar.',
    accion: 'Revise los campos indicados.',
  },
  CAMPO_OBLIGATORIO: {
    estado: 422,
    mensaje: 'Ingrese {etiqueta} para continuar.',
    accion: 'Complete el campo e intente de nuevo.',
  },
  MONTO_INVALIDO: {
    estado: 422,
    mensaje: 'El monto ingresado no es válido.',
    accion: 'Escriba un monto en soles con hasta 2 decimales, por ejemplo 12.50.',
  },
  CANTIDAD_INVALIDA: {
    estado: 422,
    mensaje: 'La cantidad ingresada no es válida.',
    accion: 'Escriba un número mayor que cero, por ejemplo 2.',
  },
  VALOR_INVALIDO: {
    estado: 422,
    mensaje: '{etiqueta} no tiene un valor válido.',
    accion: '{ayuda}',
  },
  DOCUMENTO_INVALIDO: {
    estado: 422,
    mensaje: 'El {tipo} ingresado no es válido.',
    accion: '{ayuda}',
  },
  STOCK_INSUFICIENTE: {
    estado: 409,
    mensaje: 'No hay suficiente stock de {producto}: quedan {disponible} y se piden {pedido}.',
    accion: 'Reduzca la cantidad o espere a que se registre nueva producción.',
  },
  TRANSICION_ENTREGA_INVALIDA: {
    estado: 409,
    mensaje: 'Un pedido {desde} no puede pasar a {hasta}.',
    accion: '{ayuda}',
  },
  NO_ENCONTRADO: {
    estado: 404,
    mensaje: 'No encontramos {recurso}.',
    accion: 'Revise el dato e intente de nuevo. Puede haber sido desactivado.',
  },
  REGLA_NEGOCIO: {
    estado: 409,
    mensaje: '{mensaje}',
    accion: '{accion}',
  },
  DEMASIADOS_INTENTOS: {
    estado: 429,
    mensaje: 'Hubo demasiados intentos fallidos de ingreso.',
    accion: 'Espere {minutos} minuto(s) e intente de nuevo.',
  },
  CODIGO_DUPLICADO: {
    estado: 409,
    mensaje: 'Ya existe un producto con el código {codigo}.',
    accion: 'Use otro código o modifique el producto existente.',
  },
  CATEGORIA_DUPLICADA: {
    estado: 409,
    mensaje: 'Ya existe una categoría llamada {nombre}.',
    accion: 'Use otro nombre o modifique la categoría existente.',
  },
  DOCUMENTO_REGISTRADO: {
    estado: 409,
    mensaje: 'Este documento ya está registrado a nombre de {nombre}.',
    accion: 'Use el cliente existente en lugar de crear uno nuevo.',
  },
  NO_AUTENTICADO: {
    estado: 401,
    mensaje: 'Debe iniciar sesión para continuar.',
    accion: 'Ingrese con su usuario y contraseña.',
  },
  SESION_EXPIRADA: {
    estado: 401,
    mensaje: 'Su sesión terminó.',
    accion: 'Inicie sesión de nuevo. Lo que estaba haciendo no se guardó.',
  },
  SIN_PERMISO: {
    estado: 403,
    mensaje: 'Su rol no permite realizar esta acción.',
    accion: 'Si la necesita, pídasela al administrador.',
  },
  CREDENCIALES_INVALIDAS: {
    estado: 401,
    mensaje: 'El usuario o la contraseña no son correctos.',
    accion: 'Revíselos e intente de nuevo.',
  },
  OPERACION_DUPLICADA: {
    estado: 409,
    mensaje: 'Esa clave de operación ya se usó con otros datos.',
    accion: 'Si es una venta nueva, vuelva a empezar desde la pantalla de nueva venta. Si fue un reintento, no cambie los datos.',
  },
  OPERACION_EN_CURSO: {
    estado: 409,
    mensaje: 'Esta operación todavía se está procesando.',
    accion: 'Espere unos segundos y revise la lista de ventas antes de repetirla.',
  },
  RUC_NO_ENCONTRADO: {
    estado: 404,
    mensaje: 'No encontramos ese RUC en la consulta.',
    accion: 'Revise el número o escriba los datos del cliente a mano.',
  },
  CONSULTA_NO_DISPONIBLE: {
    estado: 503,
    mensaje: 'No pudimos consultar el RUC en este momento.',
    accion: 'Escriba los datos del cliente a mano o intente de nuevo en unos minutos.',
  },
  SERVICIO_NO_DISPONIBLE: {
    estado: 503,
    mensaje: 'El sistema no puede atender en este momento.',
    accion: 'Espere un momento e intente de nuevo. Sus datos están a salvo.',
  },
};

/** Título corto y estable de cada tipo de problema (campo "title" de RFC 9457; no cambia con los datos de cada caso). */
const TITULOS = {
  ERROR_INTERNO: 'Error interno', RUTA_NO_ENCONTRADA: 'Ruta no encontrada', JSON_INVALIDO: 'Cuerpo de la solicitud ilegible',
  DATOS_INVALIDOS: 'Datos inválidos', CAMPO_OBLIGATORIO: 'Campo obligatorio', MONTO_INVALIDO: 'Monto inválido',
  CANTIDAD_INVALIDA: 'Cantidad inválida', VALOR_INVALIDO: 'Valor inválido', DOCUMENTO_INVALIDO: 'Documento inválido',
  STOCK_INSUFICIENTE: 'Stock insuficiente', TRANSICION_ENTREGA_INVALIDA: 'Cambio de estado de entrega no permitido',
  NO_ENCONTRADO: 'Recurso no encontrado', REGLA_NEGOCIO: 'Regla de negocio incumplida', DEMASIADOS_INTENTOS: 'Demasiados intentos',
  CODIGO_DUPLICADO: 'Código duplicado', CATEGORIA_DUPLICADA: 'Categoría duplicada', DOCUMENTO_REGISTRADO: 'Documento ya registrado',
  NO_AUTENTICADO: 'No autenticado', SESION_EXPIRADA: 'Sesión terminada', SIN_PERMISO: 'Sin permiso',
  CREDENCIALES_INVALIDAS: 'Credenciales inválidas', OPERACION_DUPLICADA: 'Clave de operación reutilizada con otros datos',
  OPERACION_EN_CURSO: 'Operación en curso', SERVICIO_NO_DISPONIBLE: 'Servicio no disponible',
  RUC_NO_ENCONTRADO: 'RUC no encontrado', CONSULTA_NO_DISPONIBLE: 'Consulta de RUC no disponible',
};

const idiomas = { es };

function describir(codigo, params = {}, idioma = 'es') {
  const tabla = idiomas[idioma] || es;
  const def = tabla[codigo] || tabla.ERROR_INTERNO;
  const rellenar = (t) => (t || '').replace(/\{(\w+)\}/g, (m, k) => (params[k] !== undefined ? params[k] : m));
  return { estado: def.estado, mensaje: rellenar(def.mensaje), accion: rellenar(def.accion) };
}

function registrarMensajes(codigos, idioma = 'es') {
  idiomas[idioma] = { ...(idiomas[idioma] || {}), ...codigos };
}

function titulo(codigo) { return TITULOS[codigo] || TITULOS.ERROR_INTERNO; }

module.exports = { describir, registrarMensajes, titulo, codigosBase: es };

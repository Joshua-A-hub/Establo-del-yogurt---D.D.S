# Decisiones de implementación que el informe debe reflejar

Lista de lo que el backend hace y el informe (V4.5) no dice, o dice distinto. Sirve de guía para
el ajuste único del informe. "Verificar" marca lo que hay que contrastar con el texto del informe.

## 1. Esquema de base de datos (migraciones)
- **Migración 003 – comprobante vigente.** Se quitó el índice único `uq_comprobante_principal_por_venta`
  y se agregó el disparador `validar_comprobante_vigente`: una venta tiene **un comprobante principal
  vigente** (no rechazado y sin nota de crédito), no uno solo en total. Motivo: la RN-25 permite emitir
  otro comprobante cuando la SUNAT rechaza el anterior o se corrige con una nota.
  Cambiar las frases "un comprobante principal por venta" (aprox. líneas 357, 3544 y 3828 del texto).
- **Migración 004 – auditoría ampliada.** La sección 4.7.3 afirma que se auditan usuario, producto y
  serie_comprobante, pero la migración 002 no los cubría. La 004 agrega la función
  `registrar_auditoria_cambios()` y tres disparadores: solo se registran cambios relevantes (rol, estado,
  clave, precios, IGV, activación de series) y `datos._cambios` lista las columnas que cambiaron.
  La clave cifrada nunca se copia; cerrar sesión y vender no generan eventos.
- El usuario de la auditoría llega por `set_config('app.usuario_id', id, true)` dentro de la transacción
  (equivale al `SET LOCAL` descrito). Los cambios de producto y de series ahora también pasan por la
  unidad de trabajo para quedar atribuidos.

## 2. Reglas de negocio no escritas en el informe
**Catálogo**
- El servicio `ENVIO` se crea automáticamente (precio por defecto S/ 3.00); cada venta guarda su `precio_aplicado`.
  Código reservado: no se puede crear, renombrar ni desactivar.
- Una categoría con productos activos no se puede desactivar (frase a agregar en CU-05).

**Ventas y comprobantes**
- Doble clic: cabecera `Idempotency-Key` (8 a 80 caracteres); la misma clave devuelve la misma venta durante
  15 minutos. Se guarda en memoria, sin cambio de esquema.
- El comprobante se crea PENDIENTE dentro de la transacción de la venta; el envío al emisor va después del
  commit y nunca hace fallar la venta. Un reintento automático cada `REENVIO_MINUTOS` (5 por defecto).
  Una nota de crédito espera a que su comprobante original esté ACEPTADO.
- Serie y correlativo sin huecos (`FOR UPDATE`); si la transacción falla, no se consume el número.
- Notas de crédito: `ERROR_EN_RUC` (solo facturas) anula el comprobante y conserva la venta;
  `ANULACION_OPERACION` y `DEVOLUCION_TOTAL` además anulan la venta y devuelven el stock.
- Cancelar un pedido delivery (`POST /ventas/:id/cancelacion`): venta ANULADA, entrada de anulación por cada
  línea con stock, nota de crédito y entrega CANCELADA. No procede si la entrega ya está ENTREGADA o CANCELADA.
- Emisor simulado (para pruebas): receptor con RUC que empieza en 2099 → RECHAZADO (código 2800);
  2088 → el proveedor no responde (queda PENDIENTE); cualquier otro → ACEPTADO.
  Existe un adaptador `EmisorPSE` (`EMISOR=pse`, `PSE_URL`, `PSE_TOKEN`) **sin probar** contra un proveedor real.
- PDF del comprobante generado con pdfkit.
- Redondeo de efectivo (RN-31, Ley 29571 art. 44; migración 005, columna `venta.redondeo`): solo en pagos EFECTIVO,
  hacia abajo al múltiplo de S/ 0.10. El total de la venta y del comprobante no cambia; el redondeo se guarda aparte
  (`redondeo`) y la API devuelve `totalCobrado = total - redondeo`. Yape y Plin cobran el monto exacto.
  Cómo reflejarlo dentro del comprobante electrónico (línea de redondeo) queda por confirmar con el proveedor (PSE).

**Producción e inventario**
- Cantidades de insumos con hasta 3 decimales (`Cantidad`, aritmética entera en milésimas).
- Un lote exige al menos un insumo; un insumo repetido en la lista se suma. Todo o nada (RN-19): si falta
  cualquier insumo no se registra nada y la respuesta lista todos los faltantes (`faltantes`).
- Fecha de elaboración: hoy (hora de Lima) por defecto y nunca futura; vencimiento ≥ elaboración (RN-18).
- Un lote registrado solo permite corregir sus **observaciones**; lo demás se corrige con un ajuste (RN-28).
- El stock de un insumo nace en 0 y no se edita en su CRUD: cambia solo por compra, ajuste o consumo.
- Compra (CU-12): solo de insumos y positiva. Ajuste: con signo, motivo obligatorio, entero si es producto,
  y el saldo nunca queda negativo.
- Límites por el esquema: nombre de insumo 60 caracteres, observaciones de lote y de movimiento 200.

**Usuarios y sesiones**
- Clave: 8 a 72 caracteres con letras y números (el informe solo dice "longitud mínima"; 72 es el límite útil de bcrypt).
- Nombre de usuario: único sin distinguir mayúsculas, 3 a 40 caracteres (letras, números, punto, guion, guion bajo),
  y **no cambia** después de creado (identidad estable en la auditoría).
- El administrador no puede cambiar su propio rol ni desactivarse (evita quedarse sin acceso).
- RN-29 aplicada a: cierre de sesión, desactivación, cambio de rol y restablecimiento de clave.
  Un cambio solo de nombre no cierra la sesión.
- Los empleados no cambian su propia clave: la restablece el administrador (como en CU-13).

**Dashboard**
- Periodos: día, semana (lunes a domingo) y mes, en hora de Lima. Con filtro por producto cuenta solo las
  líneas de ese producto. "Más vendidos" por unidades, sin el servicio ENVIO. `sinDatos` cubre el flujo A1.
- El stock bajo es el actual, no el del periodo.

## 3. Rutas y códigos
- **Rutas que no figuran en la Tabla 30 (verificar cada una):** `GET /ventas/:id`, `POST /ventas/:id/comprobante`,
  `GET /comprobantes/:id`, `POST /comprobantes/reenvio`, `GET /lotes/:id`, `GET /insumos/:id`, `GET /usuarios/:id`.
- Errores de validación responden **422**; regla de negocio y duplicados 409; sin permiso 403; sin sesión 401.
  Verificar que el informe use los mismos códigos.
- Formato de error: `{ error: { codigo, mensaje, accion, campo?, detalles?, idOperacion } }`, en español por
  catálogo de códigos (preparado para i18n).
- Roles: "Encargado de producción" del informe es `PRODUCCION` en el sistema. El administrador no registra
  ventas ni lotes (RN-22).

## 4. Limitaciones conocidas (conviene reconocerlas en el informe)
- Idempotencia, limitador de intentos de login y reintento de comprobantes viven en memoria del proceso:
  válidos para una sola instancia de la API.
- Emisión real de comprobantes no probada contra un proveedor (PSE/SUNAT).
- Sin pantallas todavía: hay una página provisional de acceso. Las pantallas son el Entregable 3.
- Consulta de RUC (ADR-031): solo RUC (el DNI es de RENIEC); el modo real con un servicio externo no se probó contra un proveedor.

## 5. Pruebas
- Automáticas: 130 (unitarias, de API con repositorios en memoria y de integración con PostgreSQL).
- Guiadas contra el sistema en marcha: 24 (ventas), 23 (comprobantes), 26 (producción), 31 (administración).

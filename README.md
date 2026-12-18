# El Establo de Yogurt — Backend (completo)

Base del sistema descrito en el informe (secciones 3 y 4): estructura por capas,
Docker, roles de base de datos, migraciones y formato de errores en español.
Incluye acceso, catálogo, clientes, ventas con kardex y entregas, comprobantes electrónicos con notas de crédito, insumos y lotes de producción, compras y ajustes, usuarios, dashboard y auditoría. Incluye las pantallas de pedidos y nueva venta (español e inglés). Las decisiones de diseño que van más allá del informe están en `docs/decisiones_para_informe.md`.

## Cómo ejecutarlo (Docker Desktop abierto)

1. Copie `.env.example` como `.env` y cambie las contraseñas. Para el acceso, defina también `JWT_SECRET` (32 caracteres o más) y el primer administrador (`ADMIN_USUARIO` y `ADMIN_CLAVE`).
2. En una terminal, dentro de esta carpeta:
   ```
   docker compose up --build
   ```
3. Espere a ver `El Establo de Yogurt escuchando en el puerto 3000`.
4. Abra http://localhost:3000/api/salud: debe mostrar `{"estado":"ok","baseDeDatos":"ok"}`.
   Y http://localhost:3000/ muestra una pantalla provisional de acceso: ingrese con `ADMIN_USUARIO` y `ADMIN_CLAVE`.
5. En pgAdmin: servidor `localhost`, puerto `5434`, base `establo`, usuario `establo_admin`
   (contraseña `DB_ADMIN_PASSWORD`). Deben verse las 15 tablas.

Para borrar todo y empezar de cero: `docker compose down -v`.

## Qué hace cada servicio
- **db**: PostgreSQL 16; al primer arranque crea los roles `establo_admin`, `establo_app` y `establo_lectura`.
- **migrate**: aplica `database/migrations/*.sql` con `establo_admin` y termina. No repite lo ya aplicado y rechaza migraciones modificadas.
- **app**: la API, con `establo_app` (sin permiso para crear ni borrar tablas).

## Pruebas (opcional, requiere Node 20.10 o superior)
```
npm install
npm run test:unit     # sin base de datos
npm test              # todas, un archivo a la vez (comparten la misma base); las de PostgreSQL se activan con las variables de abajo
```
Las pruebas con PostgreSQL se activan definiendo `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_NAME`, `TEST_DB_USER` (el administrador, `establo_admin`) y `TEST_DB_PASSWORD`. Con una base nueva (por ejemplo `docker compose up db` y `TEST_DB_PORT=5434`) deben pasar las 130.

## Pruebas guiadas contra el sistema en marcha
Con `docker compose up` corriendo, y en este orden:
```
docker compose exec app node scripts/cargar_datos_demo.js --reponer
docker compose exec app node scripts/probar_ventas.js          # 24 comprobaciones
docker compose exec app node scripts/probar_comprobantes.js    # 23
docker compose exec app node scripts/probar_produccion.js      # 26
docker compose exec app node scripts/probar_administracion.js  # 31
docker compose exec app node scripts/prueba_integradora.js antes   # S30: CP-01 a CP-04
# docker compose down (sin -v) y docker compose up; luego, con el id y total que imprimió «antes»:
docker compose exec app node scripts/prueba_integradora.js despues <id> <total>   # CP-05: la venta sigue
```
`--reponer` devuelve el stock al nivel inicial (por el kardex) para poder repetir las pruebas.

## Rutas: acceso, catálogo y ventas (todas bajo /api)
- Acceso: `POST /auth/login`, `POST /auth/logout`, `GET /auth/yo`.
- Categorías: `GET`, `POST`, `PUT /:id`, `DELETE /:id` (desactiva). Leer: todos los roles; modificar: administrador.
- Productos: `GET ?categoria= ?q=`, `GET /:id`, `POST`, `PUT /:id`, `DELETE /:id` (desactiva). Leer: todos los roles; modificar: administrador.
- Consulta de RUC (S31): `GET /consultas/ruc/:ruc` (administrador y vendedor) devuelve `nombre`, `direccion`, `estado`, `condicion` y, si ya existe, `clienteExistente`; no guarda nada. Por defecto es simulada (RUC de prueba: 20600000013, 20600000021, 20600000030, 20600000048 «NO HABIDO», 10123456781; el 20880000013 simula una fuente caída). Para un servicio real: `CONSULTA_RUC=http`, `CONSULTA_RUC_URL` (con `{ruc}`) y `CONSULTA_RUC_TOKEN` en `.env`. En Nueva venta, «Registrar un cliente nuevo» usa esta consulta. Ver `docs/ADR-031_consulta_ruc.md`.
- Clientes: `GET ?telefono= ?documento= ?q=`, `GET /:id`, `POST`, `PUT /:id` (administrador y vendedor); `DELETE /:id` desactiva (solo administrador).
- Para reactivar un registro desactivado: `PUT` con `"activo": true`.
- Ventas: `POST /ventas` (vendedor), `GET /ventas ?canal= ?estado= ?entrega= ?desde= ?hasta= ?limite=` y `GET /ventas/:id` (administrador, vendedor y producción), `PATCH /ventas/:id/entrega` con `{"estado":"EN_CAMINO"|"ENTREGADA"}` (vendedor).
  - Cuerpo de `POST /ventas`: `canal` (LOCAL, DELIVERY, MAYORISTA), `metodoPago` (EFECTIVO, YAPE, PLIN), `items` (`productoId`, `cantidad`), `clienteId` (obligatorio en delivery y mayorista), `entrega` (`direccion`, `referencia`, `horaProgramada`, `costoEnvio`; solo delivery).
  - Todo o nada: si un producto no alcanza no se registra la venta ni se descuenta ningún stock. Cada salida queda en el kardex con su saldo.
  - Doble clic: si se envía la cabecera `Idempotency-Key` (8 a 80 letras, números o guiones) y llega repetida, la venta se registra una sola vez y la segunda respuesta devuelve la misma venta (la clave se recuerda 15 minutos en memoria).
  - `POST /ventas` acepta además `tipoComprobante` (`BOLETA`, por defecto, o `FACTURA`). El comprobante se emite en la misma transacción de la venta; el envío al emisor va después y, si falla, la venta se conserva.
  - Redondeo de efectivo (RN-31): si `metodoPago` es EFECTIVO, el total a cobrar se redondea hacia abajo al múltiplo de S/ 0.10 (Ley 29571, art. 44). La venta y el comprobante conservan el `total` exacto; la respuesta agrega `redondeo` y `totalCobrado`. Yape y Plin cobran el monto exacto. La migración 005 agrega la columna.
- Cancelar un pedido delivery: `POST /ventas/:id/cancelacion` (vendedor). Anula la venta, devuelve el stock al kardex y emite la nota de crédito.
- Comprobantes: `GET /comprobantes ?tipo= ?estado= ?desde= ?hasta= ?venta=`, `GET /comprobantes/:id`, `GET /comprobantes/:id/pdf`, `POST /comprobantes/:id/reenvio`, `POST /comprobantes/reenvio` (todos los pendientes), `POST /comprobantes/:id/nota-credito` con `{"motivo":"ANULACION_OPERACION"|"ERROR_EN_RUC"|"DEVOLUCION_TOTAL"}` (administrador y vendedor). `POST /ventas/:id/comprobante` emite uno nuevo si el anterior fue rechazado o corregido con nota.
- Series: `GET /series[/:id]` (administrador y vendedor); `POST /series` y `PATCH /series/:id` con `{"activa":true|false}` (administrador). Se crean solas F001, B001, FC01 y BC01.

## Prueba guiada de la API (sin instalar nada)
Con el sistema en marcha (`docker compose up`), abra otra terminal en esta carpeta y ejecute:
```
docker compose exec app node scripts/probar_api.js
```
Muestra una lista de comprobaciones con ✔ o ✘. Usa el administrador del `.env` y deja los datos de prueba desactivados (prefijo `prueba_`). Se puede repetir las veces que se quiera. Al terminar cierra la sesión del administrador, así que en el navegador hay que volver a ingresar.

## Datos de demostración y prueba de ventas (etapa 5)
El administrador no registra ventas (solo el vendedor), así que hace falta un vendedor. Los datos de demostración se cargan **solo si usted lo pide** (no al arrancar) y se pueden repetir sin duplicar:
```
docker compose exec app node scripts/cargar_datos_demo.js
docker compose exec app node scripts/probar_ventas.js
```
El primero crea productos (con la botella de 1 L que descuenta 2 porciones), clientes, un distribuidor y los usuarios `vendedor` y `produccion` (clave `Demo-Establo-2026`, o la de `DEMO_CLAVE` en el `.env`). El stock entra por el kardex como un ajuste "Stock inicial de demostración". El segundo registra ventas de ejemplo y muestra ✔ o ✘.
Las ventas no se borran (son historial). Para volver a llenar el stock antes de repetir la prueba: `docker compose exec app node scripts/cargar_datos_demo.js --reponer`.
Antes de usar el sistema con datos reales, cambie o desactive esos usuarios de demostración.

## Comprobantes (etapa 6)
- **Emisor:** `EMISOR=simulado` (por defecto) numera y calcula sin enviar nada a la SUNAT. Para probar los flujos alternativos, el RUC del receptor decide la respuesta: empieza con `2099`, la SUNAT rechaza (código 2800); empieza con `2088`, el proveedor no responde y el comprobante queda pendiente. El cargador de demostración crea un cliente de cada tipo. `EMISOR=pse` deja listo el adaptador del proveedor real (`PSE_URL`, `PSE_TOKEN`); está sin probar contra un proveedor real.
- **Reintento automático:** cada `REENVIO_MINUTOS` (5 por defecto) el sistema reenvía los comprobantes pendientes. Una nota de crédito espera a que su comprobante original esté aceptado.
- **Datos de la empresa** que salen en el PDF: `EMPRESA_RUC`, `EMPRESA_NOMBRE`, `EMPRESA_DIRECCION` (ver `.env.example`). Mientras el emisor sea el simulado, el PDF avisa que no tiene validez tributaria.
- **Migración 003:** una venta puede tener varios comprobantes principales en el tiempo (si la SUNAT rechaza uno, se emite otro), pero solo uno vigente: no rechazado y sin nota de crédito. Se aplica sola con `docker compose up --build`.
- **Notas de crédito:** `ERROR_EN_RUC` (solo facturas) anula el comprobante y deja la venta; `ANULACION_OPERACION` y `DEVOLUCION_TOTAL` también anulan la venta y devuelven el stock.

Prueba guiada: `docker compose exec app node scripts/cargar_datos_demo.js --reponer` y luego `docker compose exec app node scripts/probar_comprobantes.js`.

## Producción e inventario (etapa 7a)
- Insumos: `GET /insumos ?q= ?inactivos=1`, `GET /insumos/:id`, `POST`, `PUT /:id`, `DELETE /:id` (desactiva). Administrador y producción. El stock **no se edita aquí**: nace en 0 y cambia solo por compras, ajustes y consumos (kardex, RN-28).
- Lotes: `POST /lotes` (solo producción) con `productoId`, `cantidadProducida`, `fechaElaboracion` (opcional, hoy por defecto), `fechaVencimiento`, `observaciones` y `consumos` (`insumoId`, `cantidadUsada` con hasta 3 decimales). Todo o nada: si un insumo no alcanza no se registra nada y la respuesta lista `faltantes`. `GET /lotes ?producto= ?desde= ?hasta=`, `GET /lotes/:id` (administrador y producción); `PATCH /lotes/:id` solo corrige observaciones (producción).
- Inventario: `GET /inventario/productos ?categoria= ?q= ?alerta=1` (todos los roles), `GET /inventario/insumos ?q= ?alerta=1` y `GET /inventario/kardex ?producto= | ?insumo= ?desde= ?hasta= ?limite=` (administrador y producción).
- Compras y ajustes (CU-12, solo administrador): `POST /inventario/movimientos` con `{"tipo":"COMPRA"|"AJUSTE","insumoId"|"productoId","cantidad","observacion"}`. La compra es solo de insumos y positiva; el ajuste lleva signo y motivo obligatorio; el saldo nunca queda negativo.
- Prueba guiada: `docker compose exec app node scripts/cargar_datos_demo.js --reponer` y luego `docker compose exec app node scripts/probar_produccion.js` (26 comprobaciones).

## Usuarios, dashboard y auditoría (etapa 7b)
- Usuarios (CU-13, solo administrador): `GET /usuarios ?q= ?rol= ?activo=1|0`, `GET /usuarios/:id`, `POST /usuarios` (`nombre`, `nombreUsuario`, `clave`, `rol`), `PUT /usuarios/:id` (`nombre`, `rol`, `activo`), `POST /usuarios/:id/clave` (`clave`). La clave lleva de 8 a 72 caracteres con letras y números; el nombre de usuario no se repite (sin distinguir mayúsculas) y no cambia. Cambiar el rol, la clave o desactivar a un usuario cierra sus sesiones abiertas (RN-29). El administrador no puede cambiar su propio rol ni desactivarse.
- Dashboard: `GET /dashboard/resumen ?periodo=dia|semana|mes ?fecha=AAAA-MM-DD ?canal= ?producto=` (administrador): total vendido, número de ventas, ticket promedio, ventas por canal, más vendidos y stock bajo; las ventas anuladas no cuentan (RN-17); `sinDatos: true` si el periodo no tiene ventas. `GET /dashboard/alertas-stock` (administrador y producción): productos e insumos en el mínimo o por debajo.
- Auditoría: `GET /auditoria ?tabla= ?operacion= ?usuario= ?registro= ?desde= ?hasta= ?limite= ?antesDe=` (administrador). Cada evento trae quién, con qué rol, cuándo y los datos; en las tablas usuario, producto y serie_comprobante, `datos._cambios` lista qué columnas cambiaron (la clave nunca se copia). La migración 004 agrega esa auditoría.
- Prueba guiada: `docker compose exec app node scripts/cargar_datos_demo.js --reponer`, luego `scripts/probar_ventas.js` (para que haya ventas del día) y `scripts/probar_administracion.js` (31 comprobaciones).

## Interfaz web (frontend)

Aplicación web adaptable (HTML, CSS y módulos ES, sin framework) servida por el mismo contenedor en `http://localhost:3000`.
Pantallas: inicio de sesión, bandeja de pedidos (con detalle), nueva venta y detalle de venta con cambio de estado de entrega.
- Idiomas: es-PE y en-US (selector en el encabezado); fechas y moneda con `Intl`.
- Diseño adaptable probado a 320, 390, 768 y 1280 px; accesibilidad WCAG 2.2 AA (teclado, etiquetas, resumen de errores, objetivos de 44 px).
- Probar en el celular: misma red Wi-Fi, `http://<IP-de-la-PC>:3000`. En el emulador de Android Studio: `http://10.0.2.2:3000`.
- Después de actualizar: `docker compose up --build` (reconstruye la imagen con el frontend nuevo).

## Configuración por perfil, contratos y errores (sesiones 25 y 26)
- `APP_ENV` elige el perfil: `dev` (por defecto), `test` o `prod`. Cada perfil tiene reglas propias (por ejemplo, en `prod` el emisor debe ser `pse` con `PSE_URL` en https, el secreto JWT no puede ser el de ejemplo y no se define `DEMO_CLAVE`; en `test` el emisor es simulado y sin reintento automático). Si algo no cumple, la aplicación no arranca y lista **todos** los problemas juntos, sin mostrar secretos. `NODE_ENV` queda para las librerías de Node y no decide estas reglas. Las variables están en `.env.example`.
- Al arrancar se verifica que cada pieza cumpla el contrato que el núcleo espera (`backend/src/core/domain/interfaces/contratos.js`).
- Los errores usan el formato RFC 9457 (`application/problem+json`: `type`, `title`, `status`, `detail`, `instance`) y conservan el objeto `error` que usa el navegador. El mismo `idOperacion` aparece en la cabecera `X-Id-Operacion` y en el registro del servidor.
- `POST /ventas` con `Idempotency-Key`: la clave se guarda en PostgreSQL (tabla `idempotencia`, migración 006). Misma clave y mismos datos: una sola venta y la respuesta se repite (200 con `Idempotent-Replay: true`). Misma clave con otros datos: 409 `OPERACION_DUPLICADA`. Si la primera solicitud sigue en curso: 409 `OPERACION_EN_CURSO`.

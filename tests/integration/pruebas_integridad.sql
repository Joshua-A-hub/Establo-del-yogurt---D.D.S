-- ============================================================================
--  Pruebas de integridad del esquema (se ejecutan tras datos_prueba.sql)
--  Cada bloque comprueba que el motor RECHAZA un dato invalido o ACEPTA uno
--  valido. Si una prueba no se comporta como se espera, se lanza una excepcion.
-- ============================================================================

-- Funcion auxiliar: ejecuta una sentencia y exige que falle.
CREATE OR REPLACE FUNCTION pg_temp.debe_fallar(p_nombre text, p_sql text) RETURNS void AS $$
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'OK  (rechazado) %: %', p_nombre, SQLERRM;
        RETURN;
    END;
    RAISE EXCEPTION 'FALLO: % debia ser rechazado y se acepto', p_nombre;
END;
$$ LANGUAGE plpgsql;

-- ---- Rol y usuario ---------------------------------------------------------
SELECT pg_temp.debe_fallar('rol duplicado',
  $$INSERT INTO rol (nombre) VALUES ('VENDEDOR')$$);
SELECT pg_temp.debe_fallar('usuario con rol inexistente',
  $$INSERT INTO usuario (nombre, nombre_usuario, clave_hash, rol_id) VALUES ('X','x1',repeat('x',60),9999)$$);
SELECT pg_temp.debe_fallar('usuario sin rol',
  $$INSERT INTO usuario (nombre, nombre_usuario, clave_hash) VALUES ('X','x2',repeat('x',60))$$);
SELECT pg_temp.debe_fallar('borrar un rol en uso',
  $$DELETE FROM rol WHERE nombre = 'ADMINISTRADOR'$$);

-- ---- Cliente --------------------------------------------------------------
SELECT pg_temp.debe_fallar('DNI de 7 digitos',
  $$INSERT INTO cliente (tipo_documento, numero_documento, nombre) VALUES ('DNI','1234567','X')$$);
SELECT pg_temp.debe_fallar('RUC que no empieza en 10/15/16/17/20',
  $$INSERT INTO cliente (tipo_documento, numero_documento, nombre) VALUES ('RUC','30000000001','X')$$);
SELECT pg_temp.debe_fallar('SIN_DOC con numero',
  $$INSERT INTO cliente (tipo_documento, numero_documento, nombre) VALUES ('SIN_DOC','12345678','X')$$);
SELECT pg_temp.debe_fallar('documento duplicado',
  $$INSERT INTO cliente (tipo_documento, numero_documento, nombre) VALUES ('DNI','12345678','Otro')$$);
SELECT pg_temp.debe_fallar('distribuidor sin documento',
  $$INSERT INTO cliente (tipo, nombre) VALUES ('DISTRIBUIDOR','Sin doc')$$);
SELECT pg_temp.debe_fallar('correo invalido',
  $$INSERT INTO cliente (nombre, correo) VALUES ('X','no-es-correo')$$);

-- ---- Venta + comprobantes --------------------------------------------------
BEGIN;
SET LOCAL app.usuario_id = '2';

-- Venta mayorista a la bodega con RUC (cliente 2): 10 vasos de fresa a 7.50 = 75.00
INSERT INTO venta (canal, metodo_pago, total, cliente_id, usuario_id)
VALUES ('MAYORISTA', 'EFECTIVO', 75.00, 2, 2);
INSERT INTO detalle_venta (venta_id, producto_id, cantidad, precio_aplicado, subtotal)
VALUES (1, 1, 10, 7.50, 75.00);
UPDATE producto SET stock = stock - 10 WHERE id = 1;
INSERT INTO movimiento_inventario (tipo, producto_id, cantidad, saldo, venta_id, usuario_id)
VALUES ('SALIDA_VENTA', 1, -10, 30, 1, 2);

-- Factura: correlativo tomado de la serie con bloqueo de fila
WITH s AS (UPDATE serie_comprobante SET ultimo_correlativo = ultimo_correlativo + 1
           WHERE serie = 'F001' RETURNING id, ultimo_correlativo)
INSERT INTO comprobante (venta_id, serie_id, correlativo, receptor_tipo_documento,
                         receptor_numero_documento, receptor_nombre,
                         op_gravada, igv, total, usuario_id)
SELECT 1, s.id, s.ultimo_correlativo, 'RUC', '20000000001', 'Bodega Demo S.A.C.',
       63.56, 11.44, 75.00, 2 FROM s;
COMMIT;

SELECT 'factura emitida' AS prueba, s.serie || '-' || lpad(c.correlativo::text, 8, '0') AS numero,
       c.total, c.estado_sunat
FROM comprobante c JOIN serie_comprobante s ON s.id = c.serie_id;

SELECT pg_temp.debe_fallar('segunda factura para la misma venta',
  $$INSERT INTO comprobante (venta_id, serie_id, correlativo, receptor_tipo_documento, receptor_numero_documento, receptor_nombre, op_gravada, igv, total, usuario_id)
    VALUES (1, 1, 2, 'RUC', '20000000001', 'X', 63.56, 11.44, 75.00, 2)$$);
SELECT pg_temp.debe_fallar('total distinto de la suma',
  $$INSERT INTO comprobante (venta_id, serie_id, correlativo, receptor_tipo_documento, receptor_numero_documento, receptor_nombre, op_gravada, igv, total, usuario_id)
    VALUES (1, 2, 1, 'DNI', '12345678', 'X', 10, 1.8, 99, 2)$$);
SELECT pg_temp.debe_fallar('correlativo repetido en la serie',
  $$INSERT INTO comprobante (venta_id, serie_id, correlativo, receptor_tipo_documento, receptor_numero_documento, receptor_nombre, op_gravada, igv, total, usuario_id)
    VALUES (1, 1, 1, 'RUC', '20000000001', 'X', 63.56, 11.44, 75.00, 2)$$);

-- Venta a cliente con solo DNI (cliente 3): factura no permitida, boleta si
INSERT INTO venta (canal, metodo_pago, total, cliente_id, usuario_id)
VALUES ('MAYORISTA', 'YAPE', 65.00, 3, 2);
SELECT pg_temp.debe_fallar('factura a receptor con DNI',
  $$INSERT INTO comprobante (venta_id, serie_id, correlativo, receptor_tipo_documento, receptor_numero_documento, receptor_nombre, op_gravada, igv, total, usuario_id)
    VALUES (2, 1, 2, 'DNI', '12345678', 'Maria Demo', 55.08, 9.92, 65.00, 2)$$);
INSERT INTO comprobante (venta_id, serie_id, correlativo, receptor_tipo_documento, receptor_numero_documento, receptor_nombre, op_gravada, igv, total, usuario_id)
VALUES (2, 2, 1, 'DNI', '12345678', 'Maria Demo', 55.08, 9.92, 65.00, 2);
SELECT 'boleta a DNI emitida' AS prueba;

-- Boleta mayor a S/ 700 sin identificar al receptor
INSERT INTO venta (canal, metodo_pago, total, usuario_id) VALUES ('LOCAL', 'EFECTIVO', 750.00, 2);
SELECT pg_temp.debe_fallar('boleta > 700 sin documento',
  $$INSERT INTO comprobante (venta_id, serie_id, correlativo, op_gravada, igv, total, usuario_id)
    VALUES (3, 2, 2, 635.59, 114.41, 750.00, 2)$$);
-- Boleta <= 700 a "clientes varios"
INSERT INTO venta (canal, metodo_pago, total, usuario_id) VALUES ('LOCAL', 'EFECTIVO', 16.00, 2);
INSERT INTO comprobante (venta_id, serie_id, correlativo, op_gravada, igv, total, usuario_id)
VALUES (4, 2, 2, 13.56, 2.44, 16.00, 2);
SELECT 'boleta a clientes varios emitida' AS prueba;

-- ---- Nota de credito --------------------------------------------------------
SELECT pg_temp.debe_fallar('nota de credito sin referencia',
  $$INSERT INTO comprobante (venta_id, serie_id, correlativo, receptor_tipo_documento, receptor_numero_documento, receptor_nombre, op_gravada, igv, total, usuario_id)
    VALUES (1, 3, 1, 'RUC', '20000000001', 'X', 63.56, 11.44, 75.00, 2)$$);
INSERT INTO comprobante (venta_id, serie_id, correlativo, receptor_tipo_documento, receptor_numero_documento, receptor_nombre,
                         op_gravada, igv, total, comprobante_ref_id, motivo_nota, usuario_id)
VALUES (1, 3, 1, 'RUC', '20000000001', 'Bodega Demo S.A.C.', 63.56, 11.44, 75.00, 1, 'ANULACION_OPERACION', 2);
SELECT 'nota de credito emitida' AS prueba;
SELECT pg_temp.debe_fallar('segunda nota para el mismo comprobante',
  $$INSERT INTO comprobante (venta_id, serie_id, correlativo, receptor_tipo_documento, receptor_numero_documento, receptor_nombre, op_gravada, igv, total, comprobante_ref_id, motivo_nota, usuario_id)
    VALUES (1, 3, 2, 'RUC', '20000000001', 'X', 63.56, 11.44, 75.00, 1, 'ANULACION_OPERACION', 2)$$);

-- ---- Kardex -----------------------------------------------------------------
SELECT pg_temp.debe_fallar('movimiento sin item',
  $$INSERT INTO movimiento_inventario (tipo, cantidad, saldo, usuario_id) VALUES ('AJUSTE', 1, 1, 2)$$);
SELECT pg_temp.debe_fallar('movimiento con producto e insumo',
  $$INSERT INTO movimiento_inventario (tipo, producto_id, insumo_id, cantidad, saldo, usuario_id) VALUES ('AJUSTE', 1, 1, 1, 1, 2)$$);
SELECT pg_temp.debe_fallar('salida de venta con cantidad positiva',
  $$INSERT INTO movimiento_inventario (tipo, producto_id, cantidad, saldo, usuario_id) VALUES ('SALIDA_VENTA', 1, 5, 35, 2)$$);
SELECT pg_temp.debe_fallar('consumo de un producto (debe ser insumo)',
  $$INSERT INTO movimiento_inventario (tipo, producto_id, cantidad, saldo, usuario_id) VALUES ('SALIDA_CONSUMO', 1, -5, 25, 2)$$);

-- Restitucion de stock por la anulacion
INSERT INTO movimiento_inventario (tipo, producto_id, cantidad, saldo, venta_id, usuario_id)
VALUES ('ENTRADA_ANULACION', 1, 10, 40, 1, 2);

-- ---- Auditoria --------------------------------------------------------------
UPDATE entrega SET estado = estado WHERE false;   -- no hay entregas aun
INSERT INTO entrega (venta_id, direccion) VALUES (4, 'Jr. Ejemplo 123');
UPDATE entrega SET estado = 'EN_CAMINO' WHERE venta_id = 4;   -- dispara auditoria sobre una tabla sin columna id
SELECT 'auditoria' AS prueba, tabla, registro_id, operacion FROM auditoria ORDER BY id;
-- La auditoria guarda el rol con el que actuaba el usuario.
BEGIN;
SET LOCAL app.usuario_id = '2';
UPDATE entrega SET estado = 'ENTREGADA' WHERE venta_id = 4;
SELECT 'auditoria con rol' AS prueba, a.usuario_id, r.nombre AS rol
FROM auditoria a JOIN rol r ON r.id = a.rol_id ORDER BY a.id DESC LIMIT 1;
ROLLBACK;

-- ---- Coherencia del kardex con el stock ------------------------------------
SELECT p.codigo, p.stock,
       (SELECT saldo FROM movimiento_inventario m WHERE m.producto_id = p.id ORDER BY id DESC LIMIT 1) AS saldo_kardex
FROM producto p WHERE p.id = 1;

SELECT * FROM v_kardex;
SELECT * FROM v_comprobantes_pendientes;

-- ---- Reglas agregadas en la revision del diseno (RN-04, RN-05, RN-29, RN-30) --
SELECT pg_temp.debe_fallar('usuario con version de sesion negativa',
  $$INSERT INTO usuario (nombre, nombre_usuario, clave_hash, rol_id, version_sesion) VALUES ('X','x3',repeat('x',60),1,-1)$$);
SELECT pg_temp.debe_fallar('producto con 0 unidades por venta',
  $$INSERT INTO producto (codigo, nombre, presentacion, categoria_id, precio_unitario, unidades_por_venta) VALUES ('X-0','X','x',1,1,0)$$);
SELECT pg_temp.debe_fallar('venta delivery sin cliente',
  $$INSERT INTO venta (canal, metodo_pago, total, usuario_id) VALUES ('DELIVERY','EFECTIVO',10,2)$$);
SELECT pg_temp.debe_fallar('venta mayorista a un cliente final',
  $$INSERT INTO venta (canal, metodo_pago, total, cliente_id, usuario_id) VALUES ('MAYORISTA','EFECTIVO',10,1,2)$$);

SELECT pg_temp.debe_fallar('salida de venta sin venta de referencia',
  $$INSERT INTO movimiento_inventario (tipo, producto_id, cantidad, saldo, usuario_id) VALUES ('SALIDA_VENTA',1,-1,5,2)$$);
SELECT pg_temp.debe_fallar('ajuste sin observacion',
  $$INSERT INTO movimiento_inventario (tipo, producto_id, cantidad, saldo, usuario_id) VALUES ('AJUSTE',1,-1,5,2)$$);

-- ---- Casos validos del catalogo -------------------------------------------
SELECT 'botella de 1 L descuenta 2 porciones' AS prueba, codigo, unidades_por_venta
FROM producto WHERE codigo = 'YOG-NAT-1000';
SELECT 'ENVIO es un servicio sin stock' AS prueba, codigo, controla_stock, afectacion_igv
FROM producto WHERE codigo = 'ENVIO';

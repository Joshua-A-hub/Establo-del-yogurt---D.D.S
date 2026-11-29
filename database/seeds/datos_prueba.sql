-- ============================================================================
--  El Establo de Yogurt - Datos de prueba (solo para desarrollo y demostracion)
--  Archivo: datos_prueba.sql
--  Todos los documentos, nombres y claves son ficticios. No ejecutar en
--  produccion. Los hash de clave son marcadores de posicion (60 caracteres).
-- ============================================================================
BEGIN;

INSERT INTO usuario (nombre, nombre_usuario, clave_hash, rol_id)
SELECT v.nombre, v.nombre_usuario, repeat('x', 60), r.id
FROM (VALUES ('Propietario Demo', 'admin',      'ADMINISTRADOR'),
             ('Vendedor Demo',    'vendedor',   'VENDEDOR'),
             ('Produccion Demo',  'produccion', 'PRODUCCION')) AS v(nombre, nombre_usuario, rol)
JOIN rol r ON r.nombre = v.rol;

INSERT INTO categoria (nombre, descripcion) VALUES
 ('Yogures', 'Yogur natural y de sabores'),
 ('Ensaladas', 'Ensalada de frutas'),
 ('Griego y kefir', 'Yogur griego, kefir y ensaladas con ellos'),
 ('Complementos', 'Leche asada, miel, galletas, cereales, agua');

INSERT INTO producto (codigo, nombre, presentacion, categoria_id, precio_unitario, precio_mayorista, stock, stock_minimo) VALUES
 ('YOG-FRE-500', 'Yogur de fresa',    'vaso 500 ml', 1, 8.00, 7.50, 40, 10),
 ('YOG-NAT-500', 'Yogur natural',     'vaso 500 ml', 1, 7.00, 6.50, 30, 10),
 ('ENS-FRU-GDE', 'Ensalada de frutas','vaso grande', 2, 6.00, NULL, 20, 5);

-- Botella de un litro: descuenta dos porciones de 500 ml (RN-30)
INSERT INTO producto (codigo, nombre, presentacion, categoria_id, precio_unitario, precio_mayorista,
                      unidades_por_venta, stock, stock_minimo) VALUES
 ('YOG-NAT-1000', 'Yogur natural', 'botella 1 L', 1, 13.00, 12.00, 2, 30, 10);

-- Producto de servicio: el costo de envio se factura como una linea gravada (no mueve stock)
INSERT INTO producto (codigo, nombre, presentacion, categoria_id, precio_unitario, controla_stock) VALUES
 ('ENVIO', 'Servicio de delivery', 'servicio', 4, 1.00, FALSE);

INSERT INTO insumo (nombre, unidad_medida, stock, stock_minimo) VALUES
 ('Leche', 'litro', 200.000, 50.000),
 ('Fresa', 'kilogramo', 20.000, 5.000),
 ('Azucar', 'kilogramo', 30.000, 5.000);

INSERT INTO serie_comprobante (tipo_comprobante, serie) VALUES
 ('FACTURA', 'F001'), ('BOLETA', 'B001'),
 ('NOTA_CREDITO', 'FC01'), ('NOTA_CREDITO', 'BC01');

INSERT INTO cliente (tipo, tipo_documento, numero_documento, nombre, telefono, direccion) VALUES
 ('FINAL',        'SIN_DOC', NULL,          'Cliente de delivery', '987654321', 'Jr. Ejemplo 123'),
 ('DISTRIBUIDOR', 'RUC',     '20000000001', 'Bodega Demo S.A.C.',  '912345678', 'Av. Demo 456'),
 ('DISTRIBUIDOR', 'DNI',     '12345678',    'Maria Demo (bodega)', '923456789', 'Av. Demo 789');

COMMIT;

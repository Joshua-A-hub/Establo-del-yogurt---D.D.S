-- ============================================================================
--  El Establo de Yogurt - Sistema de gestion
--  Modelo relacional v2 (PostgreSQL 16) - con facturacion electronica
--  Archivo: modelo_relacional.sql
--
--  Como usarlo en pgAdmin:
--    1. Crear la base de datos:  CREATE DATABASE establo_yogurt;
--    2. Conectarse a esa base.
--    3. Query Tool > abrir archivo > modelo_relacional.sql > ejecutar (F5).
--    4. Ejecutar despues auditoria.sql.
--  El script se ejecuta sobre una base vacia (migracion 001).
--
--  Cambios respecto de la v1:
--    * cliente: se identifica por tipo y numero de documento (DNI, RUC, CE).
--    * producto y detalle_venta: afectacion al IGV.
--    * nuevas tablas: serie_comprobante, comprobante (factura, boleta y nota
--      de credito) y movimiento_inventario (kardex).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Tipos enumerados
-- ----------------------------------------------------------------------------
CREATE TYPE canal_venta         AS ENUM ('LOCAL', 'DELIVERY', 'MAYORISTA');
CREATE TYPE estado_venta        AS ENUM ('REGISTRADA', 'ANULADA');
CREATE TYPE metodo_pago         AS ENUM ('EFECTIVO', 'YAPE', 'PLIN');
CREATE TYPE estado_entrega      AS ENUM ('PENDIENTE', 'EN_CAMINO', 'ENTREGADA', 'CANCELADA');
CREATE TYPE tipo_cliente        AS ENUM ('FINAL', 'DISTRIBUIDOR');
CREATE TYPE tipo_documento      AS ENUM ('DNI', 'RUC', 'CE', 'SIN_DOC');
CREATE TYPE afectacion_igv      AS ENUM ('GRAVADO', 'EXONERADO', 'INAFECTO');
CREATE TYPE tipo_comprobante    AS ENUM ('FACTURA', 'BOLETA', 'NOTA_CREDITO');
CREATE TYPE estado_sunat        AS ENUM ('PENDIENTE', 'ACEPTADO', 'RECHAZADO');
CREATE TYPE motivo_nota_credito AS ENUM ('ANULACION_OPERACION', 'ERROR_EN_RUC', 'DEVOLUCION_TOTAL');
CREATE TYPE tipo_movimiento     AS ENUM ('ENTRADA_PRODUCCION', 'SALIDA_VENTA', 'ENTRADA_ANULACION',
                                         'SALIDA_CONSUMO', 'ENTRADA_COMPRA', 'AJUSTE');
CREATE TYPE operacion_auditoria AS ENUM ('INSERT', 'UPDATE', 'DELETE');

-- ----------------------------------------------------------------------------
-- 2. Usuarios, categorias, productos e insumos
-- ----------------------------------------------------------------------------
CREATE TABLE rol (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre      VARCHAR(30)  NOT NULL UNIQUE,
    descripcion VARCHAR(200),
    activo      BOOLEAN      NOT NULL DEFAULT TRUE
);

INSERT INTO rol (nombre, descripcion) VALUES
 ('ADMINISTRADOR', 'Propietario o administrador: acceso a todas las operaciones'),
 ('VENDEDOR',      'Registra ventas, pedidos delivery, clientes y comprobantes'),
 ('PRODUCCION',    'Registra lotes de produccion, consumo de insumos y kardex');

CREATE TABLE usuario (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre         VARCHAR(80)  NOT NULL,
    nombre_usuario VARCHAR(40)  NOT NULL UNIQUE,
    clave_hash     VARCHAR(255) NOT NULL,   -- bcrypt hoy; admite Argon2
    rol_id         BIGINT       NOT NULL REFERENCES rol (id) ON DELETE RESTRICT,
    activo         BOOLEAN      NOT NULL DEFAULT TRUE,
    version_sesion INTEGER      NOT NULL DEFAULT 0 CHECK (version_sesion >= 0)  -- RN-29
);

CREATE TABLE categoria (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre      VARCHAR(60)  NOT NULL UNIQUE,
    descripcion VARCHAR(200),
    activo      BOOLEAN      NOT NULL DEFAULT TRUE
);

CREATE TABLE producto (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    codigo           VARCHAR(20)    NOT NULL UNIQUE,
    nombre           VARCHAR(80)    NOT NULL,
    presentacion     VARCHAR(40)    NOT NULL,
    categoria_id     BIGINT         NOT NULL REFERENCES categoria (id) ON DELETE RESTRICT,
    precio_unitario  NUMERIC(10,2)  NOT NULL CHECK (precio_unitario > 0),
    precio_mayorista NUMERIC(10,2)  CHECK (precio_mayorista > 0),
    afectacion_igv   afectacion_igv NOT NULL DEFAULT 'GRAVADO',
    unidades_por_venta INTEGER      NOT NULL DEFAULT 1 CHECK (unidades_por_venta > 0),  -- RN-30
    controla_stock   BOOLEAN        NOT NULL DEFAULT TRUE,   -- FALSE en el servicio ENVIO
    stock            INTEGER        NOT NULL DEFAULT 0 CHECK (stock >= 0),
    stock_minimo     INTEGER        NOT NULL DEFAULT 0 CHECK (stock_minimo >= 0),
    activo           BOOLEAN        NOT NULL DEFAULT TRUE,
    CONSTRAINT producto_precio_mayorista_coherente
        CHECK (precio_mayorista IS NULL OR precio_mayorista <= precio_unitario)
);

CREATE TABLE insumo (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre        VARCHAR(60)   NOT NULL,
    unidad_medida VARCHAR(20)   NOT NULL,
    stock         NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (stock >= 0),
    stock_minimo  NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (stock_minimo >= 0),
    activo        BOOLEAN       NOT NULL DEFAULT TRUE
);

-- ----------------------------------------------------------------------------
-- 3. Clientes, ventas y entregas
-- ----------------------------------------------------------------------------
CREATE TABLE cliente (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tipo             tipo_cliente   NOT NULL DEFAULT 'FINAL',
    tipo_documento   tipo_documento NOT NULL DEFAULT 'SIN_DOC',
    numero_documento VARCHAR(15),
    nombre           VARCHAR(150)   NOT NULL,   -- nombre o razon social
    telefono         VARCHAR(15)    CHECK (telefono ~ '^[0-9]{6,15}$'),
    direccion        VARCHAR(150),
    correo           VARCHAR(100)   CHECK (correo ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
    activo           BOOLEAN        NOT NULL DEFAULT TRUE,
    CONSTRAINT cliente_documento_formato CHECK (
           (tipo_documento = 'SIN_DOC' AND numero_documento IS NULL)
        OR (tipo_documento = 'DNI' AND numero_documento ~ '^[0-9]{8}$')
        OR (tipo_documento = 'RUC' AND numero_documento ~ '^(10|15|16|17|20)[0-9]{9}$')
        OR (tipo_documento = 'CE'  AND numero_documento ~ '^[A-Z0-9]{9,12}$')),
    CONSTRAINT cliente_distribuidor_con_documento
        CHECK (tipo = 'FINAL' OR tipo_documento <> 'SIN_DOC'),
    CONSTRAINT cliente_documento_unico UNIQUE (tipo_documento, numero_documento)
);

CREATE TABLE venta (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    fecha_hora  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    canal       canal_venta   NOT NULL,
    metodo_pago metodo_pago   NOT NULL,
    estado      estado_venta  NOT NULL DEFAULT 'REGISTRADA',
    total       NUMERIC(10,2) NOT NULL CHECK (total >= 0),
    cliente_id  BIGINT REFERENCES cliente (id) ON DELETE RESTRICT,
    usuario_id  BIGINT        NOT NULL REFERENCES usuario (id) ON DELETE RESTRICT,
    -- RN-03, RN-04 y RN-05: solo la venta en local puede ser anonima
    CONSTRAINT venta_cliente_obligatorio
        CHECK (canal = 'LOCAL' OR cliente_id IS NOT NULL)
);

-- RN-05: la venta mayorista solo se registra a un cliente distribuidor
CREATE FUNCTION validar_venta_mayorista() RETURNS trigger AS $$
BEGIN
    IF NEW.canal = 'MAYORISTA' AND NOT EXISTS (
           SELECT 1 FROM cliente WHERE id = NEW.cliente_id AND tipo = 'DISTRIBUIDOR') THEN
        RAISE EXCEPTION 'La venta mayorista requiere un cliente distribuidor';
    END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER venta_mayorista_distribuidor
    BEFORE INSERT OR UPDATE ON venta
    FOR EACH ROW EXECUTE FUNCTION validar_venta_mayorista();

CREATE TABLE detalle_venta (
    venta_id        BIGINT         NOT NULL REFERENCES venta (id)    ON DELETE CASCADE,
    producto_id     BIGINT         NOT NULL REFERENCES producto (id) ON DELETE RESTRICT,
    cantidad        INTEGER        NOT NULL CHECK (cantidad > 0),
    precio_aplicado NUMERIC(10,2)  NOT NULL CHECK (precio_aplicado > 0),
    afectacion_igv  afectacion_igv NOT NULL DEFAULT 'GRAVADO',
    subtotal        NUMERIC(10,2)  NOT NULL CHECK (subtotal >= 0),
    PRIMARY KEY (venta_id, producto_id),
    CONSTRAINT detalle_subtotal_coherente
        CHECK (subtotal = cantidad * precio_aplicado)
);

CREATE TABLE entrega (
    venta_id        BIGINT PRIMARY KEY REFERENCES venta (id) ON DELETE CASCADE,
    direccion       VARCHAR(150)   NOT NULL,
    referencia      VARCHAR(120),
    hora_programada TIMESTAMPTZ,
    costo_envio     NUMERIC(10,2)  NOT NULL DEFAULT 0 CHECK (costo_envio >= 0),
    estado          estado_entrega NOT NULL DEFAULT 'PENDIENTE'
);

-- ----------------------------------------------------------------------------
-- 4. Facturacion electronica (SUNAT)
--    El tipo de comprobante lo determina la serie; la nota de credito es un
--    comprobante que referencia al que modifica (comprobante_ref_id).
-- ----------------------------------------------------------------------------
CREATE TABLE serie_comprobante (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tipo_comprobante   tipo_comprobante NOT NULL,
    serie              CHAR(4)          NOT NULL UNIQUE,
    ultimo_correlativo INTEGER          NOT NULL DEFAULT 0 CHECK (ultimo_correlativo >= 0),
    activa             BOOLEAN          NOT NULL DEFAULT TRUE,
    CONSTRAINT serie_formato_por_tipo CHECK (
           (tipo_comprobante = 'FACTURA'      AND serie ~ '^F[A-Z0-9]{3}$')
        OR (tipo_comprobante = 'BOLETA'       AND serie ~ '^B[A-Z0-9]{3}$')
        OR (tipo_comprobante = 'NOTA_CREDITO' AND serie ~ '^(FC|BC)[A-Z0-9]{2}$'))
);

CREATE TABLE comprobante (
    id                        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    venta_id                  BIGINT         NOT NULL REFERENCES venta (id) ON DELETE RESTRICT,
    serie_id                  BIGINT         NOT NULL REFERENCES serie_comprobante (id) ON DELETE RESTRICT,
    correlativo               INTEGER        NOT NULL CHECK (correlativo > 0),
    fecha_emision             TIMESTAMPTZ    NOT NULL DEFAULT now(),
    moneda                    CHAR(3)        NOT NULL DEFAULT 'PEN' CHECK (moneda = 'PEN'),
    receptor_tipo_documento   tipo_documento NOT NULL DEFAULT 'SIN_DOC',
    receptor_numero_documento VARCHAR(15),
    receptor_nombre           VARCHAR(150)   NOT NULL DEFAULT 'CLIENTES VARIOS',
    receptor_direccion        VARCHAR(150),
    tasa_igv                  NUMERIC(5,2)   NOT NULL DEFAULT 18.00 CHECK (tasa_igv >= 0),
    op_gravada                NUMERIC(10,2)  NOT NULL DEFAULT 0 CHECK (op_gravada >= 0),
    op_exonerada              NUMERIC(10,2)  NOT NULL DEFAULT 0 CHECK (op_exonerada >= 0),
    op_inafecta               NUMERIC(10,2)  NOT NULL DEFAULT 0 CHECK (op_inafecta >= 0),
    igv                       NUMERIC(10,2)  NOT NULL DEFAULT 0 CHECK (igv >= 0),
    total                     NUMERIC(10,2)  NOT NULL CHECK (total >= 0),
    estado_sunat              estado_sunat   NOT NULL DEFAULT 'PENDIENTE',
    codigo_respuesta          VARCHAR(10),
    mensaje_sunat             VARCHAR(250),
    hash_cpe                  VARCHAR(64),
    url_pdf                   VARCHAR(250),
    url_xml                   VARCHAR(250),
    intentos_envio            SMALLINT       NOT NULL DEFAULT 0 CHECK (intentos_envio >= 0),
    comprobante_ref_id        BIGINT REFERENCES comprobante (id) ON DELETE RESTRICT,
    motivo_nota               motivo_nota_credito,
    usuario_id                BIGINT         NOT NULL REFERENCES usuario (id) ON DELETE RESTRICT,
    CONSTRAINT comprobante_serie_correlativo_unico UNIQUE (serie_id, correlativo),
    CONSTRAINT comprobante_total_coherente
        CHECK (total = op_gravada + op_exonerada + op_inafecta + igv),
    CONSTRAINT comprobante_receptor_documento
        CHECK ((receptor_tipo_documento = 'SIN_DOC') = (receptor_numero_documento IS NULL)),
    CONSTRAINT comprobante_nota_con_referencia
        CHECK ((comprobante_ref_id IS NULL) = (motivo_nota IS NULL))
);

-- Un solo comprobante de venta (factura o boleta) por venta, y una sola nota
-- de credito por comprobante modificado.
CREATE UNIQUE INDEX uq_comprobante_principal_por_venta
    ON comprobante (venta_id) WHERE comprobante_ref_id IS NULL;
CREATE UNIQUE INDEX uq_nota_por_comprobante
    ON comprobante (comprobante_ref_id) WHERE comprobante_ref_id IS NOT NULL;

-- Reglas de la SUNAT que un CHECK no puede expresar porque cruzan tablas.
CREATE FUNCTION validar_comprobante() RETURNS trigger AS $$
DECLARE
    v_tipo tipo_comprobante;
BEGIN
    SELECT tipo_comprobante INTO v_tipo FROM serie_comprobante WHERE id = NEW.serie_id;
    IF NEW.comprobante_ref_id IS NULL AND v_tipo = 'NOTA_CREDITO' THEN
        RAISE EXCEPTION 'Una nota de credito debe referenciar al comprobante que modifica';
    END IF;
    IF NEW.comprobante_ref_id IS NOT NULL AND v_tipo <> 'NOTA_CREDITO' THEN
        RAISE EXCEPTION 'Un comprobante que referencia a otro debe usar una serie de nota de credito';
    END IF;
    IF v_tipo = 'FACTURA' AND NEW.receptor_tipo_documento <> 'RUC' THEN
        RAISE EXCEPTION 'La factura exige un receptor identificado con RUC';
    END IF;
    IF v_tipo = 'BOLETA' AND NEW.total > 700 AND NEW.receptor_tipo_documento = 'SIN_DOC' THEN
        RAISE EXCEPTION 'La boleta mayor a S/ 700 exige identificar al receptor';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_validar_comprobante
    BEFORE INSERT ON comprobante
    FOR EACH ROW EXECUTE FUNCTION validar_comprobante();

-- ----------------------------------------------------------------------------
-- 5. Produccion
-- ----------------------------------------------------------------------------
CREATE TABLE lote_produccion (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    producto_id        BIGINT      NOT NULL REFERENCES producto (id) ON DELETE RESTRICT,
    usuario_id         BIGINT      NOT NULL REFERENCES usuario (id)  ON DELETE RESTRICT,
    cantidad_producida INTEGER     NOT NULL CHECK (cantidad_producida > 0),
    fecha_elaboracion  DATE        NOT NULL DEFAULT CURRENT_DATE,
    fecha_vencimiento  DATE        NOT NULL,
    observaciones      VARCHAR(200),
    CONSTRAINT lote_vencimiento_posterior
        CHECK (fecha_vencimiento >= fecha_elaboracion)
);

CREATE TABLE consumo_insumo (
    lote_id        BIGINT        NOT NULL REFERENCES lote_produccion (id) ON DELETE CASCADE,
    insumo_id      BIGINT        NOT NULL REFERENCES insumo (id)          ON DELETE RESTRICT,
    cantidad_usada NUMERIC(12,3) NOT NULL CHECK (cantidad_usada > 0),
    PRIMARY KEY (lote_id, insumo_id)
);

-- ----------------------------------------------------------------------------
-- 6. Inventario: kardex de productos e insumos
--    Cada cambio de stock inserta un movimiento en la misma transaccion que
--    actualiza la columna stock. La tabla es de solo insercion.
-- ----------------------------------------------------------------------------
CREATE TABLE movimiento_inventario (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    fecha_hora  TIMESTAMPTZ     NOT NULL DEFAULT now(),
    tipo        tipo_movimiento NOT NULL,
    producto_id BIGINT REFERENCES producto (id) ON DELETE RESTRICT,
    insumo_id   BIGINT REFERENCES insumo (id)   ON DELETE RESTRICT,
    cantidad    NUMERIC(12,3)   NOT NULL CHECK (cantidad <> 0),
    saldo       NUMERIC(12,3)   NOT NULL CHECK (saldo >= 0),
    venta_id    BIGINT REFERENCES venta (id)           ON DELETE RESTRICT,
    lote_id     BIGINT REFERENCES lote_produccion (id) ON DELETE RESTRICT,
    usuario_id  BIGINT          NOT NULL REFERENCES usuario (id) ON DELETE RESTRICT,
    observacion VARCHAR(200),
    CONSTRAINT movimiento_un_solo_item
        CHECK (num_nonnulls(producto_id, insumo_id) = 1),
    CONSTRAINT movimiento_signo_por_tipo CHECK (
           (tipo IN ('ENTRADA_PRODUCCION', 'ENTRADA_ANULACION', 'ENTRADA_COMPRA') AND cantidad > 0)
        OR (tipo IN ('SALIDA_VENTA', 'SALIDA_CONSUMO') AND cantidad < 0)
        OR  tipo = 'AJUSTE'),
    CONSTRAINT movimiento_item_por_tipo CHECK (
           (tipo IN ('ENTRADA_PRODUCCION', 'SALIDA_VENTA', 'ENTRADA_ANULACION') AND producto_id IS NOT NULL)
        OR (tipo IN ('SALIDA_CONSUMO', 'ENTRADA_COMPRA') AND insumo_id IS NOT NULL)
        OR  tipo = 'AJUSTE'),
    CONSTRAINT movimiento_referencia_por_tipo CHECK (
           (tipo IN ('SALIDA_VENTA', 'ENTRADA_ANULACION') AND venta_id IS NOT NULL)
        OR (tipo IN ('ENTRADA_PRODUCCION', 'SALIDA_CONSUMO') AND lote_id IS NOT NULL)
        OR (tipo = 'AJUSTE' AND observacion IS NOT NULL)
        OR  tipo = 'ENTRADA_COMPRA')
);

-- ----------------------------------------------------------------------------
-- 7. Auditoria (tabla tecnica; sus disparadores estan en auditoria.sql)
-- ----------------------------------------------------------------------------
CREATE TABLE auditoria (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tabla       VARCHAR(40)         NOT NULL,
    registro_id VARCHAR(40)         NOT NULL,
    operacion   operacion_auditoria NOT NULL,
    usuario_id  BIGINT REFERENCES usuario (id) ON DELETE SET NULL,
    rol_id      BIGINT REFERENCES rol (id)     ON DELETE SET NULL,
    fecha_hora  TIMESTAMPTZ         NOT NULL DEFAULT now(),
    datos       JSONB
);

-- ----------------------------------------------------------------------------
-- 8. Indices
-- ----------------------------------------------------------------------------
CREATE INDEX idx_venta_fecha        ON venta (fecha_hora DESC);
CREATE INDEX idx_venta_canal_fecha  ON venta (canal, fecha_hora DESC);
CREATE INDEX idx_detalle_producto   ON detalle_venta (producto_id);
CREATE INDEX idx_producto_categoria ON producto (categoria_id);
CREATE INDEX idx_cliente_telefono   ON cliente (telefono);
CREATE INDEX idx_comprobante_fecha  ON comprobante (fecha_emision DESC);
CREATE INDEX idx_comprobante_venta  ON comprobante (venta_id);
CREATE INDEX idx_comprobante_pend   ON comprobante (estado_sunat) WHERE estado_sunat <> 'ACEPTADO';
CREATE INDEX idx_lote_producto      ON lote_produccion (producto_id, fecha_elaboracion DESC);
CREATE INDEX idx_lote_vencimiento   ON lote_produccion (fecha_vencimiento);
CREATE INDEX idx_consumo_insumo     ON consumo_insumo (insumo_id);
CREATE INDEX idx_entrega_estado     ON entrega (estado);
CREATE INDEX idx_mov_producto       ON movimiento_inventario (producto_id, fecha_hora DESC);
CREATE INDEX idx_mov_insumo         ON movimiento_inventario (insumo_id, fecha_hora DESC);
CREATE INDEX idx_mov_venta          ON movimiento_inventario (venta_id);
CREATE INDEX idx_usuario_rol        ON usuario (rol_id);
CREATE INDEX idx_auditoria_fecha    ON auditoria (fecha_hora DESC);
CREATE INDEX idx_auditoria_rol      ON auditoria (rol_id);

-- ----------------------------------------------------------------------------
-- 9. Vistas para el panel de indicadores, el kardex y la facturacion
-- ----------------------------------------------------------------------------
CREATE VIEW v_ventas_por_canal AS
SELECT date_trunc('day', fecha_hora) AS dia,
       canal,
       count(*)   AS numero_ventas,
       sum(total) AS total_vendido
FROM   venta
WHERE  estado = 'REGISTRADA'          -- las ventas anuladas no cuentan
GROUP  BY 1, 2;

CREATE VIEW v_productos_mas_vendidos AS
SELECT p.id, p.nombre,
       sum(d.cantidad) AS unidades,
       sum(d.subtotal) AS importe
FROM   detalle_venta d
JOIN   venta    v ON v.id = d.venta_id AND v.estado = 'REGISTRADA'
JOIN   producto p ON p.id = d.producto_id
GROUP  BY p.id, p.nombre;

CREATE VIEW v_stock_bajo AS
SELECT 'PRODUCTO' AS tipo, id, nombre, stock, stock_minimo
FROM   producto WHERE stock <= stock_minimo
UNION ALL
SELECT 'INSUMO', id, nombre, stock, stock_minimo
FROM   insumo   WHERE stock <= stock_minimo;

CREATE VIEW v_kardex AS
SELECT m.fecha_hora,
       CASE WHEN m.producto_id IS NOT NULL THEN 'PRODUCTO' ELSE 'INSUMO' END AS tipo_item,
       COALESCE(p.nombre, i.nombre) AS item,
       m.tipo,
       m.cantidad,
       m.saldo,
       m.venta_id,
       m.lote_id,
       m.usuario_id
FROM   movimiento_inventario m
LEFT   JOIN producto p ON p.id = m.producto_id
LEFT   JOIN insumo   i ON i.id = m.insumo_id;

CREATE VIEW v_comprobantes_pendientes AS
SELECT c.id, s.serie, c.correlativo, c.fecha_emision, c.total,
       c.estado_sunat, c.intentos_envio, c.mensaje_sunat
FROM   comprobante c
JOIN   serie_comprobante s ON s.id = c.serie_id
WHERE  c.estado_sunat <> 'ACEPTADO';

-- ----------------------------------------------------------------------------
-- 10. Roles y privilegios
--     La aplicacion se conecta con establo_app: no puede borrar el historial
--     ni modificar el esquema.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'establo_admin') THEN
        CREATE ROLE establo_admin LOGIN PASSWORD 'cambiar_en_el_despliegue';
    END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'establo_app') THEN
        CREATE ROLE establo_app LOGIN PASSWORD 'cambiar_en_el_despliegue';
    END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'establo_lectura') THEN
        CREATE ROLE establo_lectura LOGIN PASSWORD 'cambiar_en_el_despliegue';
    END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO establo_app, establo_lectura;

GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO establo_app;
GRANT DELETE ON detalle_venta, consumo_insumo, entrega TO establo_app;

-- El comprobante emitido no se modifica: solo cambian los datos de la respuesta
-- de la SUNAT. El kardex es de solo insercion.
REVOKE UPDATE ON comprobante FROM establo_app;
GRANT  UPDATE (estado_sunat, codigo_respuesta, mensaje_sunat, hash_cpe,
               url_pdf, url_xml, intentos_envio) ON comprobante TO establo_app;
REVOKE UPDATE ON movimiento_inventario FROM establo_app;

GRANT SELECT ON ALL TABLES IN SCHEMA public TO establo_lectura;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO establo_app;

COMMIT;

-- ============================================================================
--  Fin del script
-- ============================================================================

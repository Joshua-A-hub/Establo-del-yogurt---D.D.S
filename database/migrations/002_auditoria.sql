-- ============================================================================
--  El Establo de Yogurt - Sistema de gestion
--  Auditoria: funcion de disparo y disparadores (v2)
--  Archivo: auditoria.sql
--
--  Requiere haber ejecutado antes modelo_relacional.sql.
--  Como usarlo en pgAdmin: conectarse a la base, Query Tool > abrir archivo >
--  auditoria.sql > ejecutar (F5).
--
--  Que registra: cada alta, modificacion o anulacion en las tablas sensibles,
--  con el usuario que la hizo, la fecha y el contenido del registro en JSON.
--  El identificador del usuario llega por el parametro de sesion
--  app.usuario_id, que la aplicacion establece al abrir cada transaccion con
--  SET LOCAL app.usuario_id = '<id>'.
--
--  Cambio respecto de la v1: la funcion obtiene el identificador del registro
--  desde el JSON de la fila (id o, en entrega, venta_id), porque entrega no
--  tiene columna id y la v1 fallaba al disparar su trigger.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Funcion de auditoria
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION registrar_auditoria() RETURNS trigger AS $$
DECLARE
    v_fila    jsonb := to_jsonb(COALESCE(NEW, OLD));
    v_usuario bigint := NULLIF(current_setting('app.usuario_id', true), '')::bigint;
BEGIN
    -- El rol se toma del usuario en el momento de la operacion, para que el
    -- registro conserve con que rol actuaba aunque despues se le cambie.
    INSERT INTO auditoria (tabla, registro_id, operacion, usuario_id, rol_id, datos)
    VALUES (TG_TABLE_NAME,
            COALESCE(v_fila ->> 'id', v_fila ->> 'venta_id'),
            TG_OP::operacion_auditoria,
            v_usuario,
            (SELECT rol_id FROM usuario WHERE id = v_usuario),
            v_fila);
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

-- ----------------------------------------------------------------------------
-- 2. Disparadores sobre las tablas sensibles
-- ----------------------------------------------------------------------------
CREATE TRIGGER trg_audita_venta
    AFTER INSERT OR UPDATE OR DELETE ON venta
    FOR EACH ROW EXECUTE FUNCTION registrar_auditoria();

CREATE TRIGGER trg_audita_entrega
    AFTER UPDATE ON entrega
    FOR EACH ROW EXECUTE FUNCTION registrar_auditoria();

CREATE TRIGGER trg_audita_lote
    AFTER INSERT OR UPDATE OR DELETE ON lote_produccion
    FOR EACH ROW EXECUTE FUNCTION registrar_auditoria();

-- El stock de insumos se actualiza a mano cuando se compra materia prima;
-- este disparador deja constancia de quien lo cambio y de cuanto.
CREATE TRIGGER trg_audita_insumo
    AFTER UPDATE ON insumo
    FOR EACH ROW EXECUTE FUNCTION registrar_auditoria();

-- Cambios en los roles (no se audita usuario para no copiar la clave cifrada).
CREATE TRIGGER trg_audita_rol
    AFTER INSERT OR UPDATE OR DELETE ON rol
    FOR EACH ROW EXECUTE FUNCTION registrar_auditoria();

-- Emision de comprobantes y cambios en la respuesta de la SUNAT.
CREATE TRIGGER trg_audita_comprobante
    AFTER INSERT OR UPDATE ON comprobante
    FOR EACH ROW EXECUTE FUNCTION registrar_auditoria();

-- ----------------------------------------------------------------------------
-- 3. Inmutabilidad del registro
--    El rol de la aplicacion no puede modificar ni borrar la auditoria.
-- ----------------------------------------------------------------------------
REVOKE UPDATE, DELETE ON auditoria FROM establo_app;

-- ----------------------------------------------------------------------------
-- 4. Consulta de apoyo: ultimos movimientos de una tabla
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_auditoria_reciente AS
SELECT a.fecha_hora,
       a.tabla,
       a.registro_id,
       a.operacion,
       u.nombre_usuario,
       r.nombre AS rol,
       a.datos
FROM   auditoria a
LEFT   JOIN usuario u ON u.id = a.usuario_id
LEFT   JOIN rol r     ON r.id = a.rol_id
ORDER  BY a.fecha_hora DESC;

-- La vista se crea despues de los permisos de la migracion 001
GRANT SELECT ON v_auditoria_reciente TO establo_app, establo_lectura;

COMMIT;

-- ============================================================================
--  Fin del script
-- ============================================================================

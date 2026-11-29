-- ============================================================================
--  El Establo de Yogurt - Migracion 004
--  Auditoria de usuario, producto y serie_comprobante (informe, seccion 4.7.3)
--
--  La funcion registrar_auditoria() de la migracion 002 copia la fila completa
--  en cada cambio. Para estas tres tablas no sirve: usuario contiene la clave
--  cifrada y cambia en cada cierre de sesion (version_sesion); producto y
--  serie_comprobante cambian de stock y de correlativo en cada venta. Esta
--  funcion registra solo los cambios que importan y nunca copia la clave.
--
--  Argumentos del disparador:
--    1. columnas que NO se copian a "datos" (por ejemplo clave_hash)
--    2. columnas vigiladas: un UPDATE se audita solo si cambia alguna de ellas
--  En "datos" queda la fila resultante y "_cambios" con los nombres de las
--  columnas vigiladas que cambiaron (la clave aparece como nombre, nunca su valor).
-- ============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION registrar_auditoria_cambios() RETURNS trigger AS $$
DECLARE
    v_excluir  text[] := string_to_array(COALESCE(TG_ARGV[0], ''), ',');
    v_vigilar  text[] := string_to_array(COALESCE(TG_ARGV[1], ''), ',');
    v_nueva    jsonb  := to_jsonb(NEW);
    v_cambios  text[] := '{}';
    v_col      text;
    v_usuario  bigint := NULLIF(current_setting('app.usuario_id', true), '')::bigint;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        FOREACH v_col IN ARRAY v_vigilar LOOP
            IF (to_jsonb(OLD) -> v_col) IS DISTINCT FROM (v_nueva -> v_col) THEN
                v_cambios := v_cambios || v_col;
            END IF;
        END LOOP;
        IF cardinality(v_cambios) = 0 THEN
            RETURN NEW;  -- cambio sin importancia para la auditoria (stock, correlativo, sesion...)
        END IF;
    END IF;

    INSERT INTO auditoria (tabla, registro_id, operacion, usuario_id, rol_id, datos)
    VALUES (TG_TABLE_NAME,
            v_nueva ->> 'id',
            TG_OP::operacion_auditoria,
            v_usuario,
            (SELECT rol_id FROM usuario WHERE id = v_usuario),
            (v_nueva - v_excluir) || jsonb_build_object('_cambios', to_jsonb(v_cambios)));
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audita_usuario
    AFTER INSERT OR UPDATE ON usuario
    FOR EACH ROW EXECUTE FUNCTION registrar_auditoria_cambios(
        'clave_hash,version_sesion', 'nombre,nombre_usuario,rol_id,activo,clave_hash');

CREATE TRIGGER trg_audita_producto
    AFTER INSERT OR UPDATE ON producto
    FOR EACH ROW EXECUTE FUNCTION registrar_auditoria_cambios(
        '', 'precio_unitario,precio_mayorista,afectacion_igv,activo');

CREATE TRIGGER trg_audita_serie
    AFTER INSERT OR UPDATE ON serie_comprobante
    FOR EACH ROW EXECUTE FUNCTION registrar_auditoria_cambios('', 'activa');

COMMIT;

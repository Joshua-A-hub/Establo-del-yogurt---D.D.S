-- ============================================================================
--  El Establo de Yogurt - Migracion 003
--  Un comprobante principal VIGENTE por venta (en lugar de uno solo en total)
--
--  Motivo: la RN-25 pide que, si la SUNAT rechaza un comprobante, se emita uno
--  nuevo para la misma venta; y la RN-27 permite corregir un error de RUC con
--  una nota de credito y emitir otra factura. El indice unico de la migracion
--  001 (uno por venta, sin excepciones) impedia ambas cosas.
--
--  Regla nueva: una venta puede tener varios comprobantes principales en el
--  tiempo, pero a lo sumo UNO vigente: no rechazado y sin nota de credito.
--  Se garantiza con un disparador (el indice parcial no puede mirar otras filas).
--  La aplicacion ademas bloquea la fila de la venta antes de emitir, de modo que
--  dos emisiones simultaneas no se cruzan.
-- ============================================================================
BEGIN;

DROP INDEX uq_comprobante_principal_por_venta;

CREATE FUNCTION validar_comprobante_vigente() RETURNS trigger AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM comprobante c
         WHERE c.venta_id = NEW.venta_id
           AND c.comprobante_ref_id IS NULL
           AND c.estado_sunat <> 'RECHAZADO'
           AND NOT EXISTS (SELECT 1 FROM comprobante n WHERE n.comprobante_ref_id = c.id)
    ) THEN
        RAISE EXCEPTION 'La venta ya tiene un comprobante vigente';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_comprobante_vigente
    BEFORE INSERT ON comprobante
    FOR EACH ROW WHEN (NEW.comprobante_ref_id IS NULL)
    EXECUTE FUNCTION validar_comprobante_vigente();

COMMIT;

-- RN-31: redondeo de pagos en efectivo (Ley 29571, art. 44).
-- El total de la venta y del comprobante NO cambia: el redondeo (hacia abajo, al
-- múltiplo de S/ 0.10 más cercano) se guarda aparte y es lo que el negocio deja
-- de cobrar. Solo aplica al método EFECTIVO; Yape y Plin cobran el monto exacto.
ALTER TABLE venta
    ADD COLUMN redondeo NUMERIC(10,2) NOT NULL DEFAULT 0,
    ADD CONSTRAINT venta_redondeo_valido
        CHECK (redondeo >= 0 AND redondeo < 0.10 AND (redondeo = 0 OR metodo_pago = 'EFECTIVO'));

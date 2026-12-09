-- S26: claves de idempotencia guardadas en la base (antes vivían en la memoria del servidor).
-- Una clave (Idempotency-Key) del mismo usuario se registra una sola vez: la llave primaria
-- impide que dos solicitudes simultáneas la tomen a la vez, aunque haya más de una instancia
-- de la aplicación o se reinicie el contenedor. Guarda la huella del cuerpo para detectar la
-- misma clave usada con otros datos y la respuesta para repetirla sin volver a ejecutar.
CREATE TABLE idempotencia (
    usuario_id  BIGINT       NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
    clave       VARCHAR(80)  NOT NULL,
    huella      CHAR(64)     NOT NULL,
    estado      VARCHAR(10)  NOT NULL CHECK (estado IN ('EN_CURSO', 'COMPLETADA')),
    respuesta   JSONB,
    creada_en   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    expira_en   TIMESTAMPTZ  NOT NULL,
    PRIMARY KEY (usuario_id, clave),
    CONSTRAINT idempotencia_respuesta_si_completa CHECK (estado = 'EN_CURSO' OR respuesta IS NOT NULL)
);
CREATE INDEX idempotencia_expira_idx ON idempotencia (expira_en);

GRANT SELECT, INSERT, UPDATE, DELETE ON idempotencia TO establo_app;
GRANT SELECT ON idempotencia TO establo_lectura;

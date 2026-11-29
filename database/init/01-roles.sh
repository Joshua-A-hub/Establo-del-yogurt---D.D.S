#!/bin/bash
# Se ejecuta una sola vez, al crear el volumen de la base de datos, con el
# superusuario de la imagen de PostgreSQL. Crea los tres roles del sistema
# (Tabla 56 del informe) con las contraseñas de las variables de entorno.
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
CREATE ROLE establo_admin   LOGIN PASSWORD '${DB_PASSWORD}';
CREATE ROLE establo_app     LOGIN PASSWORD '${APP_DB_PASSWORD}';
CREATE ROLE establo_lectura LOGIN PASSWORD '${APP_DB_PASSWORD}';

-- El rol administrador es el dueño de la base y del esquema: solo él puede
-- crear o modificar tablas (DDL). La aplicación no.
ALTER DATABASE "${POSTGRES_DB}" OWNER TO establo_admin;
ALTER SCHEMA public OWNER TO establo_admin;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO establo_app, establo_lectura;
SQL

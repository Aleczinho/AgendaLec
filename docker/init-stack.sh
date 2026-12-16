#!/bin/sh
set -eu
# Only executed by the official Postgres entrypoint on an empty volume.
psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 <<'SQL'
\getenv owner_pw MIGRATION_PASSWORD
\getenv app_pw DB_PASSWORD
\getenv backup_pw BACKUP_PASSWORD
\getenv db POSTGRES_DB
BEGIN;
CREATE ROLE agenda_migrate LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'owner_pw';
CREATE ROLE agenda_runtime LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'app_pw';
CREATE ROLE agenda_backup LOGIN NOSUPERUSER BYPASSRLS PASSWORD :'backup_pw';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CREATE ON DATABASE :"db" TO agenda_migrate;
GRANT USAGE,CREATE ON SCHEMA public TO agenda_migrate;
COMMIT;
SQL

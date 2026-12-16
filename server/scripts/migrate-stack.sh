#!/bin/sh
set -eu
node scripts/migrate.js
export PGHOST="$DB_HOST" PGPORT="$DB_PORT" PGUSER="$DB_USER" PGPASSWORD="$DB_PASSWORD" PGDATABASE="$DB_NAME"
psql -X -v ON_ERROR_STOP=1 -v runtime=agenda_runtime -f scripts/runtime-grants.sql
psql -X -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
GRANT USAGE ON SCHEMA public,agenda_private TO agenda_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public,agenda_private TO agenda_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public,agenda_private TO agenda_backup;
COMMIT;
SQL

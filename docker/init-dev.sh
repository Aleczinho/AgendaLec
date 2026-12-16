#!/bin/sh
set -eu
psql --username postgres --dbname "$POSTGRES_DB" -v ON_ERROR_STOP=1 <<'SQL'
\getenv username APP_USER
\getenv passwd APP_PASSWORD
CREATE ROLE :"username" LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'passwd';
GRANT USAGE, CREATE ON SCHEMA public TO :"username";
\getenv db POSTGRES_DB
GRANT CREATE ON DATABASE :"db" TO :"username";
SQL

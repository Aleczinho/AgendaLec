FROM postgres:18-alpine
RUN apk add --no-cache nodejs tzdata
COPY docker/init-stack.sh /docker-entrypoint-initdb.d/10-agendalec.sh
COPY server/scripts/backup.mjs /opt/agendalec/backup.mjs
COPY docker/backup.cron.example /etc/crontabs/root
COPY docker/start-backup.sh /opt/agendalec/start-backup.sh
RUN chmod 600 /etc/crontabs/root && chmod 755 /docker-entrypoint-initdb.d/10-agendalec.sh

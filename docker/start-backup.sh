#!/bin/sh
set -eu
umask 077
test "$BACKUP_DIR" = /backups
mkdir -p /backups
chmod 700 /backups
node /opt/agendalec/backup.mjs
exec crond -f -l 8 -L /dev/stdout

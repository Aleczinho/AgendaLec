# Ambiente local

Use Node 22, npm ci na raiz e npm ci --prefix server. Execute npm --prefix server run generate. Copie .env.example para .env somente se o destino não existir. Configure as credenciais locais e gere um segredo aleatório de 32 bytes. Use o PostgreSQL existente, inclusive externo. Não inicie duas instâncias na mesma porta.

No Windows com o cluster AgendaLec 18 já identificado e parado:

```powershell
& 'C:/Program Files/PostgreSQL/18/bin/pg_ctl.exe' status -D "$env:LOCALAPPDATA/AgendaLec/pg18"
& 'C:/Program Files/PostgreSQL/18/bin/pg_ctl.exe' start -D "$env:LOCALAPPDATA/AgendaLec/pg18" -l "$env:LOCALAPPDATA/AgendaLec/pg.log"
node server/scripts/check-db.js
npm --prefix server run prisma -- migrate status
```

Após conferir as migrations e o backup, use scripts/start-local.ps1 ou terminais separados com npm run dev:api e npm run dev. Confira /api/health no Vite e na API. Encerre a aplicação antes de usar pg_ctl stop -m smart com o mesmo diretório, somente se você iniciou o serviço.

Para um ambiente NOVO opcional, com porta livre, DB_USER não privilegiado e PG_BOOTSTRAP_PASSWORD distinto de DB_PASSWORD, execute docker compose --env-file .env -f docker/postgres.dev.yml up -d. O volume pg18 do projeto agendalec-local persiste mesmo com down sem -v. A inicialização só se aplica ao volume vazio. Não reutilize volumes de outra instalação. Em desenvolvimento a role criadora das tabelas pode migrar. Em produção use papéis distintos. Consulte backup-and-restore.md antes de alterar dados.

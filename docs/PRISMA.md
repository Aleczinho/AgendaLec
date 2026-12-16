# Banco e migrations

PostgreSQL 18 armazena dados pessoais e de autenticação em public e controles administrativos em agenda_private. O schema Prisma descreve os modelos acessados pelo cliente. Funções, gatilhos, tabelas internas e políticas também dependem do SQL versionado em server/prisma/migrations. Não inicialize com os scripts antigos de server/migrations.

1. Confira o destino com node server/scripts/check-db.js. Use uma role de migração proprietária dos objetos, com CREATE no banco dedicado e no schema public. Restrinja CONNECT e a associação a roles privilegiadas.
2. Rode npm --prefix server run generate, npm --prefix server run prisma -- validate e npm --prefix server run prisma -- migrate status. Em banco existente, compare _prisma_migrations, histórico e checksums. Interrompa em caso de divergência, P3005 ou migration incompleta.
3. Antes de mudar um banco ativo, teste a restauração, revise bloqueios e compatibilidade e ensaie em cópia isolada. Aplique somente SQL revisado com npm --prefix server run prisma -- migrate deploy. Repita o status. Não use reset, db push nem baseline automática.
4. Com o proprietário, em banco dedicado, conceda acesso a um login novo, sem propriedade de objetos nem associação à role de migração. Use psql -X -v ON_ERROR_STOP=1 -v runtime=agenda_runtime -f server/scripts/runtime-grants.sql. O script não remove privilégios anteriores de uma role reutilizada. Reavalie-o após cada migration.
5. Execute a API com a role limitada. Verifique pg_roles, pg_auth_members, pg_policies, relrowsecurity e relforcerowsecurity e execute os testes em ambiente isolado. Mantenha as credenciais de DDL e backup fora da API.

A identidade e a sessão vêm da API via set_config local à transação. Eventos, calendários, rotinas, exceções, feriados, planejador, hábitos, opções e respostas usam RLS. Feriados públicos têm leitura compartilhada. Contas de autenticação e operações administrativas ainda exigem confiança na API. Restrinja o acesso de rede ao banco.

Na evolução do esquema, introduza estruturas compatíveis primeiro, valide leituras e escritas e deixe remoções para outra entrega autorizada. Em falha preserve evidências e revise uma correção incremental antes de retomar.

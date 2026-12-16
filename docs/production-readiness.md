# AgendaLec · Avaliação de produção em 16/12/2026

**Exposição pública bloqueada.** O ambiente local e a stack Compose funcionaram em homologação local. Os detalhes A–K abaixo preservam a primeira avaliação, anterior à preparação do Portainer. As atualizações desta seção prevalecem sobre o registro inicial.

## Atualização para o Portainer

- A configuração do Prisma 6 usa overrides limitados a effect 3.22.6 e deepmerge-ts 8.0.2. O npm audit do servidor passou com zero alertas. Prisma validate e migrate status passaram.
- As imagens web, API e operações foram construídas no Docker Desktop. A stack isolada inicializou PostgreSQL 18, aplicou as migrations e grants com login próprio, iniciou o runtime e respondeu em /api/ready pelo Nginx.
- O serviço de backup criou o primeiro dump. O SHA-256 conferiu. Uma segunda execução agendada com intervalo temporário de um minuto criou outro dump e sua soma. O agendamento normal continua às 02h de São Paulo.
- O workflow passou a executar em develop e main, com teste de Compose e exportação de três imagens por execução. Consulte [Portainer](docker/README.md) e o resultado de cada SHA no GitHub Actions.
- Os arquivos .env e docker/stack.env são privados e distintos. O servidor remoto ainda precisa receber as imagens e a stack. Continuam pendentes domínio, HTTPS, SMTP, teste visual, armazenamento independente das cópias e monitoramento externo.

## Registro da avaliação inicial

## A. Diagnóstico antes das alterações — c152623

Develop limpa, origin Aleczinho/AgendaLec, PR 5 integrada com CI aprovado. Express instalado 4.22.3, Prisma 6.19.3, Better Auth 1.7.16. Nenhuma atualização automática de major. 53 testes e typecheck passaram. O status do Actions não cobre o ambiente de produção.

|Prioridade|Evidência e impacto|Ordem de correção|
|---|---|---|
|P0|scripts/start-local.ps1 ainda dependia de containers antigos. Serviço Windows 5432 distinto do cluster AgendaLec 18 parado em 55432. API sem conexão.|Iniciar somente o cluster identificado, conferir Prisma antes da API. Docker Engine indisponível.|
|P0|server/prisma/migrations e pg_class mostram runtime proprietário, RLS forçada em planner e opções, ausente em eventos. O filtro da API é essencial.|Separar proprietário e runtime, validar identidade transacional e dois usuários antes de liberar.|
|P0|agenda_manage permite promoção por gestores ADMIN, revogação lógica não exclui sessão, agenda_active nem sempre exige sessão existente.|Vincular sessão viva, invalidar após mudanças, restringir operações e testar concorrência.|
|P0|Sem backup testado, SMTP ausente, Nginx HTTP, baseline automática após P3005 em migrate.js.|Antes de alterar dados persistentes exigir restauração independente, revisar histórico, configurar envio e HTTPS.|
|P1|auth.js permite 200 caracteres com bcrypt limitado a 72 bytes. Sem MFA. index.js confia em redes amplas, dataApi.js registra erros brutos.|Validar entradas na API, proteger sessões, reduzir logs e validar políticas antes do painel.|
|P2|CI não exercita PostgreSQL e empacota latest. Sem destino de deploy confirmado.|Testar em banco descartável e versionar por SHA.|
|P3|Admin.tsx concentra papéis em ADMIN. Login aprovado e sete paletas existentes.|Apresentar permissões efetivas, sessões e ações sob demanda após controles de servidor.|

Consulta real inicial em /api/health diretamente e via Vite retornou ok. Banco agendalec e agendalec_test com três migrações. O usuário da aplicação não possui SUPERUSER, BYPASSRLS, CREATEDB nem CREATEROLE. Nada disso comprova isolamento completo.

## B. PostgreSQL e persistência

PostgreSQL 18.6 em loopback, porta 55432, bases agendalec e agendalec_test. O serviço da porta 5432 foi preservado. Prisma 6.19.3 com sete migrations aplicadas. O script de inicialização deixou de depender de contêineres legados. Não foi identificada dependência operacional do Supabase. Comentários SQL históricos foram mantidos para preservar o histórico.

Antes das migrations foi criada cópia física offline fora do repositório em %LOCALAPPDATA%/AgendaLec/snapshot-8bHCP8. O manifesto SHA-256, a inicialização em porta isolada, o histórico e as contagens foram conferidos. Não havia usuários cadastrados na base principal durante o diagnóstico. A preservação de uma base populada em produção requer ensaio próprio. Cópias e clusters de teste foram mantidos e precisam de proteção e retenção definidas.

As migrations de 16/12 acrescentam isolamento e revogação (000100), MFA e cargos (000200), permissões e auditoria (000300), limites e respostas de suporte (000400). A role de desenvolvimento ainda possui tabelas. A separação de privilégios foi testada no cluster de ensaio.

## C. Segurança

A API vincula a identidade à transação, verifica a sessão e filtra campos. Há RLS forçada nos principais dados pessoais e testes com dois usuários. Foram introduzidos limites por IP e por identidade, respostas sem tokens de sessão, validação de origem, logs reduzidos e auditoria de alterações. Perfis, tabelas de autenticação e solicitações ainda dependem dos filtros e da confiança na API. A proteção de auditoria contra alteração pelo runtime não protege contra um proprietário comprometido. Veja [ameaças](threat-model.md).

## D. Cargos e permissões

Os antigos USER e ADMIN foram preservados. SUPPORT atende solicitações e SUPER_ADMIN controla atribuições. Sem elevação automática. A [matriz e o procedimento inicial](security.md) detalham as restrições. Testes confirmaram revogação após mudança de cargo, recusa de administrador sem MFA, restrição de suporte, criação inicial única e proteção do último proprietário. A concorrência sob carga e todas as combinações de cargos ainda não foram ensaiadas.

## E. Autenticação

Better Auth 1.7.16, bcryptjs e cookies HttpOnly. Há TOTP, códigos de recuperação, revogação individual ou coletiva, histórico e validação de novas senhas. O teste de recuperação capturou a mensagem local, redefiniu a senha e confirmou revogação e rejeição à reutilização. O transporte real, o fluxo de confirmação em produção, falhas de entrega de avisos após mudanças e a recuperação operacional de MFA ainda exigem validação. A mudança de endereço de e-mail não está integrada.

## F. Infraestrutura

[Backup e restauração](backup-and-restore.md) e [publicação](docker/README.md) cobrem dump, retenção opcional, HTTPS, Compose, healthchecks, imagens por SHA e retorno à versão anterior. Há logs por requisição e verificações de prontidão. Os alertas, o agendamento externo e o deploy em servidor não foram ativados. O arquivo docker/stack.env esperado pelo Compose base não existe localmente. Para validação estática foi usado AGENDA_ENV_FILE com exemplo. Mantenha segredos fora do Git.

## G. Interface

Preservado o formulário de login com uma etapa adicional quando há desafio MFA. A página /security agrupa fatores, e-mail, sessões e histórico. /admin mostra quatro indicadores reais e oferece ações conforme a sessão. O menu móvel separa produtividade e conta. A elevação no modo claro segue a paleta. Os tokens escuros passaram nos testes de texto. O navegador integrado não estava disponível para a skill browser:control-in-app-browser. Sem screenshots, confirmação de responsividade, cobertura visual completa ou E2E em navegador. Consulte [design system](design-system.md).

## H. Arquivos

Nenhum arquivo rastreado removido. Sem inclusão ou remoção de dependências diretas. React Router e React Router DOM atualizados de 7.18.4 para 7.18.7 no lockfile. Express instalado é 4.22.3. A passagem para Express 5 exige revisão de compatibilidade, inclusive das rotas de autenticação. Node 22 é o alvo de CI e imagens. O ambiente de testes local usou Node 26.14.0.

<details><summary>Arquivos criados, incluindo o SQL de cada migration</summary>

- `.gitattributes`
- `README.md`
- `docker/backup.cron.example`
- `docker/compose.production.yaml`
- `docker/https.conf.example`
- `docker/init-dev.sh`
- `docker/postgres.dev.yml`
- `docs/backup-and-restore.md`
- `docs/design-system.md`
- `docs/production-readiness.md`
- `docs/security.md`
- `docs/testing.md`
- `docs/threat-model.md`
- `public/theme.js`
- `server/prisma/migrations/20261216000100_isolation/migration.sql`
- `server/prisma/migrations/20261216000200_security/migration.sql`
- `server/prisma/migrations/20261216000300_privileges/migration.sql`
- `server/prisma/migrations/20261216000400_operations/migration.sql`
- `server/scripts/backup.mjs`
- `server/scripts/check-db.js`
- `server/scripts/integration.js`
- `server/scripts/local-snapshot.mjs`
- `server/scripts/restore-drill.mjs`
- `server/scripts/runtime-grants.sql`
- `server/src/account.js`
- `server/src/authorization.js`
- `server/src/security.js`
- `server/src/throttle.js`
- `server/test/security.unit.js`
- `src/platform/Security.tsx`
- `src/styles/palettes.test.ts`

</details>

<details><summary>Arquivos alterados no diretório de trabalho</summary>

- `.dockerignore`
- `.env.example`
- `.github/workflows/ci-cd.yml`
- `.gitignore`
- `docker/Dockerfile`
- `docker/compose.yaml`
- `docker/nginx.conf`
- `docs/AUDITORIA_AGENDALEC.md`
- `docs/CONTEXTO_GERAL.md`
- `docs/PLATAFORMA_LOCAL.md`
- `docs/POSTGRES_PASSO_A_PASSO.md`
- `docs/PRISMA.md`
- `docs/README.md`
- `docs/README_ANTIGO.md`
- `docs/docker/README.md`
- `index.html`
- `package-lock.json`
- `scripts/start-local.ps1`
- `server/Dockerfile`
- `server/prisma/schema.prisma`
- `server/scripts/user.js`
- `server/src/auth.js`
- `server/src/config.js`
- `server/src/dataApi.js`
- `server/src/dataOps.js`
- `server/src/db.js`
- `server/src/index.js`
- `server/src/mail.js`
- `server/src/migrate.js`
- `server/src/platform.js`
- `server/src/values.js`
- `server/test/api.integration.js`
- `src/App.tsx`
- `src/app/layouts/UserLayout.tsx`
- `src/app/providers/AuthProvider.tsx`
- `src/lib/auth-client.ts`
- `src/lib/authFeedback.test.ts`
- `src/lib/authFeedback.ts`
- `src/pages/LoginPage.tsx`
- `src/pages/SettingsPage.tsx`
- `src/platform/Access.tsx`
- `src/platform/Admin.tsx`
- `src/platform/Messages.tsx`
- `src/platform/Profile.tsx`
- `src/platform/platform.css`
- `src/styles/tokens.css`

</details>

## I. Validações

Resultados da última execução local de cada verificação. Repetições da mesma suíte não entram duas vezes na contagem.

|Comando ou verificação|Resultado|Limite ou falha observada|
|---|---|---|
|git status, git log, gh pr view 5|Base e integração anteriores verificadas|Sem publicação do trabalho atual|
|pg_ctl status e start, node server/scripts/check-db.js|Conexão recuperada e políticas inspecionadas|Role local proprietária|
|node server/scripts/local-snapshot.mjs --idle-local-only|Cópia física e restauração conferidas|Apenas cluster local ocioso|
|npm --prefix server run prisma -- validate, migrate status e migrate deploy|Schema válido e 7 migrations atuais|Execução em bases locais|
|node server/src/index.js e GET /api/ready|200 direto e via Vite, RPC anônima recebeu 401 em ambos|HTTP local|
|npm test|61 de 61 em 13 arquivos|Inclui 7 testes de contraste de tokens|
|node --test server/test/security.unit.js|3 de 3|Senha, limites e grants|
|node server/scripts/integration.js|6 de 6, zero ignorados|Regressão 500 no limitador administrativo corrigida e retestada|
|node server/scripts/restore-drill.mjs|Dump, restore, grants, proteção de proprietário e 6 de 6 testes repetidos|Erro inicial no delimitador SQL corrigido. Dados sintéticos|
|npm run typecheck, node --check nos JS e MJS da API|Aprovados|Sem lint configurado|
|npm run build e npm run build -- --no-sourcemap|Aprovados|Imagens não construídas localmente|
|git diff --check com cr-at-eol|Aprovado|Arquivos rastreados|
|docker compose config --quiet com exemplos|Configurações de desenvolvimento PostgreSQL e sobreposição de produção válidas|Aviso de acesso à configuração Docker do usuário. Engine indisponível|
|npm audit --omit=dev --audit-level=high|Frontend sem alertas após atualização|Somente dependências de execução|
|npm --prefix server audit --omit=dev --audit-level=high|Falhou com 4 ocorrências altas|deepmerge-ts, effect, @prisma/config e prisma. Sem correção compatível confirmada no ensaio|
|Leitura local do workflow|Revisão manual|Módulos YAML de Node e Python ausentes. Actions desta branch ainda não executado|

## J. Pendências

|Estado|Escopo|Dependência|
|---|---|---|
|Concluído localmente|Banco, migrations, autenticação, isolamento testado, recuperação local, scripts de backup e restauração|Repetir em homologação|
|Parcialmente concluído|RBAC, MFA, auditoria, privacidade, limites, painel, temas, CI e entrega|Revisar cobertura por recurso, retenção, concorrência, logs, proxy e integração visual|
|Bloqueado por credenciais e infraestrutura|SMTP real, HTTPS, PostgreSQL com TLS, imagens, backup externo e alertas|Domínio, certificado, transporte, servidor, cofre, destino de cópia e monitoramento|
|Bloqueado por ambiente|E2E visual, execução Docker e Actions|Navegador integrado, Docker Engine, execução autorizada no repositório|
|Bloqueado por dependências|Auditoria de servidor|Reavaliar versões compatíveis do Prisma e dependências transitivas. Não forçar major nem ignorar o bloqueio|
|Não iniciado em produção|Bootstrap do proprietário, grants reais, agendamento de backup, implantação e rollback real|Configuração manual, destino, janela, autorização da operação|
|Decisão de arquitetura|Express 5, política de recuperação MFA, RPO/RTO e necessidade de PITR|Aprovação e teste de compatibilidade|

## K. Critério de liberação

**Manter a publicação bloqueada.** Para reconsiderar, exigir auditoria aprovada, CI verde com Node 22, imagens executadas, teste de isolamento com role final, confirmação de HTTPS e proxy, fluxo completo por SMTP, recuperação de MFA, cópia externa restaurada, alertas exercitados, revisão visual e rollback ensaiado. A aprovação da PR anterior não cobre essas alterações.

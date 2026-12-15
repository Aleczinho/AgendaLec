# AgendaLec 2.0 · ambiente local

## Entrar e reiniciar

Use [Entrar](http://127.0.0.1:5173/login) e [Criar conta](http://127.0.0.1:5173/register). Use o IP indicado porque outro serviço pode atender localhost em IPv6. Abra [Minha conta](http://127.0.0.1:5173/profile) e, quando autorizado, [Administração](http://127.0.0.1:5173/admin/users).

Nesta máquina, com Docker Desktop aberto, execute na raiz do projeto em PowerShell.

```powershell
.\scripts\start-local.ps1
```

O inicializador verifica a configuração, inicia contêineres existentes se necessário e reutiliza o Vite quando ele já responde com o backend local. O volume Docker supabase_db_agendalec-local contém os dados. Preserve-o. O arquivo ignorado .env.development.local tem precedência no Vite em desenvolvimento. O .env original continua intacto. O build de produção usa outro conjunto de variáveis. Não use o build para testar gravações locais sem revisar o destino.

O cadastro local dispensa confirmação de e-mail. Isso não comprova a propriedade do endereço. O serviço de captura local de mensagens está em http://127.0.0.1:55424 e não entrega e-mails externos. A API usa a porta 55421 e o PostgreSQL usa 55422. Esses serviços devem escutar apenas no loopback.

## Instalação em outra máquina

A stack usa Supabase CLI 3.6.0, Docker Desktop com contêineres Linux e o arquivo supabase/config.toml. Os comandos a seguir destinam-se a uma instalação nova com a CLI no PATH, em rede confiável. Não recrie a stack que já está rodando.

```powershell
docker network create --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 agenda-local-only
supabase start --network-id agenda-local-only -x studio,postgres-meta,logflare,vector,supavisor,edge-runtime,realtime,storage-api,imgproxy
docker ps --format '{{.Names}} {{.Ports}}'
```

Nesta versão do Docker Desktop a opção da rede não bastou. Se houver portas publicadas em todas as interfaces, antes do primeiro cadastro use `node scripts/local-bind.cjs` apenas nessa stack de desenvolvimento. Esse utilitário para Windows recria os contêineres de entrada, correio e banco, preserva o volume e deixa os originais parados com sufixo _offline. Não inicie os originais nem compartilhe o volume entre dois processos PostgreSQL. Verifique as portas novamente antes de prosseguir. Ao recriar a stack, trate eventuais conflitos de nomes manualmente.

Em uma instalação nova, configure o arquivo ignorado de desenvolvimento com VITE_SUPABASE_URL apontando para http://127.0.0.1:55421 e as variáveis VITE_SUPABASE_PUBLISHABLE_KEY e VITE_SUPABASE_ANON_KEY com a chave pública local obtida da CLI. Nunca copie chaves de serviço para o navegador. Para uma instalação local já inicializada, use `supabase migration up --local` e confira o destino antes de qualquer mudança. Não execute reset.

## Primeiro administrador e operação

1. Cadastre a conta pública. O gatilho de auth.users cria sempre USER, inclusive se o cliente fornecer metadados de cargo.
2. Como operador do banco, verifique a identidade e o UUID em auth.users. Em ambiente com confirmação automática, confira o titular fora do aplicativo.
3. Em uma instalação sem gestor, execute uma vez `select agenda_private.bootstrap('UUID-VERIFICADO'::uuid)` no PostgreSQL. A função exige conta confirmada, bloqueia a tabela na transação, concede os dois direitos especiais e audita a operação. A função não está disponível para usuários do aplicativo.
4. Para outras contas, abra Usuários e cargos, selecione uma conta, escolha a operação e informe uma justificativa sem dados pessoais. Uma promoção simples concede ADMIN. Gestão de cargos e ajustes globais são direitos separados, concedidos por um gestor. Não há edição do próprio cargo. Pelo menos um gestor ativo de cada tipo deve permanecer.

Suspensão bloqueia as operações do aplicativo no banco. A interface consulta permissões ao recuperar foco e a cada 30 segundos. Exigir novo login impede que sessões anteriores ao corte acessem os dados do aplicativo, inclusive com tokens renovados. Esses controles não apagam a identidade no Supabase Auth. Se quiser manter a exigência de novo login após reativar uma conta, aplique também a revogação.

## Entregas por fase

| Fase | Resultado local | Verificação |
|---|---|---|
| 1 | Cargos em schema privado, políticas restritivas nas tabelas antigas, bootstrap, suspensão e revogação | permissions.sql e workflows.sql |
| 2 | Console independente, métricas, contas, filtros, ordenação, paginação, auditoria e justificativas | Navegador com ADMIN e redirecionamento de USER |
| 3 | Tarefas, checklist, categorias, criação rápida e planejamento do dia selecionado | Cadastro, edição, conclusão e reabertura no navegador |
| 4 | Hábitos, metas e foco com timestamps, pausa e retomada | Vitest e recarga do temporizador no navegador |
| 5 | Notas, busca, notificações internas, relatórios, perfil e exportação JSON | Busca, relatórios e leitura do arquivo exportado em teste |
| 6 | Comunicados, feedbacks, controle global dos módulos e cadastro, saúde da API | workflows.sql e isolation.sql |
| 7 | Navegação responsiva, diálogos e revisão do acesso | TypeScript, Vitest, build, Chrome e axe |

## Contratos e isolamento

O navegador usa o cliente Supabase já instalado. O PostgREST atende as tabelas e funções abaixo. A referência de política é a [documentação de RLS do Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security).

- agenda_access, agenda_active e agenda_enabled consultam o estado efetivo. Os direitos não são derivados do perfil ou de metadados editáveis.
- agenda_console lista usuários e auditoria em páginas de 20 e agrega métricas. agenda_manage, agenda_revoke e agenda_switch validam as permissões no servidor. agenda_private.audit é escrito na mesma transação das operações concluídas.
- planner_items reúne os tipos pessoais com restrições por proprietário e tipo. A chave composta impede vínculos entre proprietários. O checklist usa JSON validado. A exclusão da categoria preserva os itens associados. habit_entries é único por pessoa, hábito e data. account_options persiste preferências e identificadores de avisos lidos.
- agenda_search e agenda_report executam com as políticas do solicitante. A busca retorna até 50 resultados. A exportação JSON consulta somente registros pessoais acessíveis e não exporta sessões ou segredos.
- agenda_feedback aceita cinco solicitações por conta por hora. requests contém as mensagens destinadas à administração. agenda_messages e agenda_moderate consultam e moderam solicitações e comunicados. bulletins mostra aos usuários apenas publicações válidas.
- As métricas distinguem contas habilitadas de contas com login recente. O monitoramento registra a resposta da consulta ao banco. Não há telemetria de infraestrutura.

## Testes

Use os comandos na raiz do projeto. Os três cenários SQL usam transações com rollback e pressupõem cadastro e módulos habilitados. Execute somente no banco local de teste.

```powershell
node_modules/.bin/tsc.cmd --noEmit
npm.cmd test
npm.cmd run build -- --outDir "$env:TEMP/agendalec-qa/check"
git -c core.whitespace=cr-at-eol diff --check
$OutputEncoding = [Text.UTF8Encoding]::new($false)
foreach ($test in Get-ChildItem supabase/tests/*.sql) {
  Get-Content -Raw -Encoding utf8 $test.FullName | docker exec -i supabase_db_agendalec-local psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres
  if ($LASTEXITCODE -ne 0) { throw $test.Name }
}
```

O roteiro de navegador em scripts/local-e2e.cjs usa Chrome, playwright-core e @axe-core/playwright. Essas ferramentas estão na pasta temporária de QA desta máquina. O modo user cria uma conta aleatória em example.org e dados de teste no banco local. Anote o identificador da conta gerada para remover apenas essa conta ao terminar. O modo admin pede e-mail e senha separados por espaço no terminal sem eco. Execute-o com um administrador autorizado a gerenciar configurações.

```powershell
$env:NODE_PATH = "$env:TEMP/agendalec-qa/node_modules"
node scripts/local-e2e.cjs user
node scripts/local-e2e.cjs admin
```

## Inventário e limites

Foram alterados .gitignore, src/App.tsx, src/app/layouts/UserLayout.tsx, src/app/providers/CalendarProvider.tsx e as páginas CalendarPage, DashboardPage e RoutinePage sobre o redesign local existente. Novos arquivos em src/platform incluem Access, Admin, AgendaExtras, Focus, Insights, Messages, PlannerPage, Profile, planner.ts, planner.test.ts e platform.css. A estrutura do banco está nas sete migrações 20261215, em supabase/config.toml e nos testes SQL. A inicialização e os testes de navegador ficam em scripts. Nenhuma dependência de execução foi adicionada. Nenhum arquivo de código foi removido.

O teste de navegador usou 320×568, 390×844, 768×1024 e 1366×768 com movimento reduzido. O axe verificou regras automáticas selecionadas de WCAG. Não há certificação de acessibilidade, testes de leitor de tela, teclado virtual físico, métricas de desempenho de campo ou scripts de lint e formatação. Não houve teste de entrega externa, confirmação real de e-mail, troca de senha ou exclusão definitiva.

Os avisos são internos. As metas usam progresso manual. Os vínculos disponíveis variam por módulo. Os prazos e hábitos aparecem no planejamento do dia, sem replicar eventos. A exportação atual é JSON. As flags são globais. O histórico pessoal é consultado em lotes, mas coleções muito grandes ainda precisam de paginação visual. A exclusão de conta é uma solicitação para revisão humana. Encerrar o pedido não apaga dados. Antes de publicar, defina o procedimento e o prazo de atendimento e retenção dos registros e da auditoria. Não há exclusão automática nem política de retenção aprovada.

## Reversão

Para reverter a interface, restaure a versão anterior do frontend preservando a autorização no banco. Para reverter dados, faça backup antes das migrações, restaure em outra instância de teste e valide as contas e políticas antes da troca. Não remova as tabelas privadas enquanto as políticas dependerem delas. Prefira migrações corretivas incrementais. A versão local não foi aplicada em produção.

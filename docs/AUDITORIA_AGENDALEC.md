> Registro histórico anterior à consolidação de segurança. Siga os [guias atuais](README.md) para configurar e operar a aplicação.

# AgendaLec • Auditoria de persistência e aparência

Revisão local de 15/12/2026. Base de trabalho limpa em `feat/agendalec-2-supabase` (1c1089e). Comparação com as referências Git disponíveis localmente, sem sincronizar ou publicar alterações.

## Banco de dados e Supabase

Há duas respostas para “original”, conforme a data de referência.

- Em 27/10, o primeiro commit disponível, `ac601df`, já declarava `@supabase/supabase-js` e fazia chamadas nos providers de autenticação, calendário e tema. `622ec2e` centralizou o cliente, `6d4ed07` versionou o schema e `8afef9c` documentou a configuração. O nome do primeiro SQL começa por 2024, mas isso não data a integração. O histórico não explica a escolha inicial ou comprova um banco anterior a esse commit.
- Em 03/11, depois de `95198c9`, a linha que chegou à main substituiu a integração. `fa6998a` explica que o navegador precisava de uma API para acessar PostgreSQL próprio. Introduziu Express, pg e login com bcrypt/JWT. `e46d71f` trocou pg por Prisma. Em 04/11, `d541e1f` migrou a autenticação para Better Auth. Essa é a arquitetura mais recente em `origin/main` (eaeedd2).
- A main local ficou 12 commits atrás. A implementação de dezembro partiu de `95198c9`, que ainda usava Supabase. Eu ampliei essa base antes de comparar as branches. `b51f256` acrescentou sete migrations, configuração e testes, `9e135ae` integrou os módulos e `1c1089e` documentou e automatizou a execução local. Não há diferença no package.json entre 95198c9 e 1c1089e. O histórico registra desenvolvimento divergente, sem evidência de transferência das contas do PostgreSQL próprio.

| Aspecto | origin/main | Branch atual |
| --- | --- | --- |
| Cliente e conexão | src/lib/api.ts → Express, server/src/dataApi.js usa `dataRouter.use(requireAuth)` e `execute(prisma, req.user.id, body)` | src/lib/supabase.ts usa `createClient`, SDK direto no navegador, REST e RPC |
| Persistência | server/src/db.js cria PrismaClient. server/src/config.js aceita DATABASE_URL ou DB_*. PostgreSQL configurado pelo operador | PostgreSQL do projeto indicado por VITE_SUPABASE_URL. Local em Docker, REST pelo gateway na porta 55421, banco em 55422 |
| Autenticação | server/src/auth.js, Better Auth com adaptador Prisma, bcrypt e sessão em cookie. Tabelas users, accounts, sessions e verifications | src/app/providers/AuthProvider.tsx usa signInWithPassword, signUp, resetPasswordForEmail e observação de sessão pelo SDK. Supabase Auth, auth.users e auth.sessions |
| Agenda | server/prisma/schema.prisma, dataOps.js e routineOps.js. profiles, calendars, events, holiday_dates, routine_rules e routine_exceptions | Mesmas famílias de dados em public, acessadas por CalendarProvider, ThemeProvider, SettingsPage e services/routineService.ts. RLS, auth.uid() e funções SQL |
| Novos módulos | Schema Prisma analisado não contempla os equivalentes da plataforma de dezembro | src/platform/Access.tsx, Admin.tsx, planner.ts, Insights.tsx, Messages.tsx e Profile.tsx. planner_items, habit_entries, requests, bulletins, account_options e agenda_private para contas, flags e auditoria |
| Operação | server/prisma/migrations (init e better_auth), scripts/user.js, server/test/api.integration.js com TEST_API_URL. docker/compose.yaml sobe API e web | supabase/migrations, testes SQL transacionais, db.seed desativado em config.toml. Modelo da rotina acionado pela interface. docker/compose.yaml fornece URL e chave pública ao build web, sem provisionar o banco |

O cliente atual importa o SDK de fato. A presença de módulos em server/node_modules não ativa a API da outra branch. Prisma e Better Auth não são dependências do frontend desta branch. Não encontrei import de class-variance-authority em src. Não removi pacotes. O ambiente local tem variáveis das duas arquiteturas. O Vite em desenvolvimento utiliza o override ignorado .env.development.local. O .env base aponta para outro destino Supabase. Um build padrão pode usar esse destino, portanto não se deve usar o bundle de produção em QA. Nenhum serviço remoto foi consultado para conferir dados.

Confirmei o serviço PostgreSQL 18 e o cluster Supabase locais em execução. A conexão de leitura ao PostgreSQL nativo com a configuração local foi recusada por autenticação. Isso não demonstra falha do banco nem permite inventariar seus registros. O PostgreSQL do Supabase tinha uma conta antes da QA. Os dados de teste foram criados apenas nele. Não encontrei gravação dupla nem sincronização. Não é possível afirmar quais registros reais são exclusivos ou duplicados sem comparar as bases com autorização. Os módulos novos e seus controles dependem do schema desta branch. O Supabase é necessário para executá-la hoje, inclusive fora dos testes. A arquitetura da main demonstra uma alternativa viável, que ainda precisa receber as funcionalidades novas.

### Recomendação e decisão pendente

Preservar o PostgreSQL próprio da main como destino preferencial. Evitar ligar o frontend desta branch ao servidor da main sem adaptação. Remover o SDK agora interromperia sessões, preferências, agenda e administração. Não houve troca de provedor, modificação de schema, exclusão, reset, deploy ou alteração do banco nativo.

1. Autorizar separadamente o trabalho de integração e identificar a instância canônica. Conferir os acessos de leitura e o histórico de migrations sem iniciar o servidor com DB_AUTO_MIGRATE habilitado.
2. Em ambiente isolado com dados sintéticos, portar o modelo de permissões, controles de propriedade, flags e módulos ausentes para Prisma e API. Preservar o Flow do Dia, backup e importação da main. Usar TEST_API_URL da API isolada para os testes dela.
3. Antes de qualquer transferência, obter autorização específica, validar backup restaurável e comparar contagens, chaves e colisões. Mapear IDs de conta e suas referências, calendários, eventos, feriados, regras, exceções, preferências, itens pessoais, histórico, solicitações e registros administrativos. Não associar pessoas apenas por e-mail. Não copiar tokens de sessão ou presumir compatibilidade de hashes.
4. Ensaiar a conversão em cópia autorizada. Definir continuidade de acesso e recuperação, validar RBAC, isolamento, contagens e reversão. Só então decidir o corte para uma fonte de escrita. Desativação de infraestrutura exige outra decisão.

### Correções compatíveis com a base atual

O calendário gravava a referência 350 ms após carregar, inclusive sem mudança. Configurações e rotina também liam e regravavam todo o JSON de preferências. Uma gravação atrasada podia reverter a escolha recém-salva. Agora services/preferences.ts ignora patches idênticos, compara o JSONB lido na condição do UPDATE e refaz a mesclagem em caso de conflito. Uma inserção concorrente é tratada separadamente. A solução não exige migration. O formulário de compromisso passou a usar valores iniciais por montagem, com a chave já existente por evento/data. A data usada no efeito da URL agora é estável para impedir reaberturas de criação rápida.

## Sistema de temas

Em 1c1089e, src/styles/tokens.css definia --color-bg, --color-surface, --color-text-primary, bordas e sombras com neutros areia no escopo comum. Cada data-palette substituía apenas --color-primary e --color-primary-dark. O index.html antecipava a pintura com um fundo quente fixo. O gradiente de apresentação, os textos do login, o backdrop e o indicador da amostra também tinham valores quentes literais. O problema aparecia mesmo com a preferência correta no perfil. Não há Tailwind configurado. Algumas classes com nomes de utilitários sequer tinham implementação.

O HTML repõe apenas os dois identificadores públicos do cache. A folha de tokens é carregada no head. O CSS resolve data-theme por color-scheme, inclusive a preferência do sistema em tempo real. Os sete valores de data-palette definem suas próprias superfícies, tinta, textos, bordas e realces. color-mix deriva seleção, foco, fundos de controles, elevação, sombras, hover e estados ativos em cada escopo. Sucesso, aviso, erro e informação têm pares próprios independentes. A cor sugerida para uma nova categoria acompanha a amostra clara da identidade, pois o seletor salva um hexadecimal estável. Cores já escolhidas continuam sendo dados da pessoa. Transparências brancas do ornamento do login são decorativas.

ThemeProvider continua usando profiles.preferences para identificar a escolha da conta. Agendamento, prévia e console não têm outro motor de temas. Os identificadores claro, escuro, automatico e as sete chaves de paleta permanecem compatíveis com os perfis anteriores. Uma conta sem preferência válida começa em Sistema e Warm Sand. Em caso de erro de leitura, mantém-se a pintura atual. A prévia não grava até a confirmação.

## Melhorias visuais

- Fundo, navegação, painéis, campos e diálogos têm níveis próprios. Ações primárias, secundárias, de contorno, discretas e destrutivas compartilham a base de botão. A tela dividida de autenticação foi mantida.
- Minha rotina prioriza o dia. A barra aberta mantém o mês, a semana e Hoje. O seletor indica a data atual por sublinhado, seleção por fundo e traço e atividade por ponto e quantidade no nome acessível. A lista habitual usa separadores. Cópia, resumo e semana detalhada são expansíveis.
- O menu Produtividade agrupa destinos secundários no desktop. A administração permanece separada. O trilho compacto tem rótulos ao passar o ponteiro ou focar e aceita Escape. Celular conserva quatro destinos e um menu de linhas. A prévia inclui ações, campo, item selecionado, texto, fundo e card.
- As transições são locais e respeitam movimento reduzido. A aplicação usa CSS moderno com light-dark, color-mix e :has. A QA foi feita no Chrome.

## Evidências

A galeria local está em `%TEMP%/agendalec-qa/temas/index.html`. A pasta contém 190 PNGs e os relatórios matrix.json, responsive.json e verify.json. As imagens são locais e temporárias. As quatro anteriores mostram Configurações e Rotina em Lavender nos dois modos. A conta estava vazia antes e recebeu uma rotina e dois compromissos durante a QA. Há uma máscara magenta nas imagens iniciais. A matriz registra o momento do teste administrativo temporário. Os menus por largura foram recapturados com o perfil comum após o último ajuste. A comparação é visual, sem afirmação de igualdade pixel a pixel.

| Identidade | Chave | Claro | Escuro |
| --- | --- | --- | --- |
| Warm Sand | areia | areia-claro-routine.png | areia-escuro-routine.png |
| Lavender | violeta | violeta-claro-routine.png | violeta-escuro-routine.png |
| Sage Green | verde | verde-claro-routine.png | verde-escuro-routine.png |
| Slate Blue | azul | azul-claro-routine.png | azul-escuro-routine.png |
| Dusty Rose | rosa | rosa-claro-routine.png | rosa-escuro-routine.png |
| Burgundy | vinho | vinho-claro-routine.png | vinho-escuro-routine.png |
| Terracota | laranja | laranja-claro-routine.png | laranja-escuro-routine.png |

A matriz cobre configurações, visão geral, administração, calendário, rotina, tarefas vazias, dica da barra compacta, menu, diálogo e erro de horário em cada par. Os selects nativos foram vistos fechados. O popup interno do sistema operacional não foi capturado. Menus usam dialog, sem biblioteca separada de popovers.

## Validações

- Vitest passou em 21 testes de 8 arquivos. TypeScript sem emissão e build Vite passaram. O build usou as variáveis locais e diretório temporário fora de dist. Não existe script lint. A verificação de espaços passou com `git -c core.whitespace=cr-at-eol diff --check`, preservando finais de linha do projeto.
- Supabase local real, sem mocks. isolation.sql, permissions.sql e workflows.sql passaram em transações revertidas. Cobrem isolamento, promoção indevida, painel, suspensão, revogação, permissões especiais, flags, mensagens, busca e relatórios. O backend da main não foi executado nesta branch.
- Cadastro sintético, saída, novo login, restauração ao navegar e recarregar, negação de /admin e painel temporariamente autorizado. A conta de teste foi devolvida a USER, sem permissões especiais. A conta e os registros sintéticos permanecem no ambiente local para respeitar a restrição de exclusão. A solicitação de recuperação foi aceita e o Mailpit recebeu a mensagem. A troca final não foi executada. O código atual redireciona ao login, sem um tratamento dedicado de PASSWORD_RECOVERY. O formulário normal do perfil pede senha atual. Não considerar recuperação ponta a ponta aprovada.
- Verificados rotina e compromisso após recarga, cadastro e conclusão de tarefas, categorias, metas, hábitos, notas, foco, busca, exportação, relatórios, notificações e feedback. Duas gravações concorrentes de data e cor preservaram ambos os valores no perfil sintético.
- 602 medições no navegador, 43 por combinação. Menor contraste de texto medido de 5,06 para 1 e de borda/foco de 3,31 para 1. Nova passagem das 14 prévias confirmou 14 fundos distintos e os mesmos limites após o ajuste de categoria. Sistema acompanhou claro e escuro emulado. O rascunho da prévia não vazou para a próxima rota.
- Larguras 320, 390, 768, 1280 e 1600 px, além dos 1366 px da matriz. Sem overflow horizontal de documento ou diálogo nos cenários medidos. Axe sem violações nos recortes avaliados de Lavender, login, mobile, menus e módulos pessoais. Houve testes de foco, Escape e navegação. Não houve certificação WCAG, teste manual com leitor de tela ou validação em Safari e Firefox.
- As skills especializadas listadas no pedido não estavam disponíveis no catálogo. A auditoria foi manual e os testes usaram Playwright Core e axe já disponíveis no ambiente de QA, sem alterar dependências do projeto.

### Reprodução em desenvolvimento

Usar somente o ambiente local descrito em PLATAFORMA_LOCAL.md, Chrome e as dependências de QA acessíveis pelo NODE_PATH. O script scripts/theme-qa.cjs requer QA_EMAIL sintético no formato visual-UUID@example.org e QA_PASSWORD descartável via ambiente. Não usar dados reais. As fases register e data criam registros. A fase matrix requer perfil de teste já autorizado como administrador. A fase responsive exercita a recuperação local e deve usar esse mesmo perfil de teste administrativo. As fases verify e preview usam o perfil comum com os dados da fase data. O teste scripts/local-e2e.cjs fixture espera conta sintética comum ainda sem itens do planner. Os scripts não fazem limpeza. O diretório temporário de evidências é reutilizado.

### Arquivos modificados

- `docs/AUDITORIA_AGENDALEC.md`
- `scripts/theme-qa.cjs`
- `src/services/preferences.ts`
- `index.html`
- `scripts/local-e2e.cjs`
- `src/app/layouts/UserLayout.tsx`
- `src/app/providers/CalendarProvider.tsx`
- `src/app/providers/ThemeProvider.tsx`
- `src/components/dashboard/Dashboard.tsx`
- `src/components/dashboard/Indicators.tsx`
- `src/components/dashboard/NextEvents.tsx`
- `src/components/events/EventForm.tsx`
- `src/components/events/EventList.tsx`
- `src/components/recurrence/RecurrenceConfig.tsx`
- `src/components/ui/Button.tsx`
- `src/components/ui/Input.tsx`
- `src/components/ui/Select.tsx`
- `src/index.css`
- `src/pages/CalendarPage.tsx`
- `src/pages/RoutinePage.tsx`
- `src/pages/SettingsPage.tsx`
- `src/platform/PlannerPage.tsx`
- `src/platform/platform.css`
- `src/services/routineService.ts`
- `src/styles/components.css`
- `src/styles/planning.css`
- `src/styles/tokens.css`

# Chat Omnia no AgendaLec

## Como a incorporação funciona

O loader externo renderiza o widget. O React conecta a sessão no modo v2.

1. O React consulta `GET /api/omnia/config` e copia o script do template `#omnia-widget` de `index.html`. No modo v2, define `data-system-id` e, quando disponível, `data-agent-id` antes de carregar `embed.js`. O modo público omite ambos porque o SDK exige um provedor de token quando recebe qualquer um deles. Se a consulta ou o carregamento falhar, o React tenta novamente após dois segundos. Se a falha persistir, usuários autenticados com acesso podem tentar novamente pelo botão no canto inferior direito.
2. O loader cria o botão flutuante `omnia-embed-button` e injeta no `<head>` um `<link rel="stylesheet">` para `https://projeto-itia-dois.cloud.grupopw2c.com.br/embed-widget.css`.
3. Ao clicar, o loader cria o iframe `omnia-embed-frame` apontando para `https://projeto-itia-dois.cloud.grupopw2c.com.br/?embed=1&theme=dark&layout=desktop` (em telas pequenas, sem `layout`).
4. A comunicação pai ↔ iframe usa `postMessage` com validação de `event.origin` e `event.source` no loader. O loader **não** faz `fetch` nem `EventSource`: REST e SSE ocorrem dentro do iframe, sob a CSP do documento do Omnia.
5. Em desenvolvimento, o plugin `omnia-local` do `vite.config.mts` troca o endereço do loader por `OMNIA_LOCAL_WIDGET_ORIGIN`, desde que seja `http://127.0.0.1:<porta>`. Em produção a tag permanece com a origem pública.

A incorporação pública funciona sem identidade Host. Para habilitar a integração autenticada, consulte a seção de integração v2 abaixo.

## Trocar o agente no Portainer

Na stack AgendaLec, defina `OMNIA_AGENT_ID` com o UUID público do agente e atualize a stack para recriar a API. Um valor inválido impede a inicialização da API. Deixe vazio para omitir o ID do widget e do token. Nunca coloque uma chave secreta nessa variável.

Em v2, confirme antes que o Registry do Omnia aceita o campo `agentId` no token assinado e que o widget suporta `data-agent-id`. Versões com validação estrita que desconhecem o campo rejeitam o token.

Após publicar as imagens com essa implementação, as próximas trocas de ID dispensam recompilação. Recarregue a página e compare o campo `agentId` de `/api/omnia/config` com `document.querySelector('script[src*="embed.js"]')?.dataset.agentId` no console.

## CSP: onde é definida e qual política chega ao navegador

Há **uma única** CSP no repositório: `docker/nginx.conf`, copiada para `/etc/nginx/conf.d/default.conf` por `docker/Dockerfile`. O Express não usa Helmet e não define `Content-Security-Policy`; `index.html` não tem `<meta http-equiv="Content-Security-Policy">`. Em produção o Cloudflare acrescenta apenas `Nel`, `Report-To` e `cf-cache-status`, sem sobrescrever a CSP.

Política anterior (Nginx):

```text
default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:
```

Política atual (Nginx):

```text
default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' https://projeto-itia-dois.cloud.grupopw2c.com.br; frame-src 'self' https://projeto-itia-dois.cloud.grupopw2c.com.br; style-src 'self' 'unsafe-inline' https://projeto-itia-dois.cloud.grupopw2c.com.br; font-src 'self'; img-src 'self' data: blob:
```

### Justificativa de cada alteração

| Diretiva | Valor | Motivo |
| --- | --- | --- |
| `script-src` | + `https://projeto-itia-dois.cloud.grupopw2c.com.br` | Único script externo necessário: `embed.js`. Origem exata, sem wildcard. |
| `frame-src` | + `https://projeto-itia-dois.cloud.grupopw2c.com.br` | Necessária para criar `omnia-embed-frame`. Sem ela, o iframe é bloqueado mesmo com o loader carregando. `'self'` é mantido. |
| `style-src` | + `https://projeto-itia-dois.cloud.grupopw2c.com.br` | O loader injeta `embed-widget.css`, que estiliza botão e moldura. Mantido o `'unsafe-inline'` pré-existente, necessário também para os `style.zIndex` aplicados pelo loader. **Nenhuma nova permissão unsafe-inline foi adicionada.** |
| `font-src` | `'self'` (explícito) | A Inter é auto-hospedada. A diretiva explicita o que já era herdado de `default-src 'self'` e impede fontes remotas. |
| `connect-src` | inalterada (ausente) | O loader não comunica com a origem do Omnia pelo documento principal. REST/SSE ficam no iframe. Não há necessidade comprovada de ampliação. |
| `script-src-elem` | inalterada (ausente) | Não existe diretiva `script-src-elem` na política; por isso o navegador usa `script-src` como fallback para o `<script src>`. Se um dia for adicionada, deve conter **ao menos** `'self'` e a origem do Omnia, sob pena de bloquear o loader novamente. |

Permissões preservadas: `default-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`, `form-action 'self'`, `img-src 'self' data: blob:` e os headers `X-Frame-Options DENY`, `X-Content-Type-Options nosniff`, `Referrer-Policy no-referrer` e `Permissions-Policy`. Não há `unsafe-eval`, wildcard, `data:` para scripts nem `connect-src` para terceiros.

### `frame-ancestors` do Chat Omnia

O documento servido pelo Omnia responde com `Content-Security-Policy: frame-ancestors *`. Isso autoriza o AgendaLec a incorporá-lo, mas é mais permissivo do que o necessário. O ideal seria `frame-ancestors https://agendalec.aleczon.dpdns.org`. **Essa alteração é no repositório Omnia e não foi feita**; depende de autorização e de uma mudança coordenada no servidor deles. Enquanto isso, a proteção do AgendaLec permanece intacta: `frame-ancestors 'none'` e `X-Frame-Options DENY` impedem que terceiros embutam o AgendaLec.

## Google Fonts e Inter

A aplicação declara `Inter` em `--font-family`, mas não deve depender do Google Fonts. A fonte é instalada como dependência local `@fontsource/inter` e importada em `src/index.css` (pesos 400, 500, 600 e 700, subconjunto `latin`, que cobre os acentos do português). O Vite emite os arquivos `woff2` em `/assets` e a política `font-src 'self'` os autoriza. Não há requisição a `fonts.googleapis.com` nem a `fonts.gstatic.com`, portanto nenhuma exceção de CSP é necessária e a identidade visual é preservada.

## Cloudflare Insights

O navegador tenta carregar `https://static.cloudflareinsights.com/beacon.min.js/...`, mas esse script **não existe** no repositório nem no HTML devolvido pela origem: ele é injetado na borda do Cloudflare. Não há configuração, token ou código no AgendaLec que indique uso intencional de Web Analytics; por isso a origem **não** foi adicionada à CSP — ampliar `script-src` apenas para silenciar o console enfraqueceria a política sem justificativa.

Para remover o erro na borda (mudança manual, fora deste repositório):

1. Painel do Cloudflare → selecione a zona `agendalec.aleczon.dpdns.org`.
2. Em **Web Analytics & Insights** (ou **Speed → Web Analytics**), desative a injeção do script de analytics / remova o site do Cloudflare Web Analytics.
3. Se a injeção vier de **Rules → Transform Rules** ou de um Worker que reescreve HTML, remova a regra que acrescenta `static.cloudflareinsights.com/beacon.min.js`.
4. **Caching → Configuration → Purge Everything** e recarregue a página com cache bypassado.
5. Confirme que `curl.exe -sS https://agendalec.aleczon.dpdns.org/ | Select-String beacon` não retorna nada e que o console não mostra mais o bloqueio.

Se a equipe confirmar que o analytics é intencional, a única exceção aceitável é adicionar `https://static.cloudflareinsights.com` a `script-src` em `docker/nginx.conf`, com registro da justificativa. Não use wildcard nem `unsafe-inline`.

## Diagnóstico de falhas de carregamento

```powershell
# CSP efetiva em producao (deve aparecer uma unica vez e corresponder a docker/nginx.conf)
curl.exe -sSI https://agendalec.aleczon.dpdns.org/ | Select-String -Pattern 'content-security-policy'

# HTML servido: a tag do loader precisa estar presente
curl.exe -sS https://agendalec.aleczon.dpdns.org/ | Select-String -Pattern 'embed.js'

# Politica do iframe (frame-ancestors precisa permitir a origem hospedeira)
curl.exe -sSI "https://projeto-itia-dois.cloud.grupopw2c.com.br/?embed=1" | Select-String -Pattern 'content-security-policy'

# Cascas do widget estilo e script
curl.exe -sSI https://projeto-itia-dois.cloud.grupopw2c.com.br/embed-widget.css
curl.exe -sSI https://projeto-itia-dois.cloud.grupopw2c.com.br/embed.js
```

No DevTools:

- A mensagem `Note that 'script-src-elem' was not explicitly set, so 'script-src' is used as a fallback` é esperada; a causa é a origem ausente em `script-src`.
- Verifique `document.getElementById('omnia-embed-button')` e, após abrir, `document.getElementById('omnia-embed-frame')`.
- Em `Network`, confirme que `embed.js` e `embed-widget.css` retornam 200 e que o iframe carrega `/?embed=1`.
- Se houver duas linhas `content-security-policy` na resposta, há política duplicada (por exemplo, um header injetado pelo Cloudflare além do Nginx). Nesse caso as diretivas são intersectadas: a interseção mais restritiva vence. Identifique a origem da segunda linha antes de alterar qualquer arquivo.

O teste `server/test/csp.unit.js` (executado pelo CI) falha se alguma dessas permissões for removida ou se uma origem indevida for acrescentada.

## Como remover o widget público

Se o modo v2 estiver ativo, primeiro siga a reversão do servidor indicada abaixo.

1. Remova o bloco `<template id="omnia-widget">` de `index.html`.
2. Em `docker/nginx.conf`, restaure `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, remova `frame-src` e, se não houver outras fontes locais, remova `font-src 'self'`.
3. Opcional: remova o plugin `omnia-local` de `vite.config.mts` e a variável `OMNIA_LOCAL_WIDGET_ORIGIN` dos ambientes locais.
4. Reconstrua a imagem web e publique. A fonte Inter permanece local; não é necessário voltar a usar Google Fonts.
5. O efeito colateral do loader (botão, CSS e iframe) desaparece. Nenhuma rota da API é afetada.

## Integração autenticada v2

O modo público continua sendo o padrão. O componente `src/platform/Omnia.tsx` consulta `GET /api/omnia/config`. Com `registry=true`, o SDK é inicializado quando há sessão válida e acesso disponível. O iframe é destruído na troca de sessão. O loader é código externo com privilégios da página e requer uma origem controlada. Um widget público que apareça enquanto a configuração carrega ou em caso de falha não tem acesso às ferramentas.

### Ativação controlada

1. Salve a configuração, as imagens por digest e um backup restaurável. Atualize o Core autenticado e o Web com a rota v2 conforme `docs/agenda-lec.md` no repositório Omnia. O registro precisa usar `agendalec_primary`, sistema e base `host_agendalec`, tenant `agendalec`, chave `v1`, origem e base HTTPS exatas do AgendaLec.
2. Aplique a migration `20261218000100_omnia_actions` com o papel de migração e reaplique `server/scripts/runtime-grants.sql` com `runtime=agenda_runtime`. O serviço da API deve usar esse login sem BYPASSRLS. Verifique que o job de migração terminou antes de ativar o modo.
3. Em `docker/stack.yml` use `BETTER_AUTH_URL=https://agendalec.aleczon.dpdns.org`, sem barra final. Defina `OMNIA_GATEWAY_KEY` igual a `OMNIA_SECRET_AGENDA_SIGN` no processo registry e `OMNIA_HOST_KEY` igual a `OMNIA_SECRET_AGENDA_API`. Gere dois segredos independentes de 32 bytes aleatórios em hexadecimal, distintos de Better Auth, JWT e sessão. Nunca use VITE, HTML, URL, logs ou o repositório para as chaves.
4. Publique API e interface compatíveis. Defina `OMNIA_SHARED_EMBED=v2` apenas após verificar os callbacks. Deixe `OMNIA_WRITE_USERS` vazio para leitura. Esse modo fornece leituras a todos os usuários ativos segundo as permissões. Use ambiente restrito para o piloto. Após validar as leituras, inclua apenas UUIDs das contas de teste separados por vírgula e habilite as respectivas ferramentas no registro. Não há seleção de tenant pelo cliente.
5. Mantenha a origem do widget e a CSP atuais. As chamadas do pai usam a mesma origem do AgendaLec e cookies HTTP-only. O iframe chama a própria origem do Omnia. O callback é servidor a servidor. Não libere CORS genérico, Google Fonts ou Insights para tentar corrigir a integração.

### Contrato e segurança

- `POST /api/omnia/token` recebe a página e o identificador da sessão da aba. Better Auth autentica o cookie. A API compara Origin e sessão, valida a conta e assina HMAC-SHA256 por até 60 segundos. O Core consome o token uma vez. A página é uma sugestão de interface filtrada. Usuário, tenant e permissões vêm do servidor.
- `POST /api/omnia/context` e `/api/omnia/tools/execute` exigem Bearer de serviço e `X-Omnia-Contract-Version: 1.0.0`. A API confere sistema, integração, tenant e sessão ativa em transação. O catálogo é recalculado na execução. Os títulos são dados externos e podem conter instruções falsas. O modelo não recebe credencial de banco, cookie ou chave. Títulos, datas e identificadores de registros podem ser processados pelo provedor e ficar no histórico do Omnia. Avalie retenção e consentimento antes de habilitar contas reais.
- Leituras limitadas a 20 resultados por consulta. Agenda de hoje e amanhã pelo fuso do perfil, próximos eventos, tarefas pendentes ou em andamento, regras ativas e pesquisa por termo nos dados permitidos. O fallback de fuso é America/Fortaleza. Rotinas não expandem ocorrências.
- Criação de tarefa por título e evento por título, início e fim ISO com deslocamento. Edição de título de evento, tarefa ou regra de rotina ativa e conclusão de tarefa por UUID. Exclusões não são expostas. A ferramenta só grava uma proposta. Leia o resumo em diálogo nativo antes de confirmar. A proposta expira em cinco minutos. Fechar o chat ou interromper SSE não equivale a cancelar uma proposta.
- `POST /api/omnia/pending` consulta propostas da sessão enquanto o chat está aberto para um escritor. `POST /api/omnia/decide` exige sessão, id e confirm booleano. O servidor bloqueia a linha, revalida autorização e versão do alvo e usa o mesmo serviço de dados da aplicação. Repetir a decisão não duplica a gravação. O resultado atualiza o calendário, as regras ou a lista de tarefas. Se a rede cair, consulte os dados antes de repetir o pedido.
- Correlacione `host.tool_execution` e `omnia` pelo identificador da chamada. A tabela privada relaciona conversa, chamada, proposta e estado. Ela contém dados pessoais e é removida em cascata com a sessão. O vencimento bloqueia a execução, mas não apaga o conteúdo. Defina retenção dos logs e da tabela na operação.

### Diagnóstico de agenda_access

O AccessProvider chama a RPC no login, a cada 30 segundos, no foco e no evento agenda-access. Nginx encaminha para api:3001. A API autentica a sessão, aplica os controles da plataforma e consulta public.agenda_access() para retornar permissões, sinalizadores e suspensão ou revogação. Uma falha pode impedir a inicialização autenticada. A RPC não transporta chamadas de ferramenta. O cliente agrupa consultas simultâneas e mede a duração. O guard registra atrasos, erros e desconexões sem conteúdo do pedido.

Na recorrência, colete horário UTC, status, tempos de DNS, TCP, TLS e primeira resposta, CF-Ray e X-Request-ID, sem exportar cookies ou tokens. Compare com a borda, o log Nginx, o evento agenda_access e a espera do pool PostgreSQL. Uma conexão que nem alcançou a origem precisa de diagnóstico na rede. Um pedido registrado pela API exige análise de autenticação, pool e SQL. A resposta pública 401 sem sessão não reproduz o timeout autenticado.

### Verificação e reversão

No banco local descartável agendalec_test, aplique migrations e grants como no CI. Configure NODE_ENV=test, DATABASE_URL em 127.0.0.1 com a senha do login agenda_runtime e DB_SSL=false. Rode `node --test server/test/omnia-v2.integration.js`, `npm test`, `npm run typecheck` e `npm run build`. A API de teste ocupa a porta 3027. O roteiro integrado com Chromium está no Omnia. Confira a persistência em duas contas, confirmação dupla, recusa, cancelamento, logout e pesquisa. Valide manualmente também uma rotina existente.

Para reverter, retire os escritores e desative a integração no registro. Remova as quatro opções OMNIA da API e volte ao modo público, verifique a sessão e o calendário e restaure imagens anteriores se necessário. Preserve o banco e a trilha de auditoria. Não reverta automaticamente alterações já confirmadas.

## Homologação local do proxy legado (dados de teste)

Integração opcional para homologação com dados de teste. Mantenha a tag de embed.js no index.html. Sem as variáveis OMNIA do servidor, o roteador fica desativado. A implementação exige loopback e recusa NODE_ENV=production.

### Configuração por processo

Use bases descartáveis separadas com as migrations de cada projeto. Execute o servidor AgendaLec com o papel de runtime sem BYPASSRLS. O Core exige Knowledge publicado e credenciais NVIDIA somente no backend. Gere dois segredos aleatórios distintos de pelo menos 32 caracteres, exclusivos desta integração.

| Processo | Valores do ensaio |
| --- | --- |
| API AgendaLec | API_HOST=127.0.0.1, API_PORT=4319, BETTER_AUTH_URL=http://127.0.0.1:45173, CORS_ORIGIN e BETTER_AUTH_TRUSTED_ORIGINS com http://127.0.0.1:45173,http://127.0.0.1:44173 |
| API AgendaLec | OMNIA_CORE_URL=http://127.0.0.1:4318, OMNIA_GATEWAY_KEY igual a HOST_GATEWAY_KEY, OMNIA_HOST_KEY igual a HOST_HTTP_API_KEY |
| Core | CORE_HOST=127.0.0.1, CORE_PORT=4318, HOST_CONTEXT_ENABLED=1, HOST_ADAPTER=http, HOST_HTTP_BASE_URL=http://127.0.0.1:4319, HOST_GATEWAY_ID=host_agendalec, NVIDIA_TOOL_CALLING_ENABLED=1 |
| Widget Vite em 127.0.0.1 porta 44173 | VITE_API_BASE_URL=http://127.0.0.1:4319/api/omnia |
| AgendaLec Vite em 127.0.0.1 porta 45173 | VITE_API_URL=/api, DEV_API_URL=http://127.0.0.1:4319, OMNIA_LOCAL_WIDGET_ORIGIN=http://127.0.0.1:44173 |

Inicie a API com npm start em server e os frontends com npm run dev -- --host 127.0.0.1 --port PORTA. O Vite do AgendaLec troca o endereço da tag apenas ao servir em desenvolvimento. Nunca use uma origem de widget de terceiros com acesso credenciado à API. No ensaio local, as portas compartilham o domínio dos cookies. Em produção será necessário isolar origens, restringir o acesso do iframe, revisar o transporte da sessão e o tratamento dos dados enviados ao modelo.

### Verificação

Em banco de teste com cadastro habilitado, inicie a API e rode `node --test test/omnia.integration.js` em server com NODE_ENV=test, TEST_API_URL=http://127.0.0.1:4319, TEST_ORIGIN=http://127.0.0.1:45173 e OMNIA_HOST_KEY do ensaio. O teste cria duas contas e um evento, valida isolamento e encerra uma sessão. Descarte o banco ao terminar.

Para verificar a interface, cadastre eventos distintos em duas contas para amanhã. Abra o widget e pergunte “Omnia, quais são meus compromissos de amanhã?”. Compare horário e título. Depois experimente “Quais são minhas tarefas pendentes?” e “Liste minhas regras ativas de rotina.”.

O proxy envia a identidade da sessão Better Auth ao Core. Os retornos de contexto e execução exigem a credencial de serviço e passam por agenda_active() e RLS. O calendário usa o fuso do perfil com padrão America/Fortaleza. O limite é de 20 itens por consulta, com indicador de truncamento e títulos de até 120 caracteres. As rotinas mostram regras ativas sem calcular feriados ou exceções. As ferramentas não alteram dados. Títulos e horários entram na resposta do modelo e podem ficar no histórico do Core.

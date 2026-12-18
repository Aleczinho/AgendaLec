# Chat Omnia no AgendaLec

## Como a incorporação funciona

A integração é feita por um loader externo, sem código React para o widget:

1. `index.html` carrega `https://projeto-itia-dois.cloud.grupopw2c.com.br/embed.js` com `defer`.
2. O loader cria o botão flutuante `omnia-embed-button` e injeta no `<head>` um `<link rel="stylesheet">` para `https://projeto-itia-dois.cloud.grupopw2c.com.br/embed-widget.css`.
3. Ao clicar, o loader cria o iframe `omnia-embed-frame` apontando para `https://projeto-itia-dois.cloud.grupopw2c.com.br/?embed=1&theme=dark&layout=desktop` (em telas pequenas, sem `layout`).
4. A comunicação pai ↔ iframe usa `postMessage` com validação de `event.origin` e `event.source` no loader. O loader **não** faz `fetch` nem `EventSource`: REST e SSE ocorrem dentro do iframe, sob a CSP do documento do Omnia.
5. Em desenvolvimento, o plugin `omnia-local` do `vite.config.mts` troca o endereço do loader por `OMNIA_LOCAL_WIDGET_ORIGIN`, desde que seja `http://127.0.0.1:<porta>`. Em produção a tag permanece com a origem pública.

Não há `window.Omnia.init(...)` na aplicação. Consequência: o widget roda no modo de embed genérico, sem `tokenProvider`, sem `system` e sem `parentOrigin`; portanto **nenhuma ferramenta Host com dados do AgendaLec é solicitada ou autorizada** pelo navegador. O backend `/api/omnia` também se recusa a iniciar com `NODE_ENV=production` (`server/src/omnia.js`). A integração Host somente existe para o ensaio local descrito no final deste documento.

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

## Como desabilitar a integração

1. Remova o bloco `<script src=".../embed.js" ...></script>` de `index.html`.
2. Em `docker/nginx.conf`, restaure `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, remova `frame-src` e, se não houver outras fontes locais, remova `font-src 'self'`.
3. Opcional: remova o plugin `omnia-local` de `vite.config.mts` e a variável `OMNIA_LOCAL_WIDGET_ORIGIN` dos ambientes locais.
4. Reconstrua a imagem web e publique. A fonte Inter permanece local; não é necessário voltar a usar Google Fonts.
5. O efeito colateral do loader (botão, CSS e iframe) desaparece. Nenhuma rota da API é afetada.

## Segurança, identidade e limitações atuais

- **Disponibilidade:** a tag é global, então o botão aparece em todas as páginas, inclusive na tela de login. Não há permissão Host associada a ele; ainda assim, se o produto exigir exibição apenas após autenticação, a mudança deve ser feita no carregamento condicional do loader e homologada separadamente.
- **Identidade e Host:** o modo atual não chama `Omnia.init`, não envia `tenant-token` nem `parentOrigin`, e o roteador `/api/omnia` não é iniciado em produção. Não há empréstimo de sessão Better Auth, cookies do AgendaLec não são enviados ao Omnia e nenhuma ferramenta de leitura/escrita de agenda é habilitada automaticamente.
- **Histórico entre usuários:** `AuthProvider` fecha o iframe quando o ID da sessão muda (clicando no botão do loader), evitando que o painel aberto continue visível após logout ou troca de conta. O Omnia mantém sua própria sessão em cookie `omnia_sid` na origem dele; o AgendaLec não consegue apagar esse cookie cross-origin. Em caso de uso compartilhado do mesmo navegador por contas diferentes, o histórico do chat pode permanecer no Omnia. A correção depende de rotação/limpeza de sessão no Omnia e/ou de `Omnia.init` com `tokenProvider` vinculado à sessão — ambos exigem autorização e homologação, e não foram alterados aqui.
- **Terceiros e isolamento:** as credenciais Better Auth são HttpOnly e SameSite=Lax; o iframe é cross-origin e não recebe esses cookies. Com bloqueio de cookies de terceiros ativo no navegador, o chat pode perder a sessão própria do Omnia; o AgendaLec continua funcional.
- **Fail-open:** indisponibilidade do `embed.js`, do CSS ou do iframe não afeta login, sessão, calendário nem API. Os recentes bloqueios de CSP confirmaram isso: a aplicação carregou e operou normalmente com o widget bloqueado.
- **Recomendação pendente (fora do escopo deste hotfix):** restringir `frame-ancestors` no Omnia à origem do AgendaLec e avaliar o acionamento de `Omnia.init` com emissão de token por sessão antes de expor ferramentas Host.

## Homologação local (dados de teste)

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

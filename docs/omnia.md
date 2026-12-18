# Omnia no AgendaLec local

Integração opcional para homologação com dados de teste. Mantenha a tag de embed.js no index.html. Sem as variáveis OMNIA do servidor, o roteador fica desativado. A implementação exige loopback e recusa NODE_ENV=production.

## Configuração por processo

Use bases descartáveis separadas com as migrations de cada projeto. Execute o servidor AgendaLec com o papel de runtime sem BYPASSRLS. O Core exige Knowledge publicado e credenciais NVIDIA somente no backend. Gere dois segredos aleatórios distintos de pelo menos 32 caracteres, exclusivos desta integração.

| Processo | Valores do ensaio |
| --- | --- |
| API AgendaLec | API_HOST=127.0.0.1, API_PORT=4319, BETTER_AUTH_URL=http://127.0.0.1:45173, CORS_ORIGIN e BETTER_AUTH_TRUSTED_ORIGINS com http://127.0.0.1:45173,http://127.0.0.1:44173 |
| API AgendaLec | OMNIA_CORE_URL=http://127.0.0.1:4318, OMNIA_GATEWAY_KEY igual a HOST_GATEWAY_KEY, OMNIA_HOST_KEY igual a HOST_HTTP_API_KEY |
| Core | CORE_HOST=127.0.0.1, CORE_PORT=4318, HOST_CONTEXT_ENABLED=1, HOST_ADAPTER=http, HOST_HTTP_BASE_URL=http://127.0.0.1:4319, HOST_GATEWAY_ID=host_agendalec, NVIDIA_TOOL_CALLING_ENABLED=1 |
| Widget Vite em 127.0.0.1 porta 44173 | VITE_API_BASE_URL=http://127.0.0.1:4319/api/omnia |
| AgendaLec Vite em 127.0.0.1 porta 45173 | VITE_API_URL=/api, DEV_API_URL=http://127.0.0.1:4319, OMNIA_LOCAL_WIDGET_ORIGIN=http://127.0.0.1:44173 |

Inicie a API com npm start em server e os frontends com npm run dev -- --host 127.0.0.1 --port PORTA. O Vite do AgendaLec troca o endereço da tag apenas ao servir em desenvolvimento. Nunca use uma origem de widget de terceiros com acesso credenciado à API. No ensaio local, as portas compartilham o domínio dos cookies. Em produção será necessário isolar origens, restringir o acesso do iframe, revisar o transporte da sessão e o tratamento dos dados enviados ao modelo.

## Verificação

Em banco de teste com cadastro habilitado, inicie a API e rode node --test test/omnia.integration.js em server com NODE_ENV=test, TEST_API_URL=http://127.0.0.1:4319, TEST_ORIGIN=http://127.0.0.1:45173 e OMNIA_HOST_KEY do ensaio. O teste cria duas contas e um evento, valida isolamento e encerra uma sessão. Descarte o banco ao terminar.

Para verificar a interface, cadastre eventos distintos em duas contas para amanhã. Abra o widget e pergunte “Omnia, quais são meus compromissos de amanhã?”. Compare horário e título. Depois experimente “Quais são minhas tarefas pendentes?” e “Liste minhas regras ativas de rotina.”.

O proxy envia a identidade da sessão Better Auth ao Core. Os retornos de contexto e execução exigem a credencial de serviço e passam por agenda_active() e RLS. O calendário usa o fuso do perfil com padrão America/Fortaleza. O limite é de 20 itens por consulta, com indicador de truncamento e títulos de até 120 caracteres. As rotinas mostram regras ativas sem calcular feriados ou exceções. As ferramentas não alteram dados. Títulos e horários entram na resposta do modelo e podem ficar no histórico do Core.

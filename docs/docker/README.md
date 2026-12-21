# Portainer com Docker Standalone

## Primeira instalação em rede privada

A stack docker/stack.yml usa Docker Compose. Não requer Swarm, domínio, checkout do código no servidor nem tarefas no sistema operacional. O PostgreSQL 18 começa vazio em volume próprio. A stack não importa automaticamente o banco da máquina de desenvolvimento. Use apenas dados sintéticos enquanto estiver em HTTP.

1. O CD publica as imagens no GHCR quando o push ocorre na main. Para a primeira instalação ou para puxar manualmente, em Images use Pull com a referência `ghcr.io/<owner>/agendalec-<serviço>:<tag>` (web, api e ops). O acesso anônimo funciona apenas se o pacote for público; caso contrário configure o registry `ghcr-cd` conforme a seção de publicação.
2. Para nova instalação, após npm ci --prefix server, rode node scripts/prepare-stack.mjs http://IP-DO-SERVIDOR:8080 substituindo o IP. Se já existir docker/stack.env, ele será preservado. Guarde uma cópia segura fora do servidor. As cinco credenciais são exclusivas para essa instalação. A conta de aplicação não tem permissão de migração. O usuário de backup tem leitura integral com BYPASSRLS e deve permanecer isolado.
3. Em Stacks, Add stack, Web editor, escolha um nome estável e cole docker/stack.yml. Em Environment variables, Load variables from .env file, selecione **docker/stack.env**. O .env da raiz é para o computador local. Não envie arquivos privados ao Git. Acesso administrativo ao Portainer permite ler variáveis, portanto proteja também o próprio painel e use canal protegido para carregar segredos.
4. Confira IMAGE_TAG com o SHA importado ou a branch importada, develop ou main. BETTER_AUTH_URL deve coincidir com a origem do navegador e APP_PORT. Para o primeiro cadastro em ambiente de teste restrito, ative ALLOW_REGISTRATION=true temporariamente. Clique em Deploy the stack. Após cadastrar, desative o cadastro e atualize a stack. SMTP ausente impede o envio de links. Não use credenciais reais em HTTP.
5. postgres deve ficar saudável, migrate deve terminar com código 0, api e web devem ficar saudáveis. Abra /api/ready na origem configurada. A porta publicada é só a do site. Restrinja a rede por firewall, pois ela escuta nas interfaces do servidor. O bootstrap administrativo exige e-mail verificado e MFA conforme [segurança](../security.md).
6. O serviço backup cria uma cópia ao iniciar e às 02h de São Paulo diariamente. Procure backup_ok nos logs e confira os pares .dump e .sha256 no volume backups, pasta agendalec. O healthcheck acusa a falta de arquivo recente após 26 horas. A remoção automática está desativada. Acompanhe espaço livre, copie para armazenamento independente e faça ensaios de [restauração](../backup-and-restore.md).

## Atualizações

Preserve o nome da stack, volumes e credenciais. Alterar senhas no formulário não atualiza roles já criadas. Antes de mudar IMAGE_TAG, valide uma cópia restaurável e revise o SQL. O serviço migrate executa migrate deploy e aplica grants antes da API. Não remova o volume em caso de erro. Verifique logs de migrate e postgres. Uma atualização de imagem com o mesmo nome pode reutilizar o contêiner existente. Prefira o SHA.

A primeira stack é para homologação em LAN mesmo se as imagens vierem de main. Antes de expor o app à internet, use o procedimento de produção abaixo. Ele usa um banco externo com TLS e duas imagens. A migração do volume para esse destino deve ser planejada e testada à parte.

## Compose para PostgreSQL externo

O Compose base inicia a API e o site em desenvolvimento. A API usa ../.env ou AGENDA_ENV_FILE relativo ao Compose. Forneça as variáveis de [configuração](../POSTGRES_PASSO_A_PASSO.md) por arquivo privado montado pelo operador. Aponte ao PostgreSQL externo acessível aos contêineres. O serviço opcional postgres.dev.yml é exclusivo para desenvolvimento.

## Publicação com aprovação

### Fluxo de promoção entre branches

1. Abra uma pull request da branch de trabalho para `develop`. O workflow executa CI e auditoria de dependências nesse destino; não publica imagens nem atualiza o Portainer.
2. Depois da validação e aprovação em `develop`, abra uma pull request de `develop` para `main`. A publicação só começa depois que a PR for mesclada e o push resultante em `main` passar pelo CI e pela auditoria.
3. Acompanhe o job `cd` em GitHub Actions. Ele testa a stack, publica as imagens no GHCR e chama o deploy do Portainer. Considere a atualização concluída após o job terminar e a verificação de prontidão responder com sucesso.

1. Push na main dispara CI, auditoria de dependências e o job de CD. O CD constrói as três imagens, testa a stack em banco descartável, publica no GHCR (`ghcr.io/<owner>/agendalec-{web,api,ops}:<sha>` e `:latest`) e atualiza a stack no Portainer pelo script `scripts/deploy-portainer.mjs`, que exige os secrets `PORTAINER_URL`, `PORTAINER_API_KEY`, `PORTAINER_ENDPOINT_ID`, `PORTAINER_STACK_ID`, `GHCR_PULL_PAT` e `PORTAINER_READY_URL`. Push na develop roda apenas CI e auditoria, sem deploy. A Cloudflare limita upload a 100 MB, portanto as imagens não atravessam o domínio: o servidor as baixa do GHCR e pela rede pública do Portainer trafega só o JSON da API.
2. O pull do servidor exige o registry `ghcr-cd` configurado no Portainer com o token de leitura `GHCR_PULL_PAT` (escopo `read:packages`, token clássico). O script cria ou atualiza esse registro automaticamente antes do redeploy. Sem ele, o pull de imagens privadas falha.
3. Valide a origem e integridade da publicação no GHCR antes de encaminhar tráfego em homologação. Defina API_IMAGE e WEB_IMAGE da mesma revisão e APP_PORT livre, padrão 8080. Valide com docker compose -f docker/compose.yaml -f docker/compose.production.yaml config --quiet. O override define production. Não exponha a porta da API.
4. Configure o proxy externo de docker/https.conf.example com domínio e certificados válidos. Substitua apenas PUBLIC_HOST, TLS_CHAIN, TLS_KEY e APP_PORT. Valide nginx -t, renovação, cookies, CSP, redirecionamento HTTP na borda e o IP real em cada salto. O proxy interno sobrescreve os cabeçalhos com o endereço do salto anterior. Sem repasse confiável o limite por IP pode agrupar clientes. Não habilite confiança universal. Proteja também logs de erro e do balanceador contra URLs de recuperação.
5. Aplique as [migrations](../PRISMA.md) com conta separada e revise os grants. Após autorização use os dois arquivos Compose na mesma ordem com up -d --no-build. Verifique /api/live, /api/ready, sessão, envio de e-mail, isolamento e histórico antes de encaminhar tráfego.
6. Alerte em 503, aumento de 429 ou 5xx, latência, smtp_failed, falta de backup e expiração de certificado. Os logs da API têm identificador de requisição. Restrinja acesso e defina retenção com a operação. Para rollback rápido, rode `IMAGE_TAG=<sha-anterior> node scripts/deploy-portainer.mjs` com o mesmo ambiente de secrets.

## Rollback

Interrompa o tráfego em caso de perda de isolamento ou integridade. Volte às duas imagens anteriores apenas se forem compatíveis com o esquema e com os novos cargos. Revalide saúde e fluxos críticos. Se incompatíveis, mantenha manutenção e revise correção incremental ou restauração em banco separado, reconciliação e troca de destino autorizada. Não reaplique o schema antigo sobre dados ativos.

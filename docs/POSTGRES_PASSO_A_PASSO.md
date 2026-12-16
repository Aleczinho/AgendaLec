# Configuração do PostgreSQL e do ambiente

Siga [ambiente local](PLATAFORMA_LOCAL.md) e [migrations](PRISMA.md). Use .env.example como referência. Nunca publique arquivos de ambiente, arquivos de e-mail, dumps ou valores de variáveis. Reserve VITE_ para informações públicas.

|Variáveis|Uso|
|---|---|
|DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD|Conexão do servidor. DATABASE_URL tem precedência. Use um banco agendalec_test separado para integração.|
|DB_SSL, DB_POOL_MAX, DB_CONNECTION_TIMEOUT_MS|Em produção use true com cadeia confiável. DB_SSL explícito substitui parâmetros TLS da URL. Dimensione o pool por réplica.|
|DB_AUTO_MIGRATE|Mantenha false. A publicação usa uma etapa separada.|
|API_HOST, API_PORT, API_BODY_LIMIT|Use loopback local e 3001. Em contêiner escute a rede interna. Limite padrão de 10 MB.|
|NODE_ENV, ALLOW_REGISTRATION|production ativa as verificações obrigatórias. Abra cadastro apenas por decisão do operador.|
|BETTER_AUTH_URL, BETTER_AUTH_TRUSTED_ORIGINS, CORS_ORIGIN|Origem exata sem barra final e listas separadas por vírgula. Prefira mesma origem.|
|BETTER_AUTH_SECRET|Gere 32 bytes aleatórios ou mais. Guarde em cofre com procedimento de recuperação e teste o impacto de rotação nos fatores.|
|SMTP_URL, SMTP_FROM|URL smtp ou smtps sem parâmetros e remetente validado. Exija TLS e valide entrega e domínio.|
|TRUSTED_PROXY|Apenas IPs ou redes controladas do proxy imediatamente anterior. Confirme o IP observado pela API antes de liberar.|
|PG_BOOTSTRAP_PASSWORD|Somente para a instância Docker local nova. Use segredo distinto do login da API.|

A aplicação local usa o arquivo da raiz e depois server/.env sem substituir variáveis já fornecidas. O serviço em Docker recebe as variáveis do operador. Para cópias consulte [backup e restauração](backup-and-restore.md).

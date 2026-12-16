# Verificação local e em CI

Use Node 22 e siga [ambiente local](PLATAFORMA_LOCAL.md). Verifique npm run typecheck, npm test, node --test server/test/security.unit.js e npm run build -- --no-sourcemap. Não há script de lint dedicado. Confira também git diff --check e a sintaxe dos arquivos JS e MJS com node --check.

## Integração com banco real

Prepare um PostgreSQL local isolado na base agendalec_test. Confira a URL efetiva, em especial quando DATABASE_URL estiver definida. Com as variáveis exclusivas dessa base, aplique as [migrations](PRISMA.md) e rode node server/scripts/integration.js. Reserve a porta 3011. O script inicia uma API temporária com segredo aleatório, caixa de saída temporária e cadastro habilitado. Os registros sintéticos persistem na base de testes. Não use credenciais de produção. Executar o arquivo de teste diretamente sem TEST_API_URL pode pular testes.

O ensaio node server/scripts/restore-drill.mjs usa binários PostgreSQL 18 no PATH em diretório temporário novo. Testa bootstrap, proteção do último administrador, grants, dump, restauração, dados e API com login restrito. Os testes usam outra conexão para preparar os cenários. Os dois logins só compartilham senha nesses ambientes descartáveis.

Confira os totais de executados e ignorados. Cubra cadastro, falha de autenticação, revogação, reset, TOTP, recuperação, conta suspensa, separação de usuários, autorização da administração e respostas de suporte. Execute em série para evitar disputa pela porta.

## Antes da publicação

Repetir em homologação com HTTPS, provedor SMTP, proxy e Node 22. Conferir limites por cliente, alarmes, falha de banco, restauração externa, acesso concorrente e regressão visual conforme [design system](design-system.md). Usar contas de teste. Não gravar senhas, cookies, links de uso único nem códigos de recuperação em screenshots ou artefatos.

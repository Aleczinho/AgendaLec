# Autenticação e autorização

Better Auth usa Prisma e cookies HttpOnly com SameSite=Lax, Secure em HTTPS e produção. A sessão tem prazo configurado de sete dias. A API exige origens cadastradas, rejeita escritas com cookie sem Origin e recusa POST entre sites. Mantenha o site e a API na mesma origem. O navegador recebe o identificador da sessão para revogação, sem o token de autenticação no JSON.

Novas senhas usam bcrypt com custo 12, mínimo de 12 caracteres, máximo de 72 bytes e rejeição de padrões comuns. A avaliação do formulário é orientativa. O servidor repete a validação. A resposta de credenciais inválidas evita distinguir e-mail inexistente de senha errada. Há limites por processo e contadores compartilhados em PostgreSQL com chaves HMAC para e-mail, segundo fator, operações privilegiadas e consultas grandes.

## Acesso efetivo

|Operação|USER|SUPPORT|ADMIN|SUPER_ADMIN|
|---|---|---|---|---|
|Dados pessoais, perfil e sessões próprias|Sim|Sim|Sim|Sim|
|Atender solicitações|Não|Sem ID do solicitante na fila|Sim|Sim|
|Listar contas e publicar comunicados|Não|Não|Sim|Sim|
|Suspender, reativar e revogar sessões de terceiros|Não|Não|Apenas USER|Exceto SUPER_ADMIN|
|Alterar funcionalidades|Não|Não|Com manage_settings|Sim|
|Atribuir USER, SUPPORT ou ADMIN e consultar auditoria global|Não|Não|Não|Sim|
|Consultar agenda privada de terceiros, senha ou hash pela interface|Não|Não|Não|Não|

O backend decide a partir da sessão válida, conta ativa e capacidades em server/src/authorization.js. ADMIN e SUPER_ADMIN precisam de segundo fator verificado na sessão para administrar. Os antigos ADMIN permanecem ADMIN. O campo legado manage_roles não autoriza promoções. Mudança de cargo ou de permissões invalida sessões. Gestão de contas, revogação administrativa e alteração de funcionalidades exigem senha e motivo. Não inclua informações pessoais nos motivos. Ações que alterem o próprio cargo são recusadas.

## Operação do proprietário

Com autorização e identidade verificadas, confirme o e-mail e ative TOTP na central de segurança. Guarde os códigos de recuperação fora da aplicação. O operador com a role proprietária das migrations deve conferir o UUID da conta ativa e executar uma única vez em psql, com variável account_id fornecida pelo operador.

```sql
SELECT agenda_private.bootstrap(:'account_id'::uuid);
```

O procedimento registra a ação e bloqueia nova inicialização. Entre novamente e valide o desafio. Não existe promoção automática nem endpoint público para criar o proprietário. Em perda simultânea do autenticador e dos códigos, encaminhe para revisão manual de identidade, com dupla aprovação, registro e procedimento de recuperação ensaiado antes de liberar produção.

## Recuperação e privacidade

Em produção a verificação de e-mail é obrigatória, com link por 30 minutos. O reset usa link por 15 minutos, revoga sessões e rejeita reutilização. Em desenvolvimento com API em 127.0.0.1 sem SMTP, os arquivos em ~/.agendalec/outbox contêm links pessoais. Restrinja acesso e retenção. Em produção a API verifica a conexão SMTP ao iniciar. Valide chegada, expiração, destinatário e falhas em homologação.

Em /security o usuário vê até 100 sessões ativas e os 15 eventos recentes da própria conta. Dispositivo é uma estimativa do navegador. Datas de atualização da sessão não indicam cada interação. Para exclusão use o atendimento com confirmação de identidade e registro de decisão. Defina retenção e descarte com o responsável pelos dados. A auditoria de runtime não tem permissão normal de alteração ou exclusão. O proprietário do banco ainda requer controle externo.

## Content Security Policy

A CSP é definida apenas em `docker/nginx.conf` e é entregue ao navegador pelo Nginx; o Express não usa Helmet e o HTML não tem meta CSP. A política mantém `default-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`, `form-action 'self'` e autoriza de forma explícita somente a origem do Chat Omnia em `script-src`, `frame-src` e `style-src`. Inter é auto-hospedada, então `font-src 'self'` não depende do Google Fonts. Não há `unsafe-eval`, `connect-src` para terceiros nem wildcard. O script de Cloudflare Insights é injetado na borda e não teve origem liberada: veja [omnia.md](omnia.md#cloudflare-insights) para desabilitá-lo. O teste `server/test/csp.unit.js` protege essas regras no CI.

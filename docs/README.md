# Documentação do AgendaLec

## Arquitetura

O navegador carrega a aplicação React 19 com TypeScript. Em desenvolvimento o Vite encaminha /api. Na publicação, o proxy HTTPS encaminha para Nginx que entrega os arquivos e repassa /api ao Express. Better Auth verifica cookies e gerencia fatores. A API valida as operações e estabelece a identidade no PostgreSQL dentro da transação Prisma 6. O Nodemailer envia mensagens transacionais. As preferências locais de exibição não substituem os registros no servidor.

- [Ambiente local](PLATAFORMA_LOCAL.md) e [configuração](POSTGRES_PASSO_A_PASSO.md)
- [Banco e migrations](PRISMA.md) e [backup e restauração](backup-and-restore.md)
- [Autenticação, autorização e privacidade](security.md) e [ameaças](threat-model.md)
- [Chat Omnia e CSP da integração](omnia.md)
- [Operação e entrega](docker/README.md) e [testes](testing.md)
- [Design system](design-system.md) e [avaliação de produção](production-readiness.md)

CONTEXTO_GERAL.md, README_ANTIGO.md, AUDITORIA_AGENDALEC.md e historico/ registram versões anteriores. Consulte os guias acima para executar o projeto.

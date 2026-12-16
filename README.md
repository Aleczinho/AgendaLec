# AgendaLec

Agenda pessoal com React 19, Vite, TypeScript e uma API Express 4.22 (lockfile atual) sobre Node 22. O PostgreSQL é o único banco persistente. Better Auth usa Prisma 6. E-mails saem via Nodemailer.

[Instalar no Portainer com Compose](docs/docker/README.md) · [Stack de homologação](docker/stack.yml)

**Estado de desenvolvimento.** Consulte [diagnóstico e pendências](docs/production-readiness.md) antes de publicar.

1. Siga [ambiente local](docs/PLATAFORMA_LOCAL.md) e [banco](docs/PRISMA.md). Nunca sobrescreva um .env existente com exemplos.
2. Verifique [autenticação e permissões](docs/security.md), [backup e restauração](docs/backup-and-restore.md) e [implantação](docs/docker/README.md).
3. Execute npm run typecheck, npm test, node --test server/test/security.unit.js e npm run build. A integração exige PostgreSQL isolado. Veja [testes](docs/testing.md).

[Documentação](docs/README.md) · [Ameaças](docs/threat-model.md) · [Interface](docs/design-system.md)

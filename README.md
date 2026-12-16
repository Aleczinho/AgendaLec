<div align="center">

# 📅 AgendaLec

**Agenda pessoal com isolamento por usuário no PostgreSQL, autenticação completa e deploy automático.**

![React](https://img.shields.io/badge/React_19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Express](https://img.shields.io/badge/Express_4-000000?style=for-the-badge&logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL_18-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![Node](https://img.shields.io/badge/Node_22-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/CI%2FCD-2088FF?style=for-the-badge&logo=githubactions&logoColor=white)

[Instalar no Portainer](docs/docker/README.md) ·
[Documentação](docs/README.md) ·
[Segurança](docs/security.md) ·
[Design system](docs/design-system.md) ·
[Diagnóstico](docs/production-readiness.md)

---

</div>

## ✨ Visão geral

O AgendaLec é uma aplicação web de agenda pessoal com **privacidade por construção**: cada linha de dado pessoal pertence a um usuário, filtrada pela identidade estabelecida na transação, com RLS no PostgreSQL e papéis distintos de migração, execução e backup.

| Camada | Tecnologia |
|---|---|
| 🎨 Frontend | React 19 + TypeScript + Vite |
| 🔄 Estado/Router | React Router 7 |
| ⚙️ API | Express 4.22 (Node 22) |
| 🗄️ Banco | PostgreSQL 18 + Prisma 6 |
| 🔐 Auth | Better Auth (bcrypt, TOTP/MFA, códigos de recuperação) |
| ✉️ E-mail | Nodemailer (SMTP) |
| 📦 Empacotamento | Docker (web, api, ops) |
| 🚀 Entrega | GitHub Actions → GHCR → Portainer |

## 🏗️ Arquitetura

```mermaid
flowchart LR
    subgraph Cliente
        B[🖥️ Navegador]
    end

    subgraph Servidor["🖥️ Servidor (192.168.0.7)"]
        subgraph Proxy["Borda (Cloudflare)"]
            CF[cloudflared tunnel]
        end
        subgraph Stack["Stack Portainer"]
            N[Nginx<br/>web :80]
            A[API Express<br/>:3001]
            P[(PostgreSQL 18<br/>RLS por usuário)]
            BK[Backup diário<br/>02h BRT]
        end
    end

    subgraph Nuvem
        GH[GitHub Actions]
        GHCR[(GHCR<br/>imagens por SHA)]
    end

    B -->|HTTPS| CF
    CF -->|túnel| N
    N -->|arquivos estáticos| B
    N -->|/api| A
    A -->|Prisma + RLS| P
    BK -->|pg_dump| P
    GH -->|push por SHA| GHCR
    GHCR -->|pull| N
    GH -.->|API JSON| CF
```

## 🚀 Pipeline de entrega

```mermaid
flowchart LR
    U[👨‍💻 push] --> D{branch?}
    D -->|develop| CI1[CI + auditoria<br/>sem deploy]
    D -->|main| CI[CI completo<br/>testes + typecheck + build]
    CI --> AUD[auditoria de dependências]
    AUD --> VAL[stack de teste<br/>banco descartável]
    VAL --> PUB[GHCR<br/>imagens por SHA + latest]
    PUB --> DEP[Portainer API<br/>registry + redeploy]
    DEP --> SAUDE[saúde dos containers<br/>+ /api/ready]
```

> 💡 **Rollback rápido:** `IMAGE_TAG=<sha-anterior> node scripts/deploy-portainer.mjs` com os mesmos secrets.

## 📁 Estrutura

```
agendalec/
├── 📂 src/               # React (páginas, componentes, estilos, temas)
├── 📂 server/            # API Express, Prisma, migrations e scripts
│   ├── prisma/migrations/
│   ├── scripts/          # backup, restore-drill, integração
│   └── src/              # auth, autorização, limites, mail
├── 📂 docker/            # Dockerfiles, stack.yml, nginx, https.conf.example
├── 📂 scripts/           # prepare-stack, deploy-portainer (CD)
├── 📂 docs/              # documentação completa
├── 📂 public/            # theme.js (tema antes do React)
└── 📂 .github/workflows/ # CI e CD
```

## 🧪 Qualidade

```bash
npm run typecheck    # tipos
npm test             # 61 testes (UI, temas, contraste)
node --test server/test/security.unit.js   # senha, limites, grants
node server/scripts/integration.js         # 6 cenários de integração (exige PostgreSQL isolado)
npm run build        # produção
```

Ver mais em [testes](docs/testing.md).

## 🔐 Segurança em um olhar

- ✅ Isolamento por usuário no PostgreSQL (RLS forçada no planner)
- ✅ Separação de privilégios: `agenda_migrate`, `agenda_runtime`, `agenda_backup`
- ✅ MFA (TOTP + códigos de recuperação), revogação de sessões, histórico
- ✅ RBAC com `USER`, `ADMIN`, `SUPPORT`, `SUPER_ADMIN` — sem elevação automática
- ✅ Limites por IP e por identidade, CSP estrita, cookies HttpOnly
- ✅ Auditoria de alterações protegida contra runtime
- ✅ Backup diário com checksum SHA-256 e ensaio de restauração
- ✅ Headers de segurança no Nginx (CSP, HSTS, frame-deny)
- ✅ CI com PostgreSQL real + auditoria de dependências a cada push
- ✅ CD com imagens imutáveis por SHA, pull pelo próprio servidor

Detalhes completos em [segurança](docs/security.md) e [ameaças](docs/threat-model.md).

## 🚑 Rollback e operação

- [Instalação Portainer](docs/docker/README.md) — primeira instalação, atualização, rollback
- [Backup e restauração](docs/backup-and-restore.md) — dump, checksum, ensaio
- [Produção](docs/production-readiness.md) — diagnóstico, pendências, critérios
- [Prisma e migrations](docs/PRISMA.md) — contas de banco, grants
- [Ameaças](docs/threat-model.md) — modelo de ameaças

## 📄 Licença

Privado — todos os direitos reservados.

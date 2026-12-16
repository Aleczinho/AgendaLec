# Backup e restauração

Use os binários PostgreSQL 18 no PATH. Configure uma conta de serviço isolada e somente leitura com acesso integral inclusive às tabelas FORCE RLS. O DBA pode conceder BYPASSRLS somente à role dedicada de backup com SELECT e USAGE limitados ao banco. Não use o runtime. Nunca passe --enable-row-security para contornar uma falha do dump.

Defina PGHOST, PGPORT, PGUSER, PGDATABASE, PGPASSFILE (arquivo privado), BACKUP_DIR (caminho absoluto em volume criptografado separado). Use PGSSLMODE=verify-full e raiz confiável para rede externa. Execute:

```sh
node server/scripts/backup.mjs
```

O arquivo custom inclui public, agenda_private e o histórico do Prisma. Só se torna .dump após validação do catálogo, com SHA-256 separado. Proteja os dois arquivos e mantenha uma segunda cópia imutável fora do servidor. A soma detecta corrupção, não adulteração conjunta. Proteja separadamente as definições de roles, certificados e o segredo Better Auth. Sem o segredo original os fatores criptografados podem ficar ilegíveis.

A imagem de operações instala docker/backup.cron.example no crond do contêiner. Para um host Linux sem Docker configure o caminho do Node e injete as variáveis no agendador do sistema. Teste o envio do alerta e o recebimento de backup_ok. Configure alerta externo para ausência de cópia em 24 horas. BACKUP_DAYS=7, BACKUP_WEEKS=4 e BACKUP_MONTHS=3 preservam o último ponto de cada período. A remoção só é habilitada com BACKUP_PRUNE=yes, após validar a réplica externa e aprovar retenção. Sem isso nenhum arquivo antigo é removido.

## Ensaio

1. Prepare um servidor de restauração isolado, sem tráfego da aplicação, com as roles necessárias. Use PGHOST=127.0.0.1 e PGPORT desse servidor. PGDATABASE deve indicar o nome da pasta do banco de origem. A conta de restauração precisa criar um banco novo e restaurar os proprietários. Não use a conta do runtime.
2. Defina RESTORE_DATABASE=agendalec_restore_ seguido de um identificador exclusivo. Execute node server/scripts/backup.mjs NOME.dump. A rotina compara SHA-256, recusa nomes não previstos e aborta se o banco já existir. Não usa --clean.
3. Compare totais e amostras autorizadas, vínculos, privilégios, migrations, RLS, login e isolamento. Registre duração, horário do snapshot, falhas e responsável. Não aponte produção ao banco de ensaio.
4. Para repetir o teste exclusivamente sintético execute node server/scripts/restore-drill.mjs. Ele cria um cluster temporário restrito ao loopback, aplica SQL, testa grants, restaura, roda a suíte em cópia separada e encerra o cluster. Não apaga o diretório. Não contém dados reais.

Objetivos propostos de RPO 24 h e RTO 4 h ainda sem evidência operacional. Avaliar WAL/PITR para janelas menores. A stack agenda cópias locais automaticamente enquanto o serviço backup estiver rodando. Ainda não existe replicação externa.

import { prisma } from '../src/db.js'
try {
  const [role] = await prisma.$queryRaw`SELECT current_setting('server_version') as version,
    rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole AS unsafe,
    EXISTS(SELECT FROM pg_class WHERE relname='events' AND relowner=current_user::regrole) AS owns_tables
    FROM pg_roles WHERE rolname=current_user`
  if (!role || role.unsafe) throw Error()
  console.log(role)
  console.table(await prisma.$queryRaw`SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY started_at`)
  console.table(await prisma.$queryRaw`SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
    WHERE relnamespace='public'::regnamespace AND relkind='r' ORDER BY relname`)
} catch {
  console.error('Banco indisponível, privilégios excessivos ou histórico ausente.')
  process.exitCode = 1
} finally { await prisma.$disconnect() }

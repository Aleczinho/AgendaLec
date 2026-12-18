import { guard } from './security.js'
import { verifyTransport } from './mail.js'
import express from 'express'
import cors from 'cors'
import { config, configProblems } from './config.js'
import { prisma } from './db.js'
import { runMigrations } from './migrate.js'
import { auth } from './auth.js'
import { toNodeHandler } from 'better-auth/node'
import { omniaRouter } from './omnia.js'
import { dataRouter } from './dataApi.js'

const problems = configProblems()
if (problems.length > 0) {
  console.error('Configuração inválida:\n' + problems.map(problem => `  - ${problem}`).join('\n'))
  process.exit(1)
}

const app = express()
app.disable('x-powered-by')
app.set('trust proxy', process.env.TRUSTED_PROXY === '1' ? 1 : process.env.TRUSTED_PROXY || false)
app.use('/api', guard([config.authUrl,...config.trustedOrigins]))

if (config.corsOrigins.length > 0) {
  app.use(cors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
  }))
}

// O Better Auth precisa receber o stream original: monte o handler antes de express.json().
app.all('/api/auth/*', toNodeHandler(auth))
app.use(express.json({ limit: config.bodyLimit }))

app.get('/api/live', (_req,res)=>res.json({status:'ok'}))
app.get(['/api/health','/api/ready'], async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT u.two_factor_enabled,agenda_private.consume_limit('probe',1) FROM public.users u CROSS JOIN agenda_private.replies LIMIT 0`
    res.json({ status: 'ok' })
  } catch {
    res.status(503).json({ status: 'database_unavailable' })
  }
})

app.use('/api/omnia', omniaRouter(process.env))

app.use('/api', (req, res, next) => {
  const origin = req.get('origin')
  if (origin && ![config.authUrl,...config.trustedOrigins].includes(origin)) return res.sendStatus(403)
  if (req.method === 'POST' && !req.is('application/json')) return res.sendStatus(415)
  next()
}, dataRouter)

app.use('/api', (_req, res) => res.status(404).json({ error: { message: 'Rota não encontrada.' } }))

// eslint-disable-next-line no-unused-vars
app.use((error, _req, res, _next) => {
  if (error?.type === 'entity.too.large') {
    return res.status(413).json({ error: { message: 'Requisição grande demais.' } })
  }
  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { message: 'JSON inválido.' } })
  }
  console.error(JSON.stringify({event:'request_error',id:_req.id}))
  return res.status(500).json({ error: { message: 'Erro interno do servidor.' } })
})

const start = async () => {
  try {
    await prisma.$connect()
  } catch (error) {
    console.error('Conexão PostgreSQL indisponível.')
    process.exit(1)
  }
  console.log('[db] conectado')
  const [role] = await prisma.$queryRaw`SELECT rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole AS bypass, EXISTS(SELECT FROM pg_class WHERE relname='events' AND relowner=current_user::regrole) AS owns FROM pg_roles WHERE rolname=current_user`
  if (!role || role.bypass) throw new Error('A API exige um papel PostgreSQL sem SUPERUSER nem BYPASSRLS.')
  if (process.env.NODE_ENV==='production') {
    if(role.owns) throw Error('Runtime proprietário')
    await verifyTransport()
  }
  if (config.autoMigrate) await runMigrations()
  await prisma.$queryRaw`SELECT u.two_factor_enabled,agenda_private.consume_limit('probe',1) FROM public.users u CROSS JOIN agenda_private.replies LIMIT 0`

  const server = app.listen(config.port, config.host, () => {
    console.log(`[api] AgendaLec ouvindo em http://${config.host}:${config.port}`)
    if (config.allowRegistration) console.log('[api] cadastro aberto (ALLOW_REGISTRATION=true)')
  })

  const shutdown = signal => {
    console.log(`[api] ${signal} recebido, encerrando...`)
    server.close(() => prisma.$disconnect().finally(() => process.exit(0)))
    setTimeout(() => process.exit(1), 10_000).unref()
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}

start().catch(error => {
  console.error('Falha ao iniciar. Confira privilégios, migrations e SMTP.')
  process.exit(1)
})

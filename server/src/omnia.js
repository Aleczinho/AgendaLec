import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { Router } from 'express'
import { registryRouter } from './omniaRegistry.js'
import { requireAuth } from './auth.js'
import { scoped } from './platform.js'

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const tools = [{
  name: 'list_calendar_events',
  description: 'Consulta minha agenda diária, meus compromissos e eventos do calendário de hoje ou amanhã. Use tomorrow para amanhã.',
  input_schema: {
    type: 'object', properties: { day: { type: 'string', enum: ['today', 'tomorrow'] } },
    required: ['day'], additionalProperties: false,
  },
  required_permissions: ['calendar.read'],
}, {
  name: 'list_pending_tasks',
  description: 'Lista minhas tarefas pendentes ou em andamento. Use pending para as pendentes, doing para as em andamento.',
  input_schema: {
    type: 'object', properties: { status: {type: 'string', enum: ['pending','doing']} },
    required: ['status'], additionalProperties: false,
  },
  required_permissions: ['tasks.read'],
}, {
  name: 'list_routine_rules',
  description: 'Lista rotinas, regras ativas de rotina e horários configurados. Não calcula ocorrências.',
  input_schema: { type: 'object', properties: {}, additionalProperties: false },
  required_permissions: ['routine.read'],
}]

const createTask = {
  name: 'create_task',
  description: 'Cria uma tarefa pendente sem prazo na conta de demonstração. Use somente a pedido explícito do usuário, com o título informado.',
  input_schema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'], additionalProperties: false },
  required_permissions: ['tasks.create'],
}

async function executeTool(tx, user, call, available) {
  if (typeof call?.id !== 'string' || !/^[a-zA-Z0-9_.:-]{1,180}$/.test(call.id)) return null
  const tool = available.find(t => t.name === call.tool_name)
  const args = call.arguments
  if (!tool || !args || typeof args !== 'object' || Array.isArray(args)) return null
  if (tool === createTask) {
    const title = typeof args.title === 'string' && args.title.trim()
    if (Object.keys(args).length !== 1 || !title || title.length > 120 || /[\x00-\x1f]/.test(title)) return null
    await tx.$queryRaw`SELECT 1 FROM users WHERE id=${user}::uuid FOR UPDATE`
    const [existing] = await tx.$queryRaw`SELECT title FROM planner_items WHERE user_id=${user}::uuid
      AND kind='tasks' AND status='pending' AND title=${title} LIMIT 1`
    if (existing) return { created: false, already_pending: true, title }
    await tx.$executeRaw`INSERT INTO planner_items(user_id,kind,title,status) VALUES (${user}::uuid,'tasks',${title},'pending')`
    return { created: true, title, status: 'pending' }
  }
  const fields = Object.entries(tool.input_schema.properties)
  if (Object.keys(args).length !== fields.length || fields.some(([name,schema]) => !schema.enum.includes(args[name]))) return null
  if (tool.name === 'list_calendar_events') return calendar(tx, user, args.day)
  if (tool.name === 'list_pending_tasks') {
    const rows = await tx.$queryRaw`
      SELECT id,left(title,120) AS title, status, to_char(due,'YYYY-MM-DD') AS due, to_char(at_time,'HH24:MI') AS time
      FROM planner_items WHERE user_id=${user}::uuid AND kind='tasks' AND status=${args.status}
      ORDER BY due NULLS LAST, at_time, id LIMIT 21`
    return { tasks: rows.slice(0,20), truncated: rows.length > 20 }
  }
  if (tool.name === 'list_routine_rules') {
    const rows = await tx.$queryRaw`
      SELECT id,left(title,120) AS title, weekdays, schedule_type, recurrence_interval_weeks,
        to_char(start_time,'HH24:MI') AS starts, to_char(end_time,'HH24:MI') AS ends,
        to_char(valid_from,'YYYY-MM-DD') AS valid_from, to_char(valid_until,'YYYY-MM-DD') AS valid_until
      FROM routine_rules WHERE user_id=${user}::uuid AND is_active ORDER BY start_time,id LIMIT 21`
    return { rules: rows.slice(0,20), truncated: rows.length > 20 }
  }
  return null
}

async function calendar(tx, user, day) {
  const rows = await tx.$queryRaw`
    WITH profile AS (
      SELECT COALESCE((SELECT timezone FROM profiles WHERE id=${user}::uuid AND timezone IN (SELECT name FROM pg_timezone_names)),'America/Fortaleza') AS zone
    ), period AS (
      SELECT zone, (CURRENT_TIMESTAMP AT TIME ZONE zone)::date + ${day === 'tomorrow' ? 1 : 0}::int AS d FROM profile
    )
    SELECT id,left(title,120) AS title, all_day,
      to_char(start_at AT TIME ZONE zone,'YYYY-MM-DD HH24:MI') AS starts,
      to_char(end_at AT TIME ZONE zone,'YYYY-MM-DD HH24:MI') AS ends
    FROM events CROSS JOIN period WHERE user_id=${user}::uuid
      AND COALESCE(status,'') NOT IN ('cancelled','canceled')
      AND start_at < ((d+1)::timestamp AT TIME ZONE zone)
      AND (start_at >= (d::timestamp AT TIME ZONE zone) OR end_at > (d::timestamp AT TIME ZONE zone))
    ORDER BY start_at,id LIMIT 21`
  return { day, events: rows.slice(0,20), truncated: rows.length > 20 }
}

async function callback(req, res, sessions) {
  let p = req.body?.principal
  if (sessions) {
    if (p?.tenant_id !== 'agendalec') return res.sendStatus(403)
    p = sessions.get(p.user_id)
  }
  if (p?.host_id !== 'host_agendalec' || p.tenant_id != null ||
      typeof p.user_id !== 'string' || typeof p.session_id !== 'string' ||
      !uuid.test(p.user_id) || !uuid.test(p.session_id)) return res.sendStatus(403)
  const user = { id: p.user_id, sessionId: p.session_id }
  const result = await scoped({ id: req.id, user }, async tx => {
    const [flags] = await tx.$queryRaw`SELECT public.agenda_enabled('tasks') AS tasks`
    const available = tools.filter(t => t.name !== 'list_pending_tasks' || flags.tasks)
    if (flags.tasks && process.env.OMNIA_DEMO_EMAIL) {
      const [demo] = await tx.$queryRaw`SELECT 1 FROM users WHERE id=${user.id}::uuid AND email=${process.env.OMNIA_DEMO_EMAIL}`
      if (demo) available.push(createTask)
    }
    if (req.path === '/context') return {
      chat_context: {
        permissions: available.flatMap(t => t.required_permissions),
        system_context: 'AgendaLec. Horários locais. Dias da semana de 0 (domingo) a 6 (sábado). ' +
          'A Agenda reúne compromissos com horário. Rotina contém regras recorrentes. ' +
          (flags.tasks ? 'Em Tarefas (/tasks), os estados são Pendente, Em andamento, Concluída e Arquivada. Nova tarefa também está disponível na Agenda. Atualize a página para ver alterações do chat.' : ''),
      },
      tools: available,
    }
    return executeTool(tx, user.id, req.body.tool_call, available)
  })
  return result ? res.json(result) : res.sendStatus(403)
}

const allowed = /^(?:GET \/api\/(?:conversations\/(?:current|active)|suggestions|chat\/stream)|POST \/api\/(?:messages|conversations\/rotate|chat\/stream\/sse-[a-f0-9-]{36}\/message)|DELETE \/api\/chat\/stream\/sse-[a-f0-9-]{36})$/

export function omniaRouter(env) {
  const router = Router()
  const registry = env.OMNIA_SHARED_EMBED === 'v2'
  const agentId = env.OMNIA_AGENT_ID?.trim() || undefined
  if (agentId && !uuid.test(agentId)) throw Error('OMNIA_AGENT_ID deve ser um UUID')
  router.get('/config', (_req, res) =>
    res.set('Cache-Control', 'no-store').json({ registry, agentId }),
  )
  if (registry) return router.use(registryRouter(env, tools, executeTool, agentId))
  const { OMNIA_CORE_URL: url, OMNIA_GATEWAY_KEY: gateway, OMNIA_HOST_KEY: key } = env
  if (!url && !gateway && !key) return router
  if (env.NODE_ENV === 'production' || !['127.0.0.1','::1'].includes(env.API_HOST) || !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(url) ||
      gateway === key || ![gateway,key].every(v => /^[\x21-\x7e]{32,256}$/.test(v) && v !== env.BETTER_AUTH_SECRET))
    throw new Error('Configuração local da integração Omnia inválida.')
  const expected = Buffer.from('Bearer ' + key)
  const sessions = env.OMNIA_SHARED_EMBED === '1' ? new Map() : null
  function identity(user) {
    if (!sessions) return { Authorization: 'Bearer ' + gateway, 'X-Omnia-Subject': user.id, 'X-Omnia-Session': user.sessionId }
    let subject = [...sessions.values()].find(p => p.session_id === user.sessionId && p.user_id === user.id)?.subject
    if (!subject) {
      subject = randomUUID()
      if (sessions.size >= 256) sessions.delete(sessions.keys().next().value)
      sessions.set('embed:agendalec:' + subject, { subject, host_id: 'host_agendalec', user_id: user.id, session_id: user.sessionId })
    }
    const payload = 'agendalec.' + subject + '.' + (Math.floor(Date.now()/1000) + 60)
    return { 'X-Omnia-Tenant-Token': payload + '.' + createHmac('sha256',gateway).update(payload).digest('base64url') }
  }
  const fail = (res, err) => {
    if (res.destroyed) return
    if (res.headersSent) return res.destroy()
    res.sendStatus(err.status === 403 ? 403 : 502)
  }
  router.use((_req,res,next) => { res.set('Cache-Control','no-store'); next() })
  router.post(['/context','/tools/execute'], (req,res) => {
    const supplied = Buffer.from(req.get('authorization') || '')
    if (supplied.length !== expected.length || !timingSafeEqual(supplied,expected)) return res.sendStatus(401)
    callback(req,res,sessions).catch(err => fail(res,err))
  })
  router.use(requireAuth, async (req,res) => {
    if (!allowed.test(req.method + ' ' + req.path)) return res.sendStatus(404)
    const controller = new AbortController()
    res.on('close', () => controller.abort())
    try {
      await scoped(req, async () => true)
      const upstream = await fetch(url + req.path, {
        method: req.method, redirect: 'error', signal: controller.signal,
        headers: {
          ...(req.get('x-request-id') ? { 'X-Request-Id': req.get('x-request-id') } : {}),
          'Content-Type': 'application/json', ...identity(req.user),
        },
        body: req.method === 'POST' ? JSON.stringify(req.body) : undefined,
      })
      if (req.method === 'DELETE' && upstream.status === 404) {
        await upstream.body?.cancel()
        return res.sendStatus(204)
      }
      res.status(upstream.status).set('Content-Type',upstream.headers.get('content-type') || 'application/json')
      res.set('X-Accel-Buffering','no')
      res.flushHeaders()
      if (upstream.body) await pipeline(upstream.body,res)
      else res.end()
    } catch (err) { fail(res,err) }
  })
  return router
}

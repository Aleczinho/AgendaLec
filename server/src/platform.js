import { withTransaction } from './db.js'
import { ApiError } from './errors.js'

// A identidade dura só até o fim da transação, inclusive em conexões reutilizadas.
export const scoped = (req, run, checkingAccess = false) => withTransaction(async tx => {
  await tx.$queryRaw`SELECT set_config('agenda.user_id', ${req.user.id}, true),
    set_config('agenda.request_id', ${req.id}, true), set_config('agenda.session_id', ${req.user.sessionId}, true)`
  if (!checkingAccess) {
    const [access] = await tx.$queryRaw`SELECT public.agenda_active() AS active`
    if (!access.active) throw new ApiError('Acesso suspenso ou revogado.', {status:403})
  }
  return run(tx)
})

// As políticas FORCE RLS das tabelas pessoais exigem uma conexão sem BYPASSRLS.
export async function platformQuery(tx, body) {
  if (body.table !== 'bulletins') return
  if (body.op !== 'select') throw new ApiError('Acesso negado.', {status:403})
  const now = new Date()
  const data = await tx.bulletins.findMany({
    where: { archived:false, published_at:{lte:now}, OR:[{expires_at:null},{expires_at:{gt:now}}] },
    orderBy:{published_at:'desc'},
  })
  return { data, count:data.length }
}

const one = async rows => (await rows)[0].value
const command = async statement => { await statement; return null }

// Lista fechada. Os parâmetros vêm do cliente, a função e os tipos vêm da API.
export const platformRpc = {
  agenda_access: tx => one(tx.$queryRaw`SELECT public.agenda_access() AS value`),
  agenda_console: (tx, a) => one(tx.$queryRaw`SELECT public.agenda_console(
    ${a.section}, ${a.query_text ?? ''}, ${a.page_no ?? 0}::int, ${a.filter_by ?? ''}) AS value`),
  agenda_manage: (tx, a) => command(tx.$executeRaw`SELECT public.agenda_manage(
    ${a.target_id}::uuid, ${a.operation}, ${a.justification})`),
  agenda_revoke: (tx, a) => command(tx.$executeRaw`SELECT public.agenda_revoke(
    ${a.target_id}::uuid, ${a.justification})`),
  agenda_switch: (tx, a) => command(tx.$executeRaw`SELECT public.agenda_switch(
    ${a.feature}, ${a.turn_on}::boolean, ${a.justification})`),
  agenda_messages: (tx, a) => one(tx.$queryRaw`SELECT public.agenda_messages(
    ${a.section}, ${a.page_no ?? 0}::int) AS value`),
  agenda_moderate: (tx, a) => command(tx.$executeRaw`SELECT public.agenda_moderate(
    ${a.operation}, ${a.resource ?? null}::uuid, ${a.heading ?? null}, ${a.message ?? null},
    ${a.topic ?? null}, ${a.expiration ?? null}::timestamptz)`),
  agenda_feedback: (tx, a) => command(tx.$executeRaw`SELECT public.agenda_feedback(${a.topic},${a.message})`),
  agenda_replies: (tx,a)=> tx.$queryRaw`SELECT body,created_at FROM agenda_private.replies
    WHERE request_id=${a.resource}::uuid ORDER BY created_at DESC LIMIT 50`,
  agenda_reply: async (tx,a)=>{
    if(typeof a.message!=='string' || !a.message.trim() || a.message.length>2000) throw new ApiError('Resposta inválida.')
    const changed=await tx.$executeRaw`UPDATE public.requests SET status='Em análise'
      WHERE id=${a.resource}::uuid AND status<>'Encerrado'`
    if(!changed) throw new ApiError('Solicitação indisponível.')
    await tx.$executeRaw`INSERT INTO agenda_private.replies(request_id,actor,body)
      VALUES(${a.resource}::uuid,agenda_private.actor(),${a.message.trim()})`
    await tx.$executeRaw`INSERT INTO agenda_private.audit(actor,action,target,reason)
      VALUES(agenda_private.actor(),'reply',${a.resource},'Resposta ao atendimento')`
    return null
  },
  agenda_search: (tx, a) => tx.$queryRaw`SELECT * FROM public.agenda_search(${a.term})`,
  agenda_report: (tx, a) => one(tx.$queryRaw`SELECT public.agenda_report(
    ${a.from_day}::date, ${a.until_day}::date, ${a.tz}) AS value`),
}

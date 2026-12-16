import { scoped } from './platform.js'
import { ApiError } from './errors.js'

export const accountSecurity = req => scoped(req,async tx=>{
  const user_id=req.user.id
  const current=req.user.sessionId
  const {action,id}=req.body??{}
  if(action==='revoke' || action==='others' || action==='all'){
    if(action==='revoke' && (typeof id!=='string'||id===current)) throw new ApiError('Sessão inválida.')
    const where={user_id}
    if(action==='revoke') where.id=id
    if(action==='others') where.id={not:current}
    await tx.sessions.deleteMany({where})
    await tx.$executeRaw`INSERT INTO agenda_private.audit(actor,action,target,reason)
      VALUES(agenda_private.actor(),${'sessions_'+action},${user_id},'Gestão das sessões próprias')`
    return {ok:true}
  }
  if(action!=='list') throw new ApiError('Operação inválida.')
  const sessions=await tx.sessions.findMany({where:{user_id,expires_at:{gt:new Date()}},
    select:{id:true,user_agent:true,created_at:true,updated_at:true},orderBy:{updated_at:'desc'},take:100})
  const history=await tx.$queryRaw`SELECT action,created_at FROM agenda_private.audit
    WHERE target=${user_id} ORDER BY id DESC LIMIT 15`
  const account=await tx.users.findUniqueOrThrow({where:{id:user_id},select:{two_factor_enabled:true,email_verified:true}})
  return {sessions:sessions.map(s=>({...s,current:s.id===current})),history,...account}
})

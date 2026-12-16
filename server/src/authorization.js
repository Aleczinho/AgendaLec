import bcrypt from 'bcryptjs'
import { ApiError } from './errors.js'

const deny=()=>{throw new ApiError('Acesso negado.',{status:403})}
const invalid=()=>{throw new ApiError('Parâmetros inválidos.')}
const common=['requests.read','requests.respond']
const operations=[...common,'dashboard','users.read','users.suspend','sessions.revoke_users','bulletins.publish','features.read']
export function permissions(access,mfa) {
  if (!access || access.suspended || access.revoked) return []
  if (access.role==='SUPPORT') return common
  if (!mfa) return []
  if (access.role==='SUPER_ADMIN') return [...operations,'roles.assign','features.manage','audit.read']
  if (access.role==='ADMIN') return access.manage_settings?[...operations,'features.manage']:operations
  return []
}
const schemas={
  agenda_replies:['resource'],agenda_reply:['resource','message'],agenda_access:[],agenda_console:['section','query_text','filter_by','page_no'],
  agenda_manage:['target_id','operation','justification','password'],
  agenda_revoke:['target_id','justification','password'],agenda_switch:['feature','turn_on','justification','password'],
  agenda_messages:['section','page_no'],agenda_moderate:['operation','resource','heading','message','topic','expiration'],
  agenda_feedback:['topic','message'],agenda_search:['term'],agenda_report:['from_day','until_day','tz']
}
export async function authorize(tx,req,name,a,run){
  const schema=schemas[name]
  if(!schema || Object.keys(a).some(k=>!schema.includes(k))) invalid()
  for(const [key,v] of Object.entries(a)){
    if(key==='page_no'){if(!Number.isInteger(v)||v<0||v>100000) invalid()}
    else if(key==='turn_on'){if(typeof v!=='boolean') invalid()}
    else if(v!==null && (typeof v!=='string'||v.length>(key==='message'?3000:240))) invalid()
  }
  if(['agenda_search','agenda_report','agenda_feedback','agenda_replies'].includes(name)) return run()
  const [state]=await tx.$queryRaw`SELECT public.agenda_access() AS access,
    EXISTS(SELECT FROM public.sessions s JOIN public.users u ON u.id=s.user_id
      WHERE s.id=${req.user.sessionId}::uuid AND s.user_id=agenda_private.actor()
      AND u.two_factor_enabled AND s.mfa_at IS NOT NULL AND s.expires_at>now()) AS mfa`
  const access=state.access
  const grants=permissions(access,state.mfa)
  if(name==='agenda_access') return {...access,permissions:grants,
    manage_roles:grants.includes('roles.assign'),manage_settings:grants.includes('features.manage')}
  let need
  switch(name){
    case 'agenda_console':
      need=({metrics:'dashboard',users:'users.read',users_name:'users.read',users_oldest:'users.read',flags:'features.read',audit:'audit.read'})[a.section]
      break
    case 'agenda_manage': need=['restore','suspend'].includes(a.operation)?'users.suspend':'roles.assign';break
    case 'agenda_switch': need='features.manage';break
    case 'agenda_revoke': need='sessions.revoke_users';break
    case 'agenda_reply': need='requests.respond';break
    case 'agenda_messages': need=a.section==='feedback'?'requests.read':'bulletins.publish';break
    case 'agenda_moderate': need=['Encerrado','Em análise'].includes(a.operation)?'requests.respond':'bulletins.publish';break
  }
  if(!need||!grants.includes(need)) deny()
  if(['agenda_manage','agenda_switch','agenda_revoke'].includes(name)){
    if(!a.password||!a.justification?.trim()||a.justification.trim().length<3) deny()
    const account=await tx.accounts.findFirst({where:{user_id:req.user.id,provider_id:'credential'},select:{password:true}})
    if(!account?.password||!await bcrypt.compare(a.password,account.password)) deny()
  }
  if(name==='agenda_reply') return run()
  if(access.role==='SUPPORT'){
    if(name==='agenda_messages') return tx.$queryRaw`SELECT id,category,body,status,created_at FROM public.requests
      ORDER BY created_at DESC,id LIMIT 20 OFFSET ${(a.page_no??0)*20}`
    if(name!=='agenda_moderate') deny()
    const result=await tx.requests.updateMany({where:{id:a.resource},data:{status:a.operation}})
    if(result.count!==1) invalid()
    await tx.$executeRaw`INSERT INTO agenda_private.audit(actor,action,target,reason)
      VALUES(agenda_private.actor(),${a.operation},${a.resource},'Atendimento')`
    return null
  }
  return run()
}

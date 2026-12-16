import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ShieldCheck, KeyRound, Laptop, Smartphone, MailCheck, History } from 'lucide-react'
import { authClient } from '@/lib/auth-client'
import { API_URL } from '@/lib/api'
import { useAuth } from '@/app/providers/AuthProvider'
import { useAccess } from './Access'

type SecurityData = {
  email_verified:boolean
  two_factor_enabled:boolean
  sessions:{id:string,current:boolean,user_agent:string|null,created_at:string,updated_at:string}[]
  history:{action:string,created_at:string}[]
}
const labels:Record<string,string>={mfa_login:'Entrada com segundo fator',support:'Cargo de suporte atribuído',
  bootstrap:'Administrador principal definido',allow_settings:'Ajustes globais permitidos',deny_settings:'Ajustes globais revogados',
  sessions_others:'Outras sessões encerradas',sessions_revoke:'Sessão revogada',
  sessions_all:'Todas as sessões encerradas',mfa_enabled:'Dois fatores ativados',mfa_disabled:'Dois fatores desativados',
  revoke:'Sessões revogadas',suspend:'Conta suspensa',restore:'Conta reativada',promote:'Cargo atualizado',demote:'Cargo atualizado'}
const when=(value:string)=>new Date(value).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})
async function security(action:string,id?:string){
  const response=await fetch(API_URL+'/security',{method:'POST',credentials:'include',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({action,id})})
  if(!response.ok) throw Error()
  return response.json()
}
function device(agent:string){
  const os=['Android','iPhone','iPad','Windows','Macintosh','Linux'].find(name=>agent.includes(name))
  const browser=['Edg','Firefox','Chrome','Safari'].find(name=>agent.includes(name))
  return [os,browser==='Edg'?'Edge':browser].filter(Boolean).join(' · ') || 'Navegador não identificado'
}
export default function Security(){
  const {email}=useAuth()
  const {role}=useAccess()
  const [data,setData]=useState<SecurityData>()
  const [setup,setSetup]=useState<{key:string,codes:string[]}>()
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const load=async()=>setData(await security('list'))
  useEffect(()=>{void load().catch(()=>setMessage('Não foi possível consultar suas sessões.'))},[])
  async function perform(task:()=>Promise<void>){
    setBusy(true);setMessage('')
    try{await task()}catch{setMessage('Não foi possível concluir. Confira seus dados ou entre novamente.')}
    finally{setBusy(false)}
  }
  function factor(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const form=event.currentTarget
    const fields=new FormData(form)
    const password=String(fields.get('password')??'')
    form.reset()
    void perform(async()=>{
      if(!setup&&!data?.two_factor_enabled){
        const result=await authClient.twoFactor.enable({password,method:'totp'})
        if(result.error || result.data.method!=='totp') throw Error()
        setSetup({key:new URL(result.data.totpURI).searchParams.get('secret')!,codes:result.data.backupCodes})
        return
      }
      const result=setup?await authClient.twoFactor.verifyTotp({code:String(fields.get('code')).trim()})
        :await authClient.twoFactor.disable({password})
      if(result.error) throw Error()
      setSetup(undefined)
      setMessage('Autenticação atualizada.')
      await load()
      window.dispatchEvent(new Event('agenda-access'))
    })
  }
  function revoke(action:string,id?:string){
    if(!confirm(action==='all'?'Sair de todos os dispositivos, inclusive deste?':'Encerrar o acesso selecionado?')) return
    void perform(async()=>{
      await security(action,id)
      if(action==='all') window.location.replace('/login')
      else {await load();setMessage('Acesso encerrado.')}
    })
  }
  return <section className="studio account-security">
    <header><h1><ShieldCheck aria-hidden/> Segurança da conta</h1><p>Gerencie sua privacidade e seus acessos.</p></header>
    <p role="status">{message}</p>
    {data&&<>
      <section className="panel">
        <div className="security-line"><KeyRound/><strong>Senha</strong><Link className="btn btn-secondary" to="/profile#password">Alterar</Link></div>
        <details onToggle={e=>{if(!e.currentTarget.open)setSetup(undefined)}}>
          <summary><Smartphone/> Autenticação de dois fatores · {data.two_factor_enabled?'Ativa':'Configurar'}</summary>
          {data.two_factor_enabled && ['ADMIN','SUPER_ADMIN'].includes(role)
            ? <p>Obrigatória para administração. Entre novamente com seu código para liberar o painel.</p>
            : <form onSubmit={factor}>
              {setup?<><p>Insira esta chave no seu autenticador. Guarde os códigos de recuperação em local seguro antes de confirmar.</p>
                <code>{setup.key}</code><pre>{setup.codes.join('\n')}</pre>
                <label>Código do autenticador<input name="code" className="input" required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}"/></label></>
                :<label>Confirme sua senha<input name="password" className="input" type="password" required autoComplete="current-password"/></label>}
              <button disabled={busy} className="btn btn-primary">{setup?'Confirmar ativação':data.two_factor_enabled?'Desativar dois fatores':'Configurar autenticador'}</button>
            </form>}
        </details>
        <div className="security-line"><MailCheck/><strong>{data.email_verified?'E-mail verificado':'E-mail pendente'}</strong>
          {!data.email_verified&&email&&<button className="btn btn-secondary" disabled={busy} onClick={()=>void perform(async()=>{
            const result=await authClient.sendVerificationEmail({email,callbackURL:location.origin+'/security'})
            if(result.error)throw Error()
            setMessage('Verifique sua caixa de entrada.')
          })}>Verificar</button>}</div>
      </section>
      <section className="panel">
        <h2>Sessões ativas ({data.sessions.length})</h2>
        {data.sessions.map(s=><div key={s.id} className="security-line">
          {/Android|iPhone|iPad/.test(s.user_agent??'')?<Smartphone/>:<Laptop/>}
          <div><strong>{device(s.user_agent??'')}</strong><small>{s.current?'Sessão atual · ':''}Início em {when(s.created_at)}</small>
            <small>Atualização em {when(s.updated_at)}</small></div>
          {!s.current&&<button disabled={busy} className="btn btn-secondary" onClick={()=>revoke('revoke',s.id)}>Revogar</button>}
        </div>)}
        <button className="btn btn-secondary" disabled={busy||data.sessions.length<2} onClick={()=>revoke('others')}>Encerrar outras sessões</button>
        <button className="btn" disabled={busy} onClick={()=>revoke('all')}>Sair de todos os dispositivos</button>
      </section>
      <details className="panel"><summary><History/> Histórico de segurança</summary>
        {data.history.length===0&&<p>Nenhum evento registrado.</p>}
        {data.history.map((item,i)=><p key={i}>{labels[item.action]??'Conta atualizada'} · {when(item.created_at)}</p>)}
      </details>
      <div className="tools"><Link to="/profile">Exportar meus dados</Link><Link to="/feedback">Solicitar exclusão da conta</Link></div>
    </>}
  </section>
}

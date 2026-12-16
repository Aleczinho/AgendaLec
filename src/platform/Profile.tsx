import { authClient } from '@/lib/auth-client'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/app/providers/AuthProvider'
import { useAccess } from './Access'
import { db } from '@/lib/api'
import { collect,today } from './planner'

export default function Profile(){
  const {user,email,displayName}=useAuth()
  const {role,flags,permissions}=useAccess()
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const form=event.currentTarget
    const fd=new FormData(form)
    setBusy(true)
    const {error}=fd.has('password')
      ?await authClient.changePassword({revokeOtherSessions:true,currentPassword:String(fd.get('current')),newPassword:String(fd.get('password'))})
      :await db.from('profiles').upsert({id:user!.id,display_name:String(fd.get('name')).trim(),timezone:zone})
    setNotice(error?'Não foi possível salvar. Confira os campos.':'Dados atualizados.')
    if(!error&&fd.has('password'))form.reset()
    if(!error&&fd.has('name'))window.location.reload()
    setBusy(false)
  }
  async function download(){
    setBusy(true)
    try{
      const tables=['profiles','calendars','events','holiday_dates','routine_rules','routine_exceptions','planner_items','habit_entries','requests','account_options']
      const data:Record<string,unknown>={email,zone}
      for(const table of tables) {
        data[table]=await collect(i=>{
          const query=db.from(table).select('*').eq(table==='profiles'?'id':'user_id',user!.id)
          if(table==='habit_entries') query.order('day').order('habit_id')
          else query.order(table==='account_options'?'user_id':'id')
          return query.range(i,i+499)
        })
      }
      const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
      const link=document.createElement('a')
      link.href=url
      link.download='AgendaLec-'+today()+'.json'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(url),1000)
      setNotice('Exportação preparada.')
    }catch{setNotice('Falha na exportação. Tente novamente.')}
    finally{setBusy(false)}
  }
  return <section className="studio">
    <header className="row spread"><h1>Minha conta</h1>
      {permissions.includes('requests.read')&&<Link className="btn btn-secondary" to="/admin">Abrir administração</Link>}
    </header>
    <form className="panel" onSubmit={submit}>
      <strong>{email}</strong><small>{{USER:'Usuário',SUPPORT:'Suporte',ADMIN:'Administrador',SUPER_ADMIN:'Administrador principal'}[role]} · Português · Fuso do dispositivo {zone}</small>
      <label>Nome de exibição<input key={displayName} name="name" className="input" required maxLength={80} defaultValue={displayName??''}/></label>
      <div className="tools"><button className="btn btn-primary" disabled={busy}>Salvar perfil</button>
        <Link className="btn btn-secondary" to="/settings">Aparência e calendário</Link>
        <Link className="btn btn-secondary" to="/notifications">Lembretes</Link></div>
    </form>
    <section className="panel">
      <Link to="/security">Segurança e dispositivos</Link>
      <details id="password" open={window.location.hash==='#password'}><summary>Alterar senha</summary>
        <form onSubmit={submit}>
          <label>Senha atual<input name="current" autoComplete="current-password" className="input" type="password" required/></label>
          <label>Nova senha<input name="password" autoComplete="new-password" className="input" type="password" minLength={12} placeholder="12 caracteres ou mais, até 72 bytes" required/></label>
          <button disabled={busy} className="btn btn-primary">Atualizar senha</button>
        </form>
      </details>
      <div className="tools">
        <button className="btn btn-secondary" onClick={async()=>{
          if(!confirm('Sair nos outros dispositivos?'))return
          const {error}=await authClient.revokeOtherSessions()
          setNotice(error?'Não foi possível encerrar as outras sessões.':'Renovação das outras sessões revogada.')
        }}>Sair dos outros dispositivos</button>
        <button className="btn btn-secondary" disabled={busy} onClick={()=>void download()}>Exportar meus dados em JSON</button>
        <Link className="btn text-error" to="/feedback">Solicitar exclusão da conta</Link>
      </div>
      {Object.values(flags).includes(false)&&<small>A exportação inclui apenas dados acessíveis dos módulos habilitados.</small>}
    </section>
    <p role="status">{notice}</p>
  </section>
}

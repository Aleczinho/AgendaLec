import { Dialog } from '@/components/ui/Dialog'
import Messages from './Messages'
import { useEffect, useState } from 'react'
import { Link, NavLink, useParams } from 'react-router-dom'
import { ShieldCheck, ArrowLeft } from 'lucide-react'
import { db } from '@/lib/api'
import { useAuth } from '@/app/providers/AuthProvider'
import { useAccess } from './Access'

const sections = {
  metrics: 'Visão geral', users: 'Usuários e cargos', flags: 'Funcionalidades',
  announcements: 'Comunicados', feedback: 'Feedbacks', audit: 'Auditoria', system: 'Sistema',
}
const features: Record<string,string> = {
  registration: 'Novos cadastros', habits: 'Hábitos', goals: 'Metas', notes: 'Anotações',
  reports: 'Relatórios', search: 'Busca global', focus: 'Modo foco',
}
const actions: Record<string,string> = {
  suspend: 'Suspender', restore: 'Reativar', promote: 'Promover a administrador', demote: 'Retirar cargo de administrador',
  support:'Atribuir suporte',
  allow_settings: 'Permitir ajustes globais', deny_settings: 'Retirar ajustes globais',
  revoke: 'Exigir novo login', publish: 'Publicação', archive: 'Arquivamento',
  enable: 'Ativar', disable: 'Desativar', bootstrap: 'Primeiro administrador',
}
type Account = {
  id: string, display_name: string | null, role: string, email: string, suspended: boolean,
  manage_roles: boolean, manage_settings: boolean, created_at: string, last_sign_in_at: string | null
}
type Flag = { name: string, enabled: boolean, changed_at: string }
type Log = { id: number, action: string, actor: string, target: string, reason: string, created_at: string }
type Metrics = { total: number, enabled: number, new: number, logins: number, admins: number, feedback:number, checked: string }
const stamp = (date: string | null) => date ? new Date(date).toLocaleString('pt-BR') : 'Sem registro'

export default function Admin() {
  const { section = 'metrics' } = useParams()
  const {permissions,role}=useAccess()
  const required:Record<keyof typeof sections,string>={metrics:'dashboard',system:'dashboard',users:'users.read',flags:'features.read',announcements:'bulletins.publish',feedback:'requests.read',audit:'audit.read'}
  const visible=(Object.keys(sections) as (keyof typeof sections)[]).filter(key=>permissions.includes(required[key]))
  const current=visible.find(key=>key===section)??visible[0]
  if(!current) return <Link to="/security">Verificar segurança da conta</Link>
  return <div className="admin-area">
    <aside>
      <div className="brand-lockup"><ShieldCheck size={24}/>AgendaLec</div>
      <p className="eyebrow">Administração · {role}</p>
      <nav aria-label="Administração">{visible.map(key =>
        <NavLink key={key} to={'/admin/' + key} className={'sidebar-link' + (key === current ? ' is-active' : '')}>{sections[key]}</NavLink>)}</nav>
      <Link className="sidebar-link" to="/overview"><ArrowLeft size={16}/> Espaço pessoal</Link>
    </aside>
    <main className="studio"><h1>{sections[current]}</h1>
      {current==='feedback'||current==='announcements'
        ? <Messages admin announcements={current==='announcements'} key={current}/>
        : <ConsoleSection section={current} key={current} />}
    </main>
  </div>
}

function ConsoleSection({ section }: { section: keyof typeof sections }) {
  const access = useAccess()
  const { user } = useAuth()
  const [data, setData] = useState<unknown>()
  const [page,setPage] = useState(0)
  const [query,setQuery] = useState('')
  const [sort,setSort] = useState('users')
  const [pending,setPending] = useState<{operation:string,target:string,label:string}>()
  const [filter,setFilter] = useState('')
  const [version,refresh] = useState(0)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  useEffect(() => {
    let active = true
    setData(undefined)
    setError('')
    const timer = setTimeout(async () => {
      const result = await db.rpc('agenda_console', {
        section: section === 'system' ? 'metrics' : section === 'users' ? sort : section, page_no: page, query_text: query, filter_by: filter,
      })
      if (!active) return
      if (result.error) setError('Não foi possível consultar o painel. Verifique seu acesso.')
      else setData(result.data)
    }, query ? 250 : 0)
    return () => { active = false; clearTimeout(timer) }
  }, [page,query,filter,sort,version,section])

  async function change(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(!pending)return
    const {operation,target}=pending
    const password = String(new FormData(event.currentTarget).get('password'))
    const justification = String(new FormData(event.currentTarget).get('reason')).trim()
    if(justification.length<3){setError('Informe o motivo da alteração.');return}
    setBusy(true)
    setMessage('')
    const result = operation === 'revoke'
      ? await db.rpc('agenda_revoke',{target_id:target,justification,password})
      : operation === 'enable' || operation === 'disable'
      ? await db.rpc('agenda_switch',{ feature:target, turn_on:operation === 'enable', justification, password })
      : await db.rpc('agenda_manage',{ target_id:target, operation, justification, password })
    setBusy(false)
    if (result.error) setError('Operação recusada. Verifique as permissões e a proteção do último gestor.')
    else {
      setPending(undefined)
      setMessage('Alteração registrada na auditoria.')
      refresh(v => v+1)
      window.dispatchEvent(new Event('agenda-access'))
    }
  }
  const metrics = data as Metrics
  const paged = section === 'users' || section === 'audit'
  return <section className="panel">
    {pending&&<Dialog titleId="confirm-operation" onClose={()=>setPending(undefined)}>
      <form className="event-form-card" onSubmit={change}>
        <h2 id="confirm-operation">{actions[pending.operation]}</h2>
        <p>{pending.label}</p>
        {pending.operation==='revoke'&&<p>A conta precisará entrar novamente para acessar os dados do AgendaLec.</p>}
        <label>Justificativa<input className="input" name="reason" required minLength={3} maxLength={240} autoComplete="off"/></label>
        <label>Confirme sua senha<input className="input" type="password" name="password" required autoComplete="current-password"/></label>
        <small>O motivo ficará na auditoria. Não inclua senhas nem informações pessoais.</small>
        {error&&<p role="alert" className="inline-error">{error}</p>}
        <div className="tools">
          <button className="btn btn-secondary" type="button" disabled={busy} onClick={()=>setPending(undefined)}>Cancelar</button>
          <button className="btn btn-primary" disabled={busy}>Confirmar</button>
        </div>
      </form>
    </Dialog>}
    {paged && <div className="row">
      <input className="input" aria-label="Pesquisar" maxLength={120} placeholder={section === 'users' ? 'Nome, e-mail ou ID' : 'Ação, ator ou ID'} value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/>
      {section === 'users' && <select className="select" aria-label="Filtrar contas" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}}>
        <option value="">Todas as contas</option><option value="SUPPORT">Suporte</option><option value="SUPER_ADMIN">Administradores principais</option><option value="ADMIN">Administradores</option><option value="USER">Usuários</option>
        <option value="active">Habilitadas</option><option value="suspended">Suspensas</option>
      </select>}
      {section==='users'&&<select className="select" aria-label="Ordenar" value={sort} onChange={e=>{setSort(e.target.value);setPage(0)}}>
        <option value="users">Mais recentes</option><option value="users_oldest">Mais antigos</option><option value="users_name">Nome ou e-mail</option>
      </select>}
    </div>}
    {error && !pending && <p className="inline-error" role="alert">{error}</p>}
    {message && <p role="status" className="text-success">{message}</p>}
    {!data && !error && <p role="status">Consultando…</p>}
    {Array.isArray(data) && !data.length && <p>Nenhum resultado.</p>}
    {metrics && section === 'metrics' && <>
      <div className="stats">
        {Object.entries({'Contas cadastradas':metrics.total,'Contas habilitadas':metrics.enabled,
          'Solicitações em aberto':metrics.feedback,'Contas suspensas':metrics.total-metrics.enabled})
          .map(([key,value])=><div key={key}><small>{key}</small><strong>{value.toLocaleString('pt-BR')}</strong></div>)}
      </div>
      <details className="entry">
        <summary>Atividade nos últimos 7 dias</summary>
        <p>Novas contas · {metrics.new}</p><p>Contas que entraram · {metrics.logins}</p>
      </details>
      <h2>Saúde da infraestrutura</h2>
      <p>API e PostgreSQL responderam em {stamp(metrics.checked)}.</p>
      <Link to="/admin/system">Ver detalhes do sistema</Link>
      <h2>Gerenciamento</h2>
      <div className="admin-shortcuts">
        <Link to="/admin/users">Usuários e cargos</Link>
        <Link to="/admin/feedback">Solicitações de suporte</Link>
        {access.permissions.includes('audit.read') && <Link to="/admin/audit">Auditoria de segurança</Link>}
      </div>
      <details className="entry">
        <summary>Permissões desta sessão · {access.role}</summary>
        <p>Consultar contas, suspender usuários, revogar sessões, atender solicitações e publicar comunicados.</p>
        {access.permissions.includes('features.manage') && <p>Alterar funcionalidades globais.</p>}
        {access.permissions.includes('roles.assign') && <p>Atribuir cargos de suporte e administração.</p>}
        {access.permissions.includes('audit.read') && <p>Consultar a auditoria administrativa.</p>}
        <small>O cargo não dá acesso às agendas privadas de outras pessoas.</small>
      </details>
    </>}
    {metrics && section === 'system' && <>
      <h2>API e banco de dados</h2><p>Consulta respondida em {stamp(metrics.checked)}.</p>
      <p>Autenticação e sessão verificadas para esta consulta.</p>
      <p>Monitoramento de SMTP e backups indisponível.</p>
      <button className="btn btn-secondary" onClick={()=>refresh(v=>v+1)}>Verificar novamente</button>
    </>}
    {section === 'users' && (data as Account[] | undefined)?.map(a=>{
      const options = []
      if(a.role!=='SUPER_ADMIN' && (a.role==='USER'||access.manage_roles)) options.push(a.suspended?'restore':'suspend','revoke')
      if(access.manage_roles && a.role!=='SUPER_ADMIN') {
        if(a.role!=='USER') options.push('demote')
        if(a.role!=='SUPPORT') options.push('support')
        if(a.role!=='ADMIN') options.push('promote')
        else options.push(a.manage_settings?'deny_settings':'allow_settings')
      }
      return <details className="entry" key={a.id}>
        <summary>{a.display_name || a.email} · {a.role} · {a.suspended?'Suspensa':'Habilitada'}</summary>
        <p>{a.email}</p><small>{a.id}</small><small>Cadastro {stamp(a.created_at)} · Último login {stamp(a.last_sign_in_at)}</small>
        {a.role==='ADMIN'&&<small>Ajustes globais · {a.manage_settings?'Sim':'Não'}</small>}
        {a.id===user?.id&&<small>Sua conta · alterações administrativas próprias bloqueadas</small>}
        {a.id!==user?.id && <div className="tools">{options.map(op=>
          <button className="btn btn-secondary" key={op} disabled={busy} onClick={()=>{setError('');setPending({operation:op,target:a.id,label:a.email})}}>{actions[op]}</button>)}</div>}
      </details>
    })}
    {section === 'flags' && (data as Flag[] | undefined)?.map(f=>
      <div key={f.name} className="entry row spread"><div>{features[f.name]} · {f.enabled?'Ativo':'Inativo'}<small>{stamp(f.changed_at)}</small></div>
        {access.manage_settings && <button className="btn btn-secondary" disabled={busy} onClick={()=>{setError('');setPending({operation:f.enabled?'disable':'enable',target:f.name,label:features[f.name]!})}}>{f.enabled?'Desativar':'Ativar'}</button>}
      </div>)}
    {section === 'audit' && (data as Log[] | undefined)?.map(log=>
      <details key={log.id} className="entry"><summary>{actions[log.action] || log.action} · {stamp(log.created_at)}</summary>
        <p>{log.reason}</p><small>Autor {log.actor || 'Operador local'} · Destino {log.target}</small></details>)}
    {paged && <div className="tools">
      <button className="btn btn-secondary" disabled={!page} onClick={()=>setPage(page-1)}>Anterior</button>
      Página {page+1}
      <button className="btn btn-secondary" disabled={!Array.isArray(data)||data.length<20} onClick={()=>setPage(page+1)}>Próxima</button>
    </div>}
  </section>
}

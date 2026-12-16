import { useEffect, useState, type FormEvent } from 'react'
import { db } from '@/lib/api'

type Message = {
  id:string, category:string, title?:string, body:string, status?:string, archived?:boolean, expires_at?:string,
  created_at?:string, published_at?:string, user_id?:string
}
export default function Messages({ admin=false, announcements=false }:{admin?:boolean,announcements?:boolean}){
  const [rows,setRows]=useState<Message[]>([])
  const [page,setPage]=useState(0)
  const [version,refresh]=useState(0)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  useEffect(()=>{
    let active=true
    const load=async()=>{
      const {data,error}=admin
        ?await db.rpc('agenda_messages',{section:announcements?'announcements':'feedback',page_no:page})
        :await db.from('requests').select('*').order('created_at',{ascending:false}).range(page*20,page*20+19)
      if(!active)return
      if(error)setError('Não foi possível carregar as mensagens.')
      else setRows(data)
    }
    void load()
    return ()=>{active=false}
  },[page,version,announcements,admin])
  async function send(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const form=event.currentTarget
    const fields=new FormData(form)
    const topic=fields.get('topic')
    const message=fields.get('message')
    const expiration=String(fields.get('expiration')||'')
    if(admin&&!confirm('Publicar para todas as contas ativas?'))return
    if(topic==='Exclusão da conta'&&!confirm('Solicitar uma revisão para excluir sua conta? Seus dados serão mantidos até o atendimento.'))return
    setBusy(true)
    const result=admin
      ?await db.rpc('agenda_moderate',{operation:'publish',heading:fields.get('heading'),topic,message,expiration:expiration?new Date(expiration).toISOString():null})
      :await db.rpc('agenda_feedback',{topic,message})
    setBusy(false)
    if(result.error){setError(admin?'Verifique o texto e a data de expiração.':'Não foi possível enviar. Limite de cinco solicitações por hora.');return}
    form.reset()
    setError('')
    setNotice(admin?'Comunicado publicado.':'Solicitação enviada.')
    setPage(0)
    refresh(v=>v+1)
  }
  async function moderate(resource:string,operation:string){
    if(!confirm('Confirmar esta alteração?'))return
    const {error}=await db.rpc('agenda_moderate',{resource,operation})
    if(error)setError('Não foi possível alterar esta mensagem.')
    else refresh(v=>v+1)
  }
  return <section className="studio">
    {!admin&&<h1>Feedback e solicitações</h1>}
    {(!admin||announcements)&&<form className="panel" onSubmit={send}>
      <label>Assunto<select className="select" name="topic">
        {(admin?['Novidade','Manutenção','Segurança','Aviso']:['Sugestão','Problema','Exclusão da conta']).map(t=><option key={t}>{t}</option>)}
      </select></label>
      {admin&&<><label>Título<input className="input" name="heading" maxLength={120} required/></label>
        <label>Expiração opcional<input className="input" type="datetime-local" name="expiration"/></label></>}
      <label>Mensagem<textarea className="input" name="message" rows={4} minLength={3} maxLength={2000} required/></label>
      <small>{admin?'Público · todas as contas ativas.':'A administração poderá ler esta mensagem. Não envie senhas ou dados sensíveis.'}</small>
      <button className="btn btn-primary" disabled={busy}>{admin?'Publicar comunicado':'Enviar'}</button>
    </form>}
    {error&&<p role="alert" className="inline-error">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {rows.map(m=><article className="entry" key={m.id}>
      <strong>{m.title||m.category}</strong>
      <small>{new Date(m.published_at||m.created_at||'').toLocaleString('pt-BR')} · {m.status||(m.archived?'Arquivado':m.expires_at&&Date.parse(m.expires_at)<Date.now()?'Expirado':'Publicado')}</small>
      <p>{m.body}</p>
      {m.status&&<Replies id={m.id} canReply={admin&&m.status!=='Encerrado'} />}
      {admin&&m.user_id&&<small>Conta · {m.user_id}</small>}
      {admin&&!m.archived&&m.status!=='Encerrado'&&<button className="btn btn-secondary"
        onClick={()=>void moderate(m.id,announcements?'archive':m.status==='Recebido'?'Em análise':'Encerrado')}>
        {announcements?'Arquivar':m.status==='Recebido'?'Analisar':'Encerrar solicitação'}</button>}
    </article>)}
    {!rows.length&&<small>Sem mensagens nesta página.</small>}
    <div className="tools"><button className="btn" disabled={!page} onClick={()=>setPage(page-1)}>Anterior</button>
      {page+1}<button className="btn" disabled={rows.length<20} onClick={()=>setPage(page+1)}>Próxima</button></div>
  </section>
}

function Replies({id,canReply}:{id:string,canReply:boolean}) {
  const [items,setItems]=useState<Array<{body:string,created_at:string}>>([])
  const [status,setStatus]=useState('')
  const [busy,setBusy]=useState(false)
  async function load(){
    const result=await db.rpc('agenda_replies',{resource:id})
    if(result.error) setStatus('Não foi possível carregar as respostas.')
    else {setItems(result.data);setStatus(result.data.length?'':'Nenhuma resposta até agora.')}
  }
  async function respond(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const form=event.currentTarget
    const message=String(new FormData(form).get('message')).trim()
    if(!message)return
    setBusy(true)
    const result=await db.rpc('agenda_reply',{resource:id,message})
    if(result.error)setStatus('Não foi possível responder. Verifique se o atendimento ainda está aberto.')
    else {form.reset();await load()}
    setBusy(false)
  }
  return <details onToggle={event=>{if(event.currentTarget.open) void load()}}>
    <summary>Respostas do suporte</summary>
    {canReply&&<form onSubmit={respond}>
      <label>Resposta ao solicitante<textarea name="message" className="input" required maxLength={2000}/></label>
      <button disabled={busy} className="btn btn-primary">Enviar resposta</button>
    </form>}
    <p role="status">{status}</p>
    {items.map((item,i)=><article key={i}><small>{new Date(item.created_at).toLocaleString('pt-BR')}</small><p>{item.body}</p></article>)}
  </details>
}

import { useEffect,useState } from 'react'
import { Link } from 'react-router-dom'
import { startOfWeek,startOfMonth,addMonths,addDays } from 'date-fns'
import { dateToLocalISO as iso } from '@/lib/routines'
import { useCalendar } from '@/app/providers/CalendarProvider'
import { useAccess } from './Access'
import { supabase } from '@/lib/supabase'
import { dayLabel,late,scheduled,today,useItems } from './planner'
import { formatClock } from '@/lib/timeFormat'
import { soon } from './AgendaExtras'

type Report={done:number,pending:number,habits:number,goals:number,focus:number,events:Record<string,number>|null}
export function Reports(){
  const {weekStartsOn}=useCalendar()
  const {flags}=useAccess()
  const [month,setMonth]=useState(false)
  const [result,setResult]=useState<Report>()
  const [failed,setFailed]=useState(false)
  const start=month?startOfMonth(new Date()):startOfWeek(new Date(),{weekStartsOn})
  const end=month?addMonths(start,1):addDays(start,7)
  const from=iso(start),until=iso(end)
  useEffect(()=>{
    let active=true
    setResult(undefined)
    setFailed(false)
    void supabase.rpc('agenda_report',{from_day:from,until_day:until,tz:Intl.DateTimeFormat().resolvedOptions().timeZone}).then(({data,error})=>{
      if(active){setFailed(!!error);setResult(data)}
    })
    return ()=>{active=false}
  },[from,until])
  return <section className="studio">
    <div className="row spread"><h1>Relatórios</h1><select className="select" aria-label="Período" value={month?'month':'week'} onChange={e=>setMonth(e.target.value==='month')}>
      <option value="week">Esta semana</option><option value="month">Este mês</option></select></div>
    <p>{dayLabel(from)} a {dayLabel(iso(addDays(end,-1)))}</p>
    {failed&&<p role="alert">Não foi possível consultar o relatório.</p>}
    {result&&<>
      <div className="panel stats">
        <div><small>Tarefas concluídas</small><strong>{result.done}</strong></div>
        <div><small>Pendentes com prazo</small><strong>{result.pending}</strong></div>
        {flags.habits&&<div><small>Hábitos registrados</small><strong>{result.habits}</strong></div>}
        {flags.goals&&<div><small>Metas concluídas</small><strong>{result.goals}</strong></div>}
        {flags.focus&&<div><small>Foco registrado</small><strong>{(result.focus/60).toFixed(1)} min</strong></div>}
      </div>
      <h2>Compromissos planejados por categoria</h2>
      {Object.entries(result.events??{}).map(([name,count])=><div key={name} className="entry row spread">{name}<strong>{count}</strong></div>)}
      {!result.events&&<small>Sem compromissos neste período.</small>}
    </>}
  </section>
}
export function Search(){
  const [term,setTerm]=useState('')
  const [rows,setRows]=useState<{label:string,path:string}[]>([])
  const [message,setMessage]=useState('')
  useEffect(()=>{
    let active=true
    setRows([])
    setMessage('')
    if(!term.trim())return
    const task=setTimeout(async()=>{
      const {data,error}=await supabase.rpc('agenda_search',{term:term.trim()})
      if(active){
        setRows(data??[])
        setMessage(error?'Busca indisponível.':!data.length?'Nenhum resultado.':'')
      }
    },250)
    return ()=>{active=false;clearTimeout(task)}
  },[term])
  return <section className="studio"><h1>Busca pessoal</h1>
    <div className="panel"><input className="input" type="search" aria-label="Buscar nos meus registros" placeholder="Compromissos, tarefas, rotinas, metas ou notas" autoFocus maxLength={100} value={term} onChange={e=>setTerm(e.target.value)}/>
    <p role="status">{message}</p>
    {rows.map((r,index)=><Link className="entry row" key={index} to={r.path}>{r.label}</Link>)}</div>
  </section>
}

type Bulletin={id:string,title:string,body:string,category:string}
export function Notifications(){
  const {events,timeFormat}=useCalendar()
  const {items,entries}=useItems('tasks,goals,habits')
  const [posts,setPosts]=useState<Bulletin[]>([])
  const [prefs,setPrefs]=useState<{seen:string[],reminders:boolean}>()
  const [error,setError]=useState('')
  useEffect(()=>{
    void Promise.all([supabase.from('account_options').select('reminders,seen').maybeSingle(),
      supabase.from('bulletins').select('*').order('published_at',{ascending:false})]).then(([a,b])=>{
        if(a.error||b.error)setError('Não foi possível carregar os avisos.')
        else{setPrefs(a.data??{reminders:true,seen:[]});setPosts(b.data)}
      })
  },[])
  const alerts=posts.map(p=>({id:p.id,title:p.title,body:p.body,url:''}))
  if(prefs?.reminders)for(const event of events){
    const date=new Date(event.start_at)
    if(['cancelled','completed'].includes(event.status) || iso(date)>soon() || (event.all_day?iso(date)<today():date.getTime()<Date.now()))continue
    alerts.push({id:event.id+'/'+event.start_at,title:event.title,body:dayLabel(iso(date))+' · '+(event.all_day?'Dia inteiro':formatClock(event.start_at,timeFormat)),url:'/calendar?date='+iso(date)})
  }
  if(prefs?.reminders)for(const i of items){
    if(['done','archived'].includes(i.status))continue
    if(i.kind==='habits'?scheduled(i,new Date())&&!entries.some(e=>e.habit_id===i.id&&e.day===today()):i.due&&i.due<=soon()){
      const state=i.kind==='habits'?'Previsto hoje':late(i)?'Prazo vencido':'Prazo próximo'
      alerts.push({id:[i.id,i.due||today(),state].join('/'),title:i.title,body:state+(i.due?' · '+dayLabel(i.due):''),url:'/'+i.kind+'?edit='+i.id})
    }
  }
  async function update(seen:string[],reminders:boolean){
    const next={seen:[...new Set(seen)].slice(-5000),reminders}
    const {error}=await supabase.from('account_options').upsert(next)
    if(error)setError('Falha ao atualizar preferências.')
    else{setPrefs(next);setError('')}
  }
  return <section className="studio"><h1>Notificações</h1>
    {error&&<p role="alert">{error}</p>}
    {prefs&&<div className="panel">
      <header className="row spread">
        <label className="check-row"><input type="checkbox" checked={prefs.reminders} onChange={()=>void update(prefs.seen,!prefs.reminders)}/>Lembretes pessoais</label>
        <button className="btn btn-secondary" onClick={()=>void update([...prefs.seen,...alerts.map(a=>a.id)],prefs.reminders)}>Marcar todas como lidas</button>
      </header>
      {!alerts.length&&<p>Sem avisos no momento.</p>}
      {alerts.map(a=><article className="entry" key={a.id}><strong>{a.title}</strong><p>{a.body}</p>
        <div className="tools">{a.url&&<Link className="btn btn-secondary" to={a.url}>Abrir</Link>}
        {prefs.seen.includes(a.id)?<small>Lida</small>:<button className="btn btn-secondary" onClick={()=>void update([...prefs.seen,a.id],prefs.reminders)}>Marcar como lida</button>}</div>
      </article>)}
    </div>}
  </section>
}

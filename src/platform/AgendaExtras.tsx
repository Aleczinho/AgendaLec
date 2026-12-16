import { useState } from 'react'
import { Link } from 'react-router-dom'
import { addDays } from 'date-fns'
import { dateToLocalISO as iso } from '@/lib/routines'
import { useAccess } from './Access'
import { useCalendar } from '@/app/providers/CalendarProvider'
import { dayLabel, late, names, priorities, scheduled, today, useItems } from './planner'

export function DailyPlan(){
  const {items,entries,mark,busy,error}=useItems('tasks,habits')
  const tasks=items.filter(i=>i.kind==='tasks'&&['pending','doing'].includes(i.status))
    .sort((a,b)=>Number(late(b))-Number(late(a))||b.priority-a.priority||(a.due??'z').localeCompare(b.due??'z'))
  const habits=items.filter(i=>i.kind==='habits'&&scheduled(i,new Date()))
  return <div className="studio daily-plan">
    {error&&<p role="alert">{error}</p>}
    <header className="row spread"><h2>Tarefas prioritárias</h2><Link className="btn btn-secondary" to="/tasks?edit=new">Nova tarefa</Link></header>
    {!tasks.length&&<small>Sem tarefas pendentes.</small>}
    {tasks.slice(0,3).map(i=><Link className="entry row spread" key={i.id} to={'/tasks?edit='+i.id}>
      {i.title}<small>{priorities[i.priority]} {late(i)&&'· Em atraso'} {i.due&&dayLabel(i.due)}</small>
    </Link>)}
    {habits.length>0&&<h2>Hábitos de hoje</h2>}
    {habits.map(i=>{
      const done=entries.some(e=>e.day===today()&&e.habit_id===i.id)
      return <label key={i.id} className="check-row"><input type="checkbox" disabled={busy} checked={done} onChange={()=>void mark(i.id,today(),done)}/>{i.title}</label>
    })}
  </div>
}

export function DayPlan({date,onClose}:{date:Date,onClose:()=>void}){
  const {items,loading,error}=useItems('tasks,habits,goals')
  const {events}=useCalendar()
  const {flags}=useAccess()
  const [types,setTypes]=useState(['tasks'])
  const day=iso(date)
  const list=items.filter(i=>types.includes(i.kind)&&!['done','archived'].includes(i.status)
    && (i.kind==='habits'?scheduled(i,date):i.due===day))
  const timed=events.filter(e=>e.end_at&&!e.all_day&&e.status!=='cancelled'&&iso(new Date(e.start_at))===day)
  const clashes=timed.flatMap((a,i)=>timed.slice(i+1).filter(b=>Date.parse(a.start_at)<Date.parse(b.end_at)&&Date.parse(b.start_at)<Date.parse(a.end_at))
    .map(b=>[a,b]))
  return <section className="event-form-card studio day-plan">
    <header className="row spread">
      <div><h2 id="day-plan-title">Planejamento</h2><small>{date.toLocaleDateString('pt-BR',{dateStyle:'full'})}</small></div>
      <button type="button" className="btn btn-secondary" onClick={onClose}>Fechar</button>
    </header>
    <div className="tools">{(['tasks','goals','habits'] as const).filter(kind=>flags[kind]!==false).map(kind=><label className="check-row" key={kind}>
      <input type="checkbox" checked={types.includes(kind)} onChange={()=>setTypes(types.includes(kind)?types.filter(t=>t!==kind):[...types,kind])}/>{names[kind]}</label>)}</div>
    {loading && <p role="status">Carregando planejamento…</p>}
    {error && <p role="alert">{error}</p>}
    {list.map(i=><Link key={i.id} className="sidebar-link" to={'/'+i.kind+'?edit='+i.id}>{names[i.kind]} · {i.title}</Link>)}
    {!loading&&!error&&!list.length&&<small>{types.length?'Nenhum item previsto para este dia.':'Selecione um tipo de item acima.'}</small>}
    {clashes.map(([a,b])=><p key={a.id+b.id} className="text-warning">Sobreposição de horários · {a.title} e {b.title}</p>)}
    <Link className="btn btn-primary" to={'/tasks?edit=new&date='+day}>Nova tarefa</Link>
  </section>
}

export const soon = () => iso(addDays(new Date(),2))

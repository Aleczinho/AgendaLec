import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { Dialog } from '@/components/ui/Dialog'
import { useCalendar } from '@/app/providers/CalendarProvider'
import { useAccess } from './Access'
import { type Item, type Kind, names, states, priorities, late, dayLabel, today, scheduled, habitStats, useItems } from './planner'

const titles={tasks:'tarefa',categories:'categoria',goals:'meta',notes:'anotação',habits:'atividade',focus:'sessão'}

export default function Planner({kind}:{kind:Kind}) {
  const [params,setParams]=useSearchParams()
  const [search,setSearch]=useState('')
  const [filter,setFilter]=useState('active')
  const [category,setCategory]=useState('')
  const [sort,setSort]=useState('date')
  const {weekStartsOn}=useCalendar()
  const {flags}=useAccess()
  const {items,entries,loading,error,busy,save,mark,remove}=useItems(kind+',categories'+(kind==='notes'||kind==='goals'?',tasks,habits':''))
  const categories=items.filter(item=>item.kind==='categories')
  const open=params.get('edit')
  const edit=items.find(item=>item.id===open && item.kind===kind)
  const change=(id?:string)=>setParams(id?{edit:id}:{},{replace:true})
  const task=kind==='tasks', goal=kind==='goals', habit=kind==='habits', note=kind==='notes', cat=kind==='categories'
  const rows=items.filter(i=>i.kind===kind && (!category||category===i.category_id)
    && (i.title+' '+i.body).toLocaleLowerCase().includes(search.toLocaleLowerCase())
    && (filter==='all'||filter===i.status||filter==='active'&&i.status!=='archived'
      ||filter==='today'&&i.due===today()&&i.status!=='archived'
      ||filter==='next'&&i.due&&i.due>today()&&['pending','doing'].includes(i.status)||filter==='late'&&late(i)))
    .sort((a,b)=>Number(b.pinned)-Number(a.pinned) || (sort==='priority'?b.priority-a.priority:sort==='date'?(a.due??'z').localeCompare(b.due??'z'):0)||a.title.localeCompare(b.title))

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const fd=new FormData(event.currentTarget)
    const field=(name:string)=>String(fd.get(name)??'').trim()
    const target=Number(field('target'))||1
    const progress=Number(field('progress'))
    const values:Partial<Item>={kind,title:field('title'),body:field('body')}
    if(cat) values.color=field('color')
    else values.category_id=field('category')||null
    if(task||goal){
      values.due=field('due')||null
      values.checklist=field('list').split('\n').map(line=>line.trim()).filter(Boolean)
        .map((text,index)=>({text,done:edit?.checklist[index]?.text===text && edit.checklist[index].done}))
    }
    if(task){
      values.priority=Number(field('priority'))
      values.status=field('status') as Item['status']
    }
    if(habit||goal) values.starts=field('starts')
    if(goal) Object.assign(values,{target,progress,unit:field('unit'),status:progress>=target?'done':'doing'})
    if(goal||note) values.linked_id=field('linked')||null
    if(habit) {
      const weekdays=fd.getAll('day').map(Number)
      values.weekdays=weekdays.length?weekdays:[0,1,2,3,4,5,6]
      values.weekly=Number(field('weekly'))||null
      values.at_time=field('time')||null
    }
    if(await save(values,edit?.id)){setSearch('');setFilter('all');setCategory('');change()}
  }

  return <section className="studio">
    <header className="row spread"><h1>{names[kind]}</h1>
      <button className="btn btn-primary" onClick={()=>change('new')}><Plus size={17}/> Nova {titles[kind]}</button>
    </header>
    <section className="panel">
      <div className="row">
        <input className="input" placeholder="Pesquisar" aria-label="Pesquisar" value={search} onChange={e=>setSearch(e.target.value)}/>
        <select className="select" aria-label="Exibir" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="active">Sem arquivadas</option><option value="all">Todas</option>
          {task&&<><option value="today">Hoje</option><option value="next">Próximas</option>
            <option value="late">Em atraso</option><option value="done">Concluídas</option></>}
          <option value="archived">Arquivadas</option>
        </select>
        {!cat&&<select className="select" aria-label="Categoria" value={category} onChange={e=>setCategory(e.target.value)}>
          <option value="">Categorias</option>{categories.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}
        </select>}
        {task&&<select className="select" aria-label="Ordenar" value={sort} onChange={e=>setSort(e.target.value)}>
          <option value="date">Por prazo</option><option value="priority">Por prioridade</option><option value="title">Por título</option>
        </select>}
      </div>
      {!cat&&<Link className="sidebar-link" to="/categories">Gerenciar categorias</Link>}
      {error&&!open&&<p role="alert">{error}</p>}
      {loading?<p role="status">Atualizando…</p>:!rows.length&&!error&&<p>Nenhum registro nesta seleção.</p>}
      {rows.map(i=>{
        const c=categories.find(c=>c.id===i.category_id)
        const archived=i.status==='archived'
        const stats=habit?habitStats(i,entries,new Date(),weekStartsOn):null
        const done=!!stats?.days.has(today())
        return <article className="entry" key={i.id}>
          <div className="row spread">
            <div className="item-title" style={{borderColor:cat?i.color:c?.color}}>
              <strong>{i.pinned?'Fixada · ':''}{i.title}</strong>
              <small>{[c?.title,task&&priorities[i.priority],(archived||task||goal)&&states[i.status],
                i.due&&dayLabel(i.due),late(i)&&'Em atraso',habit&&i.at_time?.slice(0,5)].filter(Boolean).join(' · ')}</small>
              {goal&&<><progress value={Math.min(i.progress,i.target)} max={i.target} aria-label={i.title}/><small>{i.progress} de {i.target} {i.unit}</small></>}
              {stats&&<small>{stats.count}/{stats.target} nesta semana · Sequência de {stats.streak} {i.weekly?'semanas':'dias previstos'}</small>}
            </div>
            {task&&!archived&&<button disabled={busy} className="btn btn-secondary" onClick={()=>void save({status:i.status==='done'?'pending':'done'},i.id)}>{i.status==='done'?'Reabrir':'Concluir'}</button>}
            {habit&&scheduled(i,new Date())&&<button disabled={busy} className="btn btn-secondary" onClick={()=>void mark(i.id,today(),done)}>{done?'Desfazer hoje':'Registrar hoje'}</button>}
          </div>
          <details><summary>Detalhes e edição</summary>
            <p>{i.body}</p>
            {i.linked_id&&<small>Vínculo · {items.find(l=>l.id===i.linked_id)?.title||'Indisponível'}</small>}
            {stats&&<p>Histórico · {[...stats.days].reverse().map(dayLabel).join(', ')||'Sem registros'}</p>}
            {i.checklist.map((part,index)=><label className="check-row" key={index}>
              <input type="checkbox" disabled={busy} checked={part.done} onChange={()=>void save({checklist:i.checklist.map((v,j)=>j===index?{...v,done:!v.done}:v)},i.id)}/>{part.text}
            </label>)}
            <div className="tools">
              <button className="btn btn-secondary" onClick={()=>change(i.id)}>Editar</button>
              {note&&<button className="btn btn-secondary" onClick={()=>void save({pinned:!i.pinned},i.id)}>{i.pinned?'Desafixar':'Fixar'}</button>}
              <button className="btn btn-secondary" onClick={()=>void save({status:archived?'pending':'archived'},i.id)}>{archived?'Restaurar':'Arquivar'}</button>
              <button className="btn text-error" onClick={()=>{if(confirm('Excluir este registro e seu histórico?'))void remove(i.id)}}>Excluir</button>
            </div>
          </details>
        </article>
      })}
    </section>
    {(open==='new'||edit)&&<Dialog titleId="edit-title" onClose={()=>change()}>
      <form className="event-form-card" onSubmit={submit}>
        <h2 id="edit-title">{edit?'Editar':'Nova'} {titles[kind]}</h2>
        <label>Título<input className="input" name="title" required maxLength={160} defaultValue={edit?.title}/></label>
        {!cat&&<label>{note?'Texto':'Descrição'}<textarea className="input" name="body" rows={note?6:2} maxLength={20000} defaultValue={edit?.body}/></label>}
        {cat?<label>Cor<input type="color" name="color" defaultValue={edit?.color ?? getComputedStyle(document.documentElement).getPropertyValue('--category-default').trim()}/></label>:
          <label>Categoria<select className="select" name="category" defaultValue={edit?.category_id??''}><option value="">Sem categoria</option>
            {categories.filter(c=>c.status!=='archived'||edit?.category_id===c.id).map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>}
        <div className="row">
          {(habit||goal)&&<label>Início<input className="input" required name="starts" type="date" defaultValue={edit?.starts??today()}/></label>}
          {(goal||task)&&<label>Prazo<input className="input" name="due" type="date" defaultValue={edit?.due??params.get('date')??''}/></label>}
          {task&&<><label>Prioridade<select name="priority" className="select" defaultValue={edit?.priority??1}>{priorities.map((p,i)=><option value={i} key={p}>{p}</option>)}</select></label>
            <label>Estado<select name="status" className="select" defaultValue={edit?.status}>{Object.entries(states).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label></>}
          {goal&&<><label>Alvo<input name="target" className="input" required type="number" step=".01" min=".01" defaultValue={edit?.target??1}/></label>
            <label>Progresso<input name="progress" className="input" type="number" step=".01" min="0" defaultValue={edit?.progress??0}/></label>
            <label>Unidade<input name="unit" className="input" maxLength={40} defaultValue={edit?.unit}/></label></>}
          {habit&&<><label>Horário<input className="input" name="time" type="time" defaultValue={edit?.at_time??''}/></label>
            <label>Vezes por semana<input className="input" name="weekly" type="number" min="1" max="7" placeholder="Usar dias marcados" defaultValue={edit?.weekly??''}/></label></>}
        </div>
        {habit&&<fieldset className="row"><legend>Dias previstos · sem seleção vale todos. A meta semanal substitui os dias.</legend>
          {['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map((name,index)=><label className="check-row" key={name}><input type="checkbox" name="day" value={index} defaultChecked={edit?.weekdays.includes(index)}/>{name}</label>)}</fieldset>}
        {(task||goal)&&<label>{goal?'Marcos':'Subtarefas'} · um por linha<textarea className="input" name="list" defaultValue={edit?.checklist.map(p=>p.text).join('\n')}/></label>}
        {(goal||note)&&<label>Vincular<select className="select" name="linked" defaultValue={edit?.linked_id??''}><option value="">Sem vínculo</option>
          {items.filter(i=>i.kind==='tasks'||(flags.habits&&i.kind==='habits')).map(i=><option key={i.id} value={i.id}>{i.title}</option>)}</select></label>}
        {error&&<p role="alert" className="inline-error">{error}</p>}
        <div className="event-form-actions"><button type="button" className="btn btn-secondary" onClick={()=>change()}>Cancelar</button>
          <button className="btn btn-primary" disabled={busy}>Salvar</button></div>
      </form>
    </Dialog>}
  </section>
}

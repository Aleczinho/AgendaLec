import { useEffect, useState } from 'react'
import { addDays, startOfWeek, subWeeks } from 'date-fns'
import { dateToLocalISO as iso } from '@/lib/routines'
import { db } from '@/lib/api'
import { useAccess } from './Access'

export const names = {
  tasks:'Tarefas', categories:'Categorias', habits:'Hábitos', goals:'Metas', notes:'Anotações', focus:'Modo foco',
}
export type Kind = keyof typeof names
export type Item = {
  id:string, kind:Kind, title:string, body:string, priority:number, category_id:string|null, linked_id:string|null,
  color:string, status:'pending'|'doing'|'done'|'archived', due:string|null, starts:string, at_time:string|null,
  target:number, progress:number, unit:string, pinned:boolean, weekly:number|null, weekdays:number[],
  running_since:string|null, created_at:string, completed_at:string|null, checklist:{text:string,done:boolean}[]
}
export type Entry = { habit_id:string, day:string }
export const priorities = ['Baixa','Normal','Alta','Urgente']
export const states = { pending:'Pendente',doing:'Em andamento',done:'Concluída',archived:'Arquivada' }
export const today = () => iso(new Date())
export const dayLabel = (day:string) => new Date(day+'T12:00:00').toLocaleDateString('pt-BR')
export const scheduled = (item:Item, date:Date) => item.status!=='archived' && item.starts<=iso(date)
  && (item.weekly!==null || item.weekdays.includes(date.getDay()))
export const late = (item:Item) => !!item.due && item.due<today() && ['pending','doing'].includes(item.status)

export function habitStats(habit:Item, entries:Entry[], now:Date, weekStartsOn:0|1) {
  const days=new Set(entries.filter(e=>e.habit_id===habit.id).map(e=>e.day))
  const week=startOfWeek(now,{weekStartsOn})
  const count=(start:Date)=>Array.from({length:7},(_,i)=>addDays(start,i))
    .filter(date=>scheduled(habit,date) && days.has(iso(date))).length
  let streak=0
  if(habit.weekly){
    for(let i=count(week)>=habit.weekly?0:1;i<=days.size;i++){
      if(count(subWeeks(week,i))<habit.weekly) break
      streak++
    }
  } else if(habit.status!=='archived' && habit.weekdays.length){
    for(let date=days.has(iso(now))?now:addDays(now,-1);iso(date)>=habit.starts;date=addDays(date,-1)){
      if(!scheduled(habit,date)) continue
      if(!days.has(iso(date))) break
      streak++
    }
  }
  return { days, count:count(week), streak, target:habit.weekly ?? habit.weekdays.length }
}

export async function collect<T>(query:(offset:number)=>PromiseLike<{data:unknown[]|null,error:unknown}>) {
  const result:T[]=[]
  for(let i=0;;i+=500){
    const {data,error}=await query(i)
    if(error || !data) throw Error('Não foi possível consultar os registros.')
    result.push(...data as T[])
    if(data.length<500) return result
  }
}

export function useItems(kinds:string) {
  const access=useAccess()
  const [items,setItems]=useState<Item[]>([])
  const [entries,setEntries]=useState<Entry[]>([])
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [version,refresh]=useState(0)
  useEffect(()=>{
    const reload=()=>refresh(v=>v+1)
    window.addEventListener('omnia-planner_items',reload)
    return ()=>window.removeEventListener('omnia-planner_items',reload)
  },[])
  const flags=JSON.stringify(access.flags)
  useEffect(()=>{
    let active=true
    if(!access.available){ setLoading(false); return }
    setLoading(true)
    const selected=kinds.split(',')
    Promise.all([
      collect<Item>(i=>db.from('planner_items').select('*').in('kind',selected).order('id').range(i,i+499)),
      selected.includes('habits') ? collect<Entry>(i=>db.from('habit_entries').select('habit_id,day').order('day').order('habit_id').range(i,i+499)) : [],
    ]).then(([rows,history])=>{
      if(active){setItems(rows);setEntries(history);setError('')}
    }).catch(()=>{if(active)setError('Falha ao carregar. Atualize a página para tentar novamente.')})
      .finally(()=>{if(active)setLoading(false)})
    return ()=>{active=false}
  },[kinds,version,flags,access.available])
  const [busy,setBusy]=useState(false)
  async function run(request:PromiseLike<{error:unknown}>) {
    setBusy(true)
    const {error:failure}=await request
    setBusy(false)
    if(failure){setError('Não foi possível salvar. Verifique os campos e seu acesso.');return false}
    refresh(v=>v+1)
    return true
  }
  const save=(values:Partial<Item>,id?:string)=>run(id
    ?db.from('planner_items').update(values).eq('id',id)
    :db.from('planner_items').insert(values))
  const remove=(id:string)=>run(db.from('planner_items').delete().eq('id',id))
  const mark=(habit_id:string,day:string,done:boolean)=>run(done
    ?db.from('habit_entries').delete().match({habit_id,day})
    :db.from('habit_entries').insert({habit_id,day}))
  return {items,entries,loading,error,busy,save,remove,mark}
}
export function elapsed(timer:Pick<Item,'progress'|'running_since'|'target'>,now:number) {
  const extra=timer.running_since ? Math.max(0,Math.floor((now-Date.parse(timer.running_since))/1000)) : 0
  return Math.min(timer.target,timer.progress+extra)
}

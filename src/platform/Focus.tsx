import { useEffect, useState } from 'react'
import { elapsed, useItems } from './planner'

const modes={focus:'Foco',short:'Pausa curta',long:'Pausa longa'}
const durations={focus:25,short:5,long:15}
const clock=(seconds:number)=>[Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':')

export default function Focus(){
  const {items,save,remove,busy,error,loading}=useItems('focus,tasks,goals,categories')
  const [now,setNow]=useState(Date.now)
  const [mode,setMode]=useState<keyof typeof modes>('focus')
  const [minutes,setMinutes]=useState(25)
  const [linked,setLinked]=useState('')
  const timer=items.find(i=>i.kind==='focus'&&i.status==='doing')
  const past=items.filter(i=>i.kind==='focus'&&i.status==='done').sort((a,b)=>b.created_at.localeCompare(a.created_at))
  useEffect(()=>{
    if(!timer?.running_since)return
    const tick=()=>setNow(Date.now())
    tick()
    const interval=setInterval(tick,1000)
    return ()=>clearInterval(interval)
  },[timer?.running_since])
  const spent=timer?elapsed(timer,now):0
  const limit=timer?.target??minutes*60
  const complete=!!timer && spent>=limit
  useEffect(()=>{
    if(timer&&complete&&!loading&&!busy&&!error) void save({status:'done',running_since:null,progress:limit},timer.id)
  },[complete,loading,busy,error,timer?.id])
  const active=items.find(i=>i.id===linked)
  return <section className="studio">
    <h1>Modo foco</h1>
    <div className="panel focus-clock">
      {error&&<p role="alert">{error}</p>}
      {timer?<h2>{timer.title}</h2>:<div className="row">
        {Object.entries(modes).map(([key,label])=><button className={'btn '+(mode===key?'btn-primary':'btn-secondary')} key={key}
          onClick={()=>{const k=key as keyof typeof modes;setMode(k);setMinutes(durations[k])}}>{label}</button>)}
      </div>}
      <strong role="timer">{clock(limit-spent)}</strong>
      <progress max={limit||1} value={spent} aria-label="Tempo decorrido"/>
      {timer?<div className="tools">
        <button disabled={busy||complete} className="btn btn-primary" onClick={()=>void save({progress:elapsed(timer,Date.now()),running_since:timer.running_since?null:new Date().toISOString()},timer.id)}>
          {timer.running_since?'Pausar':'Retomar'}</button>
        <button className="btn btn-secondary" disabled={busy||!spent} onClick={()=>void save({progress:elapsed(timer,Date.now()),running_since:null,status:'done'},timer.id)}>Encerrar</button>
        <button className="btn" disabled={busy} onClick={()=>{if(confirm('Cancelar sem registrar o tempo?'))void remove(timer.id)}}>Cancelar</button>
      </div>:<form onSubmit={e=>{e.preventDefault();void save({kind:'focus',title:[modes[mode],active?.title].filter(Boolean).join(' · ').slice(0,160),
        target:limit,unit:mode,status:'doing',linked_id:linked||null,running_since:new Date().toISOString()})}}>
        <div className="row">
          <label>Minutos<input className="input" type="number" min="1" max="240" required value={minutes||''} onChange={e=>setMinutes(Number(e.target.value))}/></label>
          <label>Vincular<select className="select" value={linked} onChange={e=>setLinked(e.target.value)}>
            <option value="">Sem vínculo</option>{items.filter(i=>i.kind!=='focus'&&i.status!=='archived').map(i=><option key={i.id} value={i.id}>{i.title}</option>)}
          </select></label>
        </div>
        <button disabled={busy||loading} className="btn btn-primary">Iniciar</button>
      </form>}
    </div>
    <h2>Histórico</h2>
    {past.map(i=><div className="entry row spread" key={i.id}><span>{i.title}<small>{new Date(i.created_at).toLocaleString('pt-BR')}</small></span>{clock(i.progress)}</div>)}
    {!past.length&&!loading&&<p>Nenhuma sessão concluída.</p>}
  </section>
}

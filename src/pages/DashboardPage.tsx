import { DailyPlan } from '@/platform/AgendaExtras'
import { useAccess } from '@/platform/Access'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Plus } from 'lucide-react'
import { addDays, startOfDay } from 'date-fns'
import { useCalendar } from '@/app/providers/CalendarProvider'
import { dateToLocalISO, findRoutineConflicts, generateRoutineOccurrences, routineTimeLabel } from '@/lib/routines'
import { formatClock } from '@/lib/timeFormat'

const shortDate = (date: Date) => date.toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' })

export const DashboardPage = () => {
  const { events, routineRules, routineExceptions, timeFormat, isLoadingCalendarData, calendarDataError, routineDataError } = useCalendar()
  const { available } = useAccess()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const today = startOfDay(now)
  const iso = dateToLocalISO(today)
  const end = addDays(today, 7)
  const occurrences = generateRoutineOccurrences(routineRules, routineExceptions, today, addDays(end, -1))
  const agenda = [
    ...occurrences.filter(item => !['cancelled', 'skipped', 'possible'].includes(item.status)).map(item => ({
      key: item.id,
      title: item.title,
      date: new Date(`${item.date}T${(item.startTime ?? item.startEarliest ?? '23:59').slice(0, 5)}:00`),
      time: routineTimeLabel(item, timeFormat),
      category: item.scheduleType === 'flexible' ? 'Rotina flexível' : item.category || 'Rotina',
      timed: !!item.startTime && !item.isApproximate && item.scheduleType === 'fixed',
      completed: false,
      url: '/routine?date=' + item.date,
    })),
    ...events.filter(event => event.status !== 'cancelled' && new Date(event.start_at) < end &&
      (new Date(event.start_at) >= today || (event.end_at && new Date(event.end_at) >= today)))
      .map(event => {
        const date = new Date(event.start_at)
        const time = [event.start_at, event.end_at].filter(Boolean).map(value => formatClock(value, timeFormat)).join(' – ')
        return {
          key: String(event.id),
          title: String(event.title),
          date,
          time: event.all_day ? 'Dia inteiro' : time,
          category: event.certainty === 'possible' ? 'Possível' : event.category || 'Compromisso',
          timed: !event.all_day && event.certainty !== 'possible',
          completed: event.status === 'completed',
          url: '/calendar?date=' + dateToLocalISO(date),
        }
      }),
  ].sort((a, b) => a.date.getTime() - b.date.getTime())
  const tomorrow = addDays(today, 1)
  const daily = agenda.filter(item => item.date < tomorrow)
  const future = agenda.filter(item => item.date >= tomorrow)
  const next = agenda.find(item => item.timed && !item.completed && item.date >= now)
  const conflicts = findRoutineConflicts(occurrences)
  const pending = occurrences.filter(item => item.status === 'possible')
  const greeting = now.getHours() < 12 ? 'Bom dia' : now.getHours() < 18 ? 'Boa tarde' : 'Boa noite'
  const create = '/calendar?new=event&date=' + iso
  const row = (item: typeof agenda[number]) => (
    <Link key={item.key} to={item.url} className="agenda-row">
      <span>{item.date >= tomorrow && <b>{shortDate(item.date)}</b>}{item.time}</span>
      <div><strong>{item.title}</strong><small>{item.category}{item.completed && ' · Concluído'}</small></div>
      <ArrowUpRight size={16} />
    </Link>
  )

  return (
    <section className="dashboard-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{greeting} · Visão geral</p>
          <h1>{today.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
        </div>
        <Link className="btn btn-primary calendar-create-button" aria-label="Adicionar compromisso" to={create}>
          <Plus size={18} /><span>Adicionar compromisso</span>
        </Link>
      </header>
      {calendarDataError && <p role="alert" className="inline-error">{calendarDataError}</p>}
      {routineDataError && <p role="alert" className="inline-error">{routineDataError}</p>}
      {isLoadingCalendarData ? <p role="status" className="calendar-loading">Carregando agenda…</p> : (
        <div className="planning">
          <section>
            {next && <Link to={next.url} className="next-event">
              <span>Próximo compromisso · {next.date >= tomorrow ? shortDate(next.date) : 'Hoje'}</span>
              <strong>{next.title}</strong>
              <span>{next.time} · {next.category}</span>
              <ArrowUpRight size={20} />
            </Link>}
            <h2>Agenda de hoje</h2>
            {daily.map(row)}
            {!daily.length && !calendarDataError && !routineDataError &&
              <p>Seu dia está livre. <Link to={create}>Adicionar compromisso</Link></p>}
            {available && <DailyPlan />}
          </section>
          <section>
            <h2>Próximos seis dias</h2>
            {future.slice(0, 4).map(row)}
            {future.length > 4 && <details><summary>Ver mais {future.length - 4} atividades</summary>{future.slice(4).map(row)}</details>}
            {!future.length && !calendarDataError && !routineDataError && <p>Sem atividades previstas. <Link to="/calendar">Abrir calendário</Link></p>}
            {conflicts.length + pending.length > 0 && <h2>Para conferir</h2>}
            {conflicts.map(({ first, second }) => <p key={first.id + second.id}>
              <Link to={'/routine?date=' + first.date}>{shortDate(new Date(first.date + 'T00:00:00'))} · {first.title} e {second.title} podem coincidir. Rever horários</Link>
            </p>)}
            {pending.map(item => <p key={item.id}><Link to={'/routine?date=' + item.date}>{shortDate(new Date(item.date + 'T00:00:00'))} · Confirmar {item.title}</Link></p>)}
          </section>
        </div>
      )}
    </section>
  )
}

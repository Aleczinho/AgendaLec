import { addDays, startOfWeek } from 'date-fns'
import { isSameLocalDay } from '@/lib/calendarDates'
import { dateToLocalISO } from '@/lib/routines'

export function WeekStrip({ date, weekStartsOn, counts, onSelect }: {
  date: Date
  weekStartsOn: 0 | 1
  counts: Map<string, number>
  onSelect: (date: Date) => void
}) {
  const start = startOfWeek(date, { weekStartsOn })
  return (
    <div className="week-strip" role="group" aria-label="Selecionar dia da semana">
      {Array.from({ length: 7 }, (_, index) => {
        const day = addDays(start, index)
        const iso = dateToLocalISO(day)
        const count = counts.get(iso) ?? 0
        return (
          <button key={iso} aria-label={`${day.toLocaleDateString('pt-BR', { dateStyle: 'full' })}, ${count} atividades`}
            aria-pressed={isSameLocalDay(day, date)} aria-current={isSameLocalDay(day, new Date()) ? 'date' : undefined}
            onClick={() => onSelect(day)}>
            {day.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}
            <strong>{day.getDate()}</strong>
            {count > 0 && <i />}
          </button>
        )
      })}
    </div>
  )
}
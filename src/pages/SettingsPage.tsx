import { useEffect, useState } from 'react'
import { isPalette, isTheme, palettes, themes, useTheme, type AccentPalette, type Theme } from '@/app/providers/ThemeProvider'
import { useCalendar } from '@/app/providers/CalendarProvider'
import { supabase } from '@/lib/supabase'
import { formatTimeValue } from '@/lib/timeFormat'
import { BookOpen, Briefcase, CalendarDays, Check, Monitor, Moon, Sun } from 'lucide-react'

interface SettingsPageProps {
  userId: string
}

type Preferences = {
  firstDayOfWeek?: 'domingo' | 'segunda'
  timeFormat?: '24h' | '12h'
  calendarView?: 'mensal' | 'semanal' | 'diaria'
  accentPalette?: AccentPalette
  theme?: Theme
  [key: string]: unknown
}

export const SettingsPage = ({ userId }: SettingsPageProps) => {
  const { prefersDark, theme, setTheme, accentPalette, setAccentPalette } = useTheme()
  const {
    setWeekStartsOn,
    setTimeFormat: setCalendarTimeFormat,
    setDefaultCalendarView: applyDefaultCalendarView,
  } = useCalendar()
  const [selectedTheme, setSelectedTheme] = useState<Theme>(theme)
  const [selectedPalette, setSelectedPalette] = useState<AccentPalette>(accentPalette)
  const [firstDayOfWeek, setFirstDayOfWeek] = useState<'domingo' | 'segunda'>('segunda')
  const [timeFormat, setTimeFormat] = useState<'24h' | '12h'>('24h')
  const [calendarView, setCalendarView] = useState<'mensal' | 'semanal' | 'diaria'>('mensal')
  const [isLoading, setIsLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  const [baseline, setBaseline] = useState('')
  const [failed, setFailed] = useState(false)
  const draft = [selectedTheme, selectedPalette, firstDayOfWeek, timeFormat, calendarView].join('/')
  const dirty = baseline && draft !== baseline
  const dark = selectedTheme === 'escuro' || (selectedTheme === 'automatico' && prefersDark)

  useEffect(() => {
    let active = true
    const loadSettings = async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('preferences')
        .eq('id', userId)
        .maybeSingle()
      if (error) throw error
      if (!active) return
      const prefs = (data?.preferences ?? {}) as Preferences
      const mode = isTheme(prefs.theme) ? prefs.theme : theme
      const palette = isPalette(prefs.accentPalette) ? prefs.accentPalette : accentPalette
      const first = prefs.firstDayOfWeek ?? 'segunda'
      const clock = prefs.timeFormat ?? '24h'
      const view = prefs.calendarView ?? 'mensal'
      setSelectedTheme(mode)
      setSelectedPalette(palette)
      setFirstDayOfWeek(first)
      setTimeFormat(clock)
      setCalendarView(view)
      setBaseline([mode, palette, first, clock, view].join('/'))
    }

    void loadSettings().catch(error => {
      console.error('Unable to load preferences:', error)
      if (active) setFailed(true)
    })
    return () => { active = false }
  }, [userId])

  const handleSave = async () => {
    setIsLoading(true)
    setErrorMessage('')
    setMessage('')

    try {
      const { data: profile, error: readError } = await supabase
        .from('profiles')
        .select('preferences')
        .eq('id', userId)
        .maybeSingle()
      if (readError) throw readError

      const preferences = {
        ...((profile?.preferences ?? {}) as Preferences),
        theme: selectedTheme,
        accentPalette: selectedPalette,
        firstDayOfWeek,
        timeFormat,
        calendarView,
      }
      const { error } = await supabase
        .from('profiles')
        .upsert({ id: userId, preferences }, { onConflict: 'id' })
      if (error) throw error

      setTheme(selectedTheme)
      setAccentPalette(selectedPalette)
      setWeekStartsOn(firstDayOfWeek === 'segunda' ? 1 : 0)
      setCalendarTimeFormat(timeFormat)
      applyDefaultCalendarView(calendarView)
      setBaseline(draft)
      setMessage('Preferências salvas.')
    } catch (error) {
      console.error('Unable to save preferences:', error)
      setErrorMessage('Não foi possível salvar as configurações.')
    } finally {
      setIsLoading(false)
    }
  }

  if (failed) return <p role="alert" className="inline-error">Não foi possível carregar suas preferências. Recarregue a página para tentar novamente.</p>
  if (!baseline) return <p className="calendar-loading" role="status">Carregando configurações…</p>

  return (
    <section className="settings-page">
      <header className="page-heading"><h1>Configurações</h1></header>
      <form onSubmit={event => { event.preventDefault(); void handleSave() }}
        onChange={() => { setMessage(''); setErrorMessage('') }}>
        <fieldset disabled={isLoading} className="preferences">
          <legend className="visually-hidden">Preferências</legend>
          <section className="preference-panel">
            <h2>Aparência</h2>
            <fieldset>
              <legend>Tema</legend>
              <div className="theme-options">
                {(['claro', 'escuro', 'automatico'] as const).map(mode => {
                  const Icon = mode === 'claro' ? Sun : mode === 'escuro' ? Moon : Monitor
                  return (
                    <label key={mode}>
                      <input type="radio" name="theme" value={mode} checked={selectedTheme === mode} onChange={() => setSelectedTheme(mode)} />
                      <Icon size={19} />{themes[mode]}
                    </label>
                  )
                })}
              </div>
            </fieldset>
            <fieldset>
              <legend>Cor principal</legend>
              <div className="palette-options">
                {(Object.keys(palettes) as AccentPalette[]).map(id => (
                  <label key={id}>
                    <input type="radio" name="palette" value={id} checked={selectedPalette === id} onChange={() => setSelectedPalette(id)} />
                    <span className={dark ? 'dark' : 'light'} data-palette={id}>{selectedPalette === id && <Check size={16} />}</span>
                    {palettes[id]}
                  </label>
                ))}
              </div>
            </fieldset>
          </section>
          <div className="theme-preview-wrapper">
            <p>Prévia · {palettes[selectedPalette]}</p>
            <div className={`theme-preview ${dark ? 'dark' : 'light'}`} data-palette={selectedPalette}>
              <div className="preview-brand"><CalendarDays size={18} /> AgendaLec</div>
              <small>{new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</small>
              <h2>Seu dia, no seu ritmo.</h2>
              <div className="preview-day">
                <strong>Hoje</strong>
                <div><time>{formatTimeValue('07:00', timeFormat)}</time><span>Estudos<small>Até {formatTimeValue('11:50', timeFormat)}</small></span><BookOpen size={16} /></div>
                <div><time>{formatTimeValue('13:00', timeFormat)}</time><span>Estágio<small>Compromisso fixo</small></span><Briefcase size={16} /></div>
              </div>
              <div className="preview-accent">+ Novo compromisso</div>
            </div>
            <small>Exemplo ilustrativo. As alterações só serão aplicadas ao salvar.</small>
          </div>
          <section className="preference-panel">
            <h2>Calendário</h2>
            <label className="preference-row">
              Formato de horário
              <select className="select" value={timeFormat} onChange={event => setTimeFormat(event.target.value as '24h' | '12h')}>
                <option value="24h">24 horas</option>
                <option value="12h">12 horas</option>
              </select>
            </label>
            <label className="preference-row">
              Primeiro dia da semana
              <select className="select" value={firstDayOfWeek} onChange={event => setFirstDayOfWeek(event.target.value as 'domingo' | 'segunda')}>
                <option value="domingo">Domingo</option>
                <option value="segunda">Segunda-feira</option>
              </select>
            </label>
            <label className="preference-row">
              Visualização padrão
              <select className="select" value={calendarView} onChange={event => setCalendarView(event.target.value as 'mensal' | 'semanal' | 'diaria')}>
                <option value="mensal">Mensal</option>
                <option value="semanal">Semanal</option>
                <option value="diaria">Diária</option>
              </select>
            </label>
          </section>
        </fieldset>
        <footer className="preferences-footer">
          {errorMessage && <p role="alert" className="inline-error">{errorMessage}</p>}
          {message && <p role="status" className="text-success">{message}</p>}
          {dirty && <button type="submit" className="btn btn-primary" disabled={isLoading}>
            {isLoading ? 'Salvando…' : 'Salvar preferências'}
          </button>}
        </footer>
      </form>
    </section>
  )
}

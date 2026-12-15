import { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from './AuthProvider'

export const themes = { claro: 'Claro', escuro: 'Escuro', automatico: 'Sistema' }
export const palettes = {
  areia: 'Warm Sand',
  verde: 'Sage Green',
  rosa: 'Dusty Rose',
  azul: 'Slate Blue',
  violeta: 'Lavender',
  vinho: 'Burgundy',
  laranja: 'Terracota',
}
export type Theme = keyof typeof themes
export type AccentPalette = keyof typeof palettes
export const isPalette = (value: unknown): value is AccentPalette =>
  typeof value === 'string' && Object.hasOwn(palettes, value)
export const isTheme = (value: unknown): value is Theme =>
  typeof value === 'string' && Object.hasOwn(themes, value)

const ThemeContext = createContext<{
  theme: Theme
  accentPalette: AccentPalette
  prefersDark: boolean
  setTheme: (theme: Theme) => void
  setAccentPalette: (palette: AccentPalette) => void
} | null>(null)

export const useTheme = () => {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('ThemeProvider ausente')
  return context
}

const system = window.matchMedia('(prefers-color-scheme: dark)')
const root = document.documentElement

export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
  const { user } = useAuth()
  const [theme, setTheme] = useState<Theme>(() => isTheme(root.dataset.theme) ? root.dataset.theme : 'automatico')
  const [accentPalette, setAccentPalette] = useState<AccentPalette>(() => isPalette(root.dataset.palette) ? root.dataset.palette : 'areia')
  const [prefersDark, setPrefersDark] = useState(system.matches)
  const [loaded, setLoaded] = useState<string>()

  useEffect(() => {
    const sync = () => setPrefersDark(system.matches)
    system.addEventListener('change', sync)
    return () => system.removeEventListener('change', sync)
  }, [])

  const id = user?.id
  useEffect(() => {
    setLoaded(undefined)
    if (!id) return
    let active = true
    void supabase.from('profiles').select('preferences').eq('id', id).maybeSingle()
      .then(({ data }) => {
        if (!active) return
        const prefs = data?.preferences
        if (isTheme(prefs?.theme)) setTheme(prefs.theme)
        if (isPalette(prefs?.accentPalette)) setAccentPalette(prefs.accentPalette)
        setLoaded(id)
      })
    return () => { active = false }
  }, [id])

  useLayoutEffect(() => {
    const dark = theme === 'escuro' || (theme === 'automatico' && prefersDark)
    root.classList.toggle('dark', dark)
    root.classList.toggle('light', !dark)
    root.dataset.palette = accentPalette
    root.dataset.theme = theme
    root.style.removeProperty('background-color')
    if (!id || loaded !== id) return
    try {
      localStorage.setItem('agendalec_theme', theme)
      localStorage.setItem('agendalec_palette', accentPalette)
    } catch { /* O perfil continua disponível mesmo com armazenamento local bloqueado. */ }
  }, [accentPalette, theme, prefersDark, id, loaded])

  return (
    <ThemeContext.Provider value={{ theme, setTheme, accentPalette, setAccentPalette, prefersDark }}>
      {id && loaded !== id ? <div role="status" className="calendar-loading">Carregando preferências…</div> : children}
    </ThemeContext.Provider>
  )
}

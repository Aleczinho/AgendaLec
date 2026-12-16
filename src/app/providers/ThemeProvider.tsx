import { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react'
import { db } from '@/lib/api'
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
  setTheme: (theme: Theme) => void
  setAccentPalette: (palette: AccentPalette) => void
} | null>(null)

export const useTheme = () => {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('ThemeProvider ausente')
  return context
}

const root = document.documentElement

export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
  const { user } = useAuth()
  const [theme, setTheme] = useState<Theme>(() => isTheme(root.dataset.theme) ? root.dataset.theme : 'automatico')
  const [accentPalette, setAccentPalette] = useState<AccentPalette>(() => isPalette(root.dataset.palette) ? root.dataset.palette : 'areia')
  const [loaded, setLoaded] = useState<string>()

  const id = user?.id
  useEffect(() => {
    setLoaded(undefined)
    if (!id) return
    let active = true
    void db.from('profiles').select('preferences').eq('id', id).maybeSingle()
      .then(({ data, error }) => {
        if (!active) return
        const prefs = data?.preferences
        if (!error) {
          setTheme(isTheme(prefs?.theme) ? prefs.theme : 'automatico')
          setAccentPalette(isPalette(prefs?.accentPalette) ? prefs.accentPalette : 'areia')
        }
        setLoaded(id)
      })
    return () => { active = false }
  }, [id])

  useLayoutEffect(() => {
    root.dataset.palette = accentPalette
    root.dataset.theme = theme
    if (!id || loaded !== id) return
    try {
      localStorage.setItem('agendalec_theme', theme)
      localStorage.setItem('agendalec_palette', accentPalette)
    } catch { /* O perfil continua disponível mesmo com armazenamento local bloqueado. */ }
  }, [accentPalette, theme, id, loaded])

  return (
    <ThemeContext.Provider value={{ theme, setTheme, accentPalette, setAccentPalette }}>
      {id && loaded !== id ? <div role="status" className="calendar-loading">Carregando preferências…</div> : children}
    </ThemeContext.Provider>
  )
}

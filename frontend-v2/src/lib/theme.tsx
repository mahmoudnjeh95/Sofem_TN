import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { tokensCss } from '../styles/tokens'

type Pref = 'dark' | 'light' | 'system'
type Ctx = { theme: Pref; resolved: 'dark' | 'light'; setTheme: (t: Pref) => void }
const KEY = 'sofem-theme'
const ThemeCtx = createContext<Ctx | null>(null)

function injectTokens() {
  if (document.getElementById('sofem-tokens')) return
  const s = document.createElement('style')
  s.id = 'sofem-tokens'
  s.textContent = tokensCss()
  document.head.appendChild(s)
}

const systemTheme = (): 'dark' | 'light' =>
  window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'

export function ThemeProvider({ children }: { children: ReactNode }) {
  injectTokens()
  const [theme, setThemeState] = useState<Pref>(() => (localStorage.getItem(KEY) as Pref) || 'system')
  const resolved = theme === 'system' ? systemTheme() : theme

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolved)
  }, [resolved])
  document.documentElement.setAttribute('data-theme', resolved)

  const value = useMemo<Ctx>(
    () => ({
      theme,
      resolved,
      setTheme: (t) => {
        localStorage.setItem(KEY, t)
        setThemeState(t)
      },
    }),
    [theme, resolved],
  )
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>
}

export function useTheme(): Ctx {
  const c = useContext(ThemeCtx)
  if (!c) throw new Error('useTheme outside ThemeProvider')
  return c
}

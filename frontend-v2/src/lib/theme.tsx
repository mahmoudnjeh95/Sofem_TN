import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { tokensCss } from '../styles/tokens'
import { ThemeCtx, type Ctx, type Pref } from './themeContext'

const KEY = 'sofem-theme'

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

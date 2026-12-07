import { createContext, useContext } from 'react'

export type Pref = 'dark' | 'light' | 'system'

export type Ctx = { theme: Pref; resolved: 'dark' | 'light'; setTheme: (t: Pref) => void }

export const ThemeCtx = createContext<Ctx | null>(null)

export function useTheme(): Ctx {
  const c = useContext(ThemeCtx)
  if (!c) throw new Error('useTheme outside ThemeProvider')
  return c
}

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getSession, login, logout, onUnauthorized, type Session } from '../lib/api'

type Ctx = {
  session: Session | null
  signIn: (pin: string, extra?: { username?: string; mfaCode?: string }) => Promise<Session>
  signOut: () => void
}
const AuthCtx = createContext<Ctx | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => getSession())
  useEffect(() => onUnauthorized(() => setSession(getSession())), [])
  const signIn = useCallback<Ctx['signIn']>(async (pin, extra) => {
    const s = await login(pin, extra)
    setSession(s)
    return s
  }, [])
  const signOut = useCallback(() => {
    logout()
    setSession(null)
  }, [])
  const value = useMemo(() => ({ session, signIn, signOut }), [session, signIn, signOut])
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

export function useAuth(): Ctx {
  const c = useContext(AuthCtx)
  if (!c) throw new Error('useAuth outside AuthProvider')
  return c
}

export const isManager = (role?: string) => role === 'ADMIN' || role === 'MANAGER'
/** Every role but the shop-floor OPERATOR uses the office app (its menu is filtered per role, see nav.ts ROLE_PAGES). */
export const isOfficeRole = (role?: string) => !!role && role.toUpperCase() !== 'OPERATOR'

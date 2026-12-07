import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getSession, login, logout, onUnauthorized, setupPassword, type Session } from '../lib/api'

type Ctx = {
  session: Session | null
  signIn: (username: string, password: string, extra?: { mfaCode?: string }) => Promise<Session>
  completePasswordSetup: (setupToken: string, newPassword: string) => Promise<Session>
  signOut: () => void
}
const AuthCtx = createContext<Ctx | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => getSession())
  useEffect(() => onUnauthorized(() => setSession(getSession())), [])
  const signIn = useCallback<Ctx['signIn']>(async (username, password, extra) => {
    const s = await login(username, password, extra)
    setSession(s)
    return s
  }, [])
  const completePasswordSetup = useCallback<Ctx['completePasswordSetup']>(async (token, pw) => {
    const s = await setupPassword(token, pw)
    setSession(s)
    return s
  }, [])
  const signOut = useCallback(() => {
    logout()
    setSession(null)
  }, [])
  const value = useMemo(() => ({ session, signIn, completePasswordSetup, signOut }), [session, signIn, completePasswordSetup, signOut])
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

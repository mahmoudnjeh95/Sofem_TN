import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getSession, login, logout, onUnauthorized, setupPassword, type Session } from '../lib/api'
import { AuthCtx, type Ctx } from './authContext'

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

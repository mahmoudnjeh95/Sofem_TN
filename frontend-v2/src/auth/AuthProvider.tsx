import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getSession, login, logout, onUnauthorized, saveSession, setupPassword, type Session } from '../lib/api'
import { AuthCtx, type Ctx } from './authContext'
import { loadIdleMinutes, watchIdle } from './idleLogout'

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
  const adoptSession = useCallback<Ctx['adoptSession']>((s) => {
    saveSession(s)
    setSession(s)
  }, [])
  const signOut = useCallback(() => {
    logout()
    setSession(null)
  }, [])
  // Sign out after the inactivity delay set in Paramètres (session_timeout_min)
  const signedIn = session !== null
  useEffect(() => {
    if (!signedIn) return
    let stop = () => {}
    let live = true
    void loadIdleMinutes().then((m) => { if (live) stop = watchIdle(m, signOut) })
    return () => { live = false; stop() }
  }, [signedIn, signOut])
  const value = useMemo(() => ({ session, signIn, completePasswordSetup, adoptSession, signOut }), [session, signIn, completePasswordSetup, adoptSession, signOut])
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

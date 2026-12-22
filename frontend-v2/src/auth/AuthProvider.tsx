import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getSession, login, logout, onUnauthorized, rememberPage, saveSession, setupPassword, type Session } from '../lib/api'
import { AuthCtx, type Ctx } from './authContext'
import { loadIdleMinutes, watchIdle } from './idleLogout'
import { useT } from '../i18n'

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
  const [idleSoon, setIdleSoon] = useState(false)
  const { t } = useT()
  // Sign out after the inactivity delay set in Paramètres (session_timeout_min)
  const signedIn = session !== null
  useEffect(() => {
    if (!signedIn) return
    let stop = () => {}
    let live = true
    void loadIdleMinutes().then((m) => { if (live) stop = watchIdle(m, () => { rememberPage(); signOut() }, setIdleSoon) })
    return () => { live = false; stop(); setIdleSoon(false) }
  }, [signedIn, signOut])
  const value = useMemo(() => ({ session, signIn, completePasswordSetup, adoptSession, signOut }), [session, signIn, completePasswordSetup, adoptSession, signOut])
  return (
    <AuthCtx.Provider value={value}>
      {children}
      {idleSoon && (
        // Any click or key counts as activity; the button is just the obvious thing to press.
        <div role="alert" className="fixed inset-x-4 bottom-4 z-[60] mx-auto flex max-w-lg flex-wrap items-center gap-3 rounded-lg border border-warning bg-surface-2 p-4 shadow-2xl">
          <p className="flex-1 font-medium">{t('session.idleSoon')}</p>
          <button type="button" className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">{t('session.stay')}</button>
        </div>
      )}
    </AuthCtx.Provider>
  )
}

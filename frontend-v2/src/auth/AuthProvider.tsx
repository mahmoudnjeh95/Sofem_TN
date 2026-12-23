import { Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { QueryClientContext } from '@tanstack/react-query'
import { getSession, isSessionKey, login, logout, onUnauthorized, rememberPage, saveSession, setupPassword, userKey, type Session } from '../lib/api'
import { AuthCtx, type Ctx } from './authContext'
import { loadIdleMinutes, watchIdle } from './idleLogout'
import { useT } from '../i18n'

const identity = (s: Session | null) => (s ? `${userKey(s)}|${s.role}` : '')

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setState] = useState<Session | null>(() => getSession())
  const qc = useContext(QueryClientContext)      // absent in isolated tests of the sign-in screens
  const who = useRef(identity(session))
  // Everything loaded so far was loaded for one person, with that person's rights: a change of user starts from an empty cache.
  const setSession = useCallback((s: Session | null) => {
    if (identity(s) !== who.current) { who.current = identity(s); qc?.clear() }
    setState(s)
  }, [qc])
  useEffect(() => onUnauthorized(() => setSession(getSession())), [setSession])
  // Another tab signed out, or signed in as somebody else: this tab uses the same session, so it follows.
  const [swaps, setSwaps] = useState(0)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (!isSessionKey(e.key)) return
      const s = getSession(), before = who.current
      if (identity(s) === before) return
      if (!s) rememberPage()
      else if (before) setSwaps((n) => n + 1)     // straight from one person to another: forget what the open page holds
      setSession(s)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [setSession])
  const signIn = useCallback<Ctx['signIn']>(async (username, password, extra) => {
    const s = await login(username, password, extra)
    setSession(s)
    return s
  }, [setSession])
  const completePasswordSetup = useCallback<Ctx['completePasswordSetup']>(async (token, pw) => {
    const s = await setupPassword(token, pw)
    setSession(s)
    return s
  }, [setSession])
  const adoptSession = useCallback<Ctx['adoptSession']>((s) => {
    saveSession(s)
    setSession(s)
  }, [setSession])
  const signOut = useCallback(() => {
    logout()
    setSession(null)
  }, [setSession])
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
      <Fragment key={swaps}>{children}</Fragment>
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

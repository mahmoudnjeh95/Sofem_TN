import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { UNSAFE_DataRouterContext, useBlocker } from 'react-router-dom'
import { useConfirm, useHasConfirm } from '../components/confirmContext'
import { useT } from '../i18n'
import { getSession, userKey } from './api'

const PREFIX = 'sofem-draft:'
const DAY = 24 * 60 * 60 * 1000

type Stored<T> = { v: T; at: number }

/** Where a person's draft is kept. Each user has their own, so nobody is offered (or overwrites) somebody else's work on a shared
 *  screen. A draft saved before owners existed has no name on it: nobody signed in is offered it, and it expires like the others. */
const storageKey = (owner: string, key: string) => PREFIX + (owner ? `@${owner}:` : '') + key

const readDraft = <T,>(key: string, ttl: number): Stored<T> | null => {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const s = JSON.parse(raw) as Stored<T>
    if (typeof s?.at !== 'number' || Date.now() - s.at > ttl) {
      localStorage.removeItem(key)
      return null
    }
    return s
  } catch {
    return null
  }
}
const writeDraft = (key: string, v: unknown) => {
  try { localStorage.setItem(key, JSON.stringify({ v, at: Date.now() })) } catch { /* storage full / disabled: drafts are best effort */ }
}
const dropDraft = (key: string) => {
  try { localStorage.removeItem(key) } catch { /* ignore */ }
}

/** Removes every expired draft (call once at startup). */
export function purgeExpiredDrafts(ttl = 7 * DAY) {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) readDraft(k, ttl)
  } catch { /* ignore */ }
}

type Ask = ReturnType<typeof useConfirm>
const leaveOpts = (message: string, t: (k: string) => string) => ({ title: t('unsaved.title'), message, confirmLabel: t('unsaved.leave'), cancelLabel: t('unsaved.stay'), tone: 'danger' as const })

/** Same-origin link clicks while dirty: the fallback when there is no data router (no useBlocker). */
function useLinkClickGuard(active: boolean, message: string, ask: Ask, styled: boolean) {
  const { t } = useT()
  useEffect(() => {
    if (!active) return
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return
      if (!styled) {
        if (!window.confirm(message)) { e.preventDefault(); e.stopPropagation() }
        return
      }
      // The styled dialog is asynchronous: hold the click, then follow the link if the user agrees.
      e.preventDefault(); e.stopPropagation()
      void ask(leaveOpts(message, t)).then((ok) => { if (ok) window.location.assign(url.href) })
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [active, message, ask, styled, t])
}

/** In-app navigation guard (data router): sidebar links, navigate(), back/forward all ask first. */
function useRouterBlocker(active: boolean, message: string, live: { current: boolean }, ask: Ask) {
  const { t } = useT()
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    active && live.current && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search))
  const asking = useRef(false)
  useEffect(() => {
    if (blocker.state !== 'blocked' || asking.current) return
    asking.current = true
    void ask(leaveOpts(message, t)).then((ok) => {
      asking.current = false
      if (ok) blocker.proceed?.()
      else blocker.reset?.()
    })
  }, [blocker, message, ask, t])
}

/**
 * Warns before the page is closed / reloaded, or the user navigates inside the app (sidebar link, programmatic
 * navigate(), back button), while `dirty`. With a data router (the real app) this uses react-router's blocker;
 * without one (isolated component tests under <MemoryRouter>) it falls back to intercepting link clicks.
 * `live` is an optional ref that can switch the guard off synchronously (e.g. right after a successful save,
 * before React has re-rendered).
 */
export function useUnsavedGuard(dirty: boolean, message: string, live?: { current: boolean }) {
  const inDataRouter = useContext(UNSAFE_DataRouterContext) != null
  const ask = useConfirm()
  const styled = useHasConfirm()
  const fallbackLive = useRef(true)
  const liveRef = live ?? fallbackLive
  useEffect(() => {
    if (!dirty) return
    const onUnload = (e: BeforeUnloadEvent) => { if (!liveRef.current) return; e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [dirty, liveRef])
  useLinkClickGuard(dirty && !inDataRouter, message, ask, styled)
  // The router context never changes during a component's life, so the hook order is stable.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  if (inDataRouter) useRouterBlocker(dirty, message, liveRef, ask)
}

type Opts = {
  /** Unique per document, e.g. `${pathname}` or `devis:new`. */
  key: string
  /** Off: nothing is stored or guarded. */
  enabled?: boolean
  /** False when editing a saved record: leaving with changes still asks, but nothing is autosaved. */
  store?: boolean
  /** False until a saved record's values are in the form; changes are measured from that moment. */
  ready?: boolean
  /** Time a draft stays restorable. Default 7 days. */
  ttlMs?: number
  /** Debounce before writing to storage. Default 600 ms. */
  delayMs?: number
  /** Confirmation text for leaving with unsaved changes. */
  message?: string
}

/**
 * Autosaves `value` to localStorage while it differs from its first (pristine) value, offers the saved
 * draft back on return (`draft`, `restore()`, `discard()`), and guards against losing it.
 * Call `clear()` after a successful save.
 */
export function useDraft<T>(value: T, { key: name, enabled = true, store = true, ready = true, ttlMs = 7 * DAY, delayMs = 600, message = 'Unsaved changes will be lost.' }: Opts) {
  // The owner is the person who opened the form, even if the session ends while it is open.
  const [owner] = useState(() => userKey(getSession()))
  const key = storageKey(owner, name)
  const json = JSON.stringify(value)
  const [baseline, setBaseline] = useState<string | null>(ready ? json : null)
  if (ready && baseline === null) setBaseline(json)
  // Not ready again (the record is being reloaded): compare from the fresh values once they arrive.
  if (!ready && baseline !== null) setBaseline(null)
  const dirty = enabled && baseline !== null && json !== baseline

  const [draft, setDraft] = useState<T | null>(() => (enabled && store ? (readDraft<T>(key, ttlMs)?.v ?? null) : null))
  const latest = useRef(json)
  useEffect(() => { latest.current = json })
  const live = useRef(true)
  useEffect(() => { if (json !== baseline) return; live.current = true }, [json, baseline])

  useEffect(() => {
    if (!store || !dirty) return
    const id = setTimeout(() => writeDraft(key, JSON.parse(latest.current)), delayMs)
    return () => clearTimeout(id)
  }, [json, dirty, store, key, delayMs])

  // Signed out or session expired while typing: the page goes away before the delay is over, so keep the last keystrokes now.
  const pending = useRef(() => {})
  useEffect(() => { pending.current = () => { if (store && dirty && live.current) writeDraft(key, JSON.parse(latest.current)) } })
  useEffect(() => () => { if (userKey(getSession()) !== owner) pending.current() }, [owner])

  useUnsavedGuard(dirty, message, live)

  const restore = useCallback((): T | null => {
    const d = draft
    setDraft(null)
    return d
  }, [draft])
  const discard = useCallback(() => { dropDraft(key); setDraft(null) }, [key])
  const clear = useCallback(() => {
    dropDraft(key)
    setDraft(null)
    live.current = false // switches the leave guard off at once, so the navigate() that follows a save is not blocked
    setBaseline(latest.current)
  }, [key])

  return { dirty, draft, restore, discard, clear }
}

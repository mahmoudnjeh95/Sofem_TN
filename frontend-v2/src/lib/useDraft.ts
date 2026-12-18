import { useCallback, useEffect, useRef, useState } from 'react'

const PREFIX = 'sofem-draft:'
const DAY = 24 * 60 * 60 * 1000

type Stored<T> = { v: T; at: number }

const readDraft = <T,>(key: string, ttl: number): Stored<T> | null => {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (!raw) return null
    const s = JSON.parse(raw) as Stored<T>
    if (typeof s?.at !== 'number' || Date.now() - s.at > ttl) {
      localStorage.removeItem(PREFIX + key)
      return null
    }
    return s
  } catch {
    return null
  }
}
const writeDraft = (key: string, v: unknown) => {
  try { localStorage.setItem(PREFIX + key, JSON.stringify({ v, at: Date.now() })) } catch { /* storage full / disabled: drafts are best effort */ }
}
const dropDraft = (key: string) => {
  try { localStorage.removeItem(PREFIX + key) } catch { /* ignore */ }
}

/** Removes every expired draft (call once at startup). */
export function purgeExpiredDrafts(ttl = 7 * DAY) {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) readDraft(k.slice(PREFIX.length), ttl)
  } catch { /* ignore */ }
}

/**
 * Warns before the page is closed / reloaded, or an in-app link is followed, while `dirty`.
 * (The app uses <BrowserRouter>, which has no navigation blocker, so same-origin link clicks are
 * intercepted in the capture phase; programmatic navigate() calls are not covered.)
 */
export function useUnsavedGuard(dirty: boolean, message: string) {
  useEffect(() => {
    if (!dirty) return
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return
      if (!window.confirm(message)) { e.preventDefault(); e.stopPropagation() }
    }
    window.addEventListener('beforeunload', onUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [dirty, message])
}

type Opts = {
  /** Unique per document, e.g. `${pathname}` or `devis:new`. */
  key: string
  /** Off (e.g. while editing a saved record whose values load asynchronously): nothing is stored or guarded. */
  enabled?: boolean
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
export function useDraft<T>(value: T, { key, enabled = true, ttlMs = 7 * DAY, delayMs = 600, message = 'Unsaved changes will be lost.' }: Opts) {
  const json = JSON.stringify(value)
  const [baseline, setBaseline] = useState(json)
  const dirty = enabled && json !== baseline

  const [draft, setDraft] = useState<T | null>(() => (enabled ? (readDraft<T>(key, ttlMs)?.v ?? null) : null))
  const latest = useRef(json)
  useEffect(() => { latest.current = json })

  useEffect(() => {
    if (!enabled) return
    if (!dirty) return
    const id = setTimeout(() => writeDraft(key, JSON.parse(latest.current)), delayMs)
    return () => clearTimeout(id)
  }, [json, dirty, enabled, key, delayMs])

  useUnsavedGuard(dirty, message)

  const restore = useCallback((): T | null => {
    const d = draft
    setDraft(null)
    return d
  }, [draft])
  const discard = useCallback(() => { dropDraft(key); setDraft(null) }, [key])
  const clear = useCallback(() => {
    dropDraft(key)
    setDraft(null)
    setBaseline(latest.current)
  }, [key])

  return { dirty, draft, restore, discard, clear }
}

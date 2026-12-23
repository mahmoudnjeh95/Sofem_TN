import { api } from '../lib/api'

const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const

/** Minutes of inactivity before sign-out, from the "session_timeout_min" setting (0 or empty = never). */
export async function loadIdleMinutes(): Promise<number> {
  try {
    const s = await api<Record<string, unknown>>('/api/settings/session')
    const n = Number(s.session_timeout_min)
    return Number.isFinite(n) && n > 0 ? n : 0
  } catch {
    return 0
  }
}

// The last activity is shared by the tabs: they are one session, so work in one of them keeps all of them open.
const LAST = 'sofem-last-activity'
const sharedLast = () => { try { return Number(localStorage.getItem(LAST)) || 0 } catch { return 0 } }

/** Calls onIdle after `minutes` without user activity in any tab, and onWarn(true) one minute before
 *  (onWarn(false) as soon as there is activity again). Returns a cleanup function. */
export function watchIdle(minutes: number, onIdle: () => void, onWarn: (on: boolean) => void = () => {}): () => void {
  if (!(minutes > 0)) return () => {}
  let timer = 0
  let warning = 0
  let last = 0
  let written = 0
  let warned = false
  const warn = (on: boolean) => { warned = on; onWarn(on) }
  /** Time left before sign-out, counted from the latest activity in any tab. */
  const left = () => { const now = Date.now(); return Math.max(last, Math.min(sharedLast(), now)) + minutes * 60_000 - now }
  const plan = () => {
    window.clearTimeout(timer); window.clearTimeout(warning)
    const ms = left()
    timer = window.setTimeout(() => { if (left() > 0) plan(); else onIdle() }, ms)
    if (minutes > 1 && ms > 60_000) {
      if (warned) warn(false)
      warning = window.setTimeout(() => { if (left() > 60_000) plan(); else warn(true) }, ms - 60_000)
    }
  }
  const arm = () => {
    last = Date.now()
    if (last - written >= 1000) {          // scrolling fires many events: tell the other tabs once a second at most
      written = last
      try { localStorage.setItem(LAST, String(last)) } catch { /* storage off: each tab counts alone */ }
    }
    if (warned || !timer) warn(false)
    plan()
  }
  const onStorage = (e: StorageEvent) => { if (e.key === LAST) plan() }
  EVENTS.forEach((e) => window.addEventListener(e, arm, { passive: true }))
  window.addEventListener('storage', onStorage)
  arm()
  return () => { window.removeEventListener('storage', onStorage); window.clearTimeout(timer); window.clearTimeout(warning); EVENTS.forEach((e) => window.removeEventListener(e, arm)) }
}

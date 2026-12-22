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

/** Calls onIdle after `minutes` without user activity, and onWarn(true) one minute before
 *  (onWarn(false) as soon as there is activity again). Returns a cleanup function. */
export function watchIdle(minutes: number, onIdle: () => void, onWarn: (on: boolean) => void = () => {}): () => void {
  if (!(minutes > 0)) return () => {}
  let timer = 0
  let warning = 0
  const arm = () => {
    window.clearTimeout(timer); window.clearTimeout(warning)
    onWarn(false)
    timer = window.setTimeout(onIdle, minutes * 60_000)
    if (minutes > 1) warning = window.setTimeout(() => onWarn(true), (minutes - 1) * 60_000)
  }
  EVENTS.forEach((e) => window.addEventListener(e, arm, { passive: true }))
  arm()
  return () => { window.clearTimeout(timer); window.clearTimeout(warning); EVENTS.forEach((e) => window.removeEventListener(e, arm)) }
}

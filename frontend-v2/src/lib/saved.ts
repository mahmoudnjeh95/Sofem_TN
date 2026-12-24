/** What just happened, for the one message at the bottom of the screen: every write reports here, and pages add their own words. */
export type Notice =
  | { type: 'write'; method: string; path: string; status: number; numero?: string; statut?: string }
  | { type: 'fail'; message: string }
  | { type: 'page'; text: string; error?: boolean; link?: { to: string; label: string } }
type Listener = (n: Notice) => void
const listeners = new Set<Listener>()
const changes = new Set<() => void>()

// Writes that change nothing the person asked to do: sign-in, previews, calculations, background calls.
const NOT_AN_ACTION = /^\/api\/auth\/(?!users)|^\/api\/shifts\/|^\/api\/notifications\/lues|^\/api\/pricing\/quote|preview|apercu|estimate|\/analyser$|\/tester$|\/prix$/
const isAction = (method: string, path: string) => method !== 'GET' && !NOT_AN_ACTION.test(path)

export function onNotice(fn: Listener): () => void {
  listeners.add(fn)
  changes.forEach((c) => c())
  return () => { listeners.delete(fn); changes.forEach((c) => c()) }
}
/** Is the message area on screen? Without it (sign-in, operator screen, isolated tests) pages keep their own banner. */
export const hasToaster = () => listeners.size > 0
export function onToasterChange(fn: () => void): () => void {
  changes.add(fn)
  return () => { changes.delete(fn) }
}
export const notify = (n: Notice) => listeners.forEach((l) => l(n))

export function reportSaved(method: string, url: string, status: number, data: unknown, sent?: unknown) {
  const path = url.split('?')[0]
  if (!isAction(method, path)) return
  const numero = (data as { numero?: unknown } | undefined)?.numero
  const statut = (sent as { statut?: unknown } | undefined)?.statut
  notify({ type: 'write', method, path, status, numero: typeof numero === 'string' ? numero : undefined, statut: typeof statut === 'string' ? statut : undefined })
}
export function reportFailed(method: string, url: string, message: string) {
  if (isAction(method, url.split('?')[0])) notify({ type: 'fail', message })
}

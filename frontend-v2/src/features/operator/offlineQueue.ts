import { businessTimeMs } from '../../lib/format'

// Operator actions (start / pause / finish) that could not reach the server are kept here and replayed in order.
// Only the small request is stored (no business data beyond what the operator just did), and it is removed once sent.
export type Queued = { id: string; path: string; method: string; body: Record<string, unknown>; at: number; by?: string }
const KEY = 'sofem-opd-queue'
// The tablet is shared: an action waits for the person who made it, so a colleague signing in neither sends nor loses it.
const me = () => localStorage.getItem('operateur_id') || localStorage.getItem('username') || ''

function all(): Queued[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}
const mine = (x: Queued) => !x.by || x.by === me()
export const loadQueue = (): Queued[] => all().filter(mine)
const save = (q: Queued[]) => { if (q.length) localStorage.setItem(KEY, JSON.stringify(q)); else localStorage.removeItem(KEY) }
/** Identifies one action on every attempt to send it: the server carries it out once. */
export const newActionId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
export function enqueue(item: Omit<Queued, 'id' | 'at' | 'by'> & { id?: string }): Queued[] {
  save([...all(), { ...item, id: item.id ?? newActionId(), at: Date.now(), by: me() }])
  return loadQueue()
}
export const clearQueue = () => save(all().filter((x) => !mine(x)))

/** A request that never reached the server (no connection) rather than one the server answered. */
export const isNetworkError = (e: unknown) => !(e instanceof Error && 'status' in e) && (e instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false))

/** Answers that say nothing about the action itself: session expired, server busy, restarting or failing. It is sent again later. */
const isTemporary = (e: unknown) => {
  const status = (e as { status?: number } | null)?.status
  return isNetworkError(e) || status === undefined || [401, 408, 429].includes(status) || status >= 500
}

export type Flushed = { sent: number; left: number; refused: string[]; /** Why it stopped, when the server did answer. */ stopped?: string }
let running: Promise<Flushed> | null = null
/**
 * Sends the queue in order. Stops at the first temporary failure (keeps the rest); drops an item the server refuses
 * (it would never succeed) and reports why. Called again while it runs, it is the same run: nothing is sent twice.
 */
export function flushQueue(send: (q: Queued) => Promise<unknown>): Promise<Flushed> {
  running ??= flush(send).finally(() => { running = null })
  return running
}
async function flush(send: (q: Queued) => Promise<unknown>): Promise<Flushed> {
  let sent = 0; const refused: string[] = []
  for (let q = loadQueue()[0]; q; q = loadQueue()[0]) {
    try { await send(q); sent++ } catch (e) {
      if (isTemporary(e)) return { sent, left: loadQueue().length, refused, ...(isNetworkError(e) ? {} : { stopped: (e as Error).message }) }
      refused.push((e as Error).message)
    }
    const done = q.id
    save(all().filter((x) => x.id !== done))
  }
  return { sent, left: 0, refused }
}

type OpState = { id: number; statut: string; debut?: string | null; pause_debut?: string | null; pause_secondes?: number | null }
/** The orders as they will be once the waiting actions are sent; the operations concerned are marked. */
export function withQueued<O extends OpState, T extends { id: number; operations?: O[] }>(ofs: T[], queue: Queued[]): (Omit<T, 'operations'> & { operations?: (O & { waiting?: boolean })[] })[] {
  if (!queue.length) return ofs
  return ofs.map((of) => ({
    ...of,
    operations: of.operations?.map((op) => queue.filter((x) => x.path === `/api/of/${of.id}/operations/${op.id}`).reduce<O & { waiting?: boolean }>((o, x) => {
      const at = new Date(x.at).toISOString()
      const next = { ...o, waiting: true }
      if (x.body.statut === 'IN_PROGRESS' && o.statut !== 'IN_PROGRESS') Object.assign(next, { statut: 'IN_PROGRESS', debut: at, pause_debut: null, pause_secondes: 0 })
      else if (x.body.statut) next.statut = String(x.body.statut)
      if (x.body.pause === true && !o.pause_debut) next.pause_debut = at
      if (x.body.pause === false && o.pause_debut) {
        next.pause_secondes = Number(o.pause_secondes ?? 0) + Math.max(0, Math.round((x.at - businessTimeMs(o.pause_debut)) / 1000))
        next.pause_debut = null
      }
      return next
    }, op)),
  }))
}

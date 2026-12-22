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
export function enqueue(item: Omit<Queued, 'id' | 'at' | 'by'>): Queued[] {
  save([...all(), { ...item, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now(), by: me() }])
  return loadQueue()
}
export const clearQueue = () => save(all().filter((x) => !mine(x)))

/** A request that never reached the server (no connection) rather than one the server answered. */
export const isNetworkError = (e: unknown) => !(e instanceof Error && 'status' in e) && (e instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false))

/**
 * Sends the queue in order. Stops at the first network failure (keeps the rest); drops an item the server refuses
 * (it would never succeed) and reports why.
 */
export async function flushQueue(send: (q: Queued) => Promise<unknown>): Promise<{ sent: number; left: number; refused: string[] }> {
  let q = loadQueue(); let sent = 0; const refused: string[] = []
  while (q.length) {
    try { await send(q[0]); sent++ } catch (e) {
      if (isNetworkError(e)) break
      refused.push((e as Error).message)
    }
    const done = q[0].id
    save(all().filter((x) => x.id !== done))
    q = q.slice(1)
  }
  return { sent, left: q.length, refused }
}

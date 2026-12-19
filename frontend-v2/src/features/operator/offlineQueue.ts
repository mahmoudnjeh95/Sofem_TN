// Operator actions (start / pause / finish) that could not reach the server are kept here and replayed in order.
// Only the small request is stored (no business data beyond what the operator just did), and it is removed once sent.
export type Queued = { id: string; path: string; method: string; body: Record<string, unknown>; at: number }
const KEY = 'sofem-opd-queue'

export function loadQueue(): Queued[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}
const save = (q: Queued[]) => { if (q.length) localStorage.setItem(KEY, JSON.stringify(q)); else localStorage.removeItem(KEY) }
export function enqueue(item: Omit<Queued, 'id' | 'at'>): Queued[] {
  const q = [...loadQueue(), { ...item, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now() }]
  save(q); return q
}
export const clearQueue = () => save([])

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
    q = q.slice(1); save(q)
  }
  return { sent, left: q.length, refused }
}

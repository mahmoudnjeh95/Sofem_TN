const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000

export type AllocRow = { id: number; reste: number }
export type Allocation = { amounts: Record<number, number>; advance: number; over: number }

/**
 * Spread a payment over open invoices, oldest first (rows must already be in due-date order).
 * `locked` holds amounts the user typed by hand: those rows keep them and are skipped by the auto-fill.
 * `advance` is what no invoice can absorb; `over` is how much the locked amounts exceed the payment.
 */
export function allocate(montant: number, rows: AllocRow[], locked: Record<number, number> = {}): Allocation {
  const total = Number.isFinite(montant) && montant > 0 ? r3(montant) : 0
  const amounts: Record<number, number> = {}
  let free = total
  for (const r of rows) if (locked[r.id] !== undefined) { amounts[r.id] = r3(locked[r.id]); free = r3(free - amounts[r.id]) }
  const over = free < 0 ? r3(-free) : 0
  if (free < 0) free = 0
  for (const r of rows) {
    if (locked[r.id] !== undefined) continue
    const take = Math.min(free, Math.max(0, r.reste))
    amounts[r.id] = r3(take)
    free = r3(free - take)
  }
  return { amounts, advance: free, over }
}

/** A promise date in the past that is still unpaid means the promise was broken. */
export function promiseState(date: string | null | undefined, today: string): 'none' | 'upcoming' | 'broken' {
  if (!date) return 'none'
  return date < today ? 'broken' : 'upcoming'
}

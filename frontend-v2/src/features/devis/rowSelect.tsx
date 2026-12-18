import { useCallback, useState } from 'react'
import type { Col } from '../../components/data-table'

/**
 * Row ticking for the sales lists. The shared DataTable has no selection of its own, so the tick
 * boxes are an ordinary first column (clicks and Enter inside it never open the row).
 */
export function useRowSelection<T>(getId: (row: T) => number, label: (row: T) => string, header: string) {
  const [ids, setIds] = useState<number[]>([])
  const toggle = useCallback((id: number) => setIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])), [])
  const clear = useCallback(() => setIds([]), [])
  const column: Col<T> = {
    id: 'select', header, sortable: false,
    accessor: () => '',
    cell: (row) => (
      <input type="checkbox" aria-label={label(row)} checked={ids.includes(getId(row))}
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onChange={() => toggle(getId(row))} />
    ),
  }
  return { ids, count: ids.length, toggle, clear, column }
}

/** Runs `fn` for each id in turn; reports how many worked and the first error message, if any. */
export async function runBulk(ids: number[], fn: (id: number) => Promise<unknown>): Promise<{ ok: number; failed: number; firstError: string }> {
  let ok = 0
  let failed = 0
  let firstError = ''
  for (const id of ids) {
    try { await fn(id); ok++ } catch (e) { failed++; if (!firstError) firstError = (e as Error).message }
  }
  return { ok, failed, firstError }
}

import { useCallback, useState } from 'react'
import { useT } from '../../i18n'
import type { Col } from '../../components/data-table'

/**
 * Row ticking for the sales lists. The shared DataTable has no selection of its own, so the tick
 * boxes are an ordinary first column (clicks and Enter inside it never open the row).
 */
export function useRowSelection<T>(getId: (row: T) => number, label: (row: T) => string, header: string, visibleRows?: T[]) {
  const [picked, setIds] = useState<number[]>([])
  // With server paging only one page is on screen: a ticked row on another page is neither counted nor acted on,
  // so the count, print and the other bulk actions always agree with what the user can see.
  const visible = visibleRows ? new Set(visibleRows.map(getId)) : null
  const ids = visible ? picked.filter((id) => visible.has(id)) : picked
  const toggle = useCallback((id: number) => setIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])), [])
  const clear = useCallback(() => setIds([]), [])
  const { t } = useT()
  const column: Col<T> = {
    id: 'select', header, sortable: false,
    accessor: () => '',
    headerCell: (rows) => {
      const page = rows.map(getId)
      const all = page.length > 0 && page.every((id) => ids.includes(id))
      return <input type="checkbox" aria-label={t('bulk.selectAll')} checked={all} onChange={() => setIds((s) => (all ? s.filter((id) => !page.includes(id)) : [...new Set([...s, ...page])]))} />
    },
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

/** Like runBulk, but keeps each refusal with its row so the message can name it. */
export async function runBulkRows(ids: number[], fn: (id: number) => Promise<unknown>): Promise<{ ok: number; errors: { id: number; message: string }[] }> {
  let ok = 0
  const errors: { id: number; message: string }[] = []
  for (const id of ids) {
    try { await fn(id); ok++ } catch (e) { errors.push({ id, message: (e as Error).message }) }
  }
  return { ok, errors }
}

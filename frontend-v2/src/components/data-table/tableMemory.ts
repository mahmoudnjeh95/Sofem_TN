import { useEffect, useState } from 'react'
import { getSession, userKey } from '../../lib/api'

/** What the user was looking at in a list: kept while the browser tab is open, so that coming back finds the same rows. */
export type TableView = { query?: string; facets?: Record<string, string | number | null>; page?: number; sort?: { col: string; dir: 'asc' | 'desc' } | null }

// Per user (shared workstations) and per address: the invoices of one customer do not inherit the search typed for another.
const keyOf = (id: string) => `sofem-view:${userKey(getSession())}:${window.location.pathname}:${id}`

/** The remembered view and its key. A list opened by a link that carries its own filters (`fresh`) starts from those. */
export function useTableMemory(id: string, fresh: boolean): { start: TableView; key: string } {
  return useState(() => {
    const key = keyOf(id)
    if (fresh) return { start: {}, key }
    try { return { start: JSON.parse(sessionStorage.getItem(key) ?? '{}') as TableView, key } } catch { return { start: {}, key } }
  })[0]
}
export function useRememberView(key: string | null, view: TableView) {
  const json = JSON.stringify(view)
  useEffect(() => { if (key) try { sessionStorage.setItem(key, json) } catch { /* storage full or blocked: simply not remembered */ } }, [key, json])
}

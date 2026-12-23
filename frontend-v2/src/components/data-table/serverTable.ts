import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
import { api, apiWithMeta } from '../../lib/api'
import type { Dir } from './tableLogic'
import { useRememberView, useTableMemory } from './tableMemory'

export type ServerSort = { col: string; dir: Dir } | null
export type FacetValue = string | number | null

/**
 * "Server mode" of DataTable: the rows passed in are ONE page; paging, text search, the main filters and the sort
 * are done by the API (limit/offset/search/sort/dir + facet params) and `total` comes from X-Total-Count.
 * Without this prop DataTable keeps filtering/sorting/paging everything client-side.
 */
export type ServerPaging = {
  total: number
  /** 0-based page index. */
  page: number
  pageSize: number
  onPage: (page: number) => void
  onPageSize: (size: number) => void
  query: string
  onQuery: (q: string) => void
  /** Column ids the API can sort on; other headers are not clickable. */
  sortable?: string[]
  sort?: ServerSort
  onSort?: (s: ServerSort) => void
  /** Selected value of each facet (key = facet id = API query param). */
  facets?: Record<string, FacetValue>
  onFacet?: (id: string, v: FacetValue) => void
  /** A page is being (re)loaded while the previous one stays on screen. */
  fetching?: boolean
  /** CSV export of every matching row (not just the visible page). */
  onExportAll?: () => Promise<unknown[]>
}

const savedSize = (id: string): number | undefined => {
  try { return JSON.parse(localStorage.getItem('sofem-table:' + id) ?? '{}').pageSize } catch { return undefined }
}

type TableOpts = { pageSize?: number; sortable?: string[]; defaultSort?: ServerSort; initialFacets?: Record<string, FacetValue> }

/** State of a server-driven table + the query params it implies. */
export function useServerTable(id: string, { pageSize = 25, sortable, defaultSort = null, initialFacets }: TableOpts = {}) {
  const { start, key } = useTableMemory(id, !!initialFacets)
  const [page, setPage] = useState(start.page ?? 0)
  const [size, setSize] = useState(() => savedSize(id) ?? pageSize)
  const [query, setQuery] = useState(start.query ?? '')
  const [sort, setSort] = useState<ServerSort>(start.sort === undefined ? defaultSort : start.sort)
  const [facets, setFacets] = useState<Record<string, FacetValue>>(() => initialFacets ?? start.facets ?? {})
  useRememberView(key, { query, facets, page, sort })

  const params = useMemo(() => {
    const p: Record<string, string | number | undefined> = { limit: size, offset: page * size, search: query.trim() || undefined }
    if (sort) { p.sort = sort.col; p.dir = sort.dir }
    for (const [k, v] of Object.entries(facets)) if (v !== null && v !== undefined && v !== '') p[k] = v
    return p
  }, [page, size, query, sort, facets])

  const paging = useCallback((total: number, extra: { fetching?: boolean; onExportAll?: () => Promise<unknown[]> } = {}): ServerPaging => ({
    total, page, pageSize: size, onPage: setPage, onPageSize: (n) => { setSize(n); setPage(0) },
    query, onQuery: (q) => { setQuery(q); setPage(0) },
    sortable, sort, onSort: (s) => { setSort(s); setPage(0) },
    facets, onFacet: (fid, v) => { setFacets((f) => ({ ...f, [fid]: v })); setPage(0) },
    ...extra,
  }), [page, size, query, sort, facets, sortable])

  return { params, paging }
}

/**
 * A list endpoint read page by page. `data` is the current page's rows (same shape as a plain list query, so a
 * screen swaps `useX()` for this without touching the rest); the previous page stays visible while the next loads.
 * The query key starts with `key`, so invalidating `[key]` after a mutation refreshes it.
 */
export function useServerList<T>(key: string, path: string, tableId: string, opts: TableOpts & { extra?: Record<string, string | number | undefined> } = {}) {
  const { extra, ...tableOpts } = opts
  const { params, paging } = useServerTable(tableId, tableOpts)
  const all = useMemo(() => ({ ...params, ...extra }), [params, extra])
  const q = useQuery({
    queryKey: [key, 'page', all],
    queryFn: ({ signal }) => apiWithMeta<T[]>(path, { params: all, signal }),
    placeholderData: keepPreviousData,
  })
  const rows = q.data?.data
  const total = q.data?.total ?? rows?.length ?? 0
  const exportAll = useCallback(() => api<T[]>(path, { params: { ...all, limit: undefined, offset: undefined } }), [path, all])
  return {
    data: rows, total, isLoading: q.isLoading, error: q.error, refetch: q.refetch,
    serverPaging: paging(total, { fetching: q.isFetching && q.isPlaceholderData, onExportAll: exportAll }),
  }
}

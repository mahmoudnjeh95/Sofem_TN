import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Columns3, Download, Inbox, Search, SearchX } from 'lucide-react'
import { useT } from '../../i18n'
import { SmartSelect } from '../smart-select'
import { fmtDate } from '../../lib/format'
import { applyFacets, isMono, searchRows, sortRows, toCsv, type Col, type Dir, type Facet } from './tableLogic'
import { usePhone } from '../../lib/useMediaQuery'
import { useOnChange } from '../../lib/useOnChange'
import type { ServerPaging } from './serverTable'
import { useRememberView, useTableMemory } from './tableMemory'

type Props<T> = {
  /** Stable id: remembers column visibility, sort and page size per table. */
  id: string
  rows: T[]
  columns: Col<T>[]
  getRowId: (row: T) => string | number
  /** `options`: fixed choices (required in server mode, where the rows are only one page). */
  facets?: (Facet<T> & { label: string; format?: (v: string | number) => string; options?: (string | number)[] })[]
  onRowClick?: (row: T) => void
  loading?: boolean
  pageSize?: number
  exportName?: string
  /** Extra toolbar content (e.g. a "New" button). */
  actions?: ReactNode
  /** What to say (and offer) when there are no rows at all: e.g. "No quotes yet" + a "New quote" button. */
  empty?: { text?: string; action?: ReactNode }
  /** Filters already chosen on arrival (a link from the dashboard); the user clears them like any other. */
  initialFacets?: Record<string, string>
  /** Server mode: `rows` is one page; paging, search, facets and sort are delegated to the API. Default: client mode. */
  serverPaging?: ServerPaging
}

const NO_FACETS: Record<string, string | number | null> = {}
type Saved = { hidden?: string[]; sort?: { col: string; dir: Dir } | null; pageSize?: number }
const load = (id: string): Saved => {
  try {
    return JSON.parse(localStorage.getItem('sofem-table:' + id) ?? '{}')
  } catch {
    return {}
  }
}

export function DataTable<T>({ id, rows, columns, getRowId, facets = [], onRowClick, loading, pageSize: defaultSize = 25, initialFacets, exportName, actions, empty, serverPaging: sp }: Props<T>) {
  const { t } = useT()
  const [saved, setSaved] = useState<Saved>(() => load(id))
  const { start, key: viewKey } = useTableMemory(id, !!initialFacets || !!sp) // server mode: remembered by useServerTable
  const [clientQuery, setClientQuery] = useState(start.query ?? '')
  const [clientSelected, setSelected] = useState<Record<string, string | number | null>>(() => initialFacets ?? start.facets ?? {})
  const [clientPage, setPage] = useState(start.page ?? 0)
  useRememberView(sp ? null : viewKey, { query: clientQuery, facets: clientSelected, page: clientPage })
  // Server mode: the box is typed into freely and the API is asked once typing pauses.
  const [text, setText] = useState(sp?.query ?? '')
  const spRef = useRef(sp)
  useEffect(() => { spRef.current = sp })
  useEffect(() => {
    if (!spRef.current || text === spRef.current.query) return
    const h = setTimeout(() => spRef.current?.onQuery(text), 300)
    return () => clearTimeout(h)
  }, [text])
  const serverMode = !!sp
  const query = serverMode ? text : clientQuery
  const setQuery = serverMode ? setText : setClientQuery
  const selected = sp ? (sp.facets ?? NO_FACETS) : clientSelected
  const sort = sp ? (sp.sort ?? null) : (saved.sort ?? null)
  const [chooser, setChooser] = useState(false)
  // A click anywhere else closes the column list, like every other menu.
  const chooserRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!chooser) return
    const away = (e: PointerEvent) => { if (!chooserRef.current?.contains(e.target as Node)) setChooser(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [chooser])
  // Phones get one card per row instead of a table that scrolls sideways.
  const phone = usePhone()

  const update = (patch: Saved) => {
    const next = { ...saved, ...patch }
    localStorage.setItem('sofem-table:' + id, JSON.stringify(next))
    setSaved(next)
  }
  const hidden = saved.hidden ?? columns.filter((c) => c.hidden).map((c) => c.id)
  const visible = columns.filter((c) => !hidden.includes(c.id))
  const size = sp ? sp.pageSize : saved.pageSize ?? defaultSize

  const filtered = useMemo(() => {
    if (serverMode) return rows // already filtered, sorted and cut to one page by the API
    let r = applyFacets(rows, facets, selected)
    r = searchRows(r, columns, query)
    const sc = sort && columns.find((c) => c.id === sort.col)
    return sc ? sortRows(r, sc, sort.dir) : r
  }, [serverMode, rows, facets, selected, query, columns, sort])

  const total = sp ? sp.total : filtered.length
  const pages = Math.max(1, Math.ceil(total / size))
  const cur = Math.min(sp ? sp.page : clientPage, pages - 1)
  // Not on the first render, which may restore the page the user left.
  const [shown, setShown] = useState(false)
  useOnChange([clientQuery, clientSelected, saved.sort, size], () => { if (shown) setPage(0); else setShown(true) })
  const slice = serverMode ? filtered : filtered.slice(cur * size, cur * size + size)
  const goPage = (p: number) => (sp ? sp.onPage(p) : setPage(p))
  // Rows were removed (or the filter narrowed) while on a late page: come back to the last one that exists.
  const overshoot = !!sp && !loading && !sp.fetching && sp.page > pages - 1
  useEffect(() => { if (overshoot) spRef.current?.onPage(pages - 1) }, [overshoot, pages])
  const filtering = query.trim() !== '' || Object.values(selected).some((v) => v !== null && v !== undefined)

  const toggleSort = (c: Col<T>) => {
    const next = !sort || sort.col !== c.id ? { col: c.id, dir: 'asc' as Dir } : sort.dir === 'asc' ? { col: c.id, dir: 'desc' as Dir } : null
    if (sp) sp.onSort?.(next)
    else update({ sort: next })
  }
  const sortable = (c: Col<T>) => c.sortable !== false && (!sp || !!sp.sortable?.includes(c.id))
  const reset = () => {
    setQuery('')
    if (sp) { sp.onQuery(''); for (const f of facets) if (selected[f.id] != null) sp.onFacet?.(f.id, null) }
    else setSelected({})
  }
  const exportCsv = async () => {
    // Server mode: export every matching row, not only the visible page.
    const all = sp?.onExportAll ? ((await sp.onExportAll()) as T[]) : filtered
    const formats = Object.fromEntries((facets ?? []).flatMap((f) => ('format' in f && f.format ? [[f.id, f.format as (v: string | number) => string]] : [])))
    const url = URL.createObjectURL(new Blob([toCsv(all, visible, formats)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${exportName ?? id}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }
  const facetOptions = (f: Facet<T> & { format?: (v: string | number) => string; options?: (string | number)[] }) =>
    [...new Set(f.options ?? rows.map(f.accessor).filter((v): v is string | number => v !== null && v !== undefined && v !== ''))]
      .sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }))
      .map((v) => ({ value: v, label: f.format ? f.format(v) : String(v) }))

  return (
    <div className="rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
        <div className="relative min-w-56 flex-1">
          <Search size={16} aria-hidden className="absolute top-1/2 start-3 -translate-y-1/2 text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('table.search')} aria-label={t('table.search')} className="w-full rounded-md border border-line bg-surface py-2 pe-3 ps-9 text-fg placeholder:text-placeholder focus:border-accent" />
        </div>
        {facets.map((f) => (
          <div key={f.id} className="w-full sm:w-44">
            <SmartSelect ariaLabel={f.label} placeholder={f.label} options={facetOptions(f)} value={selected[f.id] ?? null} onChange={(v) => (sp ? sp.onFacet?.(f.id, v) : setSelected((s) => ({ ...s, [f.id]: v })))} clearable />
          </div>
        ))}
        {filtering && total > 0 && <button type="button" onClick={reset} className="text-sm text-accent hover:underline">{t('table.reset')}</button>}
        <div ref={chooserRef} className="relative ms-auto flex flex-wrap items-center justify-end gap-2">
          {actions}
          <button type="button" onClick={() => void exportCsv()} aria-label={t('table.export')} title={t('table.export')} className="rounded-md border border-line p-2 text-muted hover:text-fg"><Download size={16} aria-hidden /></button>
          <button type="button" onClick={() => setChooser((o) => !o)} aria-expanded={chooser} aria-haspopup="true" aria-controls="table-columns-menu" className="flex items-center gap-2 rounded-md border border-line px-3 py-2 text-fg hover:border-accent"><Columns3 size={16} aria-hidden />{t('table.columns')}</button>
          {chooser && (
            <div id="table-columns-menu" role="group" aria-label={t('table.columns')} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setChooser(false) } }} className="absolute top-full end-0 z-30 mt-1 min-w-48 rounded-md border border-line bg-surface-2 p-2 shadow-xl">
              {columns.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-surface-3">
                  <input type="checkbox" checked={!hidden.includes(c.id)} disabled={!hidden.includes(c.id) && visible.length === 1}
                    onChange={() => update({ hidden: hidden.includes(c.id) ? hidden.filter((h) => h !== c.id) : [...hidden, c.id] })} />
                  {c.header}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {phone ? (
        <CardList rows={slice} columns={visible} getRowId={getRowId} onRowClick={onRowClick} loading={loading}
          emptyState={<EmptyState filtering={filtering} onReset={reset} empty={empty} />} />
      ) : (
      <div className={`overflow-x-auto transition-opacity ${sp?.fetching ? 'opacity-60' : ''}`}>
        <table className="w-full text-start" aria-busy={loading || sp?.fetching ? 'true' : undefined}>
          <thead>
            <tr className="border-b border-line text-sm text-muted">
              {visible.map((c) => {
                const s = sort?.col === c.id ? sort.dir : null
                return (
                  <th key={c.id} scope="col" aria-sort={s === 'asc' ? 'ascending' : s === 'desc' ? 'descending' : undefined} className={`px-4 py-2.5 font-medium whitespace-nowrap ${c.numeric ? 'text-end' : ''} ${c.id === 'actions' ? 'sticky end-0 bg-surface' : ''}`}>
                    {c.headerCell ? c.headerCell(slice) : !sortable(c) ? c.header : (
                      <button type="button" onClick={() => toggleSort(c)} className="inline-flex items-center gap-1 hover:text-fg">
                        {c.header}
                        {s === 'asc' && <ArrowUp size={13} aria-hidden />}
                        {s === 'desc' && <ArrowDown size={13} aria-hidden />}
                      </button>
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 5 }, (_, i) => (
                <tr key={i} className="border-b border-line"><td colSpan={visible.length} className="px-4 py-3"><div className="h-4 animate-pulse rounded bg-surface-3" /></td></tr>
              ))
            ) : slice.length === 0 ? (
              <tr><td colSpan={visible.length} className="px-4 py-12">
                <EmptyState filtering={filtering} onReset={reset} empty={empty} />
              </td></tr>
            ) : (
              slice.map((r) => (
                <tr key={getRowId(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} onKeyDown={onRowClick ? (e) => e.target === e.currentTarget && e.key === 'Enter' && onRowClick(r) : undefined} tabIndex={onRowClick ? 0 : undefined}
                  className={`border-b border-line last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent' : ''}`}>
                  {visible.map((c) => (
                    <td key={c.id} className={`px-4 py-2.5 ${c.id === 'actions' ? 'sticky end-0 bg-surface' : ''} ${c.numeric ? 'num text-end whitespace-nowrap' : isMono(c) ? 'num whitespace-nowrap' : ''}`}>{renderCell(c, r)}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-sm text-muted">
        <span aria-live="polite">{loading ? t('common.loading') : t('table.count', { n: total })}</span>
        <div className="flex items-center gap-2">
          <div className="w-24"><SmartSelect ariaLabel={t('table.pageSize')} options={[25, 50, 100].map((n) => ({ value: n, label: String(n) }))} value={size} onChange={(v) => { const n = Number(v) || defaultSize; update({ pageSize: n }); sp?.onPageSize(n) }} /></div>
          <button type="button" aria-label={t('table.prev')} disabled={cur === 0} onClick={() => goPage(cur - 1)} className="rounded p-1.5 enabled:hover:text-fg disabled:opacity-40"><ChevronLeft size={16} aria-hidden className="rtl:rotate-180" /></button>
          <span>{t('table.page', { p: cur + 1, n: pages })}</span>
          <button type="button" aria-label={t('table.next')} disabled={cur >= pages - 1} onClick={() => goPage(cur + 1)} className="rounded p-1.5 enabled:hover:text-fg disabled:opacity-40"><ChevronRight size={16} aria-hidden className="rtl:rotate-180" /></button>
        </div>
      </div>
    </div>
  )
}

const orDash = (v: ReactNode) => (v === '' || v === null || v === undefined || v === false ? '—' : v)

/** Plain values, and numbers or codes, sit in a <bdi>: in Arabic a phone number such as "74 000 000"
 *  keeps its own left-to-right order while the cell stays aligned with its column. */
function renderCell<T>(c: Col<T>, r: T): ReactNode {
  if (!c.cell) return <bdi>{displayValue(c.accessor(r))}</bdi>
  const v = c.cell(r)
  return c.numeric || isMono(c) ? <bdi>{v}</bdi> : v
}

/** No rows: either nothing matches the filters (offer to clear them) or the list is really empty (say so, offer to create). */
function EmptyState({ filtering, onReset, empty }: { filtering: boolean; onReset: () => void; empty?: { text?: string; action?: ReactNode } }) {
  const { t } = useT()
  const Icon = filtering ? SearchX : Inbox
  return (
    <div className="flex flex-col items-center gap-2 text-center text-muted">
      <span className="grid size-11 place-items-center rounded-full bg-surface-2"><Icon size={20} aria-hidden /></span>
      {filtering ? (
        <>
          <p>{t('table.emptyFiltered')}</p>
          <button type="button" onClick={onReset} className="text-accent hover:underline">{t('table.reset')}</button>
        </>
      ) : (
        <>
          <p>{empty?.text ?? t('table.empty')}</p>
          {empty?.action && <div className="mt-1">{empty.action}</div>}
        </>
      )}
    </div>
  )
}

/**
 * Phone layout: one card per row. The first column is the card title, a status column (id "statut") sits on its
 * right, the other visible columns follow as label / value pairs. Same rows, order and click target as the table.
 */
function CardList<T>({ rows, columns, getRowId, onRowClick, loading, emptyState }: {
  rows: T[]; columns: Col<T>[]; getRowId: (r: T) => string | number; onRowClick?: (r: T) => void; loading?: boolean; emptyState: ReactNode
}) {
  if (loading) return <ul aria-busy="true" className="divide-y divide-line">{Array.from({ length: 4 }, (_, i) => <li key={i} className="p-4"><div className="skeleton h-12" /></li>)}</ul>
  if (rows.length === 0) return <div className="px-4 py-12">{emptyState}</div>
  // A tick-box column is not the card's title: it sits beside it.
  const select = columns.find((c) => c.id === 'select')
  const [head, ...rest] = columns.filter((c) => c !== select)
  const status = rest.find((c) => c.id === 'statut')
  const others = rest.filter((c) => c !== status)
  return (
    <ul className="divide-y divide-line" data-testid="table-cards">
      {rows.map((r) => (
        <li key={getRowId(r)}>
          <div role={onRowClick ? 'button' : undefined} tabIndex={onRowClick ? 0 : undefined}
            onClick={onRowClick ? () => onRowClick(r) : undefined} onKeyDown={onRowClick ? (e) => e.target === e.currentTarget && e.key === 'Enter' && onRowClick(r) : undefined}
            className={`block px-4 py-3 ${onRowClick ? 'cursor-pointer active:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent' : ''}`}>
            <div className="flex items-start justify-between gap-3">
              {select && <span className="shrink-0">{renderCell(select, r)}</span>}
              <span className={`min-w-0 flex-1 font-semibold ${head && (isMono(head) || head.numeric) ? 'num' : ''}`}>{head && renderCell(head, r)}</span>
              {status && <span className="shrink-0">{renderCell(status, r)}</span>}
            </div>
            {others.length > 0 && (
              <dl className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                {others.map((c) => (
                  <div key={c.id} className="min-w-0">
                    <dt className="text-xs text-muted">{c.header}</dt>
                    <dd className={`break-words [overflow-wrap:anywhere] [&_.truncate]:whitespace-normal ${c.numeric || isMono(c) ? 'num' : ''}`}>{orDash(renderCell(c, r))}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}.*)?$/
/** Plain cells: ISO dates are shown as dd/mm/yyyy (sorting and search still use the raw value). */
function displayValue(v: unknown): ReactNode {
  if (typeof v === 'string' && ISO_DATE.test(v)) return <span className="whitespace-nowrap">{fmtDate(v, v.length > 10)}</span>
  return (v ?? '') as ReactNode
}

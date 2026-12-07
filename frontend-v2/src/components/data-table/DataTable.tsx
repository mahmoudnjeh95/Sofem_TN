import { useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Columns3, Download, Search } from 'lucide-react'
import { useT } from '../../i18n'
import { SmartSelect } from '../smart-select'
import { fmtDate } from '../../lib/format'
import { applyFacets, searchRows, sortRows, toCsv, type Col, type Dir, type Facet } from './tableLogic'
import { useOnChange } from '../../lib/useOnChange'

type Props<T> = {
  /** Stable id: remembers column visibility, sort and page size per table. */
  id: string
  rows: T[]
  columns: Col<T>[]
  getRowId: (row: T) => string | number
  facets?: (Facet<T> & { label: string; format?: (v: string | number) => string })[]
  onRowClick?: (row: T) => void
  loading?: boolean
  pageSize?: number
  exportName?: string
  /** Extra toolbar content (e.g. a "New" button). */
  actions?: ReactNode
}

type Saved = { hidden?: string[]; sort?: { col: string; dir: Dir } | null; pageSize?: number }
const load = (id: string): Saved => {
  try {
    return JSON.parse(localStorage.getItem('sofem-table:' + id) ?? '{}')
  } catch {
    return {}
  }
}

export function DataTable<T>({ id, rows, columns, getRowId, facets = [], onRowClick, loading, pageSize: defaultSize = 25, exportName, actions }: Props<T>) {
  const { t } = useT()
  const [saved, setSaved] = useState<Saved>(() => load(id))
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Record<string, string | number | null>>({})
  const [page, setPage] = useState(0)
  const [chooser, setChooser] = useState(false)

  const update = (patch: Saved) => {
    const next = { ...saved, ...patch }
    localStorage.setItem('sofem-table:' + id, JSON.stringify(next))
    setSaved(next)
  }
  const hidden = saved.hidden ?? columns.filter((c) => c.hidden).map((c) => c.id)
  const visible = columns.filter((c) => !hidden.includes(c.id))
  const size = saved.pageSize ?? defaultSize

  const filtered = useMemo(() => {
    let r = applyFacets(rows, facets, selected)
    r = searchRows(r, columns, query)
    const sc = saved.sort && columns.find((c) => c.id === saved.sort!.col)
    return sc ? sortRows(r, sc, saved.sort!.dir) : r
  }, [rows, facets, selected, query, columns, saved.sort])

  const pages = Math.max(1, Math.ceil(filtered.length / size))
  const cur = Math.min(page, pages - 1)
  useOnChange([query, selected, saved.sort, size], () => setPage(0))
  const slice = filtered.slice(cur * size, cur * size + size)
  const filtering = query.trim() !== '' || Object.values(selected).some((v) => v !== null && v !== undefined)

  const toggleSort = (c: Col<T>) => {
    const s = saved.sort
    if (!s || s.col !== c.id) update({ sort: { col: c.id, dir: 'asc' } })
    else if (s.dir === 'asc') update({ sort: { col: c.id, dir: 'desc' } })
    else update({ sort: null })
  }
  const reset = () => { setQuery(''); setSelected({}) }
  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([toCsv(filtered, visible)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${exportName ?? id}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }
  const facetOptions = (f: Facet<T> & { format?: (v: string | number) => string }) =>
    [...new Set(rows.map(f.accessor).filter((v): v is string | number => v !== null && v !== undefined && v !== ''))]
      .sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }))
      .map((v) => ({ value: v, label: f.format ? f.format(v) : String(v) }))

  return (
    <div className="rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
        <div className="relative min-w-56 flex-1">
          <Search size={16} aria-hidden className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('table.search')} aria-label={t('table.search')} className="w-full rounded-md border border-line bg-surface py-2 pr-3 pl-9 text-fg placeholder:text-placeholder focus:border-accent" />
        </div>
        {facets.map((f) => (
          <div key={f.id} className="w-44">
            <SmartSelect ariaLabel={f.label} placeholder={f.label} options={facetOptions(f)} value={selected[f.id] ?? null} onChange={(v) => setSelected((s) => ({ ...s, [f.id]: v }))} clearable />
          </div>
        ))}
        <div className="relative ml-auto flex items-center gap-2">
          {actions}
          <button type="button" onClick={exportCsv} aria-label={t('table.export')} title={t('table.export')} className="rounded-md border border-line p-2 text-muted hover:text-fg"><Download size={16} /></button>
          <button type="button" onClick={() => setChooser((o) => !o)} aria-expanded={chooser} className="flex items-center gap-2 rounded-md border border-line px-3 py-2 text-fg hover:border-accent"><Columns3 size={16} aria-hidden />{t('table.columns')}</button>
          {chooser && (
            <div className="absolute top-full right-0 z-30 mt-1 min-w-48 rounded-md border border-line bg-surface-2 p-2 shadow-xl">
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

      <div className="overflow-x-auto">
        <table className="w-full text-left" aria-busy={loading ? 'true' : undefined}>
          <thead>
            <tr className="border-b border-line text-sm text-muted">
              {visible.map((c) => {
                const s = saved.sort?.col === c.id ? saved.sort.dir : null
                return (
                  <th key={c.id} scope="col" aria-sort={s === 'asc' ? 'ascending' : s === 'desc' ? 'descending' : undefined} className={`px-4 py-2.5 font-medium whitespace-nowrap ${c.numeric ? 'text-right' : ''}`}>
                    {c.sortable === false ? c.header : (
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
              <tr><td colSpan={visible.length} className="px-4 py-12 text-center text-muted">
                {filtering ? (
                  <>
                    <p>{t('table.emptyFiltered')}</p>
                    <button type="button" onClick={reset} className="mt-2 text-accent hover:underline">{t('table.reset')}</button>
                  </>
                ) : t('table.empty')}
              </td></tr>
            ) : (
              slice.map((r) => (
                <tr key={getRowId(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} onKeyDown={onRowClick ? (e) => e.key === 'Enter' && onRowClick(r) : undefined} tabIndex={onRowClick ? 0 : undefined}
                  className={`border-b border-line last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-surface-2' : ''}`}>
                  {visible.map((c) => (
                    <td key={c.id} className={`px-4 py-2.5 ${c.numeric ? 'num text-right whitespace-nowrap' : ''}`}>{c.cell ? c.cell(r) : displayValue(c.accessor(r))}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-sm text-muted">
        <span>{loading ? t('common.loading') : t('table.count', { n: filtered.length })}</span>
        <div className="flex items-center gap-2">
          <div className="w-24"><SmartSelect ariaLabel="25" options={[25, 50, 100].map((n) => ({ value: n, label: String(n) }))} value={size} onChange={(v) => update({ pageSize: Number(v) || defaultSize })} /></div>
          <button type="button" aria-label={t('table.prev')} disabled={cur === 0} onClick={() => setPage(cur - 1)} className="rounded p-1.5 enabled:hover:text-fg disabled:opacity-40"><ChevronLeft size={16} /></button>
          <span>{t('table.page', { p: cur + 1, n: pages })}</span>
          <button type="button" aria-label={t('table.next')} disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} className="rounded p-1.5 enabled:hover:text-fg disabled:opacity-40"><ChevronRight size={16} /></button>
        </div>
      </div>
    </div>
  )
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}.*)?$/
/** Plain cells: ISO dates are shown as dd/mm/yyyy (sorting and search still use the raw value). */
function displayValue(v: unknown): ReactNode {
  if (typeof v === 'string' && ISO_DATE.test(v)) return <span className="whitespace-nowrap">{fmtDate(v, v.length > 10)}</span>
  return (v ?? '') as ReactNode
}

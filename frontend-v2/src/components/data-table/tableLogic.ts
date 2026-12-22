import { norm } from '../smart-select/filterOptions'

export type Col<T> = {
  id: string
  header: string
  /** Replaces the header text on screen (e.g. a select-all box); receives the rows of the page shown. */
  headerCell?: (pageRows: T[]) => import('react').ReactNode
  accessor: (row: T) => string | number | null | undefined
  /** Custom cell rendering; accessor is still used for sort/search/export. */
  cell?: (row: T) => React.ReactNode
  numeric?: boolean
  /** Monospace text (document numbers, codes). Default: on for columns with id code / numero / reference / ref. */
  mono?: boolean
  sortable?: boolean
  /** Hidden by default (user can enable in the column chooser). */
  hidden?: boolean
}
export type Facet<T> = { id: string; accessor: (row: T) => string | number | null | undefined }
export type Dir = 'asc' | 'desc'

const isNil = (v: unknown) => v === null || v === undefined || v === ''

export function sortRows<T>(rows: T[], col: Col<T>, dir: Dir): T[] {
  const sign = dir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const x = col.accessor(a)
    const y = col.accessor(b)
    if (isNil(x) && isNil(y)) return 0
    if (isNil(x)) return 1 // nulls last in both directions
    if (isNil(y)) return -1
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * sign
    return norm(String(x)).localeCompare(norm(String(y)), undefined, { numeric: true }) * sign
  })
}

export function searchRows<T>(rows: T[], cols: Col<T>[], query: string): T[] {
  const q = norm(query.trim())
  if (!q) return rows
  return rows.filter((r) => cols.some((c) => norm(String(c.accessor(r) ?? '')).includes(q)))
}

export function applyFacets<T>(rows: T[], facets: Facet<T>[], selected: Record<string, string | number | null>): T[] {
  return rows.filter((r) => facets.every((f) => isNil(selected[f.id]) || f.accessor(r) === selected[f.id]))
}

// A string a spreadsheet could execute as a formula: starts (after optional whitespace/control
// characters) with = + - @, or starts with a tab / carriage return.
// eslint-disable-next-line no-control-regex -- control characters are exactly what this guards against
const FORMULA = /^[\s\u0000-\u001f]*[=+\-@]|^[\t\r]/

const quote = (s: string) => (/[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

const cell = (v: unknown): string => {
  if (isNil(v)) return ''
  // Numbers with a decimal comma, so French Excel reads them as numbers (not text or dates)
  if (typeof v === 'number') return Number.isFinite(v) ? String(v).replace('.', ',') : ''
  let s = String(v)
  const defused = typeof v === 'string' && FORMULA.test(s)
  if (defused) s = "'" + s // the apostrophe makes Excel/Sheets treat the cell as text
  return defused ? `"${s.replace(/"/g, '""')}"` : quote(s)
}

/** Excel-FR friendly CSV: semicolon separated, decimal comma, UTF-8 BOM. Headers are our own
 *  labels (never defused); ``formats`` turns a column's codes into their labels (status). */
export function toCsv<T>(rows: T[], cols: Col<T>[], formats: Record<string, (v: string | number) => string> = {}): string {
  const head = cols.map((c) => quote(c.header)).join(';')
  const body = rows.map((r) => cols.map((c) => {
    const v = c.accessor(r)
    return cell(c.id in formats && !isNil(v) ? formats[c.id](v as string | number) : v)
  }).join(';'))
  return '\uFEFF' + [head, ...body].join('\r\n')
}

/** Columns whose values are identifiers: shown in the monospace font so they line up and read alike everywhere. */
const MONO_IDS = new Set(['code', 'numero', 'reference', 'ref'])
export const isMono = <T,>(c: Col<T>) => c.mono ?? MONO_IDS.has(c.id)

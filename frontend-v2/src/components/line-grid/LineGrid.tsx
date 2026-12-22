import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { Plus, X } from 'lucide-react'
import { SmartSelect, type Option } from '../smart-select'
import { matchOption, parseClipboard, parseNumber } from './gridLogic'
import { normalizeDecimalText, parseDecimal } from '../../lib/decimal'
import { fmtNum } from '../../lib/format'
import { usePhone } from '../../lib/useMediaQuery'
import { useDraft } from '../../lib/useDraft'
import { useT } from '../../i18n'
import { DateInput } from '../DateInput'

export type CellValue = string | number | null | undefined

export type GridCol<L> = {
  id: string
  header: string
  /** Tailwind width class for the column, e.g. "w-28". The first flexible column should omit it. */
  width?: string
  align?: 'right'
  kind: 'text' | 'date' | 'number' | 'select' | 'readonly' | 'custom'
  value: (line: L, index: number) => CellValue
  options?: Option[]
  /** Select columns: options are still being fetched (shows "Chargement…" instead of "no results"). */
  loading?: boolean
  ariaLabel?: string
  placeholder?: string
  /** Remembers recent choices for select columns. */
  storageKey?: string
  /** Select columns: offers "Create « … »" for a typed text that matches no option. */
  onCreate?: (rowIndex: number, query: string) => void
  /** Custom display for readonly columns (defaults to the value); the whole cell of a `custom` column. */
  render?: (line: L, index: number) => ReactNode
}

type Props<L> = {
  rows: L[]
  columns: GridCol<L>[]
  onCell: (rowIndex: number, colId: string, value: CellValue) => void
  onAdd: () => void
  onRemove: (rowIndex: number) => void
  /** True when a cell was filled automatically (shown with an accent tint). */
  isAuto?: (rowIndex: number, colId: string) => boolean
  /** True for a highlighted "best" cell (e.g. the cheapest offer in a comparison). */
  isBest?: (rowIndex: number, colId: string) => boolean
  addLabel: string
  removeLabel: string
  /** No adding or removing rows (e.g. allocating a payment over a fixed list of invoices). */
  fixedRows?: boolean
  /** Tailwind min-width class for the table (default fits full-page grids; use a smaller one inside drawers). */
  minWidth?: string
  /** Unsaved-work protection: lines are autosaved locally, offered back after a reload, and leaving with changes asks first.
   *  `onRestore` receives the saved lines. Omit for forms that load an existing record (nothing is stored then). */
  draft?: { onRestore: (rows: L[]) => void; key?: string; /** Set once the document is saved: drops the stored draft and the leave guard. */ saved?: boolean }
}

const inputBase = 'h-9 w-full bg-transparent px-2 text-fg outline-none placeholder:text-placeholder'

/**
 * Spreadsheet-style line editor (quotes, invoices, purchase orders…): bordered cells edited in place,
 * Enter / arrows move between rows, Ctrl+Delete removes a row, and blocks pasted from Excel fill cells
 * right and down (adding rows as needed).
 */
export function LineGrid<L>(props: Props<L>) {
  return (
    <>
      <DraftLayer rows={props.rows} draft={props.draft} />
      <LineGridBody {...props} />
    </>
  )
}

/** Autosave + restore banner + leave guard for a grid's lines (renders nothing without `draft`). */
function DraftLayer<L>({ rows, draft }: { rows: L[]; draft: Props<L>['draft'] }) {
  const { t } = useT()
  const d = useDraft(rows, { key: draft?.key ?? `lines:${window.location.pathname}`, enabled: !!draft && !draft.saved, message: t('draft.leaveAsk') })
  const saved = !!draft?.saved
  const { discard } = d
  useEffect(() => { if (saved) discard() }, [saved, discard])
  if (!draft || saved || !d.draft) return null
  return (
    <div role="status" className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-warning bg-warning-bg px-4 py-2 text-warning">
      <span className="flex-1">{t('draft.found')}</span>
      <button type="button" onClick={() => { const r = d.restore(); if (r) draft.onRestore(r) }} className="rounded-md border border-warning px-3 py-1 font-medium hover:bg-surface">{t('draft.restore')}</button>
      <button type="button" onClick={d.discard} className="rounded-md px-3 py-1 hover:bg-surface">{t('draft.discard')}</button>
    </div>
  )
}

function LineGridBody<L>({ rows, columns, onCell, onAdd, onRemove, isAuto, isBest, addLabel, removeLabel, fixedRows, minWidth = 'min-w-[820px]' }: Props<L>) {
  const table = useRef<HTMLElement>(null)
  const phone = usePhone()
  const pending = useRef<{ r: number; col: string } | null>(null)
  const editable = columns.filter((c) => c.kind !== 'readonly' && c.kind !== 'custom')

  const focusCell = (r: number, col: string) => {
    const el = table.current?.querySelector<HTMLInputElement>(`[data-cell="${r}:${col}"]`)
    if (!el) return false
    el.focus()
    el.select?.()
    return true
  }

  useEffect(() => {
    const p = pending.current
    if (p && focusCell(p.r, p.col)) pending.current = null
  }, [rows.length])

  const moveTo = (r: number, col: string) => {
    if (r < 0) return
    if (r >= rows.length) {
      if (fixedRows) return
      pending.current = { r, col }
      onAdd()
    } else focusCell(r, col)
  }

  const where = (target: EventTarget | null) => {
    const raw = (target as HTMLElement | null)?.closest?.('[data-cell]')?.getAttribute('data-cell')
    if (!raw) return null
    const i = raw.indexOf(':')
    return { r: Number(raw.slice(0, i)), col: raw.slice(i + 1) }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const at = where(e.target)
    if (!at || e.defaultPrevented) return
    if (e.key === 'Delete' && e.ctrlKey) {
      e.preventDefault()
      if (!fixedRows) onRemove(at.r)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      moveTo(at.r + (e.shiftKey ? -1 : 1), at.col)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      moveTo(at.r + (e.key === 'ArrowDown' ? 1 : -1), at.col)
    }
  }

  function onPaste(e: React.ClipboardEvent) {
    const at = where(e.target)
    if (!at) return
    const matrix = parseClipboard(e.clipboardData.getData('text'))
    const start = editable.findIndex((c) => c.id === at.col)
    if (start < 0 || matrix.length === 0) return
    const single = matrix.length === 1 && matrix[0].length === 1
    if (single && editable[start].kind === 'text') return // plain text: let the browser paste it
    e.preventDefault()
    if (!fixedRows) for (let k = rows.length; k < at.r + matrix.length; k++) onAdd()
    matrix.forEach((line, i) =>
      line.forEach((text, j) => {
        const col = editable[start + j]
        // Blank cells keep what is there (e.g. a description auto-filled from the pasted item code).
        if (!col || text.trim() === '') return
        if (col.kind === 'text' || col.kind === 'date') onCell(at.r + i, col.id, text)
        else if (col.kind === 'number') {
          const n = parseNumber(text)
          if (n !== undefined) onCell(at.r + i, col.id, n)
        } else if (col.kind === 'select') {
          const hit = matchOption(col.options ?? [], text)
          if (hit) onCell(at.r + i, col.id, hit.value)
        }
      }),
    )
  }

  /** The editor for one cell: the same in the table and in the phone cards (same data-cell, so keys and paste work in both). */
  function cell(c: GridCol<L>, line: L, r: number) {
    const v = c.value(line, r)
    return (
      <>
        {c.kind === 'text' && (
          <input data-cell={`${r}:${c.id}`} onFocus={(e) => e.currentTarget.select()} aria-label={c.ariaLabel ?? c.header} placeholder={c.placeholder} value={v == null ? '' : String(v)} onChange={(e) => onCell(r, c.id, e.target.value)} className={inputBase} />
        )}
        {c.kind === 'date' && (
          <DateInput data-cell={`${r}:${c.id}`} aria-label={c.ariaLabel ?? c.header} value={v == null ? '' : String(v)} onChange={(e) => onCell(r, c.id, e.target.value)} className={inputBase} />
        )}
        {c.kind === 'number' && (
          <DecimalCell data-cell={`${r}:${c.id}`} onFocus={(e) => e.currentTarget.select()} aria-label={c.ariaLabel ?? c.header} value={v} onValue={(n) => onCell(r, c.id, n)}
            className={`${inputBase} num text-end`} />
        )}
        {c.kind === 'select' && (
          <SmartSelect variant="cell" dataCell={`${r}:${c.id}`} ariaLabel={c.ariaLabel ?? c.header} storageKey={c.storageKey} options={c.options ?? []} loading={c.loading} placeholder={c.placeholder}
            value={v == null || v === '' ? null : v} onChange={(nv) => onCell(r, c.id, nv)}
            onCreate={c.onCreate ? (query) => c.onCreate?.(r, query) : undefined} />
        )}
        {c.kind === 'custom' && c.render?.(line, r)}
        {c.kind === 'readonly' && (
          <div className={`flex h-9 items-center px-2 ${c.align === 'right' ? 'num justify-end' : 'text-muted'}`}>{c.render ? c.render(line, r) : (v ?? '')}</div>
        )}
      </>
    )
  }

  const tint = (r: number, id: string) => (isBest?.(r, id) ? 'bg-success-bg' : isAuto?.(r, id) ? 'bg-accent-bg' : '')
  const addButton = !fixedRows && <button type="button" onClick={onAdd} className="mt-2 inline-flex items-center gap-2 rounded-md border border-dashed border-line px-3 py-2 text-accent hover:border-accent"><Plus size={16} aria-hidden />{addLabel}</button>

  // Phones: one card per line, fields stacked (text and choices full width, numbers two by two).
  if (phone) {
    return (
      <div>
        <ol ref={table as React.RefObject<HTMLOListElement>} data-testid="line-cards" onKeyDown={onKeyDown} onPaste={onPaste} className="space-y-3">
          {rows.map((line, r) => (
            <li key={r} className="rounded-lg border border-line bg-surface p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="num text-xs font-medium text-muted">#{r + 1}</span>
                {!fixedRows && <button type="button" aria-label={removeLabel} onClick={() => onRemove(r)} className="-m-1 rounded p-2 text-muted hover:bg-danger-bg hover:text-danger"><X size={16} /></button>}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {columns.map((c) => {
                  const flags = { ...(isAuto?.(r, c.id) ? { 'data-auto': 'true' } : {}), ...(isBest?.(r, c.id) ? { 'data-best': 'true' } : {}) }
                  // Read-only values (unit, line total): one row, label left and value right.
                  if (c.kind === 'readonly') {
                    const v = c.value(line, r)
                    const content = c.render ? c.render(line, r) : v
                    return (
                      <div key={c.id} {...flags} className={`col-span-2 flex items-baseline justify-between gap-3 rounded-md px-1 py-1 ${tint(r, c.id)}`}>
                        <span className="text-xs text-muted">{c.header}</span>
                        <span className={c.align === 'right' ? 'num font-semibold' : 'text-muted'}>{content == null || content === '' ? '—' : content}</span>
                      </div>
                    )
                  }
                  return (
                    <div key={c.id} {...flags} className={c.kind === 'number' ? '' : 'col-span-2'}>
                      <span aria-hidden className="mb-0.5 block text-xs text-muted">{c.header}</span>
                      <div className={`relative rounded-md border border-line focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-accent ${tint(r, c.id)}`}>
                        {cell(c, line, r)}
                      </div>
                    </div>
                  )
                })}
              </div>
            </li>
          ))}
        </ol>
        {addButton}
      </div>
    )
  }

  return (
    <div>
      <div className="overflow-x-auto rounded-md border border-line">
        <table ref={table as React.RefObject<HTMLTableElement>} onKeyDown={onKeyDown} onPaste={onPaste} className={`w-full ${minWidth} table-fixed border-collapse text-start`}>
          <colgroup>
            <col className="w-14" />
            {columns.map((c) => <col key={c.id} className={c.width} />)}
          </colgroup>
          <thead>
            <tr className="bg-surface-2 text-sm text-muted">
              <th className="border border-line px-2 py-2" aria-label="#" />
              {columns.map((c) => (
                <th key={c.id} scope="col" className={`border border-line px-2 py-2 font-medium ${c.align === 'right' ? 'text-end' : ''}`}>{c.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((line, r) => (
              <tr key={r} className="group/row bg-surface">
                <td className="border border-line bg-surface-2 px-1 text-center text-xs text-muted">
                  <span data-gutter className="num group-hover/row:hidden group-focus-within/row:hidden">{r + 1}</span>
                  {!fixedRows && <button type="button" aria-label={removeLabel} onClick={() => onRemove(r)} className="hidden rounded p-1 text-muted hover:bg-danger-bg hover:text-danger group-hover/row:inline-block group-focus-within/row:inline-block"><X size={14} /></button>}
                </td>
                {columns.map((c) => {
                  const auto = isAuto?.(r, c.id)
                  const best = isBest?.(r, c.id)
                  return (
                    <td key={c.id} {...(auto ? { 'data-auto': 'true' } : {})} {...(best ? { 'data-best': 'true' } : {})}
                      className={`relative border border-line p-0 focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-accent ${tint(r, c.id)}`}>
                      {cell(c, line, r)}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {addButton}
    </div>
  )
}


/** Number cell as a text field: accepts "1250,5" or "1 250.5" (a browser number input drops the
 *  comma and silently turns 1250,5 into 12505). Keeps the typed text while focused, emits numbers. */
function DecimalCell({ value, onValue, ...rest }: { value: CellValue; onValue: (n: number | undefined) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState<string | null>(null)
  const raw = value == null || value === '' ? '' : String(value)
  // Shown as "8 633,647"; whatever is typed (comma or dot, spaces) is read back by parseDecimal.
  const shown = draft ?? fmtNum(raw)
  return (
    <input {...rest} inputMode="decimal" autoComplete="off" value={shown}
      onChange={(e) => {
        const text = normalizeDecimalText(e.target.value).replace(/[^0-9.]/g, '')
        setDraft(text)
        if (text === '') return onValue(undefined)
        const n = parseDecimal(text)
        if (n !== undefined && Number.isFinite(n)) onValue(n)
      }}
      onBlur={(e) => { setDraft(null); rest.onBlur?.(e) }} />
  )
}

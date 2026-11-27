import { useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ChevronsUpDown, X } from 'lucide-react'
import { useT } from '../../i18n'
import { filterOptions, norm, type Option, type Value } from './filterOptions'

type Props = {
  options: Option[]
  value: Value | null
  onChange: (v: Value | null) => void
  id?: string
  /** Key for remembering recent choices; defaults to id. Use when several instances share one list. */
  storageKey?: string
  ariaLabel?: string
  placeholder?: string
  clearable?: boolean
  disabled?: boolean
  loading?: boolean
  auto?: boolean
  onCreate?: (query: string) => void
  className?: string
}

type Row =
  | { kind: 'header'; label: string }
  | { kind: 'opt'; opt: Option }
  | { kind: 'create'; query: string }

const VIRTUAL_AFTER = 200
const ROW_H = 36
const MAX_RECENTS = 5

const loadRecents = (id?: string): Value[] => {
  if (!id) return []
  try {
    return JSON.parse(localStorage.getItem('sofem-recent:' + id) || '[]')
  } catch {
    return []
  }
}

export function SmartSelect({ options, value, onChange, id, storageKey, ariaLabel, placeholder, clearable, disabled, loading, auto, onCreate, className }: Props) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [recents, setRecents] = useState<Value[]>(() => loadRecents(storageKey ?? id))
  const wrap = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const uid = useRef('ss-' + Math.random().toString(36).slice(2, 8)).current

  const selected = options.find((o) => o.value === value) ?? null
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = []
    for (const s of filterOptions(options, query, recents)) {
      if (s.group) out.push({ kind: 'header', label: s.group === 'recent' ? t('common.recent') : s.group })
      for (const opt of s.items) out.push({ kind: 'opt', opt })
    }
    const q = query.trim()
    if (onCreate && q && !options.some((o) => norm(o.label) === norm(q))) out.push({ kind: 'create', query: q })
    return out
  }, [options, query, recents, onCreate, t])

  const selectable = useMemo(() => rows.map((r, i) => [r, i] as const).filter(([r]) => r.kind !== 'header'), [rows])
  const virtual = rows.length > VIRTUAL_AFTER
  const virt = useVirtualizer({ count: virtual ? rows.length : 0, getScrollElement: () => scroller.current, estimateSize: () => ROW_H, overscan: 8 })

  useEffect(() => setActive(0), [query])

  function openList() {
    if (disabled || open) return
    setQuery('')
    const idx = selectable.findIndex(([r]) => r.kind === 'opt' && r.opt.value === value)
    setActive(Math.max(0, idx))
    setOpen(true)
  }
  function close() {
    setOpen(false)
    setQuery('')
  }
  function choose(row: Row) {
    if (row.kind === 'opt') {
      onChange(row.opt.value)
      const rk = storageKey ?? id
      if (rk) {
        const next = [row.opt.value, ...recents.filter((v) => v !== row.opt.value)].slice(0, MAX_RECENTS)
        setRecents(next)
        localStorage.setItem('sofem-recent:' + rk, JSON.stringify(next))
      }
    } else if (row.kind === 'create') onCreate?.(row.query)
    close()
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) return openList()
      const n = selectable.length
      if (!n) return
      const next = (active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n
      setActive(next)
      if (virtual) virt.scrollToIndex(selectable[next][1])
    } else if (e.key === 'Enter' && open) {
      e.preventDefault()
      const s = selectable[active]
      if (s) choose(s[0])
    } else if (e.key === 'Escape' && open) {
      e.preventDefault()
      close()
    }
  }

  const activeRowIdx = selectable[active]?.[1]
  const renderRow = (row: Row, i: number, style?: React.CSSProperties) => {
    if (row.kind === 'header')
      return (
        <div key={'h' + i} style={style} className="px-3 pt-2 pb-1 text-xs font-semibold text-muted" role="presentation">
          {row.label}
        </div>
      )
    const isActive = i === activeRowIdx
    const isSel = row.kind === 'opt' && row.opt.value === value
    return (
      <div
        key={i}
        id={`${uid}-${i}`}
        role="option"
        aria-selected={isSel}
        style={style}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => choose(row)}
        onMouseMove={() => setActive(selectable.findIndex(([, ri]) => ri === i))}
        className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2 ${isActive ? 'bg-accent-bg text-fg' : 'text-fg'} ${isSel ? 'font-semibold' : ''}`}
      >
        {row.kind === 'create' ? (
          <span className="text-accent">{t('common.createNew', { query: row.query })}</span>
        ) : (
          <>
            <span className="truncate">{row.opt.label}</span>
            {row.opt.hint && <span className="shrink-0 text-xs text-muted">{row.opt.hint}</span>}
          </>
        )}
      </div>
    )
  }

  return (
    <div
      ref={wrap}
      className={`relative ${className ?? ''}`}
      onBlur={(e) => {
        if (!wrap.current?.contains(e.relatedTarget as Node)) close()
      }}
    >
      <div className={`flex items-center rounded-md border bg-surface ${auto ? 'border-accent' : 'border-line'} focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30 ${disabled ? 'opacity-70' : ''}`}>
        <input
          id={id}
          aria-label={ariaLabel}
          role="combobox"
          aria-expanded={open}
          aria-controls={uid + '-list'}
          aria-autocomplete="list"
          aria-activedescendant={open && activeRowIdx !== undefined ? `${uid}-${activeRowIdx}` : undefined}
          disabled={disabled}
          autoComplete="off"
          placeholder={placeholder}
          value={open ? query : (selected?.label ?? '')}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={openList}
          onClick={openList}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent px-3 py-2 text-fg outline-none placeholder:text-placeholder disabled:text-disabled"
        />
        {auto && value !== null && (
          <span title={t('common.autoHint')} className="mr-1 rounded bg-accent-bg px-1.5 py-0.5 text-xs font-medium text-accent">
            {t('common.auto')}
          </span>
        )}
        {clearable && value !== null && !disabled && (
          <button type="button" aria-label={t('common.clear')} onClick={() => onChange(null)} className="p-1.5 text-muted hover:text-fg">
            <X size={14} />
          </button>
        )}
        <ChevronsUpDown size={14} className="mr-2 text-muted" aria-hidden />
      </div>
      {open && (
        <div
          ref={scroller}
          id={uid + '-list'}
          role="listbox"
          className="absolute z-50 mt-1 max-h-72 w-full overflow-auto rounded-md border border-line bg-surface-2 py-1 shadow-xl"
        >
          {loading ? (
            <div className="px-3 py-2 text-muted">{t('common.loading')}</div>
          ) : rows.length === 0 ? (
            <div className="px-3 py-2 text-muted">{t('common.noResults')}</div>
          ) : virtual ? (
            <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
              {virt.getVirtualItems().map((v) =>
                renderRow(rows[v.index], v.index, { position: 'absolute', top: 0, left: 0, width: '100%', height: ROW_H, transform: `translateY(${v.start}px)` }),
              )}
            </div>
          ) : (
            rows.map((r, i) => renderRow(r, i))
          )}
        </div>
      )}
    </div>
  )
}

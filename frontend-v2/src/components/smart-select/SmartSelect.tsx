import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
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
  /** `cell`: borderless for use inside a LineGrid cell (opens on click/typing/arrows, not on focus). */
  variant?: 'field' | 'cell'
  dataCell?: string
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

export function SmartSelect({ options, value, onChange, id, storageKey, ariaLabel, placeholder, clearable, disabled, loading, auto, variant = 'field', dataCell, onCreate, className }: Props) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [recents, setRecents] = useState<Value[]>(() => loadRecents(storageKey ?? id))
  const wrap = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null)
  const uid = useRef('ss-' + Math.random().toString(36).slice(2, 8)).current

  const cell = variant === 'cell'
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
  // TanStack Virtual returns fresh functions each render by design; this app does not use the React Compiler.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virt = useVirtualizer({ count: virtual ? rows.length : 0, getScrollElement: () => scroller.current, estimateSize: () => ROW_H, overscan: 8 })

  // Cell variant: the list is portalled so a scrolling grid cannot clip it. It is placed with
  // absolute coordinates relative to its host (the dialog, else the document), worked out as a
  // difference of two rects: iOS Safari reports rects against the visual viewport while the
  // keyboard is up, which put a fixed-positioned list hundreds of pixels away from its field.
  const portalHost = () => (wrap.current?.closest('[role="dialog"]') as HTMLElement | null) ?? document.body
  useLayoutEffect(() => {
    if (!open || !cell) return
    const measure = () => {
      const r = wrap.current?.getBoundingClientRect()
      if (!r) return
      const host = wrap.current?.closest('[role="dialog"]') as HTMLElement | null
      if (host) {
        const h = host.getBoundingClientRect()
        setPos({ top: r.bottom - h.top - host.clientTop + host.scrollTop + 4, left: r.left - h.left - host.clientLeft + host.scrollLeft, width: r.width })
      } else {
        const d = document.documentElement.getBoundingClientRect()
        setPos({ top: r.bottom - d.top + 4, left: r.left - d.left, width: r.width })
      }
    }
    measure()
    window.addEventListener('scroll', measure, true)
    window.addEventListener('resize', measure)
    const vv = window.visualViewport
    vv?.addEventListener('resize', measure)
    vv?.addEventListener('scroll', measure)
    return () => {
      window.removeEventListener('scroll', measure, true); window.removeEventListener('resize', measure)
      vv?.removeEventListener('resize', measure); vv?.removeEventListener('scroll', measure)
    }
  }, [open, cell])

  useEffect(() => setActive(0), [query])
  // The value changed (picked here, or set from outside e.g. a pasted code): show the chosen label, not the search box.
  useEffect(() => { setOpen(false); setQuery('') }, [value])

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
        if (wrap.current?.contains(e.relatedTarget as Node)) return
        // Leaving with text typed but not picked (Tab, click elsewhere) used to drop it silently:
        // keep it — the exact match, else the new value (onCreate), else the only match left.
        const q = query.trim()
        if (open && q) {
          const exact = options.find((o) => norm(o.label) === norm(q))
          const left = selectable.filter(([r]) => r.kind === 'opt')
          if (exact) return choose({ kind: 'opt', opt: exact })
          if (onCreate) return choose({ kind: 'create', query: q })
          if (left.length === 1) return choose(left[0][0])
        }
        close()
      }}
    >
      <div className={cell ? `group flex h-full items-center ${disabled ? 'opacity-70' : ''}` : `flex items-center rounded-md border bg-surface ${auto ? 'border-accent' : 'border-line'} focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30 ${disabled ? 'opacity-70' : ''}`}>
        <input
          id={id}
          aria-label={ariaLabel}
          data-cell={dataCell}
          role="combobox"
          aria-expanded={open}
          aria-controls={uid + '-list'}
          aria-autocomplete="list"
          aria-activedescendant={open && activeRowIdx !== undefined ? `${uid}-${activeRowIdx}` : undefined}
          disabled={disabled}
          autoComplete="off"
          placeholder={placeholder}
          value={open ? query : (selected?.label ?? '')}
          onChange={(e) => { setQuery(e.target.value); if (!open) setOpen(true) }}
          onFocus={(e) => { if (cell) e.currentTarget.select(); else if (!e.currentTarget.hasAttribute('data-quiet-focus')) openList() }}
          onClick={openList}
          onKeyDown={onKeyDown}
          className={`min-w-0 flex-1 bg-transparent text-fg outline-none placeholder:text-placeholder disabled:text-disabled ${cell ? 'h-9 px-2' : 'px-3 py-2'}`}
        />
        {!cell && auto && value !== null && (
          <span title={t('common.autoHint')} className="me-1 rounded bg-accent-bg px-1.5 py-0.5 text-xs font-medium text-accent">
            {t('common.auto')}
          </span>
        )}
        {!cell && clearable && value !== null && !disabled && (
          <button type="button" aria-label={t('common.clear')} onClick={() => onChange(null)} className="p-1.5 text-muted hover:text-fg">
            <X size={14} />
          </button>
        )}
        <ChevronsUpDown size={14} className={cell ? 'me-1 text-muted opacity-0 group-focus-within:opacity-100' : 'me-2 text-muted'} aria-hidden />
      </div>
      {open && (() => {
        const list = (
        <div
          ref={scroller}
          id={uid + '-list'}
          role="listbox"
          style={cell && pos ? { position: 'absolute', top: pos.top, left: pos.left, minWidth: Math.min(Math.max(pos.width, 288), document.documentElement.clientWidth - 16) } : undefined}
          className={`z-50 max-h-72 overflow-auto rounded-md border border-line bg-surface-2 py-1 shadow-xl ${cell ? 'w-max max-w-[28rem]' : 'absolute mt-1 w-full'}`}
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
              )
        if (!cell) return list
        return createPortal(list, portalHost())
      })()}
    </div>
  )
}

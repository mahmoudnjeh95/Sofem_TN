import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import {
  PAGE_H, PAGE_W, addable, moveBlock, newBlock, overlaps, resizeBlock, setGeometry,
  type Block, type BlockType, type Layout, type PageKind,
} from './layout'

type Drag = { id: string; mode: 'move' | 'resize'; startX: number; startY: number; orig: Block }

const TONE: Partial<Record<BlockType, string>> = {
  lignes: 'bg-accent/15 border-accent', totaux: 'bg-info-bg border-info', recap_tva: 'bg-info-bg border-info',
  pied: 'bg-surface-3 border-line', bandeau: 'bg-accent border-accent', texte: 'bg-warning-bg border-warning',
}

/**
 * Invoice layout editor: an A4 page where each block is dragged (move) or resized (corner handle),
 * snapped to the millimetre; the selected block's properties are edited on the side. Arrow keys move
 * the selected block by 1 mm (Shift: 5 mm). The lines table flows to more pages on long invoices.
 */
export function LayoutDesigner({ value, onChange, standard }: { value: Layout; onChange: (l: Layout) => void; standard: Layout | null }) {
  const { t } = useT()
  const pageRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(2.4)          // px per mm
  const [selected, setSelected] = useState<string | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const sel = value.blocks.find((b) => b.id === selected) ?? null
  const clash = overlaps(value)
  const clashing = new Set(clash.flat())

  // Fit the page to the width available.
  useEffect(() => {
    const el = pageRef.current?.parentElement
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setScale(Math.max(1.2, Math.min(3.2, (el.clientWidth - 2) / PAGE_W))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const update = (b: Block) => onChange({ ...value, blocks: value.blocks.map((x) => (x.id === b.id ? b : x)) })
  const remove = (id: string) => { onChange({ ...value, blocks: value.blocks.filter((b) => b.id !== id) }); setSelected(null) }
  const add = (type: BlockType) => { const b = newBlock(value, type); onChange({ ...value, blocks: [...value.blocks, b] }); setSelected(b.id) }

  function start(e: React.PointerEvent, b: Block, mode: Drag['mode']) {
    e.preventDefault()
    e.stopPropagation()
    ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
    setSelected(b.id)
    setDrag({ id: b.id, mode, startX: e.clientX, startY: e.clientY, orig: b })
  }
  function moveTo(e: React.PointerEvent) {
    if (!drag) return
    const dx = (e.clientX - drag.startX) / scale
    const dy = (e.clientY - drag.startY) / scale
    const step = drag.orig.h < 3 ? 0.5 : 1
    update(drag.mode === 'move' ? moveBlock(drag.orig, dx, dy, step) : resizeBlock(drag.orig, dx, dy, step))
  }
  function onKey(e: React.KeyboardEvent) {
    if (!sel) return
    const d = e.shiftKey ? 5 : 1
    const moves: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }
    if (moves[e.key]) { e.preventDefault(); update(moveBlock(sel, ...moves[e.key], 0.5)) }
    else if (e.key === 'Delete' && sel.type !== 'lignes') { e.preventDefault(); remove(sel.id) }
  }

  const num = (k: 'x' | 'y' | 'w' | 'h') => (
    <Field label={t(`tpl.geo.${k}`)} htmlFor={`blk-${k}`}>
      <input id={`blk-${k}`} type="number" step="0.5" value={sel ? sel[k] : ''} onChange={(e) => sel && update(setGeometry(sel, k, Number(e.target.value)))} className={`${inputCls} num`} />
    </Field>
  )

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">{t('tpl.addBlock')}</span>
          {addable(value).map((type) => (
            <button key={type} type="button" onClick={() => add(type)} className="inline-flex items-center gap-1 rounded-md border border-dashed border-line px-2 py-0.5 hover:border-accent">
              <Plus size={12} aria-hidden />{t(`tpl.block.${type}`)}
            </button>
          ))}
          {standard && (
            <button type="button" onClick={() => { onChange(structuredClone(standard)); setSelected(null) }} className="ml-auto inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 hover:border-accent">
              <RotateCcw size={12} aria-hidden />{t('tpl.resetLayout')}
            </button>
          )}
        </div>
        <div className="overflow-auto rounded-md border border-line bg-surface-3 p-2">
          <div
            ref={pageRef}
            role="application"
            aria-label={t('tpl.page')}
            tabIndex={0}
            onKeyDown={onKey}
            onPointerMove={moveTo}
            onPointerUp={() => setDrag(null)}
            onPointerCancel={() => setDrag(null)}
            onPointerDown={() => setSelected(null)}
            className="relative mx-auto touch-none bg-white shadow outline-none focus-visible:ring-2 focus-visible:ring-accent"
            style={{ width: PAGE_W * scale, height: PAGE_H * scale, backgroundImage: 'linear-gradient(#0000000a 1px, transparent 1px), linear-gradient(90deg, #0000000a 1px, transparent 1px)', backgroundSize: `${10 * scale}px ${10 * scale}px` }}
          >
            {/* Where the lines table restarts on the next pages */}
            <div aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-dashed border-info" style={{ top: value.suite_y * scale }} />
            {value.blocks.map((b) => {
              const isSel = b.id === selected
              return (
                <div
                  key={b.id}
                  data-testid={`block-${b.id}`}
                  title={t(`tpl.block.${b.type}`)}
                  onPointerDown={(e) => start(e, b, 'move')}
                  className={`absolute cursor-move overflow-hidden border text-[10px] leading-tight text-black select-none ${TONE[b.type] ?? 'bg-surface-2/80 border-line'} ${isSel ? 'z-10 ring-2 ring-accent' : ''} ${b.visible === false ? 'opacity-30' : ''} ${clashing.has(b.id) ? 'outline outline-1 outline-warning' : ''}`}
                  style={{ left: b.x * scale, top: b.y * scale, width: b.w * scale, height: Math.max(b.h * scale, 4) }}
                >
                  {b.h * scale >= 10 && (
                    <span className="block truncate px-1">
                      {t(`tpl.block.${b.type}`)}{b.type === 'texte' && b.text ? ` · ${b.text}` : ''}
                      <span className="ml-1 text-[9px] opacity-60">{t(`tpl.pageKind.${b.page}`)}</span>
                    </span>
                  )}
                  {isSel && (
                    <span
                      role="presentation"
                      onPointerDown={(e) => start(e, b, 'resize')}
                      className="absolute right-0 bottom-0 size-3 cursor-nwse-resize bg-accent"
                    />
                  )}
                </div>
              )
            })}
          </div>
        </div>
        <p className="mt-2 text-xs text-muted">{t('tpl.designerHelp')}</p>
        {clash.length > 0 && <p role="status" className="mt-1 text-xs text-warning">{t('tpl.overlap', { list: clash.map(([a, b]) => `${a} / ${b}`).join(', ') })}</p>}
      </div>

      <aside aria-label={t('tpl.properties')} className="space-y-3 rounded-md border border-line bg-surface-2 p-3">
        <Field label={t('tpl.suiteY')} htmlFor="tpl-suite">
          <input id="tpl-suite" type="number" min={5} max={150} value={value.suite_y} onChange={(e) => onChange({ ...value, suite_y: Math.max(5, Math.min(150, Number(e.target.value) || 18)) })} className={`${inputCls} num`} />
        </Field>
        {!sel ? <p className="text-sm text-muted">{t('tpl.selectBlock')}</p> : (
          <>
            <h3 className="font-semibold">{t(`tpl.block.${sel.type}`)} <span className="text-xs font-normal text-muted">({sel.id})</span></h3>
            <div className="grid grid-cols-2 gap-2">{num('x')}{num('y')}{num('w')}{num('h')}</div>
            <Field label={t('tpl.pageWhere')} htmlFor="blk-page">
              <select id="blk-page" value={sel.page} disabled={sel.type === 'lignes'} onChange={(e) => update({ ...sel, page: e.target.value as PageKind })} className={inputCls}>
                {(['first', 'last', 'all'] as const).map((p) => <option key={p} value={p}>{t(`tpl.pageKind.${p}`)}</option>)}
              </select>
            </Field>
            {['societe', 'titre', 'texte', 'conditions', 'rib', 'notes', 'mention_bas'].includes(sel.type) && (
              <Field label={t('tpl.size')} htmlFor="blk-size">
                <input id="blk-size" type="number" min={5} max={40} value={sel.size ?? ''} placeholder="auto" onChange={(e) => update({ ...sel, size: e.target.value === '' ? undefined : Number(e.target.value) })} className={`${inputCls} num`} />
              </Field>
            )}
            {['titre', 'texte'].includes(sel.type) && (
              <Field label={t('tpl.align')} htmlFor="blk-align">
                <select id="blk-align" value={sel.align ?? (sel.type === 'titre' ? 'right' : 'left')} onChange={(e) => update({ ...sel, align: e.target.value as Block['align'] })} className={inputCls}>
                  {(['left', 'center', 'right'] as const).map((a) => <option key={a} value={a}>{t(`tpl.align.${a}`)}</option>)}
                </select>
              </Field>
            )}
            {sel.type === 'texte' && (
              <>
                <Field label={t('tpl.text')} htmlFor="blk-text">
                  <textarea id="blk-text" rows={3} maxLength={1000} value={sel.text ?? ''} onChange={(e) => update({ ...sel, text: e.target.value })} className={inputCls} />
                  <p className="mt-1 text-xs text-muted">{t('tpl.textHelp')}</p>
                </Field>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!sel.bold} onChange={(e) => update({ ...sel, bold: e.target.checked })} className="accent-accent" />{t('tpl.bold')}</label>
              </>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={() => update({ ...sel, visible: sel.visible === false })} className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-sm hover:border-accent">
                {sel.visible === false ? <Eye size={14} aria-hidden /> : <EyeOff size={14} aria-hidden />}{sel.visible === false ? t('tpl.show') : t('tpl.hide')}
              </button>
              {sel.type !== 'lignes' && (
                <button type="button" onClick={() => remove(sel.id)} className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-sm text-danger hover:bg-danger-bg">
                  <Trash2 size={14} aria-hidden />{t('tpl.removeBlock')}
                </button>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  )
}

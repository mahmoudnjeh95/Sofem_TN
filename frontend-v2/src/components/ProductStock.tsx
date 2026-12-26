import * as Dialog from '@radix-ui/react-dialog'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { PackagePlus } from 'lucide-react'
import { useState } from 'react'
import { useStockDisponible } from '../features/bl/blApi'
import { useT } from '../i18n'
import { api, getSession } from '../lib/api'
import { fmtNum } from '../lib/format'
import { Field, inputCls } from './Field'
import { parseNumber } from './line-grid/gridLogic'

type Props = { produitId: number | null | undefined; nom: string; service?: boolean
  /** Quantity the document asks for: a warning (and "add stock") shows when it is more than what is there. */
  asked?: number
  onStocked?: (materiauId: number) => void }

/** What a product line can count on: "12 available", "made to order" — and, for those who may, the way to sell it without a work order. */
export function ProductStock({ produitId, nom, service, asked, onStocked }: Props) {
  const { t } = useT()
  const q = useStockDisponible(service ? null : produitId)
  const [open, setOpen] = useState(false)
  if (produitId == null) return null
  if (service) return <span className="px-2 text-sm text-muted">{t('stk.service')}</span>
  if (!q.data) return <span className="px-2 text-sm text-muted">{q.isError ? '—' : '…'}</span>
  const { stocke, disponible } = q.data
  const short = stocke && (disponible <= 0 || (asked ?? 0) > disponible + 0.0005)
  const mayStock = ['ADMIN', 'MANAGER'].includes((getSession()?.role ?? '').toUpperCase())
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1 text-sm">
      <span className={short ? 'font-medium text-warning' : stocke ? 'text-success' : 'text-muted'}>
        {stocke ? t(short ? 'stk.short' : 'stk.available', { qty: fmtNum(disponible) }) : t('stk.madeToOrder')}
      </span>
      {mayStock && (!stocke || short) && (
        <button type="button" onClick={() => setOpen(true)} aria-label={`${t(stocke ? 'stk.add' : 'stk.sellDirect')} — ${nom}`} className="inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-xs font-medium text-accent hover:border-accent">
          <PackagePlus size={12} aria-hidden />{t(stocke ? 'stk.add' : 'stk.sellDirect')}
        </button>
      )}
      {open && <StockDialog produitId={produitId} nom={nom} first={!stocke} onClose={() => setOpen(false)} onStocked={onStocked} />}
    </span>
  )
}

function StockDialog({ produitId, nom, first, onClose, onStocked }: { produitId: number; nom: string; first: boolean; onClose: () => void; onStocked?: (materiauId: number) => void }) {
  const { t } = useT()
  const qc = useQueryClient()
  const [qty, setQty] = useState('')
  const [cost, setCost] = useState('')
  const [err, setErr] = useState('')
  const save = useMutation({
    mutationFn: (body: { quantite: number; cout_unitaire?: number }) => api<{ materiau_id: number }>(`/api/produits/${produitId}/stock-direct`, { method: 'POST', body }),
    onSuccess: () => Promise.all(['stock-disponible', 'produits', 'materiaux'].map((k) => qc.invalidateQueries({ queryKey: [k] }))),
  })
  async function submit() {
    const n = parseNumber(qty)
    const c = parseNumber(cost)
    if (n === undefined || n <= 0) return setErr(t('stk.errQty'))
    if (cost.trim() && (c === undefined || c < 0)) return setErr(t('stk.errCost'))
    setErr('')
    try {
      const r = await save.mutateAsync({ quantite: n, ...(c !== undefined ? { cout_unitaire: c } : {}) })
      onStocked?.(r.materiau_id)
      onClose()
    } catch (e) { setErr((e as Error).message) }
  }
  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        {/* The dialog is a React child of a grid cell or a form: keys and submits must not reach them. */}
        <Dialog.Content onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); if (!save.isPending) void submit() } }} onPaste={(e) => e.stopPropagation()}
          className="fixed top-1/2 left-1/2 z-50 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line bg-surface p-5 shadow-2xl">
          <Dialog.Title className="text-lg font-semibold">{t(first ? 'stk.sellDirect' : 'stk.add')}</Dialog.Title>
          <Dialog.Description className="mt-1 text-muted">{t(first ? 'stk.firstDesc' : 'stk.addDesc', { nom })}</Dialog.Description>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label={t('stk.qty')} htmlFor="stk-qty"><input id="stk-qty" autoFocus inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} className={`${inputCls} num`} /></Field>
            <Field label={t('stk.cost')} htmlFor="stk-cost"><input id="stk-cost" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} className={`${inputCls} num`} /></Field>
          </div>
          <p className="mt-2 text-sm text-muted">{t('stk.costHint')}</p>
          {err && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
          <div className="mt-4 flex justify-end gap-3">
            <button type="button" onClick={onClose} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
            <button type="button" disabled={save.isPending} onClick={() => void submit()} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : t('stk.save')}</button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

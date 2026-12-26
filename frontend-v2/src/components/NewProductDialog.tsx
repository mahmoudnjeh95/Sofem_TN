import * as Dialog from '@radix-ui/react-dialog'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useT } from '../i18n'
import { api } from '../lib/api'
import { optionsFrom } from '../lib/options'
import { useMateriaux, useProduits } from '../lib/queries'
import { Field, inputCls } from './Field'
import { parseNumber } from './line-grid/gridLogic'
import { SmartSelect } from './smart-select'

const UNITS = ['pièce', 'pcs', 'kg', 'm', 'm²', 'm³', 'L', 'lot']

/** Popup opened by "Create «…»" on a quote or order line: the product is created in the
 *  catalogue with its specifications. "Later" keeps the old way: the line is quoted as a new
 *  product, created when the order is placed. Cancel changes nothing. */
export function NewProductDialog({ nom, onClose, onCreated, onLater }: {
  /** Name typed on the line; null = closed */
  nom: string | null
  onClose: () => void
  onCreated: (id: number, nom: string) => void
  /** Omit where a product must exist right away (e.g. a work order): hides "Later" */
  onLater?: (nom: string) => void
}) {
  const { t } = useT()
  const qc = useQueryClient()
  const { data: produits = [] } = useProduits()
  const { data: mats = [] } = useMateriaux()
  // Mounted by the page only while open (keyed), so the form starts fresh each time
  const [f, setF] = useState(() => ({ nom: (nom ?? '').trim(), unite: '', prix: '', famille: '', mat: null as number | null, stock: '' }))
  const [errs, setErrs] = useState({ nom: '', unite: '', prix: '', stock: '' })
  const [err, setErr] = useState('')
  const set = (k: 'nom' | 'unite' | 'prix' | 'famille' | 'stock', v: string) => setF((s) => ({ ...s, [k]: v }))
  const units = useMemo(() => optionsFrom(produits.map((p) => p.unite), [...UNITS, ...(f.unite ? [f.unite] : [])]), [produits, f.unite])
  const familles = useMemo(() => optionsFrom(produits.map((p) => p.famille), f.famille ? [f.famille] : []), [produits, f.famille])
  const matOptions = useMemo(() => mats.map((m) => ({ value: m.id, label: m.code ? `${m.code} · ${m.nom}` : m.nom })), [mats])
  const create = useMutation({
    mutationFn: () => api<{ id: number; code: string }>('/api/produits', { method: 'POST', body: {
      nom: f.nom.trim(), unite: f.unite, prix_vente_ht: parseNumber(f.prix) ?? 0, famille: f.famille.trim() || null, materiau_id: f.mat,
      ...(f.mat === null && f.stock.trim() ? { stock_initial: parseNumber(f.stock) } : {}),
    } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['materiaux'] }); return qc.invalidateQueries({ queryKey: ['produits'] }) },
  })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const p = parseNumber(f.prix)
    const v = {
      nom: f.nom.trim() ? '' : t('newArt.errName'),
      unite: f.unite ? '' : t('newArt.errUnit'),
      prix: p !== undefined && p >= 0 && f.prix.trim() ? '' : t('newProd.errPrice'),
      stock: f.mat !== null || !f.stock.trim() || (parseNumber(f.stock) ?? 0) > 0 ? '' : t('stk.errQty'),
    }
    setErrs(v); setErr('')
    if (v.nom || v.unite || v.prix || v.stock) return
    try {
      const r = await create.mutateAsync()
      onCreated(r.id, f.nom.trim())
    } catch (x) { setErr((x as Error).message) }
  }

  return (
    <Dialog.Root open={nom !== null} onOpenChange={(o) => { if (!o) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          onEscapeKeyDown={(e) => { if ((e.target as HTMLElement | null)?.closest?.('[aria-expanded="true"]')) e.preventDefault() }}
          className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100vh-2rem)] w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border border-line bg-surface p-5 shadow-2xl">
          <Dialog.Title className="text-lg font-semibold">{t('newProd.title')}</Dialog.Title>
          <Dialog.Description className="mt-1 text-muted">{t('newProd.desc')}</Dialog.Description>
          <form onSubmit={submit} noValidate className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label={t('newProd.name')} htmlFor="np-nom" className="sm:col-span-2">
              <input id="np-nom" value={f.nom} onChange={(e) => set('nom', e.target.value)} className={inputCls} />
              {errs.nom && <p className="mt-1 text-sm text-danger">{errs.nom}</p>}
            </Field>
            <Field label={t('newProd.unit')} htmlFor="np-unite">
              <SmartSelect id="np-unite" options={units} value={f.unite || null} onChange={(v) => set('unite', v === null ? '' : String(v))} onCreate={(x) => set('unite', x)} />
              {errs.unite && <p className="mt-1 text-sm text-danger">{errs.unite}</p>}
            </Field>
            <Field label={t('newProd.price')} htmlFor="np-prix">
              <input id="np-prix" inputMode="decimal" value={f.prix} onChange={(e) => set('prix', e.target.value)} className={`${inputCls} num`} />
              {errs.prix && <p className="mt-1 text-sm text-danger">{errs.prix}</p>}
            </Field>
            <Field label={t('newProd.family')} htmlFor="np-famille">
              <SmartSelect id="np-famille" options={familles} value={f.famille || null} clearable onChange={(v) => set('famille', v === null ? '' : String(v))} onCreate={(x) => set('famille', x)} />
            </Field>
            <Field label={t('newProd.stockItem')} htmlFor="np-mat">
              <SmartSelect id="np-mat" options={matOptions} value={f.mat} clearable onChange={(v) => setF((s) => ({ ...s, mat: v === null ? null : Number(v) }))} />
            </Field>
            {f.mat === null && <Field label={t('newProd.stock')} htmlFor="np-stock" className="sm:col-span-2">
              <input id="np-stock" inputMode="decimal" value={f.stock} onChange={(e) => set('stock', e.target.value)} className={`${inputCls} num`} />
              <p className="mt-1 text-sm text-muted">{t('newProd.stockHint')}</p>
              {errs.stock && <p className="mt-1 text-sm text-danger">{errs.stock}</p>}
            </Field>}
            <p className="text-sm text-muted sm:col-span-2">{t('newProd.hint')}</p>
            {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
            <div className="flex flex-wrap items-center justify-end gap-3 sm:col-span-2">
              {onLater && <button type="button" title={t('newProd.laterHint')} onClick={() => onLater(f.nom.trim() || (nom ?? '').trim())} className="me-auto rounded-md px-2 py-2 text-sm text-muted underline-offset-2 hover:text-fg hover:underline">{t('newProd.later')}</button>}
              <Dialog.Close asChild>
                <button type="button" className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
              </Dialog.Close>
              <button type="submit" disabled={create.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">
                {create.isPending ? t('common.saving') : t('newProd.create')}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

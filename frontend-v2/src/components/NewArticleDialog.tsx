import * as Dialog from '@radix-ui/react-dialog'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useT } from '../i18n'
import { api } from '../lib/api'
import { optionsFrom } from '../lib/options'
import { useFournisseurs, useMateriaux } from '../lib/queries'
import { Field, inputCls } from './Field'
import { parseNumber } from './line-grid/gridLogic'
import { SmartSelect } from './smart-select'

const UNITS = ['pcs', 'kg', 'm', 'm²', 'm³', 'L', 'boîte', 'rouleau']

/** Popup opened by "Create «…»" in a material picker: the article's specifications are
 *  entered before it is created (stock 0). Cancel creates nothing. */
export function NewArticleDialog({ nom, ofId, onClose, onCreated }: {
  /** Name typed in the picker; null = closed */
  nom: string | null
  /** Work order the article is needed for: the purchase request is linked to it */
  ofId?: number
  onClose: () => void
  /** daNumero: draft purchase request opened with it; daError: the article exists but the request failed */
  onCreated: (id: number, nom: string, da?: { numero?: string; error?: string }) => void
}) {
  const { t } = useT()
  const qc = useQueryClient()
  const { data: mats = [] } = useMateriaux()
  const { data: fournisseurs = [] } = useFournisseurs()
  // Mounted by the page only while open (keyed), so the form starts fresh each time
  const [f, setF] = useState(() => ({ nom: (nom ?? '').trim(), code: '', unite: '', fournisseur: '', prix: '', min: '', da: false, daQty: '' }))
  const [errs, setErrs] = useState({ nom: '', unite: '' })
  const [err, setErr] = useState('')
  const set = (k: 'nom' | 'code' | 'unite' | 'fournisseur' | 'prix' | 'min' | 'daQty', v: string) => setF((s) => ({ ...s, [k]: v }))
  const units = useMemo(() => optionsFrom(mats.map((m) => m.unite), [...UNITS, ...(f.unite ? [f.unite] : [])]), [mats, f.unite])
  const suppliers = useMemo(() => optionsFrom(fournisseurs.map((x) => x.nom), f.fournisseur ? [f.fournisseur] : []), [fournisseurs, f.fournisseur])
  const create = useMutation({
    mutationFn: () => api<{ id: number; code: string }>('/api/materiaux', { method: 'POST', body: {
      code: f.code.trim(), nom: f.nom.trim(), unite: f.unite, stock_actuel: 0,
      stock_minimum: parseNumber(f.min) ?? 0, prix_unitaire: parseNumber(f.prix) ?? 0, fournisseur: f.fournisseur || null,
    } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['materiaux'] }),
  })
  const openDA = useMutation({
    mutationFn: (b: { materiau_id: number; quantite: number }) => api<{ id: number; da_numero: string }>('/api/achats/da', { method: 'POST', body: {
      ...b, description: f.nom.trim(), unite: f.unite, brouillon: true, ...(ofId ? { of_id: ofId } : {}),
    } }),
    onSuccess: () => { for (const k of ['da', 'bc', 'br']) qc.invalidateQueries({ queryKey: [k] }) },
  })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const v = { nom: f.nom.trim() ? '' : t('newArt.errName'), unite: f.unite ? '' : t('newArt.errUnit') }
    setErrs(v); setErr('')
    if (v.nom || v.unite) return
    for (const k of ['prix', 'min'] as const) {
      const x = parseNumber(f[k])
      if (f[k].trim() && (x === undefined || x < 0)) return setErr(t('newArt.errNumber'))
    }
    const daQty = parseNumber(f.daQty)
    if (f.da && !(daQty !== undefined && daQty > 0)) return setErr(t('newArt.errDaQty'))
    let id: number
    try { id = (await create.mutateAsync()).id } catch (x) { return setErr((x as Error).message) }
    if (!f.da) return onCreated(id, f.nom.trim())
    try {
      const r = await openDA.mutateAsync({ materiau_id: id, quantite: daQty as number })
      onCreated(id, f.nom.trim(), { numero: r.da_numero })
    } catch (x) { onCreated(id, f.nom.trim(), { error: (x as Error).message }) }
  }

  return (
    <Dialog.Root open={nom !== null} onOpenChange={(o) => { if (!o) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          onEscapeKeyDown={(e) => { if ((e.target as HTMLElement | null)?.closest?.('[aria-expanded="true"]')) e.preventDefault() }}
          className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100vh-2rem)] w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border border-line bg-surface p-5 shadow-2xl">
          <Dialog.Title className="text-lg font-semibold">{t('newArt.title')}</Dialog.Title>
          <Dialog.Description className="mt-1 text-muted">{t('newArt.desc')}</Dialog.Description>
          <form onSubmit={submit} noValidate className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label={t('mat.name')} htmlFor="na-nom" className="sm:col-span-2">
              <input id="na-nom" value={f.nom} onChange={(e) => set('nom', e.target.value)} className={inputCls} />
              {errs.nom && <p className="mt-1 text-sm text-danger">{errs.nom}</p>}
            </Field>
            <Field label={t('mat.unit')} htmlFor="na-unite">
              <SmartSelect id="na-unite" options={units} value={f.unite || null} onChange={(v) => set('unite', v === null ? '' : String(v))} onCreate={(x) => set('unite', x)} />
              {errs.unite && <p className="mt-1 text-sm text-danger">{errs.unite}</p>}
            </Field>
            <Field label={t('mat.code')} htmlFor="na-code">
              <input id="na-code" value={f.code} onChange={(e) => set('code', e.target.value)} className={`${inputCls} num`} placeholder={t('newArt.codeAuto')} />
            </Field>
            <Field label={t('mat.price')} htmlFor="na-prix">
              <input id="na-prix" inputMode="decimal" value={f.prix} onChange={(e) => set('prix', e.target.value)} className={`${inputCls} num`} />
            </Field>
            <Field label={t('mat.min')} htmlFor="na-min">
              <input id="na-min" inputMode="decimal" value={f.min} onChange={(e) => set('min', e.target.value)} className={`${inputCls} num`} />
            </Field>
            <Field label={t('mat.supplier')} htmlFor="na-four" className="sm:col-span-2">
              <SmartSelect id="na-four" options={suppliers} value={f.fournisseur || null} clearable onChange={(v) => set('fournisseur', v === null ? '' : String(v))} />
            </Field>
            <p className="text-sm text-muted sm:col-span-2">{t('newArt.stockZero')}</p>
            <div className="rounded-md border border-line p-3 sm:col-span-2">
              <label className="flex items-center gap-2 font-medium">
                <input type="checkbox" role="switch" checked={f.da} onChange={(e) => setF((s) => ({ ...s, da: e.target.checked, daQty: s.daQty || (e.target.checked && parseNumber(s.min) ? s.min : s.daQty) }))} className="size-4 accent-accent" />
                {t('newArt.daSwitch')}
              </label>
              <p className="mt-1 text-sm text-muted">{t('newArt.daHint')}</p>
              {f.da && (
                <Field label={t('newArt.daQty')} htmlFor="na-daqty" className="mt-3 max-w-48">
                  <input id="na-daqty" inputMode="decimal" value={f.daQty} onChange={(e) => set('daQty', e.target.value)} className={`${inputCls} num`} />
                </Field>
              )}
            </div>
            {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
            <div className="flex justify-end gap-3 sm:col-span-2">
              <Dialog.Close asChild>
                <button type="button" className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
              </Dialog.Close>
              <button type="submit" disabled={create.isPending || openDA.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">
                {create.isPending || openDA.isPending ? t('common.saving') : t('newArt.create')}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

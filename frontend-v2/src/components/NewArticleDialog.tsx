import * as Dialog from '@radix-ui/react-dialog'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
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
export function NewArticleDialog({ nom, onClose, onCreated }: {
  /** Name typed in the picker; null = closed */
  nom: string | null
  onClose: () => void
  onCreated: (id: number, nom: string) => void
}) {
  const { t } = useT()
  const qc = useQueryClient()
  const { data: mats = [] } = useMateriaux()
  const { data: fournisseurs = [] } = useFournisseurs()
  const [f, setF] = useState({ nom: '', code: '', unite: '', fournisseur: '', prix: '', min: '' })
  const [errs, setErrs] = useState({ nom: '', unite: '' })
  const [err, setErr] = useState('')
  useEffect(() => {
    if (nom !== null) { setF({ nom: nom.trim(), code: '', unite: '', fournisseur: '', prix: '', min: '' }); setErrs({ nom: '', unite: '' }); setErr('') }
  }, [nom])
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }))
  const units = useMemo(() => optionsFrom(mats.map((m) => m.unite), [...UNITS, ...(f.unite ? [f.unite] : [])]), [mats, f.unite])
  const suppliers = useMemo(() => optionsFrom(fournisseurs.map((x) => x.nom), f.fournisseur ? [f.fournisseur] : []), [fournisseurs, f.fournisseur])
  const create = useMutation({
    mutationFn: () => api<{ id: number; code: string }>('/api/materiaux', { method: 'POST', body: {
      code: f.code.trim(), nom: f.nom.trim(), unite: f.unite, stock_actuel: 0,
      stock_minimum: parseNumber(f.min) ?? 0, prix_unitaire: parseNumber(f.prix) ?? 0, fournisseur: f.fournisseur || null,
    } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['materiaux'] }),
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
            {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
            <div className="flex justify-end gap-3 sm:col-span-2">
              <Dialog.Close asChild>
                <button type="button" className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
              </Dialog.Close>
              <button type="submit" disabled={create.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">
                {create.isPending ? t('common.saving') : t('newArt.create')}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

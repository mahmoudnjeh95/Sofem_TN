import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { Drawer } from '../../components/Drawer'
import { Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { SmartSelect } from '../../components/smart-select'
import { api } from '../../lib/api'
import { optionsFrom } from '../../lib/options'
import { useFournisseurs, type Fournisseur } from '../../lib/queries'
import { NATURES_RETENUE, empty, fromSupplier, toCreateBody, toUpdateBody, type F } from './supplierForm'

const FORM_ID = 'supplier-form'

/** Full record (GET /api/fournisseurs/{id}): the list no longer carries notes / custom parameters; the list row is the placeholder. */
function useSupplier(row: Fournisseur | null) {
  return useQuery({ queryKey: ['fournisseurs', 'detail', row?.id], enabled: !!row, queryFn: () => api<Fournisseur>(`/api/fournisseurs/${row!.id}`), placeholderData: row ?? undefined })
}
const PAY_MODES = ['Espèces', 'Chèque', 'Virement', 'Traite', 'Carte bancaire']
const DELAYS = [0, 15, 30, 45, 60, 90]

export function SuppliersPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useFournisseurs()
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState<Fournisseur | null>(null)
  const [f, setF] = useState<F>(empty())
  const [loaded, setLoaded] = useState<number | null>(null)       // id whose full record has filled the form
  const detail = useSupplier(current)
  const waiting = !!current && loaded !== current.id
  // The form is filled from the full record (notes...); until it arrives the fields stay disabled so nothing typed is overwritten.
  // (state adjusted during render, the documented alternative to an effect)
  if (current && detail.data && !detail.isPlaceholderData && !detail.isFetching && loaded !== current.id) { setF(fromSupplier(detail.data)); setLoaded(current.id) }
  const [nameErr, setNameErr] = useState('')
  const [err, setErr] = useState('')
  const [asking, setAsking] = useState(false)
  const [forceable, setForceable] = useState(false)
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const refresh = () => qc.invalidateQueries({ queryKey: ['fournisseurs'] })
  const save = useMutation({
    mutationFn: () => (current ? api(`/api/fournisseurs/${current.id}`, { method: 'PUT', body: toUpdateBody(f) }) : api('/api/fournisseurs', { method: 'POST', body: toCreateBody(f) })),
    onSuccess: refresh,
  })
  const del = useMutation({ mutationFn: (force: boolean) => api(`/api/fournisseurs/${current!.id}`, { method: 'DELETE', params: { force: force ? 'true' : undefined } }), onSuccess: refresh })

  const statusLabel = (v: string | number) => (v === 'ACTIF' || v === 'INACTIF' ? t(`suppliers.status.${v}`) : String(v))
  const cities = useMemo(() => optionsFrom((data ?? []).map((s) => s.ville), f.ville ? [f.ville] : []), [data, f.ville])
  const modes = useMemo(() => optionsFrom((data ?? []).map((s) => s.mode_reglement), [...PAY_MODES, ...(f.mode_reglement ? [f.mode_reglement] : [])]), [data, f.mode_reglement])
  const delays = useMemo(() => [...new Set([...DELAYS, ...(f.delai != null ? [f.delai] : [])])].sort((a, b) => a - b).map((n) => ({ value: n, label: n === 0 ? t('common.cash') : t('common.days', { n }) })), [f.delai, t])
  const statusOptions = ['ACTIF', 'INACTIF'].map((v) => ({ value: v, label: statusLabel(v) }))

  const columns: Col<Fournisseur>[] = [
    { id: 'code', header: t('suppliers.code'), accessor: (s) => s.code },
    { id: 'nom', header: t('suppliers.name'), accessor: (s) => s.nom, cell: (s) => <span className="font-medium">{s.nom}</span> },
    { id: 'ville', header: t('suppliers.city'), accessor: (s) => s.ville },
    { id: 'tel', header: t('suppliers.phone'), accessor: (s) => s.telephone },
    { id: 'mode', header: t('suppliers.payMode'), accessor: (s) => s.mode_reglement },
    { id: 'delai', header: t('suppliers.payDelay'), accessor: (s) => s.delai_paiement_jours, cell: (s) => (s.delai_paiement_jours == null ? '—' : s.delai_paiement_jours === 0 ? t('common.cash') : t('common.days', { n: s.delai_paiement_jours })) },
    { id: 'statut', header: t('suppliers.status'), accessor: (s) => s.statut, cell: (s) => <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.statut === 'INACTIF' ? 'bg-surface-3 text-muted' : 'bg-success-bg text-success'}`}>{statusLabel(s.statut ?? 'ACTIF')}</span> },
  ]

  const openNew = () => { setCurrent(null); setLoaded(null); setF(empty()); setNameErr(''); setErr(''); setAsking(false); setForceable(false); setOpen(true) }
  const openRow = (s: Fournisseur) => { setCurrent(s); setLoaded(null); setF(fromSupplier(s)); setNameErr(''); setErr(''); setAsking(false); setForceable(false); setOpen(true) }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    if (!f.nom.trim()) return setNameErr(t('suppliers.nameRequired'))
    setNameErr('')
    try { await save.mutateAsync(); setOpen(false) } catch (x) { setErr((x as Error).message) }
  }
  async function remove(force: boolean) {
    setErr('')
    try { await del.mutateAsync(force); setOpen(false) } catch (x) { setErr((x as Error).message); setForceable(!force) }
  }

  return (
    <div>
      <PageHeader title={t('nav.i.suppliers')} actions={<button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('suppliers.new')}</button>} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="fournisseurs" rows={data ?? []} columns={columns} getRowId={(s) => s.id} loading={isLoading} onRowClick={openRow} exportName="fournisseurs"
          empty={{ text: t('empty.suppliers'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.suppliers')}</button> }}
          facets={[{ id: 'statut', label: t('suppliers.filterStatus'), accessor: (s) => s.statut ?? 'ACTIF', format: statusLabel }, { id: 'ville', label: t('suppliers.filterCity'), accessor: (s) => s.ville }]} />
      )}
      <Drawer open={open} onOpenChange={setOpen} title={current ? t('suppliers.edit') : t('suppliers.new')}
        footer={<><button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM_ID} disabled={save.isPending || waiting} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <>
            {waiting && !detail.isError && <p className="mb-2 text-muted" role="status">{t('common.loading')}</p>}
            {waiting && detail.isError && <p role="alert" className="mb-2 text-danger">{(detail.error as Error).message}</p>}
            <form id={FORM_ID} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
              <fieldset disabled={waiting} className="contents">
              <Field label={t('suppliers.name')} htmlFor="s-nom" className="sm:col-span-2"><input id="s-nom" value={f.nom} onChange={(e) => set('nom', e.target.value)} className={inputCls} autoFocus />{nameErr && <p className="mt-1 text-sm text-danger">{nameErr}</p>}</Field>
              <Field label={t('suppliers.contact')} htmlFor="s-contact"><input id="s-contact" value={f.contact} onChange={(e) => set('contact', e.target.value)} className={inputCls} /></Field>
              <Field label={t('suppliers.taxId')} htmlFor="s-mf"><input id="s-mf" value={f.matricule_fiscal} onChange={(e) => set('matricule_fiscal', e.target.value)} className={`${inputCls} num`} /></Field>
              <Field label={t('suppliers.phone')} htmlFor="s-tel"><input id="s-tel" value={f.telephone} onChange={(e) => set('telephone', e.target.value)} className={`${inputCls} num`} /></Field>
              <Field label={t('suppliers.email')} htmlFor="s-email"><input id="s-email" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} className={inputCls} /></Field>
              <Field label={t('suppliers.address')} htmlFor="s-adr"><input id="s-adr" value={f.adresse} onChange={(e) => set('adresse', e.target.value)} className={inputCls} /></Field>
              <Field label={t('suppliers.city')} htmlFor="s-ville"><SmartSelect id="s-ville" options={cities} value={f.ville || null} clearable onChange={(v) => set('ville', v === null ? '' : String(v))} onCreate={(x) => set('ville', x)} /></Field>
              <Field label={t('suppliers.status')} htmlFor="s-statut"><SmartSelect id="s-statut" options={statusOptions} value={f.statut} onChange={(v) => set('statut', v === null ? 'ACTIF' : String(v))} /></Field>
              <Field label={t('suppliers.payMode')} htmlFor="s-mode"><SmartSelect id="s-mode" options={modes} value={f.mode_reglement || null} clearable onChange={(v) => set('mode_reglement', v === null ? '' : String(v))} onCreate={(x) => set('mode_reglement', x)} /></Field>
              <Field label={t('suppliers.payDelay')} htmlFor="s-delai"><SmartSelect id="s-delai" options={delays} value={f.delai} clearable onChange={(v) => set('delai', v === null ? null : Number(v))} /></Field>
              <Field label={t('suppliers.vat')} htmlFor="s-tva"><input id="s-tva" inputMode="decimal" value={f.tva} onChange={(e) => set('tva', e.target.value)} className={`${inputCls} num`} /></Field>
              <label className="flex items-center gap-2 self-end pb-2"><input type="checkbox" checked={f.retenue} onChange={(e) => set('retenue', e.target.checked)} />{t('suppliers.withholding')}</label>
              {f.retenue && <Field label={t('suppliers.withholdingNature')} htmlFor="s-nat">
                <select id="s-nat" value={f.nature} onChange={(e) => set('nature', e.target.value)} className={inputCls}>
                  <option value="">{t('suppliers.nature.ACHATS')}</option>
                  {NATURES_RETENUE.filter((n) => n !== 'ACHATS').map((n) => <option key={n} value={n}>{t(`suppliers.nature.${n}`)}</option>)}
                </select>
              </Field>}
              {f.retenue && <Field label={t('suppliers.withholdingRate')} htmlFor="s-tr"><input id="s-tr" inputMode="decimal" placeholder={t('suppliers.withholdingRateDefault')} value={f.tauxRetenue} onChange={(e) => set('tauxRetenue', e.target.value)} className={`${inputCls} num`} /></Field>}
              <Field label={t('suppliers.notes')} htmlFor="s-notes" className="sm:col-span-2"><textarea id="s-notes" rows={3} value={f.notes} onChange={(e) => set('notes', e.target.value)} className={inputCls} /></Field>
              </fieldset>
            </form>
            {err && <p role="alert" className="mt-4 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
            {current && (
              <section className="mt-8 border-t border-line pt-4">
                {!asking ? <button type="button" onClick={() => setAsking(true)} className="rounded-md border border-line px-3 py-2 text-danger hover:bg-danger-bg">{t('suppliers.delete')}</button> : (
                  <div className="space-y-3">
                    <p>{t('suppliers.deleteAsk')}</p>
                    {forceable && <p className="text-sm text-muted">{t('suppliers.forceHint')}</p>}
                    <div className="flex gap-2">
                      <button type="button" className="rounded-md border border-line px-3 py-2 hover:bg-surface-3" onClick={() => setAsking(false)}>{t('common.cancel')}</button>
                      {!forceable && <button type="button" className="rounded-md bg-danger px-3 py-2 font-semibold text-bg" onClick={() => remove(false)}>{t('suppliers.confirmDelete')}</button>}
                      {forceable && <button type="button" className="rounded-md bg-danger px-3 py-2 font-semibold text-bg" onClick={() => remove(true)}>{t('suppliers.forceDelete')}</button>}
                    </div>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </Drawer>
    </div>
  )
}

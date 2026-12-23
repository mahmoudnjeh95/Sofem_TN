import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { QueryError } from '../../../components/QueryState'
import { StatusBadge } from '../../../components/StatusBadge'
import { api } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { money, fmtDate } from '../../../lib/format'
import { TRS_KEYS, useBatches, useCheques, useLettres, type Batch, type Cheque, type Lettre } from './trsApi'
import { DateInput } from '../../../components/DateInput'
import { SmartSelect } from '../../../components/smart-select'
import { useComptes } from '../accounts/api'
import { useConfirm } from '../../../components/confirmContext'

const FORM = 'trs-batch-form'
const btn = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'
const alertCls = 'rounded-md bg-danger-bg px-3 py-2 text-danger'

function useRefresh() {
  const qc = useQueryClient()
  return () => { for (const k of TRS_KEYS) qc.invalidateQueries({ queryKey: [k] }) }
}

type Item = { key: string; id: number; type: 'CHEQUE' | 'LETTRE'; numero: string; montant: number; client?: string; banque?: string | null; due: string }
const inHand = (x: Cheque | Lettre) => ['A_SOUMETTRE', 'RECU'].includes(x.statut) && !x.remise_en_cours
/** A bill passed on to a supplier is not ours to cash. */
const forSupplier = (l: Lettre) => l.destination_type === 'SUPPLIER' || (l.fournisseur_id != null && l.client_id == null)
const toItem = (type: Item['type']) => (x: Cheque | Lettre): Item => ({
  key: `${type}${x.id}`, id: x.id, type, numero: x.numero, montant: Number(x.montant), banque: x.banque,
  client: x.client_name && x.client_name !== 'Inconnu' ? x.client_name : undefined, due: (x.date_echeance ?? '').slice(0, 10),
})

function NewBatchDrawer({ onOpenChange }: { onOpenChange: (o: boolean) => void }) {
  const { t, i18n } = useT()
  const refresh = useRefresh()
  const cheques = useCheques(true)
  const lettres = useLettres(true)
  const [date, setDate] = useState('')
  const [notes, setNotes] = useState('')
  const [cIds, setC] = useState<number[]>([])
  const [lIds, setL] = useState<number[]>([])
  const [err, setErr] = useState('')
  const [formErr, setFormErr] = useState('')
  const comptes = useComptes()
  const banks = (comptes.data?.comptes ?? []).filter((c) => c.type === 'BANQUE' && c.actif)
  const [picked, setPicked] = useState<number | null>(null)
  const compte = picked ?? banks.find((c) => c.par_defaut)?.id ?? (banks.length === 1 ? banks[0].id : null)
  // Soonest due first; without a due date, at the end.
  const items = [...(cheques.data ?? []).filter(inHand).map(toItem('CHEQUE')), ...(lettres.data ?? []).filter((l) => inHand(l) && !forSupplier(l)).map(toItem('LETTRE'))]
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
  const total = items.filter((i) => (i.type === 'CHEQUE' ? cIds : lIds).includes(i.id)).reduce((s, i) => s + i.montant, 0)
  const toggle = (type: 'CHEQUE' | 'LETTRE', id: number) => (type === 'CHEQUE' ? setC : setL)((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]))
  const create = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { date_soumis: date || isoToday(), devise: 'TND', cheque_ids: cIds, lettre_ids: lIds }
      if (compte) body.compte_id = compte
      if (notes.trim()) body.notes = notes.trim()
      return api('/api/tresorerie/batches', { method: 'POST', body })
    },
    onSuccess: refresh,
  })
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setFormErr('')
    if (cIds.length + lIds.length === 0) return setFormErr(t('trs.batch.pickRequired'))
    if (!compte && banks.length > 0) return setFormErr(t('trs.batch.accountRequired'))
    try { await create.mutateAsync(); onOpenChange(false) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <Drawer open onOpenChange={onOpenChange} title={t('trs.batch.new')} footer={<><button type="button" onClick={() => onOpenChange(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={create.isPending} className={btn}>{create.isPending ? t('common.saving') : t('common.save')}</button></>}>
      <form id={FORM} onSubmit={submit} className="space-y-4" noValidate>
        <Field label={t('trs.batch.date')} htmlFor="tb-date"><DateInput id="tb-date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
        {banks.length > 0 && <Field label={t('trs.batch.account')} htmlFor="tb-compte"><SmartSelect id="tb-compte" options={banks.map((c) => ({ value: c.id, label: c.nom }))} value={compte} onChange={(v) => setPicked(v === null ? null : Number(v))} /></Field>}
        {(cheques.error || lettres.error || comptes.error) && <p role="alert" className={alertCls}>{((cheques.error ?? lettres.error ?? comptes.error) as Error).message}</p>}
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-muted">{t('trs.batch.pick')}</legend>
          {items.length === 0 ? <p className="text-muted">{t('trs.batch.pickNone')}</p> : (
            <ul className="rounded-md border border-line">
              {items.map((i) => (
                <li key={i.key} className="border-b border-line last:border-0">
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-2">
                    <input type="checkbox" checked={(i.type === 'CHEQUE' ? cIds : lIds).includes(i.id)} onChange={() => toggle(i.type, i.id)} />
                    <span className="min-w-0">
                      <span className="num font-medium">{i.numero}</span> <span className="text-muted">{t(`trs.batch.type.${i.type}`)}</span>
                      <span className="block text-sm text-muted">{[i.client, i.banque, i.due ? t('trs.batch.due', { date: fmtDate(i.due) }) : t('trs.batch.noDue')].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="num ms-auto shrink-0">{money(i.montant, 'TND', i18n.language)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
        <p className="font-semibold">{t('trs.batch.total')} : <span data-testid="batch-total" className="num">{money(total, 'TND', i18n.language)}</span></p>
        <Field label={t('trs.notes')} htmlFor="tb-notes"><textarea id="tb-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field>
        {formErr && <p role="alert" className={alertCls}>{formErr}</p>}
        {err && <p role="alert" className={alertCls}>{err}</p>}
      </form>
    </Drawer>
  )
}

function BatchDrawer({ batch, onOpenChange }: { batch: Batch; onOpenChange: (o: boolean) => void }) {
  const { t, i18n } = useT()
  const refresh = useRefresh()
  const [ref, setRef] = useState('')
  const [date, setDate] = useState('')
  const [err, setErr] = useState('')
  const submitBatch = useMutation({ mutationFn: () => api(`/api/tresorerie/batches/${batch.id}/submit`, { method: 'PUT', body: { reference_banque: ref.trim(), ...(date ? { date_soumis: date } : {}) } }), onSuccess: refresh })
  const cash = useMutation({ mutationFn: () => api(`/api/tresorerie/batches/${batch.id}`, { method: 'PUT', body: { statut: 'ENCAISSE', ...(date ? { date_encaisse: date } : {}) } }), onSuccess: refresh })
  const drop = useMutation({ mutationFn: () => api(`/api/tresorerie/batches/${batch.id}`, { method: 'DELETE' }), onSuccess: refresh })
  const compte = useComptes().data?.comptes.find((c) => c.id === batch.compte_id)
  const ask = useConfirm()
  async function run(m: typeof submitBatch) {
    setErr('')
    if (m === submitBatch && !ref.trim()) return setErr(t('trs.batch.refRequired'))
    const label = t(m === submitBatch ? 'trs.batch.submit' : 'trs.batch.encaisser')
    if (!(await ask({ title: label, message: t(m === submitBatch ? 'trs.batch.submitAsk' : 'trs.batch.cashAsk', { total: money(Number(batch.montant_total), batch.devise, i18n.language) }), confirmLabel: label, tone: 'primary' }))) return
    try { await m.mutateAsync(); onOpenChange(false) } catch (x) { setErr((x as Error).message) }
  }
  async function cancel() {
    setErr('')
    if (!(await ask({ title: t('trs.batch.drop'), message: t('trs.batch.dropAsk'), confirmLabel: t('trs.batch.drop') }))) return
    try { await drop.mutateAsync(); onOpenChange(false) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <Drawer open onOpenChange={onOpenChange} title={t('trs.batch.title', { n: batch.numero })}>
      <div className="space-y-5">
        <dl className="grid grid-cols-2 gap-3">
          <div><dt className="text-sm text-muted">{t('trs.status')}</dt><dd><StatusBadge kind="trs" value={batch.statut} /></dd></div>
          <div><dt className="text-sm text-muted">{t('trs.batch.total')}</dt><dd className="num font-semibold">{money(Number(batch.montant_total), batch.devise, i18n.language)}</dd></div>
          <div><dt className="text-sm text-muted">{t('trs.batch.date')}</dt><dd className="num">{fmtDate(batch.date_soumis) || '—'}</dd></div>
          <div><dt className="text-sm text-muted">{t('trs.refBank')}</dt><dd>{batch.reference_banque || '—'}</dd></div>
          <div><dt className="text-sm text-muted">{t('trs.batch.account')}</dt><dd>{compte?.nom ?? '—'}</dd></div>
        </dl>
        {batch.statut === 'PLANIFIE' && (
          <div className="space-y-3 border-t border-line pt-5">
            <Field label={t('trs.refBank')} htmlFor="tb-ref"><input id="tb-ref" value={ref} onChange={(e) => setRef(e.target.value)} className={inputCls} /></Field>
            <Field label={t('trs.dateSoumis')} htmlFor="tb-dsub"><DateInput id="tb-dsub" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => run(submitBatch)} disabled={submitBatch.isPending || drop.isPending} className={btn}>{t('trs.batch.submit')}</button>
              <button type="button" onClick={() => void cancel()} disabled={submitBatch.isPending || drop.isPending} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg disabled:opacity-60">{t('trs.batch.drop')}</button>
            </div>
          </div>
        )}
        {batch.statut === 'SOUMIS' && (
          <div className="space-y-3 border-t border-line pt-5">
            <Field label={t('trs.dateEncaisse')} htmlFor="tb-denc"><DateInput id="tb-denc" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
            <button type="button" onClick={() => run(cash)} disabled={cash.isPending} className={btn}>{t('trs.batch.encaisser')}</button>
          </div>
        )}
        {err && <p role="alert" className={alertCls}>{err}</p>}
      </div>
    </Drawer>
  )
}

export function BatchesTab() {
  const { t, i18n } = useT()
  const q = useBatches(true)
  const [creating, setCreating] = useState(false)
  const [cur, setCur] = useState<Batch | null>(null)
  const columns: Col<Batch>[] = [
    { id: 'numero', header: t('trs.num'), accessor: (b) => b.numero, cell: (b) => <span className="num font-medium">{b.numero}</span> },
    { id: 'date', header: t('trs.batch.date'), accessor: (b) => (b.date_soumis ?? '').slice(0, 10), cell: (b) => <span className="num">{fmtDate(b.date_soumis)}</span> },
    { id: 'total', header: t('trs.batch.total'), accessor: (b) => b.montant_total, numeric: true, cell: (b) => <span className="num">{money(Number(b.montant_total), b.devise, i18n.language)}</span> },
    { id: 'ref', header: t('trs.refBank'), accessor: (b) => b.reference_banque },
    { id: 'statut', header: t('trs.status'), accessor: (b) => b.statut, cell: (b) => <StatusBadge kind="trs" value={b.statut} /> },
  ]
  if (q.error) return <QueryError error={q.error} onRetry={() => q.refetch()} />
  return (
    <>
      <DataTable id="trs-batches" rows={q.data ?? []} columns={columns} getRowId={(b) => b.id} loading={q.isLoading} exportName="tresorerie-remises" onRowClick={setCur}
        facets={[{ id: 'statut', label: t('trs.f.status'), accessor: (b) => b.statut, format: (v) => t(`status.trs.${v}`, { defaultValue: String(v) }) }]}
        actions={<button type="button" onClick={() => setCreating(true)} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('trs.batch.new')}</button>} />
      {creating && <NewBatchDrawer onOpenChange={setCreating} />}
      {cur && <BatchDrawer key={cur.id} batch={cur} onOpenChange={() => setCur(null)} />}
    </>
  )
}

import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { api } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { money, fmtDate } from '../../../lib/format'
import { useClients } from '../../../lib/queries'
import { AllocGrid } from './AllocGrid'
import { allocBody, allocTotal, type Amounts } from './alloc'
import { METHODES, NEEDS_DUE_DATE, r3, refreshPayments, useOpenInvoices, type Encaissement, type EncaissementDetail } from './paymentsApi'
import { DateInput } from '../../../components/DateInput'
import { allocate } from '../../creances/receivablesLogic'

const SET_STATUTS = ['RECU', 'ENCAISSE', 'REFUSE', 'ANNULE']
const DESTRUCTIVE = ['REFUSE', 'ANNULE']
const FORM = 'venc-enc-form'
const err = (e: unknown) => (e as Error).message

export function EncaissementsPage() {
  const { t, i18n } = useT()
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['encaissements'], queryFn: () => api<Encaissement[]>('/api/encaissements') })
  const [cur, setCur] = useState<Encaissement | null>(null)
  const [creating, setCreating] = useState(false)
  const label = (k: string) => (v: string | number) => t(`${k}.${v}`, { defaultValue: String(v) })
  const columns: Col<Encaissement>[] = [
    { id: 'numero', header: t('venc.enc.number'), accessor: (e) => e.numero, cell: (e) => <span className="num font-medium">{e.numero}</span> },
    { id: 'date', header: t('venc.date'), accessor: (e) => e.date_paiement.slice(0, 10) },
    { id: 'client', header: t('venc.client'), accessor: (e) => e.client_nom },
    { id: 'methode', header: t('venc.enc.method'), accessor: (e) => t(`venc.method.${e.methode}`, { defaultValue: e.methode }) },
    { id: 'ref', header: t('venc.enc.reference'), accessor: (e) => e.reference },
    { id: 'montant', header: t('venc.amount'), numeric: true, accessor: (e) => e.montant, cell: (e) => <span className="num">{fmt(e.montant)}</span> },
    { id: 'avance', header: t('venc.enc.advance'), numeric: true, accessor: (e) => e.montant_avance, cell: (e) => <span className="num">{fmt(e.montant_avance)}</span> },
    { id: 'rapproche', header: t('venc.enc.reconciled'), accessor: (e) => (e.rapproche ? t('venc.yes') : t('venc.no')) },
    { id: 'statut', header: t('venc.status'), accessor: (e) => e.statut, cell: (e) => <StatusBadge kind="venc" value={e.statut} /> },
  ]
  return (
    <div>
      <PageHeader title={t('nav.i.collections')} subtitle={t('venc.enc.subtitle')}
        actions={<button type="button" onClick={() => setCreating(true)} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('venc.enc.new')}</button>} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="venc-enc" rows={data ?? []} columns={columns} getRowId={(e) => e.id} loading={isLoading} onRowClick={setCur} exportName="encaissements"
          facets={[
            { id: 'statut', label: t('venc.status'), accessor: (e) => e.statut, format: label('status.venc') },
            { id: 'methode', label: t('venc.enc.method'), accessor: (e) => e.methode, format: label('venc.method') },
            { id: 'client', label: t('venc.client'), accessor: (e) => e.client_nom },
            { id: 'rapproche', label: t('venc.enc.reconciled'), accessor: (e) => (e.rapproche ? t('venc.yes') : t('venc.no')) },
          ]} />
      )}
      <Drawer open={!!cur} onOpenChange={(o) => !o && setCur(null)} title={cur ? cur.numero : ''} width="max-w-2xl">
        {cur && <EncPanel enc={cur} onGone={() => setCur(null)} />}
      </Drawer>
      <Drawer open={creating} onOpenChange={setCreating} title={t('venc.enc.new')} width="max-w-3xl"
        footer={<><button type="button" onClick={() => setCreating(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">{t('common.save')}</button></>}>
        {creating && <EncForm onDone={() => setCreating(false)} />}
      </Drawer>
    </div>
  )
}

function EncForm({ onDone }: { onDone: () => void }) {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const clients = useClients()
  const [clientId, setClientId] = useState<number | null>(null)
  const [methode, setMethode] = useState('VIREMENT')
  const [montant, setMontant] = useState('')
  const [date, setDate] = useState(isoToday())
  const [echeance, setEcheance] = useState('')
  const [reference, setReference] = useState('')
  const [banque, setBanque] = useState('')
  const [notes, setNotes] = useState('')
  const [amounts, setAmounts] = useState<Amounts>({})
  const [msg, setMsg] = useState('')
  const inv = useOpenInvoices(clientId)
  const needsDue = NEEDS_DUE_DATE.includes(methode)
  const invoices = inv.data?.factures ?? []
  const clientOptions = useMemo(() => (clients.data ?? []).map((c) => ({ value: c.id, label: c.nom })), [clients.data])
  const methodOptions = METHODES.map((v) => ({ value: v, label: t(`venc.method.${v}`) }))
  const total = r3(Number(montant.replace(',', '.')) || 0)
  // Spread over the oldest invoices first; an amount typed on a line is kept and the rest follows.
  const locked = Object.fromEntries(Object.entries(amounts).filter(([, v]) => v !== undefined)) as Record<number, number>
  const auto = allocate(total, invoices.map((f) => ({ id: f.id, reste: Math.max(0, r3(Number(f.reste) - Number(f.en_attente ?? 0))) })), locked).amounts
  const shown: Amounts = Object.fromEntries(invoices.map((f) => [f.id, amounts[f.id] !== undefined ? amounts[f.id] : auto[f.id] || undefined]))
  const alloc = allocTotal(shown)
  const save = useMutation({
    mutationFn: (confirmDup: boolean = false) => {
      const body: Record<string, unknown> = { methode, montant: total, date_paiement: date, affectations: allocBody(invoices, shown) }
      if (confirmDup) body.confirmer_doublon = true
      if (clientId) body.client_id = clientId
      if (needsDue) body.date_echeance = echeance
      if (reference.trim()) body.reference = reference.trim()
      if (banque.trim()) body.banque = banque.trim()
      if (notes.trim()) body.notes = notes.trim()
      return api('/api/encaissements', { method: 'POST', body })
    },
    onSuccess: () => refreshPayments(qc),
  })
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg('')
    if (total <= 0) return setMsg(t('venc.enc.needAmount'))
    if (needsDue && !echeance) return setMsg(t('venc.enc.needDueDate'))
    if (alloc - total > 0.0005) return setMsg(t('venc.enc.overAllocated'))
    try { await save.mutateAsync(false); onDone() } catch (x) {
      // same cheque / bill number already recorded: ask before recording it a second time
      if (/doublon/i.test(err(x)) && window.confirm(t('venc.enc.dupConfirm', { msg: err(x) }))) {
        try { await save.mutateAsync(true); onDone() } catch (y) { setMsg(err(y)) }
        return
      }
      setMsg(err(x))
    }
  }
  return (
    <form id={FORM} onSubmit={submit} noValidate className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('venc.client')} htmlFor="en-client"><SmartSelect id="en-client" options={clientOptions} value={clientId} loading={clients.isLoading} clearable onChange={(v) => { setClientId(v === null ? null : Number(v)); setAmounts({}) }} /></Field>
        <Field label={t('venc.enc.method')} htmlFor="en-methode"><SmartSelect id="en-methode" options={methodOptions} value={methode} onChange={(v) => setMethode(v === null ? 'VIREMENT' : String(v))} /></Field>
        <Field label={t('venc.amount')} htmlFor="en-montant"><input id="en-montant" inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value)} className={inputCls} /></Field>
        <Field label={t('venc.date')} htmlFor="en-date"><DateInput id="en-date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
        {needsDue && <Field label={t('venc.enc.instrumentDue')} htmlFor="en-due"><DateInput id="en-due" value={echeance} onChange={(e) => setEcheance(e.target.value)} className={inputCls} /></Field>}
        <Field label={t('venc.enc.reference')} htmlFor="en-ref"><input id="en-ref" value={reference} onChange={(e) => setReference(e.target.value)} className={inputCls} /></Field>
        <Field label={t('venc.bank')} htmlFor="en-banque"><input id="en-banque" value={banque} onChange={(e) => setBanque(e.target.value)} className={inputCls} /></Field>
        <Field label={t('venc.notes')} htmlFor="en-notes" className="sm:col-span-2"><input id="en-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field>
      </div>
      {clientId && (
        <section>
          <h3 className="mb-2 font-semibold">{t('venc.enc.allocation')}</h3>
          {inv.isLoading ? <p className="text-muted">{t('common.loading')}</p> : invoices.length === 0 ? <p className="text-muted">{t('venc.noOpenInvoices')}</p> : <AllocGrid invoices={invoices} amounts={shown} onChange={(next) => setAmounts((cur) => {
            const changed = Object.entries(next).filter(([id, v]) => v !== shown[Number(id)])
            return { ...cur, ...Object.fromEntries(changed.map(([id, v]) => [id, v ?? 0])) }
          })} />}
          <p className="mt-1 text-sm text-muted">{t('receivables.allocatedAuto')}</p>
          <p className="mt-2 text-sm text-muted">{t('venc.enc.advanceLeft')} : <span className="num font-medium text-fg">{money(r3(total - alloc), 'TND', i18n.language)}</span></p>
        </section>
      )}
      {msg && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{msg}</p>}
    </form>
  )
}

function EncPanel({ enc, onGone }: { enc: Encaissement; onGone: () => void }) {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const detail = useQuery({ queryKey: ['encaissements', enc.id], queryFn: () => api<EncaissementDetail>(`/api/encaissements/${enc.id}`) })
  const e = detail.data ?? enc
  const [msg, setMsg] = useState('')
  const [statut, setStatut] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'statut' | 'delete' | null>(null)
  const [reason, setReason] = useState('')
  const refresh = () => refreshPayments(qc)
  const run = async (fn: () => Promise<unknown>, after?: () => void) => { setMsg(''); try { await fn(); refresh(); if (after) after(); else void detail.refetch() } catch (x) { setMsg(err(x)) } }
  const setStatus = useMutation({ mutationFn: (s: string) => api(`/api/encaissements/${enc.id}/statut`, { method: 'PUT', body: { statut: s } }) })
  const reconcile = useMutation({ mutationFn: (v: boolean) => api(`/api/encaissements/${enc.id}/rapprocher`, { method: 'PUT', body: { rapproche: v } }) })
  const del = useMutation({ mutationFn: () => api(`/api/encaissements/${enc.id}`, { method: 'DELETE', params: { reason: reason.trim() } }) })
  const statusOptions = SET_STATUTS.map((v) => ({ value: v, label: t(`status.venc.${v}`) }))
  const applyStatus = () => {
    if (!statut) return
    if (DESTRUCTIVE.includes(statut) && confirm !== 'statut') return setConfirm('statut')
    setConfirm(null)
    run(() => setStatus.mutateAsync(statut), () => { setStatut(null); detail.refetch() })
  }
  const closed = e.statut === 'ANNULE' || e.statut === 'REFUSE'
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge kind="venc" value={e.statut} />
        <span className="text-muted">{e.client_nom}</span>
        <span>{t(`venc.method.${e.methode}`, { defaultValue: e.methode })}</span>
        {e.reference && <span className="num text-muted">{e.reference}</span>}
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {([['venc.date', fmtDate(e.date_paiement)], ['venc.amount', fmt(e.montant)], ['venc.allocated', fmt(e.montant_affecte)], ['venc.enc.refunded', fmt(detail.data?.montant_rembourse ?? 0)], ['venc.enc.advance', fmt(e.montant_avance)]] as const).map(([k, v]) => (
          <div key={k}><dt className="text-sm text-muted">{t(k)}</dt><dd className="num font-medium">{v}</dd></div>
        ))}
      </dl>
      <p className="text-sm">
        <span className="text-muted">{t('venc.enc.reconciled')} : </span>{e.rapproche ? `${t('venc.yes')} (${fmtDate(e.date_rapprochement)})` : t('venc.no')}
        {e.date_echeance && <span className="ms-4 text-muted">{t('venc.dueDate')} : {fmtDate(e.date_echeance)}</span>}
      </p>
      {detail.error && <QueryError error={detail.error} onRetry={() => detail.refetch()} />}
      {detail.data && (
        <section>
          <h3 className="mb-2 font-semibold">{t('venc.enc.allocations')}</h3>
          {detail.data.affectations.length === 0 ? <p className="text-muted">{t('venc.enc.noAllocations')}</p> : (
            <ul>{detail.data.affectations.map((a) => <li key={a.id} className="flex justify-between border-t border-line py-1.5"><span className="num">{a.facture_numero}</span><span className="num">{fmt(a.montant_affecte)}</span></li>)}</ul>
          )}
        </section>
      )}
      {msg && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{msg}</p>}
      <section className="space-y-3 border-t border-line pt-5">
        <h3 className="font-semibold">{t('venc.enc.changeStatus')}</h3>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('venc.status')} htmlFor="en-statut" className="w-56"><SmartSelect id="en-statut" options={statusOptions} value={statut} clearable onChange={(v) => { setStatut(v === null ? null : String(v)); setConfirm(null) }} /></Field>
          <button type="button" onClick={applyStatus} disabled={!statut || setStatus.isPending} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent disabled:opacity-60">{t('venc.enc.apply')}</button>
        </div>
        {confirm === 'statut' && statut && (
          <div className="space-y-2 rounded-md border border-danger p-3">
            <p className="font-medium">{t('venc.enc.statusConfirm', { status: t(`status.venc.${statut}`) })}</p>
            <div className="flex gap-3">
              <button type="button" onClick={applyStatus} className="rounded-md bg-danger px-4 py-2 font-semibold text-on-accent">{t('venc.confirm')}</button>
              <button type="button" onClick={() => setConfirm(null)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
            </div>
          </div>
        )}
        <button type="button" onClick={() => run(() => reconcile.mutateAsync(!e.rapproche))} disabled={reconcile.isPending} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent disabled:opacity-60">{e.rapproche ? t('venc.enc.unreconcile') : t('venc.enc.reconcile')}</button>
      </section>
      {!closed && e.montant_avance > 0.0005 && e.client_id && <AdvancePanel enc={e} onDone={() => { refresh(); detail.refetch() }} />}
      <section className="border-t border-line pt-5">
        {confirm !== 'delete' ? <button type="button" onClick={() => setConfirm('delete')} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('venc.enc.delete')}</button> : (
          <div className="space-y-3">
            <p className="font-medium">{t('venc.enc.deleteConfirm', { numero: e.numero })}</p>
            <Field label={t('venc.enc.deleteReason')} htmlFor="en-reason"><input id="en-reason" value={reason} onChange={(x) => setReason(x.target.value)} className={inputCls} /></Field>
            <div className="flex gap-3">
              <button type="button" onClick={() => run(() => del.mutateAsync(), onGone)} disabled={del.isPending} className="rounded-md bg-danger px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('venc.enc.deleteOk')}</button>
              <button type="button" onClick={() => setConfirm(null)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

function AdvancePanel({ enc, onDone }: { enc: Encaissement; onDone: () => void }) {
  const { t, i18n } = useT()
  const inv = useOpenInvoices(enc.client_id ?? null)
  const [amounts, setAmounts] = useState<Amounts>({})
  const [msg, setMsg] = useState('')
  // An invoice already covered by a payment waiting to be cashed (cheque, traite) is not offered again
  const invoices = (inv.data?.factures ?? [])
    .map((f) => ({ ...f, reste: r3(Number(f.reste) - Number(f.en_attente ?? 0)) }))
    .filter((f) => f.reste > 0.0005)
  const run = useMutation({ mutationFn: () => api(`/api/encaissements/${enc.id}/affecter`, { method: 'POST', body: { affectations: allocBody(invoices, amounts) } }) })
  async function go() {
    setMsg('')
    const tot = allocTotal(amounts)
    if (tot <= 0) return setMsg(t('venc.enc.needAllocation'))
    if (tot - enc.montant_avance > 0.0005) return setMsg(t('venc.enc.overAdvance', { max: money(enc.montant_avance, 'TND', i18n.language) }))
    try { await run.mutateAsync(); setAmounts({}); onDone() } catch (x) { setMsg(err(x)) }
  }
  return (
    <section className="space-y-3 border-t border-line pt-5">
      <h3 className="font-semibold">{t('venc.enc.allocateAdvance')}</h3>
      {inv.isLoading ? <p className="text-muted">{t('common.loading')}</p> : invoices.length === 0 ? <p className="text-muted">{t('venc.noOpenInvoices')}</p> : <AllocGrid invoices={invoices} amounts={amounts} onChange={setAmounts} />}
      {msg && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{msg}</p>}
      <button type="button" onClick={go} disabled={run.isPending || invoices.length === 0} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent disabled:opacity-60">{t('venc.enc.allocateOk')}</button>
    </section>
  )
}

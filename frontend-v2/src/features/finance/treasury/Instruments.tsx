import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { api } from '../../../lib/api'
import { money } from '../../../lib/format'
import { useClients, useFournisseurs } from '../../../lib/queries'
import { INSTRUMENT_STATUSES, TRS_KEYS, useCheques, useEspeces, useLettres, type Cheque, type Espece, type Lettre } from './trsApi'

const FORM = 'trs-inst-form'
const btn = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'
const addBtn = 'inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover'
const alertCls = 'rounded-md bg-danger-bg px-3 py-2 text-danger'

function useRefresh() {
  const qc = useQueryClient()
  return () => { for (const k of TRS_KEYS) qc.invalidateQueries({ queryKey: [k] }) }
}

function Footer({ onCancel, pending }: { onCancel: () => void; pending: boolean }) {
  const { t } = useT()
  return <><button type="button" onClick={onCancel} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={pending} className={btn}>{pending ? t('common.saving') : t('common.save')}</button></>
}

/** In-page two-step deletion with an optional reason sent as the `reason` query parameter. */
function DeleteBlock({ path, label, confirm, onDone }: { path: string; label: string; confirm: string; onDone: () => void }) {
  const { t } = useT()
  const [step, setStep] = useState(false)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const del = useMutation({ mutationFn: () => api(path, { method: 'DELETE', params: { reason: reason.trim() } }) })
  async function run() { setErr(''); try { await del.mutateAsync(); onDone() } catch (x) { setErr((x as Error).message) } }
  return (
    <section className="border-t border-line pt-5">
      {!step ? <button type="button" onClick={() => setStep(true)} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{label}</button> : (
        <div className="space-y-3">
          <p className="font-medium">{confirm}</p>
          <Field label={t('trs.reason')} htmlFor="trs-reason"><input id="trs-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>
          {err && <p role="alert" className={alertCls}>{err}</p>}
          <button type="button" onClick={run} disabled={del.isPending} className="rounded-md bg-danger px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('trs.deleteOk')}</button>
        </div>
      )}
    </section>
  )
}

type F = { numero: string; banque: string; montant: string; date: string; client: number | null; notes: string; destType: string; fournisseur: number | null; statut: string; dSoumis: string; dEncaisse: string; ref: string }
const emptyF = (): F => ({ numero: '', banque: '', montant: '', date: '', client: null, notes: '', destType: 'BANK', fournisseur: null, statut: 'RECU', dSoumis: '', dEncaisse: '', ref: '' })
const fromRow = (r: Cheque | Lettre): F => ({ ...emptyF(), numero: r.numero, banque: r.banque ?? '', montant: String(r.montant), date: (r.date_recu ?? '').slice(0, 10), client: r.client_id ?? null, notes: r.notes ?? '', statut: r.statut, dSoumis: (r.date_soumis ?? '').slice(0, 10), dEncaisse: (r.date_encaisse ?? '').slice(0, 10), ref: r.reference_banque ?? '', destType: (r as Lettre).destination_type ?? 'BANK', fournisseur: (r as Lettre).fournisseur_id ?? null })

/** Create / edit drawer shared by cheques and bills of exchange. Editing only changes status, dates, reference and notes (what the API accepts). */
function InstrumentDrawer({ kind, cur, open, onOpenChange, manager }: { kind: 'cheque' | 'lettre'; cur: Cheque | Lettre | null; open: boolean; onOpenChange: (o: boolean) => void; manager: boolean }) {
  const { t } = useT()
  const refresh = useRefresh()
  const clients = useClients()
  const fournisseurs = useFournisseurs()
  const [f, setF] = useState<F>(() => (cur ? fromRow(cur) : emptyF()))
  const [err, setErr] = useState('')
  const [formErr, setFormErr] = useState('')
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const base = kind === 'cheque' ? '/api/tresorerie/cheques' : '/api/tresorerie/lettres-change'
  const clientOpts = (clients.data ?? []).map((c) => ({ value: c.id, label: c.nom }))
  const supplierOpts = (fournisseurs.data ?? []).map((s) => ({ value: s.id, label: s.nom }))
  const statusOpts = INSTRUMENT_STATUSES.map((v) => ({ value: v, label: t(`status.trs.${v}`) }))
  const destOpts = ['BANK', 'SUPPLIER'].map((v) => ({ value: v, label: t(`trs.lettre.dest.${v}`) }))

  const save = useMutation({
    mutationFn: () => {
      if (cur) return api(`${base}/${cur.id}`, { method: 'PUT', body: { statut: f.statut, date_soumis: f.dSoumis || null, date_encaisse: f.dEncaisse || null, reference_banque: f.ref.trim() || null, notes: f.notes.trim() || null } })
      const body: Record<string, unknown> = { numero: f.numero.trim(), montant: Number(f.montant), devise: 'TND', date_recu: f.date, statut: 'RECU' }
      if (f.banque.trim()) body.banque = f.banque.trim()
      if (f.client != null) body.client_id = f.client
      if (f.notes.trim()) body.notes = f.notes.trim()
      if (kind === 'lettre') {
        body.destination_type = f.destType
        if (f.destType === 'SUPPLIER') { body.destination_name = supplierOpts.find((o) => o.value === f.fournisseur)?.label; body.fournisseur_id = f.fournisseur }
      }
      return api(base, { method: 'POST', body })
    },
    onSuccess: refresh,
  })
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setFormErr('')
    if (!cur) {
      if (!f.numero.trim() || !(Number(f.montant) > 0) || !f.date) return setFormErr(t('trs.required'))
      if (kind === 'lettre' && f.destType === 'SUPPLIER' && f.fournisseur == null) return setFormErr(t('trs.lettre.supplierRequired'))
    }
    try { await save.mutateAsync(); onOpenChange(false) } catch (x) { setErr((x as Error).message) }
  }
  const title = cur ? t(kind === 'cheque' ? 'trs.cheque.title' : 'trs.lettre.title', { n: cur.numero }) : t(kind === 'cheque' ? 'trs.cheque.new' : 'trs.lettre.new')
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={title} width="max-w-2xl" footer={<Footer onCancel={() => onOpenChange(false)} pending={save.isPending} />}>
      <div className="space-y-8">
        <form id={FORM} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
          {cur ? (
            <>
              <p className="text-muted sm:col-span-2">{cur.numero} · {cur.banque || '—'} · <span className="num">{money(cur.montant, cur.devise)}</span></p>
              <p className="text-sm text-muted sm:col-span-2">{t('trs.edit.hint')}</p>
              <Field label={t('trs.status')} htmlFor="ti-statut"><SmartSelect id="ti-statut" options={statusOpts} value={f.statut} onChange={(v) => set('statut', v === null ? 'RECU' : String(v))} /></Field>
              <Field label={t('trs.refBank')} htmlFor="ti-ref"><input id="ti-ref" value={f.ref} onChange={(e) => set('ref', e.target.value)} className={inputCls} /></Field>
              <Field label={t('trs.dateSoumis')} htmlFor="ti-dsoumis"><input id="ti-dsoumis" type="date" value={f.dSoumis} onChange={(e) => set('dSoumis', e.target.value)} className={inputCls} /></Field>
              <Field label={t('trs.dateEncaisse')} htmlFor="ti-dencaisse"><input id="ti-dencaisse" type="date" value={f.dEncaisse} onChange={(e) => set('dEncaisse', e.target.value)} className={inputCls} /></Field>
            </>
          ) : (
            <>
              <Field label={t('trs.num')} htmlFor="ti-num"><input id="ti-num" value={f.numero} onChange={(e) => set('numero', e.target.value)} className={inputCls} autoFocus /></Field>
              <Field label={t('trs.bank')} htmlFor="ti-banque"><input id="ti-banque" value={f.banque} onChange={(e) => set('banque', e.target.value)} className={inputCls} /></Field>
              <Field label={t('trs.amount')} htmlFor="ti-montant"><input id="ti-montant" type="number" step="0.001" min="0" value={f.montant} onChange={(e) => set('montant', e.target.value)} className={inputCls} /></Field>
              <Field label={t('trs.dateRecu')} htmlFor="ti-date"><input id="ti-date" type="date" value={f.date} onChange={(e) => set('date', e.target.value)} className={inputCls} /></Field>
              <Field label={t('trs.client')} htmlFor="ti-client"><SmartSelect id="ti-client" options={clientOpts} value={f.client} loading={clients.isLoading} clearable onChange={(v) => set('client', v === null ? null : Number(v))} /></Field>
              {kind === 'lettre' && (
                <>
                  <Field label={t('trs.lettre.dest')} htmlFor="ti-dest"><SmartSelect id="ti-dest" options={destOpts} value={f.destType} onChange={(v) => set('destType', v === null ? 'BANK' : String(v))} /></Field>
                  {f.destType === 'SUPPLIER' && <Field label={t('trs.supplier')} htmlFor="ti-supplier"><SmartSelect id="ti-supplier" options={supplierOpts} value={f.fournisseur} loading={fournisseurs.isLoading} onChange={(v) => set('fournisseur', v === null ? null : Number(v))} /></Field>}
                </>
              )}
            </>
          )}
          <Field label={t('trs.notes')} htmlFor="ti-notes" className="sm:col-span-2"><textarea id="ti-notes" rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} className={inputCls} /></Field>
          {formErr && <p role="alert" className={`${alertCls} sm:col-span-2`}>{formErr}</p>}
          {err && <p role="alert" className={`${alertCls} sm:col-span-2`}>{err}</p>}
        </form>
        {cur && manager && <DeleteBlock path={`${base}/${cur.id}`} label={t(kind === 'cheque' ? 'trs.cheque.delete' : 'trs.lettre.delete')} confirm={t(kind === 'cheque' ? 'trs.cheque.deleteConfirm' : 'trs.lettre.deleteConfirm')} onDone={() => { refresh(); onOpenChange(false) }} />}
      </div>
    </Drawer>
  )
}

function useMoney() {
  const { i18n } = useT()
  return (n: number, cur = 'TND') => money(Number(n) || 0, cur, i18n.language)
}

function InstrumentTab<T extends Cheque | Lettre>({ kind, rows, loading, error, retry, manager }: { kind: 'cheque' | 'lettre'; rows: T[]; loading: boolean; error: unknown; retry: () => void; manager: boolean }) {
  const { t } = useT()
  const fmt = useMoney()
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState<T | null>(null)
  const [key, setKey] = useState(0)
  const show = (r: T | null) => { setCur(r); setKey((k) => k + 1); setOpen(true) }
  const counterparty = (r: T) => (kind === 'lettre' ? [r.client_name, (r as Lettre).fournisseur_name].filter((x) => x && x !== 'Inconnu').join(' / ') : r.client_name) ?? ''
  const columns: Col<T>[] = [
    { id: 'numero', header: t('trs.num'), accessor: (r) => r.numero, cell: (r) => <span className="num font-medium">{r.numero}</span> },
    { id: 'banque', header: t('trs.bank'), accessor: (r) => r.banque },
    { id: 'tiers', header: kind === 'cheque' ? t('trs.client') : `${t('trs.client')} / ${t('trs.supplier')}`, accessor: (r) => counterparty(r) },
    { id: 'montant', header: t('trs.amount'), accessor: (r) => r.montant, numeric: true, cell: (r) => <span className="num">{fmt(r.montant, r.devise)}</span> },
    { id: 'date', header: t('trs.dateRecu'), accessor: (r) => (r.date_recu ?? '').slice(0, 10), cell: (r) => <span className="num">{(r.date_recu ?? '').slice(0, 10)}</span> },
    { id: 'statut', header: t('trs.status'), accessor: (r) => r.statut, cell: (r) => <StatusBadge kind="trs" value={r.statut} /> },
  ]
  if (error) return <QueryError error={error} onRetry={retry} />
  return (
    <>
      <DataTable id={`trs-${kind}`} rows={rows} columns={columns} getRowId={(r) => r.id} loading={loading} exportName={`tresorerie-${kind}`} onRowClick={manager ? show : undefined}
        facets={[{ id: 'statut', label: t('trs.f.status'), accessor: (r) => r.statut, format: (v) => t(`status.trs.${v}`, { defaultValue: String(v) }) }]}
        actions={<button type="button" onClick={() => show(null)} className={addBtn}><Plus size={16} aria-hidden />{t(kind === 'cheque' ? 'trs.cheque.new' : 'trs.lettre.new')}</button>} />
      {open && <InstrumentDrawer key={key} kind={kind} cur={cur} open={open} onOpenChange={setOpen} manager={manager} />}
    </>
  )
}

export function ChequesTab({ manager }: { manager: boolean }) {
  const q = useCheques(true)
  return <InstrumentTab kind="cheque" rows={q.data ?? []} loading={q.isLoading} error={q.error} retry={() => q.refetch()} manager={manager} />
}
export function LettresTab() {
  const q = useLettres(true)
  return <InstrumentTab kind="lettre" rows={q.data ?? []} loading={q.isLoading} error={q.error} retry={() => q.refetch()} manager />
}

function EspeceDrawer({ cur, open, onOpenChange }: { cur: Espece | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useT()
  const fmt = useMoney()
  const refresh = useRefresh()
  const clients = useClients()
  const [montant, setMontant] = useState('')
  const [date, setDate] = useState('')
  const [client, setClient] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const [err, setErr] = useState('')
  const [formErr, setFormErr] = useState('')
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { montant: Number(montant), devise: 'TND' }
      if (date) body.date_recu = date
      if (client != null) body.client_id = client
      if (notes.trim()) body.notes = notes.trim()
      return api('/api/tresorerie/especes', { method: 'POST', body })
    },
    onSuccess: refresh,
  })
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setFormErr('')
    if (!(Number(montant) > 0)) return setFormErr(t('trs.espece.invalid'))
    try { await save.mutateAsync(); onOpenChange(false) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={cur ? t('trs.espece.title', { n: cur.numero }) : t('trs.espece.new')} footer={cur ? undefined : <Footer onCancel={() => onOpenChange(false)} pending={save.isPending} />}>
      {cur ? (
        <div className="space-y-6">
          <dl className="grid grid-cols-2 gap-3">
            <div><dt className="text-sm text-muted">{t('trs.amount')}</dt><dd className="num font-semibold">{fmt(cur.montant, cur.devise)}</dd></div>
            <div><dt className="text-sm text-muted">{t('trs.dateRecu')}</dt><dd className="num">{(cur.date_recu ?? '').slice(0, 10)}</dd></div>
            <div><dt className="text-sm text-muted">{t('trs.client')}</dt><dd>{cur.client_nom || '—'}</dd></div>
            <div><dt className="text-sm text-muted">{t('trs.invoice')}</dt><dd className="num">{cur.facture_numero || '—'}</dd></div>
          </dl>
          <DeleteBlock path={`/api/tresorerie/especes/${cur.id}`} label={t('trs.espece.delete')} confirm={t('trs.espece.deleteConfirm')} onDone={() => { refresh(); onOpenChange(false) }} />
        </div>
      ) : (
        <form id={FORM} onSubmit={submit} className="grid gap-4" noValidate>
          <Field label={t('trs.amount')} htmlFor="te-montant"><input id="te-montant" type="number" step="0.001" min="0" value={montant} onChange={(e) => setMontant(e.target.value)} className={inputCls} autoFocus /></Field>
          <Field label={t('trs.dateRecu')} htmlFor="te-date"><input id="te-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
          <Field label={t('trs.client')} htmlFor="te-client"><SmartSelect id="te-client" options={(clients.data ?? []).map((c) => ({ value: c.id, label: c.nom }))} value={client} loading={clients.isLoading} clearable onChange={(v) => setClient(v === null ? null : Number(v))} /></Field>
          <Field label={t('trs.notes')} htmlFor="te-notes"><textarea id="te-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field>
          {formErr && <p role="alert" className={alertCls}>{formErr}</p>}
          {err && <p role="alert" className={alertCls}>{err}</p>}
        </form>
      )}
    </Drawer>
  )
}

export function EspecesTab() {
  const { t } = useT()
  const fmt = useMoney()
  const q = useEspeces(true)
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState<Espece | null>(null)
  const [key, setKey] = useState(0)
  const show = (r: Espece | null) => { setCur(r); setKey((k) => k + 1); setOpen(true) }
  const columns: Col<Espece>[] = [
    { id: 'numero', header: t('trs.num'), accessor: (r) => r.numero, cell: (r) => <span className="num font-medium">{r.numero}</span> },
    { id: 'client', header: t('trs.client'), accessor: (r) => r.client_nom },
    { id: 'facture', header: t('trs.invoice'), accessor: (r) => r.facture_numero },
    { id: 'montant', header: t('trs.amount'), accessor: (r) => r.montant, numeric: true, cell: (r) => <span className="num">{fmt(r.montant, r.devise)}</span> },
    { id: 'date', header: t('trs.dateRecu'), accessor: (r) => (r.date_recu ?? '').slice(0, 10), cell: (r) => <span className="num">{(r.date_recu ?? '').slice(0, 10)}</span> },
  ]
  if (q.error) return <QueryError error={q.error} onRetry={() => q.refetch()} />
  return (
    <>
      <DataTable id="trs-especes" rows={q.data ?? []} columns={columns} getRowId={(r) => r.id} loading={q.isLoading} exportName="tresorerie-especes" onRowClick={show}
        facets={[{ id: 'client', label: t('trs.f.client'), accessor: (r) => r.client_nom }]}
        actions={<button type="button" onClick={() => show(null)} className={addBtn}><Plus size={16} aria-hidden />{t('trs.espece.new')}</button>} />
      {open && <EspeceDrawer key={key} cur={cur} open={open} onOpenChange={setOpen} />}
    </>
  )
}

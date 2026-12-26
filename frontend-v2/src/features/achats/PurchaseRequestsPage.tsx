import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Flash } from '../../components/Flash'
import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { Drawer } from '../../components/Drawer'
import { AutoInput, Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { SmartSelect } from '../../components/smart-select'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { api, ApiError, getSession } from '../../lib/api'
import { useQueryClient } from '@tanstack/react-query'
import { useRowSelection } from '../devis/rowSelect'
import { optionsFrom } from '../../lib/options'
import { useFournisseurs, useMateriaux } from '../../lib/queries'
import { StatusBadge } from '../../components/StatusBadge'
import { useConfirm } from '../../components/confirmContext'
import { useCancelDA, useCreateDA, useDAList, useUpdateDA, type DA } from './achatsApi'

const FORM = 'pr-form'
const UNITS = ['pcs', 'kg', 'm', 'm²', 'm³', 'L', 'boîte', 'rouleau']
const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'
const CLOSED = ['RECEIVED', 'RECU', 'ANNULE', 'CANCELLED', 'REJECTED']
const OPEN = ['PENDING', 'DRAFT']

export function PurchaseRequestsPage() {
  const { t, i18n } = useT()
  const { data, isLoading, error, refetch } = useDAList()
  const matQ = useMateriaux()
  const { data: fournisseurs = [] } = useFournisseurs()
  const create = useCreateDA()
  const [mode, setMode] = useState<'new' | 'view' | null>(null)
  const [opened, setCurrent] = useState<DA | null>(null)
  // Always as the list has it: after an approval the panel must not go on offering to reject the request
  const current = opened && (data?.find((d) => d.id === opened.id) ?? opened)
  const update = useUpdateDA(current?.id ?? 0)
  const cancel = useCancelDA(current?.id ?? 0)
  const ask = useConfirm()
  const [f, setF] = useState({ materiau: null as number | null, description: '', descAuto: false, objet: '', qty: '', unite: 'pcs', urgence: 'NORMAL', notes: '' })
  const [err, setErr] = useState('')
  const [fieldErr, setFieldErr] = useState('')
  const [msg, setMsg] = useState('')
  const [pageMsg, setPageMsg] = useState('')
  const [needSupplier, setNeedSupplier] = useState(false)
  const [supplier, setSupplier] = useState<number | null>(null)
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }))
  const statusLabel = (v: string | number) => (i18n.exists(`status.da.${v}`) ? t(`status.da.${v}`) : String(v))
  const urgencyLabel = (v: string | number) => (i18n.exists(`pr.urgency.${v}`) ? t(`pr.urgency.${v}`) : String(v))

  const materiaux = useMemo(() => matQ.data ?? [], [matQ.data])
  const itemOptions = useMemo(() => materiaux.map((m) => ({ value: m.id, label: m.nom, hint: m.code ?? undefined, group: m.categorie ?? undefined, keywords: [m.code ?? ''] })), [materiaux])
  const units = useMemo(() => optionsFrom([...materiaux.map((m) => m.unite), ...(data ?? []).map((d) => d.unite)], [...UNITS, ...(f.unite ? [f.unite] : [])]), [materiaux, data, f.unite])
  const supplierOptions = fournisseurs.filter((x) => x.statut !== 'INACTIF').map((x) => ({ value: x.id, label: x.nom, hint: x.code }))
  const urgencyOptions = ['NORMAL', 'URGENT'].map((v) => ({ value: v, label: urgencyLabel(v) }))

  const nav = useNavigate()
  const qc = useQueryClient()
  const sel = useRowSelection<DA>((d) => d.id, (d) => t('bulk.select', { numero: d.da_numero ?? d.numero }), t('bulk.selectCol'))
  const picked = (data ?? []).filter((d) => sel.ids.includes(d.id))
  // Same rules as the server (routes/achats/roles.py): the workshop chief asks, others decide; several at once: not the warehouse
  const role = (getSession()?.role ?? '').toUpperCase()
  const canDecide = role !== 'CHEF_ATELIER'
  const canBulkApprove = !['CHEF_ATELIER', 'WAREHOUSE_MANAGER'].includes(role)
  const waiting = picked.filter((d) => OPEN.includes(d.statut))
  const askable = picked.filter((d) => !CLOSED.includes(d.statut) && !d.bc?.bc_numero)
  const asRfqLine = (d: DA) => ({ da_id: d.id, materiau_id: d.materiau_id ?? null, description: d.description ?? d.materiau_nom ?? '', quantite: Number(d.quantite), unite: d.unite ?? 'pcs', objet: d.objet ?? d.da_numero ?? d.numero ?? '' })
  const [bulkNote, setBulkNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  async function approveAll() {
    if (!(await ask({ title: t('pr.approve'), message: t('pr.bulk.ask', { n: waiting.length }), confirmLabel: t('pr.approve'), tone: 'primary' }))) return
    setBusy(true); setBulkNote(null)
    // One order per supplier; a request without a supplier is refused and named.
    let res: { id: number; ok: boolean; error?: string; bc_numero?: string }[]
    try {
      res = (await api<{ results: typeof res }>('/api/achats/da/bulk-approve', { method: 'POST', body: { ids: waiting.map((d) => d.id), grouper: true } })).results
    } catch (x) { setBusy(false); setBulkNote({ ok: false, text: (x as Error).message }); return }
    const r = { ok: res.filter((x) => x.ok).length, errors: res.filter((x) => !x.ok).map((x) => ({ id: x.id, error: x.error ?? '' })) }
    const orders = [...new Set(res.flatMap((x) => (x.bc_numero ? [x.bc_numero] : [])))].join(', ')
    sel.clear(); setBusy(false)
    void qc.invalidateQueries({ queryKey: ['da'] })
    const numero = (id: number) => { const d = waiting.find((x) => x.id === id); return d?.da_numero ?? d?.numero ?? '' }
    setBulkNote(r.errors.length ? { ok: false, text: t('bulk.refusals', { ok: r.ok, failed: r.errors.length, details: r.errors.map((e) => t('bulk.rowRefused', { numero: numero(e.id), error: e.error })).join(' · ') }) } : { ok: true, text: orders ? t('pr.bulk.doneOrders', { n: r.ok, orders }) : t('pr.bulk.done', { n: r.ok }) })
  }

  // The supplier the order will go to (chosen on the request, else the material's main one), as the server says.
  const supplierOf = (d: DA) => d.fournisseur_nom ?? materiaux.find((m) => m.id === d.materiau_id)?.fournisseur ?? ''
  const columns: Col<DA>[] = [
    sel.column,
    { id: 'numero', header: t('pr.number'), accessor: (d) => d.da_numero ?? d.numero, cell: (d) => <span className="num font-medium">{d.da_numero ?? d.numero}</span> },
    { id: 'desc', header: t('pr.description'), accessor: (d) => d.materiau_nom ?? d.description },
    { id: 'supplier', header: t('pr.supplier'), accessor: supplierOf },
    { id: 'qty', header: t('pr.qty'), numeric: true, accessor: (d) => Number(d.quantite), cell: (d) => `${d.quantite} ${d.unite ?? ''}` },
    { id: 'urg', header: t('pr.urgency'), accessor: (d) => d.urgence, cell: (d) => <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${d.urgence === 'URGENT' ? 'bg-danger-bg text-danger' : 'bg-surface-3 text-muted'}`}>{urgencyLabel(d.urgence)}</span> },
    { id: 'dem', header: t('pr.requester'), accessor: (d) => d.demandeur_nom },
    { id: 'bc', header: t('pr.order'), accessor: (d) => d.bc?.bc_numero },
    { id: 'statut', header: t('pr.status'), accessor: (d) => d.statut, cell: (d) => <StatusBadge kind="da" value={d.statut} /> },
  ]

  const reset = () => { setPageMsg(''); setErr(''); setFieldErr(''); setMsg(''); setNeedSupplier(false); setSupplier(null); setAsking(false); setReason(''); setRefusal(null) }
  const openNew = () => { reset(); setCurrent(null); setF({ materiau: null, description: '', descAuto: false, objet: '', qty: '', unite: 'pcs', urgence: 'NORMAL', notes: '' }); setMode('new') }
  const openRow = (d: DA) => { reset(); setCurrent(d); setF({ materiau: d.materiau_id ?? null, description: d.description ?? '', descAuto: false, objet: d.objet ?? '', qty: String(d.quantite), unite: d.unite ?? 'pcs', urgence: d.urgence, notes: d.notes ?? '' }); setMode('view') }
  const pickItem = (v: string | number | null) => {
    const m = materiaux.find((x) => x.id === v)
    setF((s) => ({ ...s, materiau: v === null ? null : Number(v), ...(m ? { description: m.nom, descAuto: true, unite: m.unite ?? s.unite } : {}) }))
  }

  function validate() {
    if (!f.description.trim()) { setFieldErr(t('pr.needDescription')); return null }
    const q = parseNumber(f.qty)
    if (q === undefined || q <= 0) { setFieldErr(t('pr.needQty')); return null }
    setFieldErr('')
    return q
  }
  async function submitNew(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const q = validate(); if (q === null) return
    try {
      await create.mutateAsync({ ...(f.materiau != null ? { materiau_id: f.materiau } : {}), description: f.description.trim(), ...(f.objet.trim() ? { objet: f.objet.trim() } : {}), quantite: q, unite: f.unite || 'pcs', urgence: f.urgence, ...(f.notes.trim() ? { notes: f.notes.trim() } : {}) })
      setMode(null)
    } catch (x) { setErr((x as Error).message) }
  }
  async function submitEdit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setMsg('')
    const q = validate(); if (q === null) return
    try { await update.mutateAsync({ description: f.description.trim(), objet: f.objet.trim(), notes: f.notes.trim(), quantite: q }); setMsg(t('pr.saved')) } catch (x) { setErr((x as Error).message) }
  }
  async function approve(withSupplier: boolean) {
    setErr(''); setMsg('')
    try {
      const r = await update.mutateAsync({ statut: 'APPROVED', ...(withSupplier && supplier != null ? { fournisseur_id: supplier } : {}) })
      setNeedSupplier(false); setMsg(r.message ?? t('pr.approved'))
    } catch (x) {
      if (x instanceof ApiError && x.code === 'NO_SUPPLIER') setNeedSupplier(true)
      else setErr((x as Error).message)
    }
  }
  // Rejecting asks why: the person who requested it reads the answer on the request.
  const [refusal, setRefusal] = useState<string | null>(null)
  async function reject() {
    if (!refusal?.trim()) return setErr(t('pr.rejectNeedReason'))
    setErr(''); setMsg('')
    try { await update.mutateAsync({ statut: 'REJECTED', motif_refus: refusal.trim() }); setMode(null); setRefusal(null); setPageMsg(t('pr.rejected')) } catch (x) { setErr((x as Error).message) }
  }
  async function doCancel() {
    if (!reason.trim()) return setErr(t('pr.cancelNeedReason'))
    setErr('')
    try { await cancel.mutateAsync(reason.trim()); setAsking(false); setMode(null) } catch (x) { setErr((x as Error).message) }
  }

  const pending = !!current && OPEN.includes(current.statut)
  const itemFields = (disabled: boolean) => (
    <>
      <Field label={t('pr.item')} htmlFor="pr-item" className="sm:col-span-2"><SmartSelect id="pr-item" options={itemOptions} value={f.materiau} loading={matQ.isLoading} disabled={disabled} clearable placeholder={t('pr.itemPlaceholder')} onChange={pickItem} /></Field>
      <Field label={t('pr.description')} htmlFor="pr-desc" className="sm:col-span-2"><AutoInput id="pr-desc" value={f.description} auto={f.descAuto} disabled={disabled && !pending} onChange={(e) => setF((s) => ({ ...s, description: e.target.value, descAuto: false }))} /></Field>
      <Field label={t('pr.qty')} htmlFor="pr-qty"><input id="pr-qty" inputMode="decimal" value={f.qty} disabled={disabled && !pending} onChange={(e) => set('qty', e.target.value)} className={`${inputCls} num`} /></Field>
      <Field label={t('pr.unit')} htmlFor="pr-unit"><SmartSelect id="pr-unit" options={units} value={f.unite || null} disabled={disabled} onChange={(v) => set('unite', v === null ? 'pcs' : String(v))} onCreate={(x) => set('unite', x)} /></Field>
      <Field label={t('pr.urgency')} htmlFor="pr-urg"><SmartSelect id="pr-urg" options={urgencyOptions} value={f.urgence} disabled={disabled} onChange={(v) => set('urgence', v === null ? 'NORMAL' : String(v))} /></Field>
      <Field label={t('pr.object')} htmlFor="pr-obj"><input id="pr-obj" value={f.objet} disabled={disabled && !pending} onChange={(e) => set('objet', e.target.value)} className={inputCls} /></Field>
      <Field label={t('pr.notes')} htmlFor="pr-notes" className="sm:col-span-2"><textarea id="pr-notes" rows={3} value={f.notes} disabled={disabled && !pending} onChange={(e) => set('notes', e.target.value)} className={inputCls} /></Field>
    </>
  )

  return (
    <div>
      <PageHeader title={t('nav.i.purchaseRequests')} actions={<button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('pr.new')}</button>} />
      <Flash text={pageMsg} />
      <Flash text={bulkNote?.text} error={bulkNote?.ok === false} />
      {((canBulkApprove && waiting.length > 0) || askable.length > 0) && (
        <div className="mb-4 flex flex-wrap gap-3">
          {canBulkApprove && waiting.length > 0 && <button type="button" disabled={busy} onClick={() => void approveAll()} className={primary}>{t('pr.bulk.approve', { n: waiting.length })}</button>}
          {askable.length > 0 && <button type="button" className={btn} onClick={() => nav('/purchasing/rfq/new', { state: { fromDAs: askable.map(asRfqLine) } })}>{t('pr.bulk.askPrices', { n: askable.length })}</button>}
        </div>
      )}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="da" empty={{ text: t('empty.purchaseRequests'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.purchaseRequests')}</button> }} rows={data ?? []} columns={columns} getRowId={(d) => d.id} loading={isLoading} onRowClick={openRow} exportName="demandes-achat"
          facets={[{ id: 'supplier', label: t('pr.filterSupplier'), accessor: supplierOf }, { id: 'statut', label: t('pr.filterStatus'), accessor: (d) => d.statut, format: statusLabel }, { id: 'urgence', label: t('pr.filterUrgency'), accessor: (d) => d.urgence, format: urgencyLabel }]} />
      )}
      <Drawer open={mode != null} onOpenChange={(o) => { if (!o) setMode(null) }} title={mode === 'new' ? t('pr.new') : `${t('pr.detail')} ${current?.da_numero ?? current?.numero ?? ''}`} width="max-w-2xl"
        footer={mode === 'new' ? <><button type="button" onClick={() => setMode(null)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={create.isPending} className={primary}>{t('pr.save')}</button></> : undefined}>
        {mode === 'new' && (
          <form id={FORM} onSubmit={submitNew} className="grid gap-4 sm:grid-cols-2" noValidate>
            {itemFields(false)}
            {fieldErr && <p className="text-danger sm:col-span-2">{fieldErr}</p>}
            {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
          </form>
        )}
        {mode === 'view' && current && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
              <StatusBadge kind="da" value={current.statut} />
              {current.demandeur_nom && <span>{t('pr.requester')} : <span className="text-fg">{current.demandeur_nom}</span></span>}
              {current.of_numero && <span>{t('pr.of')} : <span className="num text-fg">{current.of_numero}</span></span>}
              {current.bc?.bc_numero && <span>{t('pr.order')} : {current.bc.id ? <Link to={`/purchasing/orders/${current.bc.id}`} className="num text-accent hover:underline">{current.bc.bc_numero}</Link> : <span className="num text-fg">{current.bc.bc_numero}</span>}</span>}
            </div>
            <Flash text={msg} className="" />
            {err && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
            <form id="pr-edit" onSubmit={submitEdit} className="grid gap-4 sm:grid-cols-2" noValidate>
              {itemFields(!pending)}
              {fieldErr && <p className="text-danger sm:col-span-2">{fieldErr}</p>}
            </form>
            {!CLOSED.includes(current.statut) && !current.bc?.bc_numero && (
              <Link to="/purchasing/rfq/new" state={{ fromDA: asRfqLine(current) }} className={`${btn} inline-flex`}>{t('pr.askPrices')}</Link>
            )}
            {!pending && <p className="text-sm text-muted">{t('pr.locked')}</p>}
            {pending && (
              <div className="flex flex-wrap gap-2">
                <button type="submit" form="pr-edit" disabled={update.isPending} className={btn}>{t('pr.update')}</button>
                {canDecide && !needSupplier && <button type="button" disabled={update.isPending} onClick={() => approve(false)} className={primary}>{t('pr.approve')}</button>}
                {canDecide && <button type="button" disabled={update.isPending} onClick={() => { setErr(''); setRefusal('') }} className={btn}>{t('pr.reject')}</button>}
              </div>
            )}
            {current.motif_refus && <p className="rounded-md bg-warning-bg px-3 py-2 text-warning">{t('pr.rejectedBecause', { motif: current.motif_refus })}</p>}
            {needSupplier && (
              <div className="space-y-3 rounded-md border border-line bg-surface-2 p-4">
                <p>{t('pr.needSupplier')}</p>
                <Field label={t('pr.supplier')} htmlFor="pr-sup"><SmartSelect id="pr-sup" options={supplierOptions} value={supplier} clearable onChange={(v) => setSupplier(v === null ? null : Number(v))} /></Field>
                <button type="button" disabled={supplier == null || update.isPending} onClick={() => approve(true)} className={primary}>{t('pr.approveWith')}</button>
              </div>
            )}
            {!CLOSED.includes(current.statut) && (
              <section className="border-t border-line pt-4">
                <button type="button" onClick={() => { setErr(''); setAsking(true) }} className={btn}>{t('pr.cancel')}</button>
              </section>
            )}
          </div>
        )}
        <ConfirmDialog open={refusal !== null} title={t('pr.reject')} message={t('pr.rejectAsk')} confirmLabel={t('pr.rejectOk')} confirmDisabled={update.isPending} onCancel={() => setRefusal(null)} onConfirm={() => void reject()}>
          <label htmlFor="pr-refusal" className="mb-1 block text-sm font-medium">{t('pr.rejectReason')}</label>
          <input id="pr-refusal" value={refusal ?? ''} onChange={(e) => setRefusal(e.target.value)} className={inputCls} />
          {err && <p role="alert" className="mt-2 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
        </ConfirmDialog>
        <ConfirmDialog open={asking} title={t('pr.cancel')} message={t('pr.cancelAsk')} confirmLabel={t('pr.confirmCancel')} confirmDisabled={cancel.isPending} onCancel={() => setAsking(false)} onConfirm={() => void doCancel()}>
          <label htmlFor="pr-reason" className="mb-1 block text-sm font-medium">{t('pr.cancelReason')}</label>
          <input id="pr-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
          {err && <p role="alert" className="mt-2 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
        </ConfirmDialog>
      </Drawer>
    </div>
  )
}

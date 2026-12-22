import { useMemo, useState } from 'react'
import { fmtDate } from '../../../lib/format'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { StatusBadge } from '../../../components/StatusBadge'
import { api, getSession } from '../../../lib/api'
import { money } from '../../../lib/format'
import { useConfirm } from '../../../components/confirmContext'
import { runBulkRows, useRowSelection } from '../../devis/rowSelect'

type Req = { id: number; document_type: string; document_id: number; document_numero?: string | null; action?: string | null; amount?: number | string | null; statut: string; requested_by_nom?: string | null; requested_role?: string | null; decided_by_nom?: string | null; decided_at?: string | null; motif?: string | null; created_at?: string | null }
type Tab = 'PENDING' | 'HISTORY' | 'ALL'
const TABS: Tab[] = ['PENDING', 'HISTORY', 'ALL']
const TAB_KEY: Record<Tab, string> = { PENDING: 'apv.tabPending', HISTORY: 'apv.tabHistory', ALL: 'apv.tabAll' }
/** v2 detail route per document type (types the backend can park; unknown types get no link). */
const DOC_ROUTE: Record<string, string> = { FACTURE: '/sales/invoices', DEVIS: '/sales/quotes', COMMANDE: '/sales/orders', BL: '/sales/delivery', BC: '/purchasing/orders', FA: '/purchasing/invoices', OF: '/production/work-orders' }
const DECIDERS = ['ADMIN', 'MANAGER', 'SUPERVISOR']
const num = (v: unknown) => Number(v) || 0
const stamp = (s?: string | null) => fmtDate(s, true)
const docName = (r: Req) => r.document_numero || `${r.document_type}#${r.document_id}`

export function ApprovalsPage() {
  const { t, i18n } = useT()
  const [tab, setTab] = useState<Tab>('PENDING')
  const [cur, setCur] = useState<Req | null>(null)
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['approvals'], queryFn: () => api<Req[]>('/api/approvals?statut=ALL') })
  const canDecide = DECIDERS.includes(getSession()?.role ?? '')
  const rows = useMemo(() => (data ?? []).filter((r) => tab === 'ALL' || (tab === 'PENDING') === (r.statut === 'PENDING')), [data, tab])
  const statusLabel = (v: string | number) => t(`status.apv.${v}`, { defaultValue: String(v) })
  const docLabel = (v: string) => t(`apv.doc.${v}`, { defaultValue: v })
  const actionLabel = (a?: string | null) => !a ? '' : a === 'VALIDATE' ? t('apv.actionValidate') : a.startsWith('STATUT:') ? t('apv.actionStatut', { s: a.slice(7) }) : a
  const money3 = (v: unknown) => money(num(v), 'TND', i18n.language)

  const sel = useRowSelection<Req>((r) => r.id, (r) => t('bulk.select', { numero: docName(r) }), t('bulk.selectCol'), rows)
  const picked = rows.filter((r) => r.statut === 'PENDING' && sel.ids.includes(r.id))
  const ask = useConfirm()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  async function approveAll() {
    const total = money3(picked.reduce((a, r) => a + num(r.amount), 0))
    if (!(await ask({ title: t('apv.bulk.title'), message: t('apv.bulk.ask', { n: picked.length, total }), confirmLabel: t('apv.approve'), tone: 'primary' }))) return
    setBusy(true); setNote(null)
    const r = await runBulkRows(picked.map((x) => x.id), (id) => api(`/api/approvals/${id}/approve`, { method: 'POST', body: {} }))
    sel.clear(); setBusy(false)
    void qc.invalidateQueries({ queryKey: ['approvals'] })
    const details = r.errors.map((e) => t('bulk.rowRefused', { numero: docName(picked.find((x) => x.id === e.id)!), error: e.message })).join(' · ')
    setNote(r.errors.length ? { ok: false, text: t('bulk.refusals', { ok: r.ok, failed: r.errors.length, details }) } : { ok: true, text: t('apv.bulk.done', { n: r.ok }) })
  }

  // Arrow keys move between the tabs (mirrored in Arabic).
  function moveTab(e: React.KeyboardEvent, from: (typeof TABS)[number]) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const dir = document.documentElement.dir === 'rtl' ? -step : step
    const next = TABS[(TABS.indexOf(from) + dir + TABS.length) % TABS.length]
    setTab(next)
    document.getElementById(`apv-tab-${next}`)?.focus()
  }

  const columns: Col<Req>[] = [
    ...(canDecide && tab === 'PENDING' ? [sel.column] : []),
    { id: 'doc', header: t('apv.document'), accessor: docName, cell: (r) => <span className="num font-medium">{docName(r)}</span> },
    { id: 'type', header: t('apv.type'), accessor: (r) => docLabel(r.document_type) },
    { id: 'action', header: t('apv.action'), accessor: (r) => actionLabel(r.action) },
    { id: 'amount', header: t('apv.amount'), accessor: (r) => num(r.amount), cell: (r) => <span className="num">{money3(r.amount)}</span>, numeric: true },
    { id: 'by', header: t('apv.requester'), accessor: (r) => r.requested_by_nom },
    { id: 'date', header: t('apv.date'), accessor: (r) => r.created_at, cell: (r) => <span className="num text-muted">{stamp(r.created_at)}</span> },
    { id: 'statut', header: t('apv.status'), accessor: (r) => statusLabel(r.statut), cell: (r) => <StatusBadge kind="apv" value={r.statut} /> },
  ]
  const facets = [
    { id: 'type', label: t('apv.filterType'), accessor: (r: Req) => r.document_type, format: (v: string | number) => docLabel(String(v)) },
    { id: 'by', label: t('apv.filterRequester'), accessor: (r: Req) => r.requested_by_nom },
    { id: 'statut', label: t('apv.filterStatus'), accessor: (r: Req) => r.statut, format: statusLabel },
  ]
  return (
    <div>
      <PageHeader title={t('apv.title')} />
      <div role="tablist" className="mb-4 flex gap-1 border-b border-line">
        {TABS.map((k) => <button key={k} id={`apv-tab-${k}`} type="button" role="tab" aria-selected={tab === k} tabIndex={tab === k ? 0 : -1} onClick={() => setTab(k)} onKeyDown={(e) => moveTab(e, k)} className={`-mb-px border-b-2 px-4 py-2 font-medium ${tab === k ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-fg'}`}>{t(TAB_KEY[k])}</button>)}
      </div>
      {note && <p role="status" className={`mb-4 rounded-md px-4 py-3 ${note.ok ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>{note.text}</p>}
      {tab === 'PENDING' && picked.length > 0 && <button type="button" disabled={busy} onClick={() => void approveAll()} className="mb-4 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('apv.bulk.approve', { n: picked.length })}</button>}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="approvals" rows={rows} columns={columns} getRowId={(r) => r.id} loading={isLoading} onRowClick={setCur} exportName="approvals" facets={facets} />
      )}
      <Drawer open={!!cur} onOpenChange={(o) => { if (!o) setCur(null) }} title={cur ? docName(cur) : ''} width="max-w-xl">
        {cur && <Detail key={cur.id} r={cur} canDecide={canDecide} docLabel={docLabel} actionLabel={actionLabel} amount={money3(cur.amount)} onDone={() => setCur(null)} />}
      </Drawer>
    </div>
  )
}

function Detail({ r, canDecide, docLabel, actionLabel, amount, onDone }: { r: Req; canDecide: boolean; docLabel: (v: string) => string; actionLabel: (a?: string | null) => string; amount: string; onDone: () => void }) {
  const { t } = useT()
  const qc = useQueryClient()
  const [step, setStep] = useState<'' | 'approve' | 'reject'>('')
  const [motif, setMotif] = useState('')
  const [err, setErr] = useState('')
  const decide = useMutation({
    mutationFn: (kind: 'approve' | 'reject') => api(`/api/approvals/${r.id}/${kind}`, { method: 'POST', body: kind === 'reject' && motif.trim() ? { motif: motif.trim() } : {} }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['approvals'] }) },
  })
  async function run(kind: 'approve' | 'reject') { setErr(''); try { await decide.mutateAsync(kind); onDone() } catch (x) { setErr((x as Error).message) } }
  const base = DOC_ROUTE[r.document_type]
  const info: [string, React.ReactNode][] = [
    [t('apv.type'), docLabel(r.document_type)],
    [t('apv.action'), actionLabel(r.action) || '—'],
    [t('apv.amount'), <span key="amount" className="num font-semibold">{amount}</span>],
    [t('apv.requester'), [r.requested_by_nom, r.requested_role && `(${r.requested_role})`].filter(Boolean).join(' ') || '—'],
    [t('apv.date'), <span key="date" className="num">{stamp(r.created_at)}</span>],
    [t('apv.status'), <StatusBadge key="status" kind="apv" value={r.statut} />],
  ]
  if (r.decided_by_nom) info.push([t('apv.decidedBy'), r.decided_by_nom])
  if (r.decided_at) info.push([t('apv.decidedAt'), <span key="decidedAt" className="num">{stamp(r.decided_at)}</span>])
  if (r.motif) info.push([t('apv.reason'), r.motif])
  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-[10rem_1fr] gap-y-2">
        {info.map(([k, v], i) => <div key={i} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>)}
      </dl>
      {base ? <Link to={`${base}/${r.document_id}`} className="inline-block rounded-md border border-line px-4 py-2 font-medium text-accent hover:bg-surface-3">{t('apv.openDoc')}</Link> : <p className="text-muted">{t('apv.noLink')}</p>}
      {r.statut === 'PENDING' && (
        <section className="border-t border-line pt-5">
          {!canDecide ? <p className="text-muted">{t('apv.readOnly')}</p> : step === '' ? (
            <div className="flex gap-3">
              <button type="button" onClick={() => setStep('approve')} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">{t('apv.approve')}</button>
              <button type="button" onClick={() => setStep('reject')} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('apv.reject')}</button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="font-medium">{step === 'approve' ? t('apv.approveConfirm') : t('apv.rejectConfirm')}</p>
              {step === 'reject' && <Field label={t('apv.rejectReason')} htmlFor="apv-motif"><input id="apv-motif" value={motif} onChange={(e) => setMotif(e.target.value)} className={inputCls} autoFocus /></Field>}
              {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
              <div className="flex gap-3">
                <button type="button" onClick={() => run(step)} disabled={decide.isPending} className={`rounded-md px-4 py-2 font-semibold text-on-accent disabled:opacity-60 ${step === 'approve' ? 'bg-accent hover:bg-accent-hover' : 'bg-danger'}`}>{step === 'approve' ? t('apv.approveOk') : t('apv.rejectOk')}</button>
                <button type="button" onClick={() => { setStep(''); setErr('') }} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('apv.back')}</button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

import { Flash } from '../../components/Flash'
import { Plus } from 'lucide-react'
import { Stat, StatGrid } from '../../components/Stat'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { api, ApiError } from '../../lib/api'
import { isoToday } from '../../lib/dates'
import { fmtDate } from '../../lib/format'
import { daysLate, isLate, type OFRow } from './ofRow'
import { useState } from 'react'
import { MaterialBadge } from './MaterialBadge'
import { useMaterials } from './materials'
import { getSession } from '../../lib/api'
import { useConfirm } from '../../components/confirmContext'
import { runBulk, useRowSelection } from '../devis/rowSelect'


export function OFListPage() {
  const { t } = useT()
  const nav = useNavigate()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['of', 'list'], queryFn: () => api<OFRow[]>('/api/of?limit=500') })
  const rows = data ?? []
  const materials = useMaterials()
  const today = isoToday()
  const kpis: [string, string, number][] = [
    ['total', t('wo.kpi.total'), rows.length],
    ['running', t('wo.kpi.running'), rows.filter((o) => o.statut === 'IN_PROGRESS').length],
    ['late', t('wo.kpi.late'), rows.filter((o) => isLate(o, today)).length],
    ['urgent', t('wo.kpi.urgent'), rows.filter((o) => o.priorite === 'URGENT' && o.statut !== 'COMPLETED' && o.statut !== 'CANCELLED').length],
  ]
  const canApprove = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER'].includes((getSession()?.role ?? '').toUpperCase())
  const qc = useQueryClient()
  const ask = useConfirm()
  const [params] = useSearchParams()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const sel = useRowSelection<OFRow>((o) => o.id, (o) => t('bulk.select', { numero: o.numero }), t('bulk.selectCol'), data)
  const drafts = sel.ids.filter((id) => rows.find((o) => o.id === id)?.statut === 'DRAFT')
  async function approve() {
    if (!(await ask({ title: t('wo.act.approve'), message: t('wo.bulk.ask', { n: drafts.length }), confirmLabel: t('wo.act.approve'), tone: 'primary' }))) return
    setBusy(true); setNote(null)
    let short = 0
    const r = await runBulk(drafts, async (id) => {
      try { await api(`/api/of/${id}`, { method: 'PUT', body: { statut: 'APPROVED' } }) } catch (x) {
        // A 409 listing shortfalls is an approval too: the order is approved and purchase requests raised.
        if (x instanceof ApiError && x.status === 409 && JSON.stringify(x.body ?? '').includes('shortfalls')) { short++; return }
        throw x
      }
    })
    sel.clear(); setBusy(false)
    void qc.invalidateQueries({ queryKey: ['of'] })
    setNote(r.failed ? { ok: false, text: t('bulk.partial', { ok: r.ok, failed: r.failed, error: r.firstError }) } : { ok: true, text: short ? t('wo.bulk.doneShort', { n: r.ok, short }) : t('wo.bulk.done', { n: r.ok }) })
  }
  const columns: Col<OFRow>[] = [
    ...(canApprove ? [sel.column] : []),
    { id: 'num', header: t('wo.number'), accessor: (o) => o.numero },
    { id: 'prod', header: t('wo.product'), accessor: (o) => o.produit_nom, cell: (o) => <span className="font-medium">{o.produit_nom}</span> },
    { id: 'qty', header: t('wo.qty'), numeric: true, accessor: (o) => Number(o.quantite) },
    { id: 'client', header: t('wo.client'), accessor: (o) => o.client_nom },
    { id: 'prio', header: t('wo.priority'), accessor: (o) => o.priorite, cell: (o) => <StatusBadge kind="priorite" value={o.priorite} /> },
    { id: 'statut', header: t('wo.status'), accessor: (o) => o.statut, cell: (o) => <StatusBadge kind="of" value={o.statut} /> },
    { id: 'due', header: t('wo.due'), accessor: (o) => o.date_echeance, cell: (o) => <span className={isLate(o, today) ? 'font-semibold text-danger' : ''}>{fmtDate(o.date_echeance)}{isLate(o, today) && <span className="ms-2 rounded-full bg-danger-bg px-2 py-0.5 text-xs">{t('wo.lateDays', { n: daysLate(o, today) })}</span>}</span> },
    { id: 'mat', header: t('wo.mat.header'), accessor: (o) => (materials.has(o.id) ? t(`wo.mat.${materials.get(o.id)!.etat}`) : null), cell: (o) => <MaterialBadge m={materials.get(o.id)} /> },
    { id: 'atelier', header: t('wo.workshop'), accessor: (o) => o.atelier },
    { id: 'ops', header: t('wo.progress'), accessor: (o) => (o.operations ?? []).filter((x) => x.statut === 'COMPLETED').length, numeric: true, cell: (o) => ((o.operations ?? []).length ? `${(o.operations ?? []).filter((x) => x.statut === 'COMPLETED').length}/${(o.operations ?? []).length}` : '—') },
  ]
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.i.workOrders')} actions={<button type="button" onClick={() => nav('/production/work-orders/new')} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('wo.new')}</button>} />
      {!error && <StatGrid>{kpis.map(([k, l, v]) => <Stat key={k} testId={`kpi-${k}`} label={l} value={v} tone={k === 'late' || k === 'urgent' ? 'danger' : undefined} />)}</StatGrid>}
      <Flash text={note?.text} error={note?.ok === false} className="" />
      {drafts.length > 0 && <button type="button" disabled={busy} onClick={() => void approve()} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('wo.bulk.approve', { n: drafts.length })}</button>}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="of" initialFacets={params.get('late') ? { late: 'LATE' } : params.get('urgent') ? { prio: 'URGENT' } : params.get('statut') ? { statut: params.get('statut')! } : undefined} empty={{ text: t('empty.workOrders'), action: <button type="button" onClick={() => nav('/production/work-orders/new')} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.workOrders')}</button> }} rows={rows} columns={columns} getRowId={(o) => o.id} loading={isLoading} onRowClick={(o) => nav(`/production/work-orders/${o.id}`)} exportName="ordres-fabrication"
          facets={[{ id: 'mat', label: t('wo.mat.header'), accessor: (o) => materials.get(o.id)?.etat ?? null, format: (v) => t(`wo.mat.${v}`) }, { id: 'late', label: t('wo.filterLate'), accessor: (o) => (isLate(o, today) ? 'LATE' : 'OK'), format: (v) => t(v === 'LATE' ? 'wo.lateYes' : 'wo.lateNo') }, { id: 'statut', label: t('wo.filterStatus'), accessor: (o) => o.statut, format: (v) => t(`status.of.${v}`, { defaultValue: String(v) }) }, { id: 'prio', label: t('wo.filterPriority'), accessor: (o) => o.priorite, format: (v) => t(`status.priorite.${v}`, { defaultValue: String(v) }) }, { id: 'client', label: t('wo.filterClient'), accessor: (o) => o.client_nom }]} />
      )}
    </div>
  )
}

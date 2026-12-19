import { Plus } from 'lucide-react'
import { Stat, StatGrid } from '../../components/Stat'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { api } from '../../lib/api'
import { isoToday } from '../../lib/dates'
import { fmtDate } from '../../lib/format'
import { daysLate, isLate, type OFRow } from './ofRow'


export function OFListPage() {
  const { t } = useT()
  const nav = useNavigate()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['of', 'list'], queryFn: () => api<OFRow[]>('/api/of?limit=500') })
  const rows = data ?? []
  const today = isoToday()
  const kpis: [string, string, number][] = [
    ['total', t('wo.kpi.total'), rows.length],
    ['running', t('wo.kpi.running'), rows.filter((o) => o.statut === 'IN_PROGRESS').length],
    ['late', t('wo.kpi.late'), rows.filter((o) => isLate(o, today)).length],
    ['urgent', t('wo.kpi.urgent'), rows.filter((o) => o.priorite === 'URGENT' && o.statut !== 'COMPLETED' && o.statut !== 'CANCELLED').length],
  ]
  const columns: Col<OFRow>[] = [
    { id: 'num', header: t('wo.number'), accessor: (o) => o.numero },
    { id: 'prod', header: t('wo.product'), accessor: (o) => o.produit_nom, cell: (o) => <span className="font-medium">{o.produit_nom}</span> },
    { id: 'qty', header: t('wo.qty'), numeric: true, accessor: (o) => Number(o.quantite) },
    { id: 'client', header: t('wo.client'), accessor: (o) => o.client_nom },
    { id: 'prio', header: t('wo.priority'), accessor: (o) => o.priorite, cell: (o) => <StatusBadge kind="priorite" value={o.priorite} /> },
    { id: 'statut', header: t('wo.status'), accessor: (o) => o.statut, cell: (o) => <StatusBadge kind="of" value={o.statut} /> },
    { id: 'due', header: t('wo.due'), accessor: (o) => o.date_echeance, cell: (o) => <span className={isLate(o, today) ? 'font-semibold text-danger' : ''}>{fmtDate(o.date_echeance)}{isLate(o, today) && <span className="ms-2 rounded-full bg-danger-bg px-2 py-0.5 text-xs">{t('wo.lateDays', { n: daysLate(o, today) })}</span>}</span> },
    { id: 'atelier', header: t('wo.workshop'), accessor: (o) => o.atelier },
    { id: 'ops', header: t('wo.progress'), accessor: (o) => (o.operations ?? []).filter((x) => x.statut === 'COMPLETED').length, numeric: true, cell: (o) => ((o.operations ?? []).length ? `${(o.operations ?? []).filter((x) => x.statut === 'COMPLETED').length}/${(o.operations ?? []).length}` : '—') },
  ]
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.i.workOrders')} actions={<button type="button" onClick={() => nav('/production/work-orders/new')} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('wo.new')}</button>} />
      {!error && <StatGrid>{kpis.map(([k, l, v]) => <Stat key={k} testId={`kpi-${k}`} label={l} value={v} tone={k === 'late' || k === 'urgent' ? 'danger' : undefined} />)}</StatGrid>}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="of" empty={{ text: t('empty.workOrders'), action: <button type="button" onClick={() => nav('/production/work-orders/new')} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.workOrders')}</button> }} rows={rows} columns={columns} getRowId={(o) => o.id} loading={isLoading} onRowClick={(o) => nav(`/production/work-orders/${o.id}`)} exportName="ordres-fabrication"
          facets={[{ id: 'late', label: t('wo.filterLate'), accessor: (o) => (isLate(o, today) ? 'LATE' : 'OK'), format: (v) => t(v === 'LATE' ? 'wo.lateYes' : 'wo.lateNo') }, { id: 'statut', label: t('wo.filterStatus'), accessor: (o) => o.statut, format: (v) => t(`status.of.${v}`, { defaultValue: String(v) }) }, { id: 'prio', label: t('wo.filterPriority'), accessor: (o) => o.priorite, format: (v) => t(`status.priorite.${v}`, { defaultValue: String(v) }) }, { id: 'client', label: t('wo.filterClient'), accessor: (o) => o.client_nom }]} />
      )}
    </div>
  )
}

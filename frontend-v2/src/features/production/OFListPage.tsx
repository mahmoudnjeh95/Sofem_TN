import { Plus } from 'lucide-react'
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

export type OFRow = { id: number; numero: string; produit_nom?: string; produit_code?: string; quantite: number; priorite?: string; statut: string; client_nom?: string | null; date_echeance?: string | null; atelier?: string | null; chef_projet_nom?: string | null; operations?: { id: number; statut: string }[] }
const card = 'rounded-xl border border-line bg-surface p-4'
export const isLate = (o: Pick<OFRow, 'date_echeance' | 'statut'>, today = isoToday()) => !!o.date_echeance && o.date_echeance.slice(0, 10) < today && o.statut !== 'COMPLETED' && o.statut !== 'CANCELLED'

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
    { id: 'due', header: t('wo.due'), accessor: (o) => o.date_echeance, cell: (o) => <span className={isLate(o, today) ? 'font-semibold text-danger' : ''}>{fmtDate(o.date_echeance)}{isLate(o, today) && <span className="ml-2 rounded-full bg-danger-bg px-2 py-0.5 text-xs">{t('wo.late')}</span>}</span> },
    { id: 'atelier', header: t('wo.workshop'), accessor: (o) => o.atelier },
    { id: 'ops', header: t('wo.progress'), accessor: (o) => (o.operations ?? []).filter((x) => x.statut === 'COMPLETED').length, numeric: true, cell: (o) => ((o.operations ?? []).length ? `${(o.operations ?? []).filter((x) => x.statut === 'COMPLETED').length}/${(o.operations ?? []).length}` : '—') },
  ]
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.i.workOrders')} actions={<button type="button" onClick={() => nav('/production/work-orders/new')} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('wo.new')}</button>} />
      {!error && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{kpis.map(([k, l, v]) => <div key={k} className={card}><p className="text-sm text-muted">{l}</p><p data-testid={`kpi-${k}`} className="num mt-1 text-xl font-semibold">{v}</p></div>)}</div>}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="of" rows={rows} columns={columns} getRowId={(o) => o.id} loading={isLoading} onRowClick={(o) => nav(`/production/work-orders/${o.id}`)} exportName="ordres-fabrication"
          facets={[{ id: 'statut', label: t('wo.filterStatus'), accessor: (o) => o.statut, format: (v) => t(`status.of.${v}`, { defaultValue: String(v) }) }, { id: 'prio', label: t('wo.filterPriority'), accessor: (o) => o.priorite, format: (v) => t(`status.priorite.${v}`, { defaultValue: String(v) }) }, { id: 'client', label: t('wo.filterClient'), accessor: (o) => o.client_nom }]} />
      )}
    </div>
  )
}

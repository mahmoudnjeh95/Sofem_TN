import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { Stat, StatGrid } from '../../components/Stat'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { fmtDate, money } from '../../lib/format'
import { ClientCreancesDrawer } from './ClientCreancesDrawer'
import { useCreancesSummary, type CreanceRow } from './creancesApi'
import { nextAction, promiseState } from './receivablesLogic'
import { useRowSelection } from '../devis/rowSelect'
import { BatchReminders } from './BatchReminders'
import { FINANCE, hasRole } from '../ventes/adjustments/roles'
import { isoToday } from '../../lib/dates'

const TONE = ['', 'bg-info-bg text-info', 'bg-warning-bg text-warning', 'bg-warning-bg text-warning', 'bg-danger-bg text-danger']

export function ReceivablesPage() {
  const { t, i18n } = useT()
  const { data, isLoading, error, refetch } = useCreancesSummary()
  const [params, setParams] = useSearchParams()
  const [row, setRow] = useState<CreanceRow | null>(null)
  // ?client=<id> (a link from Studio) opens that customer's drawer once the list is loaded
  const wanted = params.get('client')
  const open = row ?? (wanted ? data?.clients.find((c) => String(c.client_id) === wanted) ?? null : null)
  const close = () => { setRow(null); if (wanted) setParams({}, { replace: true }) }
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)

  const sel = useRowSelection<CreanceRow>((r) => r.client_id, (r) => t('bulk.select', { numero: r.client_nom }), t('bulk.selectCol'), data?.clients)
  const canSend = hasRole(FINANCE)
  const num = (key: keyof CreanceRow) => (r: CreanceRow) => Number(r[key]) || 0
  const columns: Col<CreanceRow>[] = [
    ...(canSend ? [sel.column] : []),
    { id: 'client', header: t('receivables.client'), accessor: (r) => r.client_nom, cell: (r) => <span className="font-medium">{r.client_nom}</span> },
    { id: 'nb', header: t('receivables.invoices'), numeric: true, accessor: num('nb_factures'), hidden: true },
    { id: 'du', header: t('receivables.due'), numeric: true, accessor: num('total_du'), cell: (r) => <span className="font-semibold">{fmt(r.total_du)}</span> },
    { id: 'niv', header: t('receivables.level'), accessor: num('niveau_relance'), cell: (r) => (r.niveau_relance > 0 ? <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[r.niveau_relance]}`}>{t('receivables.levelN', { n: r.niveau_relance })}</span> : '—') },
    { id: 'promise', header: t('receivables.promiseShort'), accessor: (r) => r.promesse_date, cell: (r) => {
        const st = promiseState(r.promesse_date, isoToday())
        return st === 'none' ? '—' : <span title={r.promesse_note ?? undefined} className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${st === 'broken' ? 'bg-danger-bg text-danger' : 'bg-success-bg text-success'}`}>{fmtDate(r.promesse_date)}{st === 'broken' ? ` · ${t('receivables.promiseBroken')}` : ''}</span>
      } },
    { id: 'todo', header: t('receivables.todo'), accessor: (r) => { const a = nextAction(r, isoToday()); return a ? t(`receivables.todo.${a}`) : null }, cell: (r) => { const a = nextAction(r, isoToday()); return a ? <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${a === 'promise' ? 'bg-danger-bg text-danger' : 'bg-warning-bg text-warning'}`}>{t(`receivables.todo.${a}`)}</span> : '—' } },
    { id: 'ne', header: t('receivables.notDue'), numeric: true, accessor: num('non_echu'), cell: (r) => fmt(r.non_echu) },
    { id: 'd30', header: t('receivables.d30'), numeric: true, accessor: num('j_1_30'), cell: (r) => fmt(r.j_1_30) },
    { id: 'd60', header: t('receivables.d60'), numeric: true, accessor: num('j_31_60'), cell: (r) => fmt(r.j_31_60) },
    { id: 'd90', header: t('receivables.d90'), numeric: true, accessor: num('j_61_90'), cell: (r) => fmt(r.j_61_90) },
    { id: 'd90p', header: t('receivables.d90p'), numeric: true, accessor: num('j_90_plus'), cell: (r) => fmt(r.j_90_plus) },
    { id: 'last', header: t('receivables.lastReminder'), accessor: (r) => r.derniere_relance_date, hidden: true },
  ]
  const tt = data?.totals
  const buckets: [string, number][] = tt ? [[t('receivables.notDue'), tt.non_echu], [t('receivables.d30'), tt.j_1_30], [t('receivables.d60'), tt.j_31_60], [t('receivables.d90'), tt.j_61_90], [t('receivables.d90p'), tt.j_90_plus]] : []

  return (
    <div>
      <PageHeader title={t('nav.i.receivables')} subtitle={tt ? t('receivables.clientsCount', { n: tt.nb_clients }) : undefined} />
      {tt && (
        <StatGrid cols={6} label={t('receivables.totalDue')} className="mb-4">
          <Stat label={t('receivables.totalDue')} value={Number(tt.total_du) || 0} format={fmt} active />
          {buckets.map(([label, v], i) => <Stat key={label} label={label} value={Number(v) || 0} format={fmt} tone={i === 0 ? undefined : i >= 3 ? 'danger' : 'warning'} />)}
        </StatGrid>
      )}
      {canSend && <BatchReminders rows={(data?.clients ?? []).filter((c) => sel.ids.includes(c.client_id))} onDone={sel.clear} />}
      {error ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : (
        <DataTable id="creances" rows={data?.clients ?? []} columns={columns} getRowId={(r) => r.client_id} loading={isLoading} onRowClick={setRow} exportName="creances"
          initialFacets={params.has('late') ? { late: t('receivables.lateOnes') } : undefined}
          facets={[{ id: 'todo', label: t('receivables.todo'), accessor: (r) => nextAction(r, isoToday()), format: (v) => t(`receivables.todo.${v}`) }, { id: 'late', label: t('receivables.filterLate'), accessor: (r) => t(r.niveau_relance > 0 ? 'receivables.lateOnes' : 'receivables.onTime') }]} />
      )}
      <ClientCreancesDrawer row={open} onClose={close} />
    </div>
  )
}

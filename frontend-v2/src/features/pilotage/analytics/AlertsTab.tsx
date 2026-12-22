import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { StatusBadge } from '../../../components/StatusBadge'
import { Kpi, KpiGrid, Load, Section } from './ui'
import { num, useAna, useFmt } from './chartKit'
import { Link } from 'react-router-dom'

type Alert = { category: string; level: 'CRITIQUE' | 'ATTENTION' | 'INFO'; title: string; message: string; action: string; action_link: string }
type Pred = { id: number; nom: string; code: string; unite: string; stock_actuel: number; stock_minimum: number; avg_daily_consumption: number; days_remaining: number | null; stock_value: number }
type Data = { alerts: Alert[]; total: number; critique: number; attention: number; info: number; stock_predictions: Pred[] }

/** The server names where each alert is dealt with. */
const ACTIONS: Record<string, string> = { achats: '/purchasing/requests', production: '/production/work-orders' }

export function AlertsTab() {
  const { t } = useT()
  const f = useFmt()
  const q = useAna<Data>('/alerts')
  const cols: Col<Alert>[] = [
    { id: 'level', header: t('ana.alr.level'), accessor: (r) => r.level, cell: (r) => <StatusBadge kind="ana" value={r.level} /> },
    { id: 'cat', header: t('ana.alr.category'), accessor: (r) => r.category, cell: (r) => t(`ana.alr.cat.${r.category}`, { defaultValue: r.category }) },
    { id: 'title', header: t('ana.alr.title'), accessor: (r) => r.title },
    { id: 'msg', header: t('ana.alr.message'), accessor: (r) => r.message },
    { id: 'action', header: t('ana.alr.action'), sortable: false, accessor: () => '', cell: (r) => (ACTIONS[r.action_link] ? <Link to={ACTIONS[r.action_link]} className="inline-block whitespace-nowrap rounded-md border border-line px-3 py-1.5 text-sm font-medium hover:border-accent">{t(`ana.alr.act.${r.action_link}`)}</Link> : null) },
  ]
  const predCols: Col<Pred>[] = [
    { id: 'nom', header: t('ana.material'), accessor: (r) => r.nom },
    { id: 'code', header: t('ana.code'), accessor: (r) => r.code },
    { id: 'stock', header: t('ana.stock'), accessor: (r) => num(r.stock_actuel), cell: (r) => `${f.n(r.stock_actuel)} ${r.unite ?? ''}`, numeric: true },
    { id: 'min', header: t('ana.stockMin'), accessor: (r) => num(r.stock_minimum), cell: (r) => f.n(r.stock_minimum), numeric: true },
    { id: 'avg', header: t('ana.alr.dailyUse'), accessor: (r) => num(r.avg_daily_consumption), cell: (r) => f.n(r.avg_daily_consumption), numeric: true },
    { id: 'days', header: t('ana.alr.daysLeft'), accessor: (r) => r.days_remaining, cell: (r) => (r.days_remaining == null ? '—' : <span className={num(r.days_remaining) <= 7 ? 'font-semibold text-danger' : ''}>{t('ana.ach.days', { n: f.n(r.days_remaining, 0) })}</span>), numeric: true },
    { id: 'value', header: t('ana.stockValue'), accessor: (r) => num(r.stock_value), cell: (r) => f.m(r.stock_value), numeric: true },
  ]
  return (
    <Load q={q}>
      {(d) => (
        <div className="space-y-6">
          <KpiGrid>
            <Kpi id="total" label={t('ana.alr.total')} value={f.n(d.total, 0)} />
            <Kpi id="critical" label={t('status.ana.CRITIQUE')} value={f.n(d.critique, 0)} tone={d.critique ? 'danger' : undefined} />
            <Kpi id="warning" label={t('status.ana.ATTENTION')} value={f.n(d.attention, 0)} tone={d.attention ? 'warning' : undefined} />
            <Kpi id="info" label={t('status.ana.INFO')} value={f.n(d.info, 0)} />
          </KpiGrid>
          <Section title={t('ana.alr.list')}>
            <DataTable id="ana-alerts" rows={d.alerts} columns={cols} getRowId={(r) => `${r.category}|${r.title}`}
              facets={[{ id: 'level', label: t('ana.alr.level'), accessor: (r) => r.level, format: (v) => t(`status.ana.${v}`, { defaultValue: String(v) }) }, { id: 'cat', label: t('ana.alr.category'), accessor: (r) => r.category, format: (v) => t(`ana.alr.cat.${v}`, { defaultValue: String(v) }) }]}
              exportName="analyses-alertes" />
          </Section>
          <Section title={t('ana.alr.forecast')}>
            <p className="mb-3 text-sm text-muted">{t('ana.alr.forecastHint')}</p>
            <DataTable id="ana-stock-forecast" rows={d.stock_predictions} columns={predCols} getRowId={(r) => r.id} exportName="analyses-prevision-stock" />
          </Section>
        </div>
      )}
    </Load>
  )
}

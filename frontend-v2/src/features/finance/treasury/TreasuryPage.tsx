import { useMemo, useState } from 'react'
import { Stat, StatGrid, type StatTone } from '../../../components/Stat'
import { Link } from 'react-router-dom'
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from 'recharts'
import { ChartCaption } from '../../../components/ChartCaption'
import { axisX, axisY, compactMoney } from '../../../lib/chartScale'
import { useT } from '../../../i18n'
import { isManager } from '../../../auth/roles'
import { useAuth } from '../../../auth/authContext'
import { DataTable, type Col } from '../../../components/data-table'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { Field } from '../../../components/Field'
import { money, fmtDate } from '../../../lib/format'
import { BatchesTab } from './BatchesTab'
import { ChequesTab, EspecesTab, LettresTab } from './Instruments'
import { useCashFlow, useDashboard, type Flux } from './trsApi'

const PERIODS = ['7', '30', '90', '365']
const card = 'rounded-xl border border-line bg-surface p-4'
type Tab = 'flux' | 'cheques' | 'lettres' | 'especes' | 'batches'

export function TreasuryPage() {
  const { t, i18n } = useT()
  const role = useAuth().session?.role
  const manager = isManager(role)
  const finance = manager || role === 'FINANCE'
  const [days, setDays] = useState('90')
  const [tab, setTab] = useState<Tab>('flux')
  const cash = useCashFlow(days)
  const dash = useDashboard(manager)
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)

  const tabs: Tab[] = ['flux', ...(finance ? (['cheques'] as Tab[]) : []), ...(manager ? (['lettres'] as Tab[]) : []), ...(finance ? (['especes'] as Tab[]) : []), ...(manager ? (['batches'] as Tab[]) : [])]
  const periodOpts = PERIODS.map((p) => ({ value: p, label: t(`trs.period.${p}`) }))

  const series = useMemo(() => {
    const byDay = new Map<string, { date: string; in: number; out: number }>()
    for (const f of cash.data?.flux ?? []) {
      const d = (f.date ?? '').slice(0, 10)
      if (!d) continue
      const row = byDay.get(d) ?? { date: d, in: 0, out: 0 }
      if (f.type === 'ENTREE') row.in += Number(f.montant) || 0
      else row.out += Number(f.montant) || 0
      byDay.set(d, row)
    }
    const sorted = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date))
    const out: { date: string; in: number; out: number; cum: number }[] = []
    let cum = 0
    for (const r of sorted) {
      cum += r.in - r.out
      out.push({ ...r, cum: Math.round(cum * 1000) / 1000 })
    }
    return out
  }, [cash.data])

  const s = cash.data?.summary
  const toSubmit = (dash.data?.cheques?.montant_a_soumettre ?? 0) + (dash.data?.lettres?.montant_a_soumettre ?? 0)
  const inBank = (dash.data?.cheques?.montant_soumis ?? 0) + (dash.data?.lettres?.montant_soumis ?? 0)
  const kpis: [string, string, number, string?][] = s ? [
    ['in', t('trs.kpi.in'), s.total_entrees, 'text-success'], ['out', t('trs.kpi.out'), s.total_sorties, 'text-danger'],
    ['net', t('trs.kpi.net'), s.solde_net, s.solde_net < 0 ? 'text-danger' : 'text-success'], ['pending', t('trs.kpi.pending'), s.en_attente, 'text-warning'],
    ...(manager && dash.data ? ([['toSubmit', t('trs.kpi.toSubmit'), toSubmit], ['inBank', t('trs.kpi.inBank'), inBank]] as [string, string, number][]) : []),
  ] : []

  const fluxCols: Col<Flux>[] = [
    { id: 'date', header: t('trs.flux.date'), accessor: (f) => (f.date ?? '').slice(0, 10), cell: (f) => <span className="num">{fmtDate(f.date)}</span> },
    { id: 'type', header: t('trs.flux.type'), accessor: (f) => f.type, cell: (f) => <StatusBadge kind="trs" value={f.type} /> },
    { id: 'source', header: t('trs.flux.source'), accessor: (f) => t(`trs.flux.src.${f.numero}`, { defaultValue: f.numero }) },
    { id: 'tiers', header: t('trs.flux.tiers'), accessor: (f) => f.tiers },
    { id: 'montant', header: t('trs.flux.amount'), accessor: (f) => (f.type === 'SORTIE' ? -f.montant : f.montant), numeric: true, cell: (f) => <span className={`num ${f.type === 'SORTIE' ? 'text-danger' : 'text-success'}`}>{f.type === 'SORTIE' ? '−' : '+'}{fmt(f.montant)}</span> },
  ]
  const axis = { fill: 'var(--color-muted)', fontSize: 12 }

  return (
    <div>
      <PageHeader title={t('nav.i.treasury')} subtitle={t('trs.subtitle')}
        actions={<>
          <Link to="/finance/accounts" className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('trs.accountsLink')}</Link>
          <Field label={t('trs.period')} htmlFor="trs-period" className="w-52"><SmartSelect id="trs-period" options={periodOpts} value={days} onChange={(v) => setDays(v === null ? '90' : String(v))} /></Field>
        </>} />
      {cash.error ? <QueryError error={cash.error} onRetry={() => cash.refetch()} /> : cash.isLoading || !s ? <p className="text-muted">{t('common.loading')}</p> : (
        <div className="space-y-6">
          <StatGrid cols={kpis.length > 4 ? 6 : 4}>
            {kpis.map(([k, label, v, tone]) => (
              <Stat key={k} testId={`kpi-${k}`} label={label} value={Number(v) || 0} format={fmt} tone={tone?.replace('text-', '') as StatTone | undefined}
                hint={k === 'toSubmit' && (dash.data?.pendants?.count ?? 0) > 0 ? `${t('trs.kpi.dueCount', { n: dash.data!.pendants.count })} · ${t('common.days', { n: dash.data!.jours_avant_soumission ?? 3 })}` : undefined} />
            ))}
          </StatGrid>
          <section className={card} aria-label={t('trs.chart')}>
            <h2 className="mb-3 font-semibold">{t('trs.chart')}</h2>
            {series.length === 0 ? <p className="text-muted">{t('trs.chartEmpty')}</p> : (
              <div className="h-72" dir="ltr"><ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series}>
                  <CartesianGrid stroke="var(--color-line)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="date" tick={axis} tickLine={false} axisLine={false} {...axisX(t('chart.ax.date'))} />
                  <YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={(v: number) => (v === 0 ? '0' : compactMoney(v, i18n.language))} {...axisY(t('chart.ax.amount'), 96)} />
                  <Tooltip formatter={(v) => fmt(Number(v))} contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-line)', color: 'var(--color-fg)' }} />
                  <Legend wrapperStyle={{ fontSize: 12, color: 'var(--color-fg)' }} />
                  <Bar dataKey="in" name={t('trs.chart.in')} fill="var(--color-success)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="out" name={t('trs.chart.out')} fill="var(--color-danger)" radius={[4, 4, 0, 0]} />
                  <Line dataKey="cum" name={t('trs.chart.cum')} type="monotone" stroke="var(--color-accent)" strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer></div>
            )}
            {series.length > 0 && <ChartCaption>{t('chart.read.trs.flux')}</ChartCaption>}
          </section>
          <div>
            <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-line">
              {tabs.map((k) => <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-4 py-2 font-medium ${tab === k ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-fg'}`}>{t(`trs.tab.${k}`)}</button>)}
            </div>
            {tab === 'flux' && (
              <DataTable id="trs-flux" rows={cash.data?.flux ?? []} columns={fluxCols} getRowId={(f) => `${f.date}|${f.numero}|${f.tiers}|${f.type}|${f.montant}`} exportName="tresorerie-flux"
                facets={[{ id: 'type', label: t('trs.f.type'), accessor: (f) => f.type, format: (v) => t(`status.trs.${v}`) }, { id: 'source', label: t('trs.f.source'), accessor: (f) => f.numero, format: (v) => t(`trs.flux.src.${v}`, { defaultValue: String(v) }) }]} />
            )}
            {tab === 'cheques' && <ChequesTab manager={manager} />}
            {tab === 'lettres' && <LettresTab />}
            {tab === 'especes' && <EspecesTab />}
            {tab === 'batches' && <BatchesTab />}
          </div>
        </div>
      )}
    </div>
  )
}

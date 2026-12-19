import { useState } from 'react'
import { dateLocale } from '../../../lib/format'
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts'
import { axisX, axisY } from '../../../lib/chartScale'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Field, inputCls } from '../../../components/Field'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { ChartBox, Kpi, KpiGrid, Load, Section } from './ui'
import { axisTick, gridStroke, legendStyle, num, tipStyle, useAna, useFmt } from './chartKit'

type Inv = {
  scope_label: string
  summary: { mouvements: number; materiaux: number; entree_qty: number; sortie_qty: number; net_qty: number } | null
  timeline: { period_label: string; mouvements: number; materiaux: number; entree_qty: number; sortie_qty: number; net_qty: number }[]
  by_type: { type: string; mouvements: number; quantite: number }[]
}
const PERIODS = ['week', 'month', 'year'] as const

export function StockTab() {
  const { t, i18n } = useT()
  const f = useFmt()
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('month')
  const [year, setYear] = useState('')
  const [month, setMonth] = useState<number | null>(null)
  // The API rejects a year outside 2000-2100 and only reads `month` for the weekly view: send only valid values.
  const validYear = /^\d{4}$/.test(year) && +year >= 2000 && +year <= 2100
  const params = new URLSearchParams({ period })
  if (validYear) params.set('year', year)
  if (validYear && period === 'week' && month) params.set('month', String(month))
  const q = useAna<Inv>(`/inventory?${params}`, [params.toString()])

  const typeCols: Col<Inv['by_type'][number]>[] = [
    { id: 'type', header: t('ana.type'), accessor: (r) => r.type, cell: (r) => <StatusBadge kind="ana" value={r.type} /> },
    { id: 'n', header: t('ana.moves'), accessor: (r) => num(r.mouvements), numeric: true },
    { id: 'qty', header: t('ana.qty'), accessor: (r) => num(r.quantite), cell: (r) => f.n(r.quantite), numeric: true },
  ]
  const tlCols: Col<Inv['timeline'][number]>[] = [
    { id: 'p', header: t('ana.periodLabel'), accessor: (r) => r.period_label },
    { id: 'n', header: t('ana.moves'), accessor: (r) => num(r.mouvements), numeric: true },
    { id: 'm', header: t('ana.materials'), accessor: (r) => num(r.materiaux), numeric: true },
    { id: 'in', header: t('ana.stk.in'), accessor: (r) => num(r.entree_qty), cell: (r) => f.n(r.entree_qty), numeric: true },
    { id: 'out', header: t('ana.stk.out'), accessor: (r) => num(r.sortie_qty), cell: (r) => f.n(r.sortie_qty), numeric: true },
    { id: 'net', header: t('ana.stk.net'), accessor: (r) => num(r.net_qty), cell: (r) => f.n(r.net_qty), numeric: true },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('ana.stk.granularity')} className="w-44">
          <SmartSelect ariaLabel={t('ana.stk.granularity')} value={period} onChange={(v) => setPeriod((v ?? 'month') as (typeof PERIODS)[number])} options={PERIODS.map((p) => ({ value: p, label: t(`ana.stk.${p}`) }))} />
        </Field>
        <Field label={t('ana.year')} htmlFor="ana-year" className="w-32">
          <input id="ana-year" inputMode="numeric" maxLength={4} placeholder="2026" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ''))} className={inputCls} />
        </Field>
        {period === 'week' && validYear && (
          <Field label={t('ana.month')} className="w-44">
            <SmartSelect ariaLabel={t('ana.month')} value={month} onChange={(v) => setMonth(v === null ? null : Number(v))} clearable
              options={Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: new Intl.DateTimeFormat(dateLocale(i18n.language), { month: 'long' }).format(new Date(2000, i, 1)) }))} />
          </Field>
        )}
      </div>
      <Load q={q}>
        {(d) => (
          <>
            <p className="text-muted">{d.scope_label}</p>
            <KpiGrid>
              <Kpi id="moves" label={t('ana.moves')} value={f.n(d.summary?.mouvements, 0)} sub={t('ana.stk.materialsSub', { n: num(d.summary?.materiaux) })} />
              <Kpi id="in" label={t('ana.stk.in')} value={f.n(d.summary?.entree_qty)} />
              <Kpi id="out" label={t('ana.stk.out')} value={f.n(d.summary?.sortie_qty)} />
              <Kpi id="net" label={t('ana.stk.net')} value={f.n(d.summary?.net_qty)} tone={num(d.summary?.net_qty) < 0 ? 'danger' : undefined} />
            </KpiGrid>
            <Section title={t('ana.stk.timeline')}>
              <ChartBox read={t('chart.read.stk')} label={t('ana.stk.timeline')} empty={d.timeline.length === 0}>
                <BarChart data={d.timeline.map((r) => ({ ...r, entree_qty: num(r.entree_qty), sortie_qty: num(r.sortie_qty) }))}>
                  <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="period_label" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.period'))} />
                  <YAxis tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.qty'), 96)} />
                  <Tooltip contentStyle={tipStyle} />
                  <Legend wrapperStyle={legendStyle} />
                  <Bar dataKey="entree_qty" name={t('ana.stk.in')} fill="var(--color-success)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="sortie_qty" name={t('ana.stk.out')} fill="var(--color-accent)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartBox>
            </Section>
            <div className="grid gap-6 lg:grid-cols-2">
              <Section title={t('ana.stk.detail')}>
                <DataTable id="ana-stock-timeline" rows={d.timeline} columns={tlCols} getRowId={(r) => r.period_label} exportName="analyses-mouvements-periode" />
              </Section>
              <Section title={t('ana.stk.byType')}>
                <DataTable id="ana-stock-bytype" rows={d.by_type} columns={typeCols} getRowId={(r) => r.type} exportName="analyses-mouvements-type" />
              </Section>
            </div>
          </>
        )}
      </Load>
    </div>
  )
}

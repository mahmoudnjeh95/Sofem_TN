import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts'
import { axisX, axisY } from '../../../lib/chartScale'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { ChartBox, Kpi, KpiGrid, Load, PeriodSelect, Section } from './ui'
import { axisTick, gridStroke, legendStyle, num, SERIES, tipStyle, useAna, useFmt } from './chartKit'

type Machine = { id: number; code: string; nom: string; atelier?: string | null; disponibilite_pct: number | null; oee_pct: number | null; nb_maintenances: number; ops_completes: number; pannes: number }
type Oee = { machines: Machine[]; trend: { mois: string; type_maintenance: string; n: number; heures: number }[] }

export function OeeTab() {
  const { t } = useT()
  const f = useFmt()
  const [periode, setPeriode] = useState('30')
  const q = useAna<Oee>(`/oee?periode=${periode}`, [periode])
  const cols: Col<Machine>[] = [
    { id: 'code', header: t('ana.code'), accessor: (r) => r.code },
    { id: 'nom', header: t('ana.machine'), accessor: (r) => r.nom },
    { id: 'atelier', header: t('ana.workshop'), accessor: (r) => r.atelier ?? '' },
    { id: 'oee', header: t('ana.oee.availability'), accessor: (r) => num(r.oee_pct), cell: (r) => <span className={`font-semibold ${num(r.oee_pct) < 60 ? 'text-danger' : num(r.oee_pct) < 85 ? 'text-warning' : 'text-success'}`}>{f.pct(r.oee_pct)}</span>, numeric: true },
    { id: 'maint', header: t('ana.oee.maintenances'), accessor: (r) => num(r.nb_maintenances), numeric: true },
    { id: 'pannes', header: t('ana.oee.breakdowns'), accessor: (r) => num(r.pannes), numeric: true },
    { id: 'ops', header: t('ana.oee.ops'), accessor: (r) => num(r.ops_completes), numeric: true },
  ]
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3"><PeriodSelect value={periode} onChange={setPeriode} label={t('ana.period')} /></div>
      <Load q={q}>
        {(d) => {
          const types = [...new Set(d.trend.map((r) => r.type_maintenance))].sort()
          const months = [...new Set(d.trend.map((r) => r.mois))].sort()
          const trend = months.map((m) => Object.fromEntries([['mois', m], ...types.map((ty) => [ty, num(d.trend.find((r) => r.mois === m && r.type_maintenance === ty)?.n)])]))
          const avg = d.machines.length ? d.machines.reduce((s, m) => s + num(m.oee_pct), 0) / d.machines.length : 0
          return (
            <>
              <KpiGrid>
                <Kpi id="avg" label={t('ana.oee.average')} value={f.pct(avg)} />
                <Kpi id="machines" label={t('ana.oee.machines')} value={f.n(d.machines.length, 0)} />
                <Kpi id="breakdowns" label={t('ana.oee.breakdowns')} value={f.n(d.machines.reduce((s, m) => s + num(m.pannes), 0), 0)} />
                <Kpi id="maintenances" label={t('ana.oee.maintenances')} value={f.n(d.machines.reduce((s, m) => s + num(m.nb_maintenances), 0), 0)} />
              </KpiGrid>
              <p className="text-sm text-muted">{t('ana.oee.hint')}</p>
              <div className="grid gap-6 lg:grid-cols-2">
                <Section title={t('ana.oee.byMachine')}>
                  <ChartBox read={t('chart.read.oee.machine')} label={t('ana.oee.byMachine')} empty={d.machines.length === 0}>
                    <BarChart data={d.machines.map((m) => ({ nom: m.nom, oee: num(m.oee_pct) }))}>
                      <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="nom" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.machine'))} />
                      <YAxis domain={[0, 100]} tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.avail'), 96)} />
                      <Tooltip contentStyle={tipStyle} formatter={(v) => f.pct(v)} />
                      <Legend wrapperStyle={legendStyle} />
                      <Bar dataKey="oee" name={t('ana.oee.availability')} fill="var(--color-accent)" radius={[4, 4, 0, 0]} label={{ position: 'top', fill: 'var(--color-fg)', fontSize: 12 }} />
                    </BarChart>
                  </ChartBox>
                </Section>
                <Section title={t('ana.oee.trend')}>
                  <ChartBox read={t('chart.read.oee.trend')} label={t('ana.oee.trend')} empty={trend.length === 0}>
                    <BarChart data={trend}>
                      <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="mois" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.month'))} />
                      <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.interv'), 96)} />
                      <Tooltip contentStyle={tipStyle} />
                      <Legend wrapperStyle={legendStyle} />
                      {types.map((ty, i) => <Bar key={ty} dataKey={ty} name={t(`ana.oee.type.${ty}`, { defaultValue: ty })} stackId="m" fill={SERIES[i % SERIES.length]} />)}
                    </BarChart>
                  </ChartBox>
                </Section>
              </div>
              <Section title={t('ana.oee.table')}>
                <DataTable id="ana-oee" rows={d.machines} columns={cols} getRowId={(r) => r.id} exportName="analyses-oee" />
              </Section>
            </>
          )
        }}
      </Load>
    </div>
  )
}

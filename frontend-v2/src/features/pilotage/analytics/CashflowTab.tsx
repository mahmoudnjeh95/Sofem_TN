import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { StatusBadge } from '../../../components/StatusBadge'
import { ChartBox, Kpi, KpiGrid, Load, PeriodSelect, Section } from './ui'
import { axisTick, gridStroke, legendStyle, num, tipStyle, useAna, useFmt } from './chartKit'
import { moneyAxis, axisX, axisY } from '../../../lib/chartScale'

type Flux = { date: string; type: 'ENTREE' | 'SORTIE'; numero: string; tiers: string; montant: number; statut: string; mois: string }
type Cash = { summary: { total_sorties: number; total_entrees: number; solde_net: number; en_attente: number }; flux: Flux[] }

export function CashflowTab() {
  const { t, i18n } = useT()
  const f = useFmt()
  const [periode, setPeriode] = useState('90')
  const q = useAna<Cash>(`/cashflow?periode=${periode}`, [periode])
  const cols: Col<Flux>[] = [
    { id: 'date', header: t('ana.date'), accessor: (r) => r.date },
    { id: 'type', header: t('ana.type'), accessor: (r) => r.type, cell: (r) => <StatusBadge kind="ana" value={r.type} /> },
    { id: 'src', header: t('ana.cash.source'), accessor: (r) => r.numero },
    { id: 'tiers', header: t('ana.cash.party'), accessor: (r) => r.tiers },
    { id: 'amount', header: t('ana.amount'), accessor: (r) => (r.type === 'SORTIE' ? -num(r.montant) : num(r.montant)), cell: (r) => f.m(r.montant), numeric: true },
    { id: 'status', header: t('ana.status'), accessor: (r) => r.statut },
  ]
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3"><PeriodSelect value={periode} onChange={setPeriode} label={t('ana.period')} /></div>
      <Load q={q}>
        {(d) => {
          const byMonth = Number(periode) >= 365
          const buckets = new Map<string, { k: string; in: number; out: number }>()
          for (const r of d.flux) {
            const k = byMonth ? r.mois : r.date
            const b = buckets.get(k) ?? { k, in: 0, out: 0 }
            if (r.type === 'ENTREE') b.in += num(r.montant)
            else b.out += num(r.montant)
            buckets.set(k, b)
          }
          const data = [...buckets.values()].sort((a, b) => a.k.localeCompare(b.k))
          return (
            <>
              <KpiGrid>
                <Kpi id="in" label={t('ana.cash.in')} value={f.m(d.summary.total_entrees)} />
                <Kpi id="out" label={t('ana.cash.out')} value={f.m(d.summary.total_sorties)} />
                <Kpi id="net" label={t('ana.cash.net')} value={f.m(d.summary.solde_net)} tone={num(d.summary.solde_net) < 0 ? 'danger' : 'success'} />
                <Kpi id="pending" label={t('ana.cash.pending')} value={f.m(d.summary.en_attente)} sub={t('ana.cash.pendingHint')} />
              </KpiGrid>
              <Section title={t('ana.cash.chart')}>
                <ChartBox read={t('chart.read.cash')} label={t('ana.cash.chart')} empty={data.length === 0}>
                  <BarChart data={data}>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="k" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.period'))} />
                    <YAxis tick={axisTick} tickLine={false} axisLine={false} {...moneyAxis(data.flatMap((r) => [num(r.in), num(r.out)]), i18n.language)} {...axisY(t('chart.ax.amount'), 96)} />
                    <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} />
                    <Legend wrapperStyle={legendStyle} />
                    <Bar dataKey="in" name={t('ana.cash.in')} fill="var(--color-success)" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="out" name={t('ana.cash.out')} fill="var(--color-danger)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartBox>
              </Section>
              <Section title={t('ana.cash.flows')}>
                <DataTable id="ana-cashflow" rows={d.flux} columns={cols} getRowId={(r) => `${r.date}|${r.type}|${r.numero}|${r.tiers}`} exportName="analyses-tresorerie" />
              </Section>
            </>
          )
        }}
      </Load>
    </div>
  )
}

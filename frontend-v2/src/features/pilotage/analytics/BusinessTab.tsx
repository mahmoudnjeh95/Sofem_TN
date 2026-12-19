import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { ChartBox, Delta, Kpi, KpiGrid, Load, Section } from './ui'
import { axisTick, gridStroke, legendStyle, num, tipStyle, useAna, useFmt } from './chartKit'
import { moneyAxis, axisX, axisY } from '../../../lib/chartScale'

type Month = { mois: string; mois_label: string; montant: number; nb_ofs?: number }
type Top = { nom: string; nb_ofs: number; qte_totale: number; ca_total: number; marge_moy_pct: number }
type Biz = {
  revenue_mensuel: Month[]; depenses_mensuel: Month[]
  revenue_ytd: number; depenses_ytd: number; marge_ytd: number; marge_pct_ytd: number; cout_ytd: number; nb_ofs_ytd: number
  revenue_mois: number; nb_factures_ytd?: number; nb_factures_mois?: number; nb_avoirs_ytd?: number; nb_avoirs_mois?: number; pipeline_value: number; pipeline_marge: number; pipeline_count: number
  top_produits: Top[]; projection_hebdo: number; projection_mensuelle: number; projection_annuelle: number
}
type Mom = Partial<{
  production: { total_delta?: number | null; completes_delta?: number | null; retards_delta?: number | null }
  achats: { depenses_delta?: number | null }
  qualite: { taux_delta?: number | null; rebuts_delta?: number | null }
  operateurs: { ops_delta?: number | null }
}>

export function BusinessTab() {
  const { t, i18n } = useT()
  const invoicesSub = (n = 0, a = 0) => a > 0 ? t('ana.biz.invoicesCredits', { n, a }) : t('ana.biz.invoices', { n })
  const f = useFmt()
  const biz = useAna<Biz>('/business')
  const mom = useAna<Mom>('/mom')
  const cols: Col<Top>[] = useMemo(() => [
    { id: 'nom', header: t('ana.product'), accessor: (r) => r.nom },
    { id: 'nb', header: t('ana.nbOfs'), accessor: (r) => num(r.nb_ofs), numeric: true },
    { id: 'qte', header: t('ana.qty'), accessor: (r) => num(r.qte_totale), numeric: true },
    { id: 'ca', header: t('ana.revenue'), accessor: (r) => num(r.ca_total), cell: (r) => f.m(r.ca_total), numeric: true },
    { id: 'marge', header: t('ana.marginPct'), accessor: (r) => num(r.marge_moy_pct), cell: (r) => f.pct(r.marge_moy_pct), numeric: true },
  ], [t, f])

  return (
    <Load q={biz}>
      {(d) => {
        const months = [...new Set([...d.revenue_mensuel, ...d.depenses_mensuel].map((r) => r.mois))].sort()
        const label = (m: string) => [...d.revenue_mensuel, ...d.depenses_mensuel].find((r) => r.mois === m)?.mois_label ?? m
        const series = months.map((m) => ({ label: label(m), revenue: num(d.revenue_mensuel.find((r) => r.mois === m)?.montant), spend: num(d.depenses_mensuel.find((r) => r.mois === m)?.montant) }))
        const mo = mom.data
        const strip: [string, number | null | undefined, boolean?, string?][] = [
          [t('ana.mom.ofs'), mo?.production?.total_delta], [t('ana.mom.done'), mo?.production?.completes_delta],
          [t('ana.mom.late'), mo?.production?.retards_delta, true], [t('ana.mom.spend'), mo?.achats?.depenses_delta, true],
          [t('ana.mom.rate'), mo?.qualite?.taux_delta, false, t('ana.pts')], [t('ana.mom.scrap'), mo?.qualite?.rebuts_delta, true],
          [t('ana.mom.ops'), mo?.operateurs?.ops_delta],
        ]
        return (
          <div className="space-y-6">
            <KpiGrid>
              <Kpi id="revenueYtd" label={t('ana.biz.revenueYtd')} value={f.m(d.revenue_ytd)} sub={invoicesSub(d.nb_factures_ytd, d.nb_avoirs_ytd)} />
              <Kpi id="margin" label={t('ana.biz.margin')} value={f.m(d.marge_ytd)} sub={t('ana.biz.ofsDone', { n: d.nb_ofs_ytd })} tone={d.marge_ytd < 0 ? 'danger' : undefined} />
              <Kpi id="marginPct" label={t('ana.biz.marginPct')} value={f.pct(d.marge_pct_ytd)} />
              <Kpi id="cost" label={t('ana.biz.cost')} value={f.m(d.cout_ytd)} />
              <Kpi id="spendYtd" label={t('ana.biz.spendYtd')} value={f.m(d.depenses_ytd)} />
              <Kpi id="revenueMonth" label={t('ana.biz.revenueMonth')} value={f.m(d.revenue_mois)} sub={invoicesSub(d.nb_factures_mois, d.nb_avoirs_mois)} />
              <Kpi id="pipeline" label={t('ana.biz.pipeline')} value={f.m(d.pipeline_value)} sub={t('ana.biz.pipelineSub', { n: d.pipeline_count, m: f.m(d.pipeline_marge) })} />
              <Kpi id="projection" label={t('ana.biz.projection')} value={f.m(d.projection_mensuelle)} sub={t('ana.biz.projectionSub', { w: f.m(d.projection_hebdo), y: f.m(d.projection_annuelle) })} />
            </KpiGrid>
            <Section title={t('ana.mom.title')}>
              <ul className="grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-4">
                {strip.map(([lbl, v, inv, unit]) => <li key={lbl} className="flex flex-col"><span className="text-sm text-muted">{lbl}</span><Delta v={v} lowerIsBetter={inv} unit={unit} /></li>)}
              </ul>
            </Section>
            <Section title={t('ana.biz.monthly')}>
              <ChartBox read={t('chart.read.biz.monthly')} label={t('ana.biz.monthly')} empty={series.length === 0}>
                <BarChart data={series}>
                  <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.month'))} />
                  <YAxis tick={axisTick} tickLine={false} axisLine={false} {...moneyAxis(series.flatMap((r) => [r.revenue, r.spend]), i18n.language)} {...axisY(t('chart.ax.amount'), 96)} />
                  <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} />
                  <Legend wrapperStyle={legendStyle} />
                  <Bar dataKey="revenue" name={t('ana.revenue')} fill="var(--color-accent)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="spend" name={t('ana.spend')} fill="var(--color-info)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartBox>
            </Section>
            <Section title={t('ana.biz.top')}>
              <div className="mb-4">
                <ChartBox read={t('chart.read.biz.top')} label={t('ana.biz.top')} empty={d.top_produits.length === 0}>
                  <BarChart data={d.top_produits.map((p) => ({ ...p, ca: num(p.ca_total) }))} layout="vertical" margin={{ left: 24 }}>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" tick={axisTick} tickLine={false} axisLine={false} {...moneyAxis(d.top_produits.map((p) => num(p.ca_total)), i18n.language)} width={undefined} {...axisX(t('chart.ax.amount'))} />
                    <YAxis type="category" dataKey="nom" tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.product'), 166)} />
                    <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} />
                    <Legend wrapperStyle={legendStyle} />
                    <Bar dataKey="ca" name={t('ana.revenue')} fill="var(--color-accent)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ChartBox>
              </div>
              <DataTable id="ana-top-products" rows={d.top_produits} columns={cols} getRowId={(r) => r.nom} exportName="analyses-top-produits" />
            </Section>
          </div>
        )
      }}
    </Load>
  )
}

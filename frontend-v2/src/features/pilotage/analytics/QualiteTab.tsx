import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, Tooltip, XAxis, YAxis } from 'recharts'
import { axisX, axisY } from '../../../lib/chartScale'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { StatusBadge } from '../../../components/StatusBadge'
import { ChartBox, Kpi, KpiGrid, Load, Section } from './ui'
import { axisTick, dayOf, gridStroke, legendStyle, num, tipStyle, useAna, useFmt } from './chartKit'

type Nc = { id: number; nc_numero: string; type_defaut?: string | null; description?: string | null; gravite: string; created_at: string; of_numero?: string | null; produit_nom?: string | null; resp_nom?: string | null; resp_prenom?: string | null; age_jours: number; sla_target: number; sla_overdue: boolean }
type Qual = {
  par_mois: { mois: string; mois_label: string; total: number; conformes: number; total_rebut: number; total_controlees: number; taux: number | null }[]
  defauts: { type_defaut: string; n: number }[]
  nc_ouvertes: Nc[]
  nc_par_severite: { severite: string; n: number; ouvertes: number }[]
  rebuts_produit: { produit_nom: string; total_rebut: number; nb_cq: number }[]
  kpis: Partial<{ total_cq: number; conformes: number; non_conformes: number; taux_global: number | null; total_rebut: number; total_controlees: number }>
  nc_kpis: Partial<{ total_nc: number; ouvertes: number; critiques: number; majeures: number; mineures: number; delai_moy_jours: number | null }>
}

export function QualiteTab() {
  const { t } = useT()
  const f = useFmt()
  const q = useAna<Qual>('/qualite')
  const ncCols: Col<Nc>[] = [
    { id: 'num', header: t('ana.nc'), accessor: (r) => r.nc_numero },
    { id: 'gr', header: t('ana.severity'), accessor: (r) => r.gravite, cell: (r) => <StatusBadge kind="gravite" value={r.gravite} /> },
    { id: 'def', header: t('ana.qua.defect'), accessor: (r) => r.type_defaut ?? '' },
    { id: 'of', header: t('ana.of'), accessor: (r) => r.of_numero ?? '' },
    { id: 'prod', header: t('ana.product'), accessor: (r) => r.produit_nom ?? '' },
    { id: 'resp', header: t('ana.qua.owner'), accessor: (r) => [r.resp_prenom, r.resp_nom].filter(Boolean).join(' ') },
    { id: 'date', header: t('ana.date'), accessor: (r) => dayOf(r.created_at) },
    { id: 'age', header: t('ana.qua.age'), accessor: (r) => num(r.age_jours), cell: (r) => t('ana.qua.ageVal', { n: num(r.age_jours), sla: num(r.sla_target) }), numeric: true },
    { id: 'sla', header: t('ana.qua.sla'), accessor: (r) => (r.sla_overdue ? t('ana.qua.overdue') : t('ana.qua.onTime')), cell: (r) => <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${r.sla_overdue ? 'bg-danger-bg text-danger' : 'bg-success-bg text-success'}`}>{r.sla_overdue ? t('ana.qua.overdue') : t('ana.qua.onTime')}</span> },
  ]
  const scrapCols: Col<Qual['rebuts_produit'][number]>[] = [
    { id: 'p', header: t('ana.product'), accessor: (r) => r.produit_nom },
    { id: 'r', header: t('ana.qua.scrap'), accessor: (r) => num(r.total_rebut), numeric: true },
    { id: 'cq', header: t('ana.qua.checks'), accessor: (r) => num(r.nb_cq), numeric: true },
  ]
  const sevCols: Col<Qual['nc_par_severite'][number]>[] = [
    { id: 's', header: t('ana.severity'), accessor: (r) => r.severite, cell: (r) => <StatusBadge kind="gravite" value={r.severite} /> },
    { id: 'n', header: t('ana.qua.total'), accessor: (r) => num(r.n), numeric: true },
    { id: 'o', header: t('ana.qua.open'), accessor: (r) => num(r.ouvertes), numeric: true },
  ]

  return (
    <Load q={q}>
      {(d) => (
        <div className="space-y-6">
          <KpiGrid>
            <Kpi id="rate" label={t('ana.qua.rate')} value={d.kpis.taux_global == null ? '—' : f.pct(d.kpis.taux_global)} sub={t('ana.qua.checksSub', { ok: num(d.kpis.conformes), n: num(d.kpis.total_cq) })} />
            <Kpi id="scrap" label={t('ana.qua.scrap')} value={f.n(d.kpis.total_rebut)} sub={t('ana.qua.inspected', { n: f.n(d.kpis.total_controlees) })} />
            <Kpi id="openNc" label={t('ana.qua.openNc')} value={f.n(d.nc_kpis.ouvertes, 0)} sub={t('ana.qua.ncTotal', { n: num(d.nc_kpis.total_nc) })} tone={num(d.nc_kpis.ouvertes) ? 'warning' : undefined} />
            <Kpi id="criticalNc" label={t('ana.qua.criticalNc')} value={f.n(d.nc_kpis.critiques, 0)} tone={num(d.nc_kpis.critiques) ? 'danger' : undefined} sub={t('ana.qua.resolution', { n: d.nc_kpis.delai_moy_jours == null ? '—' : f.n(d.nc_kpis.delai_moy_jours, 1) })} />
          </KpiGrid>
          <div className="grid gap-6 lg:grid-cols-2">
            <Section title={t('ana.qua.monthly')}>
              <ChartBox read={t('chart.read.qua.monthly')} label={t('ana.qua.monthly')} empty={d.par_mois.length === 0}>
                <ComposedChart data={d.par_mois.map((m) => ({ ...m, taux: m.taux == null ? null : num(m.taux), total_rebut: num(m.total_rebut) }))}>
                  <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="mois_label" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.month'))} />
                  <YAxis yAxisId="l" domain={[0, 100]} tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.conformity'), 96)} />
                  <YAxis yAxisId="r" orientation="right" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.scrap'), 96, true)} />
                  <Tooltip contentStyle={tipStyle} />
                  <Legend wrapperStyle={legendStyle} />
                  <Bar yAxisId="r" dataKey="total_rebut" name={t('ana.qua.scrap')} fill="var(--color-warning)" radius={[4, 4, 0, 0]} />
                  <Line yAxisId="l" type="monotone" dataKey="taux" name={t('ana.qua.rateShort')} stroke="var(--color-success)" strokeWidth={2} dot={{ r: 4, fill: 'var(--color-success)' }} />
                </ComposedChart>
              </ChartBox>
            </Section>
            <Section title={t('ana.qua.defects')}>
              <ChartBox read={t('chart.read.qua.defects')} label={t('ana.qua.defects')} empty={d.defauts.length === 0}>
                <BarChart data={d.defauts.map((x) => ({ ...x, n: num(x.n) }))} layout="vertical" margin={{ left: 24 }}>
                  <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.nc'))} />
                  <YAxis type="category" dataKey="type_defaut" tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.defect'), 176)} />
                  <Tooltip contentStyle={tipStyle} />
                  <Legend wrapperStyle={legendStyle} />
                  <Bar dataKey="n" name={t('ana.qua.nbNc')} fill="var(--color-danger)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ChartBox>
            </Section>
            <Section title={t('ana.qua.bySeverity')}>
              <DataTable id="ana-nc-severity" rows={d.nc_par_severite} columns={sevCols} getRowId={(r) => r.severite} exportName="analyses-nc-gravite" />
            </Section>
            <Section title={t('ana.qua.scrapByProduct')}>
              <DataTable id="ana-scrap-product" rows={d.rebuts_produit} columns={scrapCols} getRowId={(r) => r.produit_nom} exportName="analyses-rebuts-produit" />
            </Section>
          </div>
          <Section title={t('ana.qua.openList')}>
            <DataTable id="ana-open-nc" rows={d.nc_ouvertes} columns={ncCols} getRowId={(r) => r.id} exportName="analyses-nc-ouvertes" />
          </Section>
        </div>
      )}
    </Load>
  )
}

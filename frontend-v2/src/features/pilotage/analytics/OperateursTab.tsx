import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts'
import { axisX, axisY } from '../../../lib/chartScale'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { ChartBox, Kpi, KpiGrid, Load, Section } from './ui'
import { axisTick, gridStroke, legendStyle, num, tipStyle, useAna, useFmt } from './chartKit'

type Perf = { id: number; nom: string; prenom?: string | null; specialite?: string | null; role: string; taux_horaire?: number | null; taux_piece?: number | null; type_taux?: string | null; total_ops: number; ops_terminees: number; duree_totale_min?: number | null; ofs_impliques: number }
type Ops = { performance: Perf[]; specialites: { specialite: string | null; n: number }[]; cout_par_operation: { operation_nom: string; nb: number; duree_moy_min: number; cout_total: number }[] }

export function OperateursTab() {
  const { t } = useT()
  const f = useFmt()
  const q = useAna<Ops>('/operateurs')
  const cols: Col<Perf>[] = [
    { id: 'name', header: t('ana.operator'), accessor: (r) => [r.prenom, r.nom].filter(Boolean).join(' ') },
    { id: 'spec', header: t('ana.opr.specialty'), accessor: (r) => r.specialite ?? '' },
    { id: 'role', header: t('ana.opr.role'), accessor: (r) => r.role },
    { id: 'ops', header: t('ana.opr.ops'), accessor: (r) => num(r.total_ops), numeric: true },
    { id: 'done', header: t('ana.opr.done'), accessor: (r) => num(r.ops_terminees), numeric: true },
    { id: 'hours', header: t('ana.opr.hours'), accessor: (r) => Math.round((num(r.duree_totale_min) / 60) * 10) / 10, cell: (r) => f.n(num(r.duree_totale_min) / 60, 1), numeric: true },
    { id: 'ofs', header: t('ana.opr.ofs'), accessor: (r) => num(r.ofs_impliques), numeric: true },
    { id: 'rate', header: t('ana.opr.rate'), accessor: (r) => num(r.taux_horaire), cell: (r) => (r.taux_horaire == null && r.taux_piece == null ? '—' : `${f.m(r.taux_horaire)} ${t('ana.opr.perHour')} · ${f.m(r.taux_piece)} ${t('ana.opr.perPiece')}`), numeric: true, hidden: true },
  ]
  const costCols: Col<Ops['cout_par_operation'][number]>[] = [
    { id: 'op', header: t('ana.opr.operation'), accessor: (r) => r.operation_nom },
    { id: 'nb', header: t('ana.opr.count'), accessor: (r) => num(r.nb), numeric: true },
    { id: 'avg', header: t('ana.opr.avgDuration'), accessor: (r) => num(r.duree_moy_min), cell: (r) => t('ana.opr.min', { n: f.n(r.duree_moy_min, 0) }), numeric: true },
    { id: 'cost', header: t('ana.opr.labourCost'), accessor: (r) => num(r.cout_total), cell: (r) => f.m(r.cout_total), numeric: true },
  ]
  return (
    <Load q={q}>
      {(d) => {
        const done = d.performance.reduce((s, p) => s + num(p.ops_terminees), 0)
        const minutes = d.performance.reduce((s, p) => s + num(p.duree_totale_min), 0)
        const cost = d.cout_par_operation.reduce((s, p) => s + num(p.cout_total), 0)
        return (
          <div className="space-y-6">
            <KpiGrid>
              <Kpi id="operators" label={t('ana.opr.active')} value={f.n(d.performance.length, 0)} />
              <Kpi id="opsDone" label={t('ana.opr.done')} value={f.n(done, 0)} />
              <Kpi id="hours" label={t('ana.opr.hours')} value={f.n(minutes / 60, 1)} />
              <Kpi id="labour" label={t('ana.opr.labourCost')} value={f.m(cost)} />
            </KpiGrid>
            <div className="grid gap-6 lg:grid-cols-2">
              <Section title={t('ana.opr.bySpecialty')}>
                <ChartBox read={t('chart.read.opr.spec')} label={t('ana.opr.bySpecialty')} empty={d.specialites.length === 0}>
                  <BarChart data={d.specialites.map((s) => ({ specialite: s.specialite ?? t('ana.none'), n: num(s.n) }))}>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="specialite" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.specialty'))} />
                    <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.headcount'), 96)} />
                    <Tooltip contentStyle={tipStyle} />
                    <Legend wrapperStyle={legendStyle} />
                    <Bar dataKey="n" name={t('ana.opr.headcount')} fill="var(--color-info)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartBox>
              </Section>
              <Section title={t('ana.opr.costByOp')}>
                <ChartBox read={t('chart.read.opr.cost')} label={t('ana.opr.costByOp')} empty={d.cout_par_operation.length === 0}>
                  <BarChart data={d.cout_par_operation.map((c) => ({ ...c, cout_total: num(c.cout_total) }))} layout="vertical" margin={{ left: 24 }}>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.amount'))} />
                    <YAxis type="category" dataKey="operation_nom" tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.operation'), 136)} />
                    <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} />
                    <Legend wrapperStyle={legendStyle} />
                    <Bar dataKey="cout_total" name={t('ana.opr.labourCost')} fill="var(--color-accent)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ChartBox>
              </Section>
            </div>
            <Section title={t('ana.opr.perf')}>
              <DataTable id="ana-operators" rows={d.performance} columns={cols} getRowId={(r) => r.id} exportName="analyses-operateurs" />
            </Section>
            <Section title={t('ana.opr.costTable')}>
              <DataTable id="ana-operation-costs" rows={d.cout_par_operation} columns={costCols} getRowId={(r) => r.operation_nom} exportName="analyses-cout-operations" />
            </Section>
          </div>
        )
      }}
    </Load>
  )
}

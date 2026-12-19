import { useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts'
import { axisX, axisY } from '../../../lib/chartScale'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { ChartBox, Kpi, KpiGrid, Load, Section } from './ui'
import { axisTick, gridStroke, legendStyle, num, tipStyle, useAna, useFmt } from './chartKit'

type Mat = { id: number; code: string; nom: string; unite: string; stock_actuel: number; stock_minimum: number; prix_unitaire: number; prix_wac: number; stock_value: number }
type Mv = { date: string; created_at: string; type: string; quantite: number; prix_unitaire: number; wac: number; stock: number; stock_value: number; document_type?: string | null; reference?: string | null; motif?: string | null }
type Detail = { error?: string; materiau: Mat | null; mouvements: Mv[]; stats: Partial<{ prix_min: number; prix_max: number; prix_last: number; wac_actuel: number; stock_value: number; nb_entrees: number; nb_sorties: number }> }

export function MateriauxTab() {
  const { t } = useT()
  const f = useFmt()
  const [id, setId] = useState<number | null>(null)
  const list = useAna<Mat[]>('/materiaux')
  const detail = useAna<Detail>(`/materiaux/${id}`, [id], id !== null)
  const cols: Col<Mat>[] = [
    { id: 'code', header: t('ana.code'), accessor: (r) => r.code },
    { id: 'nom', header: t('ana.material'), accessor: (r) => r.nom },
    { id: 'stock', header: t('ana.stock'), accessor: (r) => num(r.stock_actuel), cell: (r) => `${f.n(r.stock_actuel)} ${r.unite ?? ''}`, numeric: true },
    { id: 'pu', header: t('ana.mat.lastPrice'), accessor: (r) => num(r.prix_unitaire), cell: (r) => f.m(r.prix_unitaire), numeric: true },
    { id: 'wac', header: t('ana.mat.wac'), accessor: (r) => num(r.prix_wac), cell: (r) => f.m(r.prix_wac), numeric: true },
    { id: 'value', header: t('ana.stockValue'), accessor: (r) => num(r.stock_value), cell: (r) => f.m(r.stock_value), numeric: true },
  ]
  const mvCols: Col<Mv>[] = [
    { id: 'date', header: t('ana.date'), accessor: (r) => r.created_at },
    { id: 'type', header: t('ana.type'), accessor: (r) => r.type, cell: (r) => <StatusBadge kind="ana" value={r.type} /> },
    { id: 'qty', header: t('ana.qty'), accessor: (r) => num(r.quantite), cell: (r) => f.n(r.quantite), numeric: true },
    { id: 'pu', header: t('ana.unitPrice'), accessor: (r) => num(r.prix_unitaire), cell: (r) => (num(r.prix_unitaire) ? f.m(r.prix_unitaire) : '—'), numeric: true },
    { id: 'wac', header: t('ana.mat.wac'), accessor: (r) => num(r.wac), cell: (r) => f.m(r.wac), numeric: true },
    { id: 'stock', header: t('ana.stock'), accessor: (r) => num(r.stock), cell: (r) => f.n(r.stock), numeric: true },
    { id: 'val', header: t('ana.stockValue'), accessor: (r) => num(r.stock_value), cell: (r) => f.m(r.stock_value), numeric: true },
    { id: 'doc', header: t('ana.mat.document'), accessor: (r) => [r.document_type, r.reference].filter(Boolean).join(' ') || r.motif || '' },
  ]

  return (
    <Load q={list}>
      {(mats) => (
        <div className="space-y-6">
          <div className="max-w-md">
            <SmartSelect ariaLabel={t('ana.material')} placeholder={t('ana.mat.pick')} value={id} onChange={(v) => setId(v === null ? null : Number(v))} clearable
              options={mats.map((m) => ({ value: m.id, label: m.nom, hint: m.code }))} />
          </div>
          {id === null ? (
            <Section title={t('ana.mat.all')}>
              <DataTable id="ana-materials" rows={mats} columns={cols} getRowId={(r) => r.id} onRowClick={(r) => setId(r.id)} exportName="analyses-materiaux" />
            </Section>
          ) : (
            <Load q={detail}>
              {(d) => {
                if (!d.materiau) return <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{d.error ?? t('common.loadError')}</p>
                const s = d.stats
                const series = d.mouvements.map((m) => ({ ...m, prix: num(m.prix_unitaire) || null, wac: num(m.wac), stock: num(m.stock) }))
                return (
                  <>
                    <h2 className="text-lg font-semibold">{d.materiau.nom} <span className="text-muted">({d.materiau.code})</span></h2>
                    <KpiGrid>
                      <Kpi id="wac" label={t('ana.mat.wac')} value={f.m(s.wac_actuel)} />
                      <Kpi id="last" label={t('ana.mat.lastPrice')} value={f.m(s.prix_last)} sub={`${f.m(s.prix_min)} – ${f.m(s.prix_max)}`} />
                      <Kpi id="value" label={t('ana.stockValue')} value={f.m(s.stock_value)} sub={`${f.n(d.materiau.stock_actuel)} ${d.materiau.unite ?? ''}`} />
                      <Kpi id="entries" label={t('ana.mat.entries')} value={f.n(s.nb_entrees, 0)} sub={t('ana.mat.exits', { n: num(s.nb_sorties) })} />
                    </KpiGrid>
                    <div className="grid gap-6 lg:grid-cols-2">
                      <Section title={t('ana.mat.priceChart')}>
                        <ChartBox read={t('chart.read.mat.price')} label={t('ana.mat.priceChart')} empty={series.length === 0}>
                          <LineChart data={series}>
                            <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="date" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.date'))} />
                            <YAxis domain={['auto', 'auto']} tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.unitPrice'), 96)} />
                            <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} />
                            <Legend wrapperStyle={legendStyle} />
                            <Line type="stepAfter" dataKey="prix" name={t('ana.mat.purchasePrice')} stroke="var(--color-info)" strokeWidth={2} dot={{ r: 4, fill: 'var(--color-info)' }} connectNulls />
                            <Line type="stepAfter" dataKey="wac" name={t('ana.mat.wac')} stroke="var(--color-accent)" strokeWidth={2} strokeDasharray="6 3" dot={false} />
                          </LineChart>
                        </ChartBox>
                      </Section>
                      <Section title={t('ana.mat.stockChart')}>
                        <ChartBox read={t('chart.read.mat.stock')} label={t('ana.mat.stockChart')} empty={series.length === 0}>
                          <LineChart data={series}>
                            <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="date" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.date'))} />
                            <YAxis tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.stock'), 96)} />
                            <Tooltip contentStyle={tipStyle} />
                            <Legend wrapperStyle={legendStyle} />
                            <Line type="stepAfter" dataKey="stock" name={t('ana.stock')} stroke="var(--color-success)" strokeWidth={2} dot={false} />
                          </LineChart>
                        </ChartBox>
                      </Section>
                    </div>
                    <Section title={t('ana.mat.history')}>
                      <DataTable id="ana-material-moves" rows={d.mouvements} columns={mvCols} getRowId={(r) => `${r.created_at}|${r.type}|${r.reference}|${r.quantite}`} exportName="analyses-materiau-mouvements" />
                    </Section>
                  </>
                )
              }}
            </Load>
          )}
        </div>
      )}
    </Load>
  )
}

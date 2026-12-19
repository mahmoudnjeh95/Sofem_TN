import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts'
import { axisX, axisY } from '../../../lib/chartScale'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { ChartBox, Kpi, KpiGrid, Load, Section } from './ui'
import { axisTick, dayOf, gridStroke, legendStyle, num, tipStyle, useAna, useFmt } from './chartKit'

type Late = { id: number; numero: string; date_echeance: string; statut: string; priorite: string; produit_nom: string; client_nom?: string | null; jours_retard: number }
type Price = { nom: string; code?: string | null; nb_ofs: number; prix_min?: number | null; prix_moyen?: number | null; prix_max?: number | null; dernier_prix?: number | null }
type Variant = { produit_nom: string; produit_code?: string | null; variant_key: string; nb_ofs: number; qte_totale: number; delta_moyen?: number | null; ca_estime?: number | null }
type Prod = {
  par_mois: { mois: string; mois_label: string; total: number; completes: number; annules: number; urgents: number }[]
  statuts: { statut: string; n: number }[]
  retards: Late[]
  couts_produits: { produit_nom: string; nb_ofs: number; cout_mat_moyen: number }[]
  ateliers: { atelier: string | null; n: number; en_cours: number }[]
  price_history: Price[]
  variants: Variant[]
}
type Point = { numero: string; date_label: string; prix: number; quantite: number; statut: string }

export function ProductionTab() {
  const { t } = useT()
  const f = useFmt()
  const q = useAna<Prod>('/production')
  const [product, setProduct] = useState<string | null>(null)
  const pts = useAna<Point[]>(`/price-history?produit_nom=${encodeURIComponent(product ?? '')}`, [product], product !== null)

  const lateCols: Col<Late>[] = [
    { id: 'numero', header: t('ana.of'), accessor: (r) => r.numero },
    { id: 'produit', header: t('ana.product'), accessor: (r) => r.produit_nom },
    { id: 'client', header: t('ana.client'), accessor: (r) => r.client_nom ?? '' },
    { id: 'echeance', header: t('ana.dueDate'), accessor: (r) => dayOf(r.date_echeance) },
    { id: 'jours', header: t('ana.daysLate'), accessor: (r) => num(r.jours_retard), numeric: true },
    { id: 'prio', header: t('ana.priority'), accessor: (r) => r.priorite, cell: (r) => <StatusBadge kind="priorite" value={r.priorite} /> },
    { id: 'statut', header: t('ana.status'), accessor: (r) => r.statut, cell: (r) => <StatusBadge kind="of" value={r.statut} /> },
  ]
  const priceCols: Col<Price>[] = [
    { id: 'nom', header: t('ana.product'), accessor: (r) => r.nom },
    { id: 'code', header: t('ana.code'), accessor: (r) => r.code ?? '' },
    { id: 'nb', header: t('ana.nbOfs'), accessor: (r) => num(r.nb_ofs), numeric: true },
    { id: 'min', header: t('ana.priceMin'), accessor: (r) => num(r.prix_min), cell: (r) => (r.prix_min == null ? '—' : f.m(r.prix_min)), numeric: true },
    { id: 'avg', header: t('ana.priceAvg'), accessor: (r) => num(r.prix_moyen), cell: (r) => (r.prix_moyen == null ? '—' : f.m(r.prix_moyen)), numeric: true },
    { id: 'max', header: t('ana.priceMax'), accessor: (r) => num(r.prix_max), cell: (r) => (r.prix_max == null ? '—' : f.m(r.prix_max)), numeric: true },
    { id: 'last', header: t('ana.priceLast'), accessor: (r) => num(r.dernier_prix), cell: (r) => (r.dernier_prix == null ? '—' : f.m(r.dernier_prix)), numeric: true },
  ]
  const varCols: Col<Variant>[] = [
    { id: 'produit', header: t('ana.product'), accessor: (r) => r.produit_nom },
    { id: 'variant', header: t('ana.variant'), accessor: (r) => r.variant_key },
    { id: 'nb', header: t('ana.nbOfs'), accessor: (r) => num(r.nb_ofs), numeric: true },
    { id: 'qte', header: t('ana.qty'), accessor: (r) => num(r.qte_totale), numeric: true },
    { id: 'delta', header: t('ana.priceDelta'), accessor: (r) => num(r.delta_moyen), cell: (r) => f.m(r.delta_moyen), numeric: true },
    { id: 'ca', header: t('ana.estRevenue'), accessor: (r) => num(r.ca_estime), cell: (r) => f.m(r.ca_estime), numeric: true },
  ]
  const costCols: Col<Prod['couts_produits'][number]>[] = [
    { id: 'produit', header: t('ana.product'), accessor: (r) => r.produit_nom },
    { id: 'nb', header: t('ana.nbOfs'), accessor: (r) => num(r.nb_ofs), numeric: true },
    { id: 'cout', header: t('ana.avgMaterialCost'), accessor: (r) => num(r.cout_mat_moyen), cell: (r) => f.m(r.cout_mat_moyen), numeric: true },
  ]

  return (
    <Load q={q}>
      {(d) => {
        const total = d.par_mois.reduce((s, m) => s + num(m.total), 0)
        const done = d.par_mois.reduce((s, m) => s + num(m.completes), 0)
        const active = d.statuts.filter((s) => !['COMPLETED', 'CANCELLED'].includes(s.statut)).reduce((s, x) => s + num(x.n), 0)
        const products = d.price_history.map((p) => ({ value: p.nom, label: p.nom, hint: p.code ?? undefined }))
        return (
          <div className="space-y-6">
            <KpiGrid>
              <Kpi id="ofs12" label={t('ana.prod.total')} value={f.n(total, 0)} />
              <Kpi id="done12" label={t('ana.prod.done')} value={f.n(done, 0)} sub={t('ana.prod.doneRate', { p: total ? Math.round((done / total) * 100) : 0 })} />
              <Kpi id="active" label={t('ana.prod.active')} value={f.n(active, 0)} />
              <Kpi id="late" label={t('ana.prod.late')} value={f.n(d.retards.length, 0)} tone={d.retards.length ? 'danger' : undefined} />
            </KpiGrid>
            <div className="grid gap-6 lg:grid-cols-2">
              <Section title={t('ana.prod.perMonth')}>
                <ChartBox read={t('chart.read.prod.month')} label={t('ana.prod.perMonth')} empty={d.par_mois.length === 0}>
                  <BarChart data={d.par_mois.map((m) => ({ ...m, total: num(m.total), completes: num(m.completes), annules: num(m.annules), urgents: num(m.urgents) }))}>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="mois_label" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.month'))} />
                    <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.ofs'), 96)} />
                    <Tooltip contentStyle={tipStyle} />
                    <Legend wrapperStyle={legendStyle} />
                    <Bar dataKey="total" name={t('ana.prod.created')} fill="var(--color-accent)" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="completes" name={t('ana.prod.completed')} fill="var(--color-success)" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="urgents" name={t('ana.prod.urgent')} fill="var(--color-warning)" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="annules" name={t('ana.prod.cancelled')} fill="var(--color-danger)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartBox>
              </Section>
              <Section title={t('ana.prod.workshops')}>
                <ChartBox read={t('chart.read.prod.ws')} label={t('ana.prod.workshops')} empty={d.ateliers.length === 0}>
                  <BarChart data={d.ateliers.map((a) => ({ atelier: a.atelier ?? t('ana.none'), n: num(a.n), en_cours: num(a.en_cours) }))}>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="atelier" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.workshop'))} />
                    <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.ofs'), 96)} />
                    <Tooltip contentStyle={tipStyle} />
                    <Legend wrapperStyle={legendStyle} />
                    <Bar dataKey="n" name={t('ana.prod.open')} fill="var(--color-info)" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="en_cours" name={t('ana.prod.running')} fill="var(--color-accent)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartBox>
              </Section>
            </div>
            <Section title={t('ana.prod.statuses')}>
              {d.statuts.length === 0 ? <p className="text-muted">{t('ana.noData')}</p> : (
                <ul className="flex flex-wrap gap-4">{d.statuts.map((s) => <li key={s.statut} className="flex items-center gap-2"><StatusBadge kind="of" value={s.statut} /><span className="num font-semibold">{f.n(s.n, 0)}</span></li>)}</ul>
              )}
            </Section>
            <Section title={t('ana.prod.lateTitle')}>
              <DataTable id="ana-late-ofs" rows={d.retards} columns={lateCols} getRowId={(r) => r.id} exportName="analyses-of-en-retard" />
            </Section>
            <Section title={t('ana.prod.costs')}>
              <DataTable id="ana-product-costs" rows={d.couts_produits} columns={costCols} getRowId={(r) => r.produit_nom} exportName="analyses-couts-produits" />
            </Section>
            <Section title={t('ana.prod.prices')}>
              <div className="mb-4 max-w-sm">
                <SmartSelect ariaLabel={t('ana.product')} placeholder={t('ana.product')} options={products} value={product} onChange={(v) => setProduct(v === null ? null : String(v))} clearable />
              </div>
              {product !== null && (
                <div className="mb-4">
                  <Load q={pts}>
                    {(rows) => (
                      <>
                        <p className="mb-2 text-sm text-muted">{t('ana.prod.points', { n: rows.length })}</p>
                        <ChartBox read={t('chart.read.prod.price')} label={t('ana.prod.priceTrend', { name: product })} empty={rows.length === 0}>
                          <LineChart data={rows.map((r) => ({ ...r, prix: num(r.prix) }))}>
                            <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="date_label" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.date'))} />
                            <YAxis domain={['auto', 'auto']} tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.unitPrice'), 96)} />
                            <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} labelFormatter={(l, p) => `${l} · ${p?.[0]?.payload?.numero ?? ''}`} />
                            <Legend wrapperStyle={legendStyle} />
                            <Line type="monotone" dataKey="prix" name={t('ana.unitPrice')} stroke="var(--color-accent)" strokeWidth={2} dot={{ r: 4, fill: 'var(--color-accent)' }} />
                          </LineChart>
                        </ChartBox>
                      </>
                    )}
                  </Load>
                </div>
              )}
              <DataTable id="ana-price-history" rows={d.price_history} columns={priceCols} getRowId={(r) => r.nom} onRowClick={(r) => setProduct(r.nom)} exportName="analyses-prix-produits" />
            </Section>
            <Section title={t('ana.prod.variants')}>
              <DataTable id="ana-variants" rows={d.variants} columns={varCols} getRowId={(r) => `${r.produit_nom}|${r.variant_key}`} exportName="analyses-variantes" />
            </Section>
          </div>
        )
      }}
    </Load>
  )
}

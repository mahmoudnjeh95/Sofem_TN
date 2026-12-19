import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { StatusBadge } from '../../../components/StatusBadge'
import { ChartBox, Kpi, KpiGrid, Load, Section } from './ui'
import { axisTick, dayOf, gridStroke, legendStyle, num, tipStyle, useAna, useFmt } from './chartKit'
import { moneyAxis, axisX, axisY } from '../../../lib/chartScale'

type Stock = { nom: string; code: string; unite: string; stock_actuel: number; stock_minimum: number; pct: number; prix_unitaire: number; valeur_stock: number }
type Mv = { type: string; quantite: number; stock_avant: number; stock_apres: number; motif?: string | null; created_at: string; materiau_nom: string; unite?: string; of_numero?: string | null }
type Br = { br_numero: string; created_at: string; bc_numero: string; fournisseur: string; da_numero?: string | null }
type Achats = {
  stock: Stock[]
  stock_health: { critique: number; bas: number; ok: number; total: number; valeur_totale: number } | null
  valeur_totale_stock: number
  da_statuts: { statut: string; n: number }[]
  pipeline: { da_pending: number; bc_envoye: number; br_attente: number } | null
  overdue_bc: number
  depenses_mensuelles: { mois: string; mois_label: string; nb_brs: number; montant: number }[]
  top_fournisseurs: { fournisseur: string; nb_bc: number; montant_total: number }[]
  delai_livraison: { delai_moyen_jours: number | null; nb_commandes: number } | null
  mouvements: Mv[]
  brs_attente: Br[]
}

export function AchatsTab() {
  const { t, i18n } = useT()
  const f = useFmt()
  const q = useAna<Achats>('/achats')
  const stockCols: Col<Stock>[] = [
    { id: 'nom', header: t('ana.material'), accessor: (r) => r.nom },
    { id: 'code', header: t('ana.code'), accessor: (r) => r.code },
    { id: 'stock', header: t('ana.stock'), accessor: (r) => num(r.stock_actuel), cell: (r) => `${f.n(r.stock_actuel)} ${r.unite ?? ''}`, numeric: true },
    { id: 'min', header: t('ana.stockMin'), accessor: (r) => num(r.stock_minimum), cell: (r) => f.n(r.stock_minimum), numeric: true },
    { id: 'pct', header: t('ana.stockPct'), accessor: (r) => num(r.pct), cell: (r) => <span className={num(r.pct) <= 100 && num(r.stock_minimum) > 0 ? 'font-semibold text-danger' : ''}>{f.n(r.pct, 0)} %</span>, numeric: true },
    { id: 'value', header: t('ana.stockValue'), accessor: (r) => num(r.valeur_stock), cell: (r) => f.m(r.valeur_stock), numeric: true },
  ]
  const mvCols: Col<Mv>[] = [
    { id: 'date', header: t('ana.date'), accessor: (r) => dayOf(r.created_at) },
    { id: 'type', header: t('ana.type'), accessor: (r) => r.type, cell: (r) => <StatusBadge kind="ana" value={r.type} /> },
    { id: 'mat', header: t('ana.material'), accessor: (r) => r.materiau_nom },
    { id: 'qty', header: t('ana.qty'), accessor: (r) => num(r.quantite), cell: (r) => `${f.n(r.quantite)} ${r.unite ?? ''}`, numeric: true },
    { id: 'before', header: t('ana.stockBefore'), accessor: (r) => num(r.stock_avant), cell: (r) => f.n(r.stock_avant), numeric: true },
    { id: 'after', header: t('ana.stockAfter'), accessor: (r) => num(r.stock_apres), cell: (r) => f.n(r.stock_apres), numeric: true },
    { id: 'ref', header: t('ana.reason'), accessor: (r) => r.of_numero ?? r.motif ?? '' },
  ]
  const brCols: Col<Br>[] = [
    { id: 'br', header: t('ana.br'), accessor: (r) => r.br_numero },
    { id: 'bc', header: t('ana.bc'), accessor: (r) => r.bc_numero },
    { id: 'da', header: t('ana.da'), accessor: (r) => r.da_numero ?? '' },
    { id: 'four', header: t('ana.supplier'), accessor: (r) => r.fournisseur },
    { id: 'date', header: t('ana.date'), accessor: (r) => dayOf(r.created_at) },
  ]

  return (
    <Load q={q}>
      {(d) => {
        const h = d.stock_health
        const health = h ? [{ k: t('ana.ach.critical'), n: num(h.critique), fill: 'var(--color-danger)' }, { k: t('ana.ach.low'), n: num(h.bas), fill: 'var(--color-warning)' }, { k: t('ana.ach.ok'), n: num(h.ok), fill: 'var(--color-success)' }] : []
        return (
          <div className="space-y-6">
            <KpiGrid>
              <Kpi id="stockValue" label={t('ana.ach.stockValue')} value={f.m(d.valeur_totale_stock)} sub={t('ana.ach.refs', { n: num(h?.total) })} />
              <Kpi id="overdueBc" label={t('ana.ach.overdue')} value={f.n(d.overdue_bc, 0)} tone={d.overdue_bc ? 'danger' : undefined} />
              <Kpi id="leadTime" label={t('ana.ach.leadTime')} value={d.delai_livraison?.delai_moyen_jours == null ? '—' : t('ana.ach.days', { n: f.n(d.delai_livraison.delai_moyen_jours, 1) })} sub={t('ana.ach.orders', { n: num(d.delai_livraison?.nb_commandes) })} />
              <Kpi id="pipeline" label={t('ana.ach.pipeline')} value={t('ana.ach.pipelineVal', { da: num(d.pipeline?.da_pending), bc: num(d.pipeline?.bc_envoye), br: num(d.pipeline?.br_attente) })} />
            </KpiGrid>
            <div className="grid gap-6 lg:grid-cols-2">
              <Section title={t('ana.ach.spendMonthly')}>
                <ChartBox read={t('chart.read.ach.spend')} label={t('ana.ach.spendMonthly')} empty={d.depenses_mensuelles.length === 0}>
                  <BarChart data={d.depenses_mensuelles.map((r) => ({ ...r, montant: num(r.montant) }))}>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="mois_label" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.month'))} />
                    <YAxis tick={axisTick} tickLine={false} axisLine={false} {...moneyAxis(d.depenses_mensuelles.map((r) => num(r.montant)), i18n.language)} {...axisY(t('chart.ax.amount'), 96)} />
                    <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} />
                    <Legend wrapperStyle={legendStyle} />
                    <Bar dataKey="montant" name={t('ana.spend')} fill="var(--color-info)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartBox>
              </Section>
              <Section title={t('ana.ach.topSuppliers')}>
                <ChartBox read={t('chart.read.ach.top')} label={t('ana.ach.topSuppliers')} empty={d.top_fournisseurs.length === 0}>
                  <BarChart data={d.top_fournisseurs.map((r) => ({ ...r, montant_total: num(r.montant_total) }))} layout="vertical" margin={{ left: 24 }}>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" tick={axisTick} tickLine={false} axisLine={false} {...moneyAxis(d.top_fournisseurs.map((r) => num(r.montant_total)), i18n.language)} width={undefined} {...axisX(t('chart.ax.amount'))} />
                    <YAxis type="category" dataKey="fournisseur" tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.supplier'), 146)} />
                    <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} />
                    <Legend wrapperStyle={legendStyle} />
                    <Bar dataKey="montant_total" name={t('ana.spend')} fill="var(--color-accent)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ChartBox>
                <ul className="mt-3 divide-y divide-line">
                  {d.top_fournisseurs.map((r) => <li key={r.fournisseur} className="flex justify-between py-1.5"><span>{r.fournisseur}</span><span className="num text-muted">{t('ana.ach.bcCount', { n: num(r.nb_bc) })} · {f.m(r.montant_total)}</span></li>)}
                </ul>
              </Section>
              <Section title={t('ana.ach.health')}>
                <ChartBox read={t('chart.read.ach.health')} label={t('ana.ach.health')} empty={health.length === 0}>
                  <BarChart data={health}>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="k" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.status'))} />
                    <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.materials'), 96)} />
                    <Tooltip contentStyle={tipStyle} />
                    <Legend wrapperStyle={{ fontSize: 12, color: 'var(--color-fg)' }} />
                    <Bar dataKey="n" name={t('ana.ach.materials')} radius={[4, 4, 0, 0]} label={{ position: 'top', fill: 'var(--color-fg)', fontSize: 12 }} />
                  </BarChart>
                </ChartBox>
                <p className="mt-2 text-sm text-muted">{health.map((x) => `${x.k} : ${x.n}`).join(' · ')}</p>
              </Section>
              <Section title={t('ana.ach.daStatuses')}>
                {d.da_statuts.length === 0 ? <p className="text-muted">{t('ana.noData')}</p> : (
                  <ul className="flex flex-wrap gap-4">{d.da_statuts.map((s) => <li key={s.statut} className="flex items-center gap-2"><StatusBadge kind="da" value={s.statut} /><span className="num font-semibold">{f.n(s.n, 0)}</span></li>)}</ul>
                )}
              </Section>
            </div>
            <Section title={t('ana.ach.pendingBr')}>
              <DataTable id="ana-br-pending" rows={d.brs_attente} columns={brCols} getRowId={(r) => r.br_numero} exportName="analyses-br-en-attente" />
            </Section>
            <Section title={t('ana.ach.stockByRatio')}>
              <DataTable id="ana-stock-ratio" rows={d.stock} columns={stockCols} getRowId={(r) => r.code} exportName="analyses-stock" />
            </Section>
            <Section title={t('ana.ach.recentMoves')}>
              <DataTable id="ana-recent-moves" rows={d.mouvements} columns={mvCols} getRowId={(r) => `${r.created_at}|${r.materiau_nom}|${r.type}`} exportName="analyses-mouvements-recents" />
            </Section>
          </div>
        )
      }}
    </Load>
  )
}

import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts'
import { axisX, axisY } from '../../../lib/chartScale'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { StatusBadge } from '../../../components/StatusBadge'
import { ChartBox, Load, PeriodSelect, Section } from './ui'
import { axisTick, dayOf, gridStroke, legendStyle, num, tipStyle, useAna, useFmt } from './chartKit'

type Row = { fournisseur: string; nb_commandes: number; taux_livraison_pct: number; delai_moyen_jours: number; variance_prix_pct: number; taux_nc_pct: number; score: number }
type Bc = {
  id: number; bc_numero: string; bc_statut: string; created_at: string; date_livraison_prevue?: string | null; montant_recu: number; nb_br: number; nb_br_complet: number
  lignes: { description?: string | null; unite?: string | null; quantite: number; materiau_nom?: string | null }[]
}

export function FournisseursTab() {
  const { t } = useT()
  const f = useFmt()
  const [periode, setPeriode] = useState('365')
  const [open, setOpen] = useState<string | null>(null)
  const q = useAna<Row[]>(`/fournisseurs?periode=${periode}`, [periode])
  const bcs = useAna<Bc[]>(`/fournisseurs/${encodeURIComponent(open ?? '')}/bcs`, [open], open !== null)

  const cols: Col<Row>[] = [
    { id: 'name', header: t('ana.supplier'), accessor: (r) => r.fournisseur },
    { id: 'nb', header: t('ana.sup.orders'), accessor: (r) => num(r.nb_commandes), numeric: true },
    { id: 'taux', header: t('ana.sup.deliveryRate'), accessor: (r) => num(r.taux_livraison_pct), cell: (r) => f.pct(r.taux_livraison_pct), numeric: true },
    { id: 'delai', header: t('ana.sup.leadTime'), accessor: (r) => num(r.delai_moyen_jours), cell: (r) => t('ana.ach.days', { n: f.n(r.delai_moyen_jours, 1) }), numeric: true },
    { id: 'var', header: t('ana.sup.priceVariance'), accessor: (r) => num(r.variance_prix_pct), cell: (r) => <span className={num(r.variance_prix_pct) > 0 ? 'text-danger' : ''}>{f.signed(num(r.variance_prix_pct))} %</span>, numeric: true },
    { id: 'nc', header: t('ana.sup.ncRate'), accessor: (r) => num(r.taux_nc_pct), cell: (r) => f.pct(r.taux_nc_pct), numeric: true },
    { id: 'score', header: t('ana.sup.score'), accessor: (r) => num(r.score), cell: (r) => <span className="font-semibold">{f.n(r.score, 1)} / 100</span>, numeric: true },
  ]
  const bcCols: Col<Bc>[] = [
    { id: 'num', header: t('ana.bc'), accessor: (r) => r.bc_numero },
    { id: 'st', header: t('ana.status'), accessor: (r) => r.bc_statut, cell: (r) => <StatusBadge kind="bc" value={r.bc_statut} /> },
    { id: 'date', header: t('ana.date'), accessor: (r) => dayOf(r.created_at) },
    { id: 'due', header: t('ana.dueDate'), accessor: (r) => dayOf(r.date_livraison_prevue) },
    { id: 'brs', header: t('ana.sup.receipts'), accessor: (r) => num(r.nb_br), cell: (r) => `${r.nb_br_complet} / ${r.nb_br}`, numeric: true },
    { id: 'recu', header: t('ana.sup.received'), accessor: (r) => num(r.montant_recu), cell: (r) => f.m(r.montant_recu), numeric: true },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3"><PeriodSelect value={periode} onChange={setPeriode} label={t('ana.period')} /></div>
      <Load q={q}>
        {(rows) => (
          <>
            <Section title={t('ana.sup.scoreChart')}>
              <ChartBox read={t('chart.read.sup.score')} label={t('ana.sup.scoreChart')} empty={rows.length === 0} height="h-72">
                <BarChart data={rows.slice(0, 12).map((r) => ({ ...r, score: num(r.score), taux: num(r.taux_livraison_pct) }))} layout="vertical" margin={{ left: 24 }}>
                  <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" domain={[0, 100]} tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.score'))} />
                  <YAxis type="category" dataKey="fournisseur" tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.supplier'), 156)} />
                  <Tooltip contentStyle={tipStyle} />
                  <Legend wrapperStyle={legendStyle} />
                  <Bar dataKey="score" name={t('ana.sup.score')} fill="var(--color-accent)" radius={[0, 4, 4, 0]} />
                  <Bar dataKey="taux" name={t('ana.sup.deliveryRate')} fill="var(--color-info)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ChartBox>
            </Section>
            <Section title={t('ana.sup.table')}>
              <p className="mb-3 text-sm text-muted">{t('ana.sup.hint')}</p>
              <DataTable id="ana-suppliers" rows={rows} columns={cols} getRowId={(r) => r.fournisseur} onRowClick={(r) => setOpen(r.fournisseur)} exportName="analyses-fournisseurs" />
            </Section>
          </>
        )}
      </Load>
      <Drawer open={open !== null} onOpenChange={(o) => !o && setOpen(null)} title={t('ana.sup.drill', { name: open ?? '' })} width="max-w-3xl">
        <Load q={bcs}>
          {(rows) => (
            <div className="space-y-5">
              <DataTable id="ana-supplier-bcs" rows={rows} columns={bcCols} getRowId={(r) => r.id} exportName="analyses-fournisseur-bc" />
              {rows.filter((b) => b.lignes.length > 0).map((b) => (
                <div key={b.id}>
                  <h3 className="mb-1 font-semibold">{b.bc_numero}</h3>
                  <ul className="divide-y divide-line">
                    {b.lignes.map((l, i) => <li key={i} className="flex justify-between py-1"><span>{l.description || l.materiau_nom}</span><span className="num text-muted">{f.n(l.quantite)} {l.unite ?? ''}</span></li>)}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Load>
      </Drawer>
    </div>
  )
}

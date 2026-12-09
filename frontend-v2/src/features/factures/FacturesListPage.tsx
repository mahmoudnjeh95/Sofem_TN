import { Plus } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { money } from '../../lib/format'
import { Stat, StatGrid } from '../../components/Stat'
import { useFactures, useFacturesStats, type Facture } from './facturesApi'

export function FacturesListPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data, isLoading, error, refetch } = useFactures()
  const { data: stats } = useFacturesStats()
  const fmtFull = (n: number) => money(Number(n) || 0, 'TND', i18n.language)

  const columns: Col<Facture>[] = [
    { id: 'numero', header: t('invoices.number'), accessor: (f) => f.numero, cell: (f) => <span className="num font-medium">{f.numero}</span> },
    { id: 'client', header: t('invoices.customer'), accessor: (f) => f.client_name },
    { id: 'date', header: t('invoices.date'), accessor: (f) => f.date_facture },
    { id: 'echeance', header: t('invoices.due'), accessor: (f) => f.date_echeance },
    { id: 'origine', header: t('invoices.origin'), accessor: (f) => f.bl_numeros ?? f.of_numero ?? f.commande_numero },
    { id: 'ttc', header: t('invoices.total'), numeric: true, accessor: (f) => Number(f.montant_ttc), cell: (f) => fmtFull(f.montant_ttc) },
    { id: 'reste', header: t('invoices.remaining'), numeric: true, accessor: (f) => Number(f.reste_a_payer), cell: (f) => fmtFull(f.reste_a_payer) },
    { id: 'statut', header: t('invoices.status'), accessor: (f) => f.statut, cell: (f) => <StatusBadge kind="facture" value={f.statut} /> },
  ]

  return (
    <div>
      <PageHeader
        title={t('nav.i.invoices')}
        actions={<Link to="/sales/invoices/new" className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('invoices.new')}</Link>}
      />
      {stats && (
        // Same 3-decimal amounts as the table and the invoice page, so the figures can be checked against each other.
        <StatGrid className="mb-4">
          <Stat label={t('invoices.kpi.billed')} value={Number(stats.total_ttc) || 0} format={fmtFull} hint={t('invoices.kpi.billedHint')} />
          <Stat label={t('invoices.kpi.collected')} value={Number(stats.total_paye) || 0} format={fmtFull} hint={t('invoices.kpi.collectedHint')} />
          <Stat label={t('invoices.kpi.due')} value={Number(stats.total_du) || 0} format={fmtFull} tone="warning" to="/sales/receivables" />
          <Stat label={t('invoices.kpi.drafts')} value={Number(stats.brouillon) || 0} tone="accent" />
        </StatGrid>
      )}
      {error ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : (
        <DataTable
          id="factures"
          rows={data ?? []}
          columns={columns}
          getRowId={(f) => f.id}
          loading={isLoading}
          onRowClick={(f) => navigate(`/sales/invoices/${f.id}`)}
          facets={[{ id: 'statut', label: t('invoices.filterStatus'), accessor: (f) => f.statut, format: (v) => (i18n.exists(`status.facture.${v}`) ? t(`status.facture.${v}`) : String(v)) }]}
          exportName="factures"
          empty={{ text: t('empty.invoices'), action: <Link to="/sales/invoices/new" className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.invoices')}</Link> }}
        />
      )}
    </div>
  )
}

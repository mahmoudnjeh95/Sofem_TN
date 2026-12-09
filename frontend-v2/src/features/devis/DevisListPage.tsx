import { Plus } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { money } from '../../lib/format'
import { DEVIS_STATUTS, useDevisList, type Devis } from './devisApi'

export function DevisListPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data, isLoading, error, refetch } = useDevisList()
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)

  const columns: Col<Devis>[] = [
    { id: 'numero', header: t('quotes.number'), accessor: (d) => d.numero, cell: (d) => <span className="num font-medium">{d.numero}</span> },
    { id: 'client', header: t('quotes.customer'), accessor: (d) => d.client_name ?? d.client_nom },
    { id: 'date', header: t('quotes.date'), accessor: (d) => d.date_devis },
    { id: 'validite', header: t('quotes.validUntil'), accessor: (d) => d.date_validite },
    { id: 'ht', header: t('quotes.subtotal'), numeric: true, accessor: (d) => Number(d.montant_ht), cell: (d) => fmt(d.montant_ht) },
    { id: 'ttc', header: t('quotes.total'), numeric: true, accessor: (d) => Number(d.montant_ttc), cell: (d) => fmt(d.montant_ttc) },
    { id: 'statut', header: t('customers.status'), accessor: (d) => d.statut, cell: (d) => <StatusBadge kind="devis" value={d.statut} /> },
  ]

  return (
    <div>
      <PageHeader
        title={t('nav.i.quotes')}
        actions={<>
          <Link to="/sales/orders/new" className="inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('orders.direct')}</Link>
          <Link to="/sales/quotes/new" className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('quotes.new')}</Link>
        </>}
      />
      {error ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : (
        <DataTable
          id="devis"
          rows={data ?? []}
          columns={columns}
          getRowId={(d) => d.id}
          loading={isLoading}
          onRowClick={(d) => navigate(`/sales/quotes/${d.id}`)}
          facets={[{ id: 'statut', label: t('quotes.filterStatus'), accessor: (d) => d.statut, format: (v) => (i18n.exists(`status.devis.${v}`) ? t(`status.devis.${v}`) : String(v)) }]}
          exportName="devis"
          empty={{ text: t('empty.quotes'), action: <Link to="/sales/quotes/new" className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.quotes')}</Link> }}
        />
      )}
    </div>
  )
}
export { DEVIS_STATUTS }

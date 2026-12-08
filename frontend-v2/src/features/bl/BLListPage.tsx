import { Plus } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { money } from '../../lib/format'
import { useBLList, type BL } from './blApi'

export function BLListPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data, isLoading, error, refetch } = useBLList()
  const label = (prefix: string) => (v: string | number) => (i18n.exists(`${prefix}.${v}`) ? t(`${prefix}.${v}`) : String(v))

  const columns: Col<BL>[] = [
    { id: 'numero', header: t('delivery.number'), accessor: (b) => b.numero, cell: (b) => <span className="num font-medium">{b.numero}</span> },
    { id: 'type', header: t('delivery.type'), accessor: (b) => label('delivery.type')(b.type_bl) },
    { id: 'client', header: t('delivery.customer'), accessor: (b) => b.client_nom },
    { id: 'commande', header: t('delivery.order'), accessor: (b) => b.commande_numero ?? b.of_numero },
    { id: 'produit', header: t('delivery.product'), accessor: (b) => b.produit_nom },
    { id: 'qte', header: t('delivery.qty'), numeric: true, accessor: (b) => (b.quantite == null ? null : Number(b.quantite)) },
    { id: 'date', header: t('delivery.date'), accessor: (b) => b.date_livraison },
    { id: 'ttc', header: t('quotes.total'), numeric: true, accessor: (b) => (b.montant_ttc == null ? null : Number(b.montant_ttc)), cell: (b) => (b.montant_ttc == null ? '—' : money(Number(b.montant_ttc), 'TND', i18n.language)) },
    { id: 'facture', header: t('delivery.invoice'), accessor: (b) => b.facture_numero },
    { id: 'statut', header: t('orders.status'), accessor: (b) => b.statut, cell: (b) => <StatusBadge kind="bl" value={b.statut} /> },
  ]

  return (
    <div>
      <PageHeader
        title={t('nav.i.delivery')}
        actions={<Link to="/sales/delivery/new" className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('delivery.new')}</Link>}
      />
      {error ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : (
        <DataTable
          id="bl"
          rows={data ?? []}
          columns={columns}
          getRowId={(b) => b.id}
          loading={isLoading}
          onRowClick={(b) => navigate(`/sales/delivery/${b.id}`)}
          facets={[
            { id: 'statut', label: t('delivery.filterStatus'), accessor: (b) => b.statut, format: label('status.bl') },
            { id: 'type', label: t('delivery.filterType'), accessor: (b) => b.type_bl, format: label('delivery.type') },
          ]}
          exportName="bons-livraison"
          empty={{ text: t('empty.delivery'), action: <Link to="/sales/delivery/new" className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.delivery')}</Link> }}
        />
      )}
    </div>
  )
}

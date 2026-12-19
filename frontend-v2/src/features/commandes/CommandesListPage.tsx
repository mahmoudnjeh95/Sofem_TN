import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { money } from '../../lib/format'
import { getSession } from '../../lib/api'
import { DeliverAndInvoiceButton } from './DeliverAndInvoiceButton'
import { canDeliverAndInvoice, isDeliverable } from './deliverInvoice'
import { COMMANDE_STATUTS, useCommandesPage, type Commande } from './commandesApi'

export function CommandesListPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data, isLoading, error, refetch, serverPaging } = useCommandesPage()
  const [note, setNote] = useState('')
  const canShip = canDeliverAndInvoice(getSession()?.role ?? '')
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)

  const columns: Col<Commande>[] = [
    { id: 'numero', header: t('orders.number'), accessor: (c) => c.numero, cell: (c) => <span className="num font-medium">{c.numero}</span> },
    { id: 'client', header: t('quotes.customer'), accessor: (c) => c.client_name },
    { id: 'devis', header: t('orders.quote'), accessor: (c) => c.devis_numero },
    { id: 'date', header: t('orders.date'), accessor: (c) => c.date_commande },
    { id: 'livraison', header: t('orders.delivery'), accessor: (c) => c.date_livraison_prevue },
    { id: 'ttc', header: t('quotes.total'), numeric: true, accessor: (c) => Number(c.montant_ttc), cell: (c) => fmt(c.montant_ttc) },
    { id: 'statut', header: t('orders.status'), accessor: (c) => c.statut_global, cell: (c) => <StatusBadge kind="commande" value={c.statut_global} /> },
    ...(canShip ? [{ id: 'actions', header: t('bulk.actions'), sortable: false, accessor: () => '', cell: (c: Commande) => (isDeliverable(c.statut_global) && c.client_id != null
      ? <DeliverAndInvoiceButton commandeId={c.id} numero={c.numero} onError={(m) => setNote(m)} /> : null) } as Col<Commande>] : []),
    { id: 'prod', header: t('orders.production'), accessor: (c) => c.statut_production, cell: (c) => <StatusBadge kind="production" value={c.statut_production} />, hidden: true },
    { id: 'fact', header: t('orders.invoicing'), accessor: (c) => c.statut_facturation, cell: (c) => <StatusBadge kind="facturation" value={c.statut_facturation} />, hidden: true },
    { id: 'paie', header: t('orders.payment'), accessor: (c) => c.statut_paiement, cell: (c) => <StatusBadge kind="paiement" value={c.statut_paiement} />, hidden: true },
  ]

  return (
    <div>
      <PageHeader title={t('nav.i.orders')}
        actions={<Link to="/sales/orders/new" className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('orders.new')}</Link>} />
      {note && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{note}</p>}
      {error ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : (
        <DataTable
          id="commandes"
          rows={data ?? []}
          columns={columns}
          getRowId={(c) => c.id}
          loading={isLoading}
          serverPaging={serverPaging}
          onRowClick={(c) => navigate(`/sales/orders/${c.id}`)}
          facets={[{ id: 'statut', label: t('orders.filterStatus'), accessor: (c) => c.statut_global, options: COMMANDE_STATUTS, format: (v) => (i18n.exists(`status.commande.${v}`) ? t(`status.commande.${v}`) : String(v)) }]}
          exportName="commandes"
        />
      )}
    </div>
  )
}

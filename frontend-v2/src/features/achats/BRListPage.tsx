import { Link, useNavigate } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { money } from '../../lib/format'
import { useBRList, type BR } from './achatsApi'

export function BRListPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data, isLoading, error, refetch } = useBRList()
  const label = (v: string | number) => (i18n.exists(`status.br.${v}`) ? t(`status.br.${v}`) : String(v))
  const columns: Col<BR>[] = [
    { id: 'numero', header: t('gr.number'), accessor: (b) => b.numero, cell: (b) => <span className="num font-medium">{b.numero}</span> },
    { id: 'bc', header: t('gr.order'), accessor: (b) => b.bc_numero },
    { id: 'fournisseur', header: t('gr.supplier'), accessor: (b) => b.fournisseur },
    { id: 'date', header: t('gr.date'), accessor: (b) => b.date_reception },
    { id: 'montant', header: t('gr.amount'), numeric: true, accessor: (b) => (b.montant_ht == null ? null : Number(b.montant_ht)), cell: (b) => (b.montant_ht ? money(Number(b.montant_ht), 'TND', i18n.language) : '—') },
    { id: 'statut', header: t('gr.status'), accessor: (b) => b.statut, cell: (b) => <StatusBadge kind="br" value={b.statut} /> },
  ]
  return (
    <div>
      <PageHeader title={t('nav.i.receipts')} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable empty={{ text: t('gr.emptyHint'), action: <Link to="/purchasing/orders" className="text-accent hover:underline">{t('nav.i.purchaseOrders')}</Link> }} id="br" rows={data ?? []} columns={columns} getRowId={(b) => b.id} loading={isLoading} onRowClick={(b) => navigate(`/purchasing/receipts/${b.id}`)} exportName="bons-reception"
          facets={[{ id: 'statut', label: t('gr.filterStatus'), accessor: (b) => b.statut, format: label }, { id: 'fournisseur', label: t('gr.supplier'), accessor: (b) => b.fournisseur }]} />
      )}
    </div>
  )
}

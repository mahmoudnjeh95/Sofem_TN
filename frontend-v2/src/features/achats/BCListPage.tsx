import { Plus } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { fmtDate } from '../../lib/format'
import { StatusBadge } from '../../components/StatusBadge'
import { isLateBC, useBCList, type BC } from './achatsApi'

export function BCListPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { data, isLoading, error, refetch } = useBCList()
  const label = (v: string | number) => (i18n.exists(`status.bc.${v}`) ? t(`status.bc.${v}`) : String(v))
  const columns: Col<BC>[] = [
    { id: 'numero', header: t('po.number'), accessor: (b) => b.numero, cell: (b) => <span className="num font-medium">{b.numero}</span> },
    { id: 'fournisseur', header: t('po.supplier'), accessor: (b) => b.fournisseur },
    { id: 'date', header: t('po.date'), accessor: (b) => b.date_commande },
    { id: 'livraison', header: t('po.expected'), accessor: (b) => b.date_livraison_prevue,
      cell: (b) => (b.date_livraison_prevue ? <span className={isLateBC(b) ? 'font-medium text-danger' : ''}><span className="num">{fmtDate(b.date_livraison_prevue)}</span>{isLateBC(b) && <> · {t('po.late')}</>}</span> : '—') },
    { id: 'da', header: t('po.fromRequest'), accessor: (b) => b.da_numero },
    { id: 'lignes', header: t('po.lines'), numeric: true, accessor: (b) => b.lignes?.length ?? 0 },
    { id: 'statut', header: t('po.status'), accessor: (b) => b.statut, cell: (b) => <StatusBadge kind="bc" value={b.statut} /> },
  ]
  return (
    <div>
      <PageHeader title={t('nav.i.purchaseOrders')} actions={<Link to="/purchasing/orders/new" className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('po.new')}</Link>} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="bc" rows={data ?? []} columns={columns} getRowId={(b) => b.id} loading={isLoading} onRowClick={(b) => navigate(`/purchasing/orders/${b.id}`)} exportName="bons-commande"
          empty={{ text: t('empty.purchaseOrders'), action: <Link to="/purchasing/orders/new" className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.purchaseOrders')}</Link> }}
          initialFacets={params.has('late') ? { late: 'LATE' } : undefined}
          facets={[{ id: 'late', label: t('po.delivery'), accessor: (b) => (isLateBC(b) ? 'LATE' : null), format: () => t('po.late') }, { id: 'statut', label: t('po.filterStatus'), accessor: (b) => b.statut, format: label }, { id: 'fournisseur', label: t('po.supplier'), accessor: (b) => b.fournisseur }]} />
      )}
    </div>
  )
}

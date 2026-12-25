import { Paperclip, Plus } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { money } from '../../lib/format'
import { useFAList, type FA } from './achatsApi'

export function FAListPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data, isLoading, error, refetch } = useFAList()
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const label = (v: string | number) => (i18n.exists(`status.fa.${v}`) ? t(`status.fa.${v}`) : String(v))
  const columns: Col<FA>[] = [
    { id: 'numero', header: t('pinv.number'), accessor: (f) => f.fa_numero ?? f.numero, cell: (f) => <span className="num font-medium">{f.fa_numero ?? f.numero}{Number(f.nb_fichiers) > 0 && <Paperclip size={14} role="img" aria-label={t('pinv.files')} className="ms-1.5 inline text-muted" />}</span> },
    { id: 'nf', header: t('pinv.supplierNumber'), accessor: (f) => f.numero_fournisseur },
    { id: 'fournisseur', header: t('pinv.supplier'), accessor: (f) => f.fournisseur },
    { id: 'date', header: t('pinv.date'), accessor: (f) => f.date_facture },
    { id: 'echeance', header: t('pinv.due'), accessor: (f) => f.date_echeance },
    { id: 'ttc', header: t('pinv.ttc'), numeric: true, accessor: (f) => Number(f.montant_ttc), cell: (f) => fmt(f.montant_ttc) },
    { id: 'reste', header: t('pinv.remaining'), numeric: true, accessor: (f) => Number(f.montant_ttc) - Number(f.montant_paye ?? 0), cell: (f) => fmt(Number(f.montant_ttc) - Number(f.montant_paye ?? 0)) },
    { id: 'statut', header: t('pinv.status'), accessor: (f) => f.statut, cell: (f) => <StatusBadge kind="fa" value={f.statut} /> },
  ]
  return (
    <div>
      <PageHeader title={t('nav.i.purchaseInvoices')} actions={<Link to="/purchasing/invoices/new" className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('pinv.new')}</Link>} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="fa" rows={data ?? []} columns={columns} getRowId={(f) => f.id} loading={isLoading} onRowClick={(f) => navigate(`/purchasing/invoices/${f.id}`)} exportName="factures-achat"
          empty={{ text: t('empty.purchaseInvoices'), action: <Link to="/purchasing/invoices/new" className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.purchaseInvoices')}</Link> }}
          facets={[{ id: 'statut', label: t('pinv.filterStatus'), accessor: (f) => f.statut, format: label }, { id: 'fournisseur', label: t('pinv.supplier'), accessor: (f) => f.fournisseur }]} />
      )}
    </div>
  )
}

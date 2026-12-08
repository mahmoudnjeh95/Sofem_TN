import { Plus } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { useDPList, type DP } from './achatsApi'

export function RFQListPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data, isLoading, error, refetch } = useDPList()
  const label = (v: string | number) => (i18n.exists(`status.rfq.${v}`) ? t(`status.rfq.${v}`) : String(v))
  const columns: Col<DP>[] = [
    { id: 'numero', header: t('rfq.number'), accessor: (d) => d.numero, cell: (d) => <span className="num font-medium">{d.numero}</span> },
    { id: 'objet', header: t('rfq.object'), accessor: (d) => d.objet },
    { id: 'fournisseurs', header: t('rfq.suppliers'), accessor: (d) => d.fournisseurs },
    { id: 'lignes', header: t('rfq.lines'), numeric: true, accessor: (d) => Number(d.nb_lignes ?? 0) },
    { id: 'reponses', header: t('rfq.replies'), numeric: true, accessor: (d) => Number(d.nb_reponses ?? 0), cell: (d) => t('rfq.repliesOf', { n: d.nb_reponses ?? 0, total: d.nb_fournisseurs ?? 0 }) },
    { id: 'limite', header: t('rfq.deadline'), accessor: (d) => d.date_limite },
    { id: 'statut', header: t('rfq.status'), accessor: (d) => d.statut, cell: (d) => <StatusBadge kind="rfq" value={d.statut} /> },
  ]
  return (
    <div>
      <PageHeader title={t('nav.i.rfq')} actions={<Link to="/purchasing/rfq/new" className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('rfq.new')}</Link>} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="rfq" empty={{ text: t('empty.rfq'), action: <Link to="/purchasing/rfq/new" className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.rfq')}</Link> }} rows={data ?? []} columns={columns} getRowId={(d) => d.id} loading={isLoading} onRowClick={(d) => navigate(`/purchasing/rfq/${d.id}`)} exportName="demandes-prix"
          facets={[{ id: 'statut', label: t('rfq.filterStatus'), accessor: (d) => d.statut, format: label }]} />
      )}
    </div>
  )
}

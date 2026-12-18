import { useState } from 'react'
import { Plus, XCircle } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { money } from '../../lib/format'
import { Stat, StatGrid } from '../../components/Stat'
import { FACTURE_STATUTS, useCancelDraftRow, useFacturesPage, useFacturesStats, type Facture } from './facturesApi'
import { runBulk, useRowSelection } from '../devis/rowSelect'
import { BulkPrintButton } from '../devis/BulkPrintButton'

export function FacturesListPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data, isLoading, error, refetch, serverPaging } = useFacturesPage()
  const { data: stats } = useFacturesStats()
  const fmtFull = (n: number) => money(Number(n) || 0, 'TND', i18n.language)
  const sel = useRowSelection<Facture>((f) => f.id, (f) => t('bulk.select', { numero: f.numero }), t('bulk.selectCol'), data)
  const cancelRow = useCancelDraftRow()
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [asking, setAsking] = useState(false)
  // Only drafts are cancelled in bulk: an issued invoice is cancelled one by one (credit note, closed period…).
  const drafts = sel.ids.filter((id) => (data ?? []).find((f) => f.id === id)?.statut === 'BROUILLON')
  const cancelDrafts = async () => {
    setNote(null); setAsking(false)
    const r = await runBulk(drafts, (id) => cancelRow.mutateAsync(id))
    sel.clear()
    setNote(r.failed ? { kind: 'err', text: t('bulk.partial', { ok: r.ok, failed: r.failed, error: r.firstError }) } : { kind: 'ok', text: t('bulk.cancelDone', { n: r.ok }) })
  }

  const columns: Col<Facture>[] = [
    sel.column,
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
      {note && <p role={note.kind === 'ok' ? 'status' : 'alert'} className={`mb-4 rounded-md px-4 py-3 ${note.kind === 'ok' ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>{note.text}</p>}
      {sel.count > 0 && (
        <div role="toolbar" aria-label={t('bulk.bar')} className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-accent bg-accent-bg px-4 py-2 text-sm">
          <span className="font-medium">{t('bulk.selected', { n: sel.count })}</span>
          {!asking ? (
            <button type="button" disabled={drafts.length === 0 || cancelRow.isPending} onClick={() => setAsking(true)} className="inline-flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-1.5 font-medium text-danger hover:bg-danger-bg disabled:opacity-50"><XCircle size={14} aria-hidden />{t('bulk.cancelDrafts', { n: drafts.length })}</button>
          ) : (
            <>
              <span>{t('bulk.cancelAsk', { n: drafts.length })}</span>
              <button type="button" onClick={() => void cancelDrafts()} className="rounded-md bg-danger px-3 py-1.5 font-semibold text-bg">{t('bulk.cancelConfirm')}</button>
              <button type="button" onClick={() => setAsking(false)} className="rounded-md border border-line px-3 py-1.5">{t('common.cancel')}</button>
            </>
          )}
          <BulkPrintButton kind="facture" ids={sel.ids} onError={(m) => setNote({ kind: 'err', text: m })} />
          <button type="button" onClick={sel.clear} className="text-accent hover:underline">{t('bulk.clear')}</button>
        </div>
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
          serverPaging={serverPaging}
          onRowClick={(f) => navigate(`/sales/invoices/${f.id}`)}
          facets={[{ id: 'statut', label: t('invoices.filterStatus'), accessor: (f) => f.statut, options: FACTURE_STATUTS, format: (v) => (i18n.exists(`status.facture.${v}`) ? t(`status.facture.${v}`) : String(v)) }]}
          exportName="factures"
          empty={{ text: t('empty.invoices'), action: <Link to="/sales/invoices/new" className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.invoices')}</Link> }}
        />
      )}
    </div>
  )
}

import { useState } from 'react'
import { CheckCircle2, Plus, XCircle } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { mayRead } from '../../lib/roles'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { money } from '../../lib/format'
import { getSession } from '../../lib/api'
import { BulkPrintButton } from '../devis/BulkPrintButton'
import { runBulkRows, useRowSelection } from '../devis/rowSelect'
import { BL_STATUTS, useAnnulerBLRow, useBLPage, useValiderBLRow, type BL } from './blApi'
import { canBulkCancelBL, canBulkDeliverBL } from './blRules'

export function BLListPage() {
  const canCreate = mayRead(['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER', 'WAREHOUSE_MANAGER', 'FINANCE'])
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data, isLoading, error, refetch, serverPaging } = useBLPage()
  const sel = useRowSelection<BL>((b) => b.id, (b) => t('bulk.select', { numero: b.numero }), t('bulk.selectCol'), data)
  const valider = useValiderBLRow()
  const annuler = useAnnulerBLRow()
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [asking, setAsking] = useState(false)
  const [askDeliver, setAskDeliver] = useState(false)
  const role = (getSession()?.role ?? '').toUpperCase()
  const rows = data ?? []
  const picked = sel.ids.map((id) => rows.find((b) => b.id === id)).filter((b): b is BL => !!b)
  // Same rules as the single-document endpoints: only a draft STOCK delivery note moves (OF notes are delivered from their work order).
  const drafts = picked.filter((b) => b.type_bl === 'STOCK' && b.statut === 'DRAFT')
  const refusedRows = picked.filter((b) => !drafts.includes(b))
  const report = (ok: number, errors: { id: number; message: string }[], doneKey: string) => {
    const name = (id: number) => rows.find((b) => b.id === id)?.numero ?? `#${id}`
    const refusals = [...refusedRows.map((b) => t('bulk.rowRefused', { numero: b.numero, error: t('bulk.notDraftStock') })),
      ...errors.map((e) => t('bulk.rowRefused', { numero: name(e.id), error: e.message }))]
    setNote(refusals.length
      ? { kind: 'err', text: t('bulk.refusals', { ok, failed: refusals.length, details: refusals.join(' ; ') }) }
      : { kind: 'ok', text: t(doneKey, { n: ok }) })
  }
  const deliverDrafts = async () => {
    setNote(null); setAskDeliver(false)
    const r = await runBulkRows(drafts.map((b) => b.id), (id) => valider.mutateAsync(id))
    report(r.ok, r.errors, 'bulk.deliverDone'); sel.clear()
  }
  const cancelDrafts = async () => {
    setNote(null); setAsking(false)
    const reason = t('bulk.cancelBlReason')
    const r = await runBulkRows(drafts.map((b) => b.id), (id) => annuler.mutateAsync({ id, reason }))
    report(r.ok, r.errors, 'bulk.cancelBlDone'); sel.clear()
  }
  const label = (prefix: string) => (v: string | number) => (i18n.exists(`${prefix}.${v}`) ? t(`${prefix}.${v}`) : String(v))

  const columns: Col<BL>[] = [
    sel.column,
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
        actions={canCreate && <Link to="/sales/delivery/new" className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('delivery.new')}</Link>}
      />
      {note && <p role={note.kind === 'ok' ? 'status' : 'alert'} className={`mb-4 rounded-md px-4 py-3 ${note.kind === 'ok' ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>{note.text}</p>}
      {sel.count > 0 && (
        <div role="toolbar" aria-label={t('bulk.bar')} className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-accent bg-accent-bg px-4 py-2 text-sm">
          <span className="font-medium">{t('bulk.selected', { n: sel.count })}</span>
          <BulkPrintButton kind="bl" ids={sel.ids} onError={(m) => setNote({ kind: 'err', text: m })} />
          {canBulkDeliverBL(role) && <button type="button" disabled={drafts.length === 0 || valider.isPending} onClick={() => setAskDeliver(true)} className="inline-flex items-center gap-2 rounded-md bg-accent px-3 py-1.5 font-semibold text-on-accent disabled:opacity-50"><CheckCircle2 size={14} aria-hidden />{t('bulk.deliver', { n: drafts.length })}</button>}
          {canBulkCancelBL(role) && (!asking ? (
            <button type="button" disabled={drafts.length === 0 || annuler.isPending} onClick={() => setAsking(true)} className="inline-flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-1.5 font-medium text-danger hover:bg-danger-bg disabled:opacity-50"><XCircle size={14} aria-hidden />{t('bulk.cancelBl', { n: drafts.length })}</button>
          ) : (
            <>
              <span>{t('bulk.cancelBlAsk', { n: drafts.length })}</span>
              <button type="button" onClick={() => void cancelDrafts()} className="rounded-md bg-danger px-3 py-1.5 font-semibold text-bg">{t('bulk.cancelConfirm')}</button>
              <button type="button" onClick={() => setAsking(false)} className="rounded-md border border-line px-3 py-1.5">{t('common.cancel')}</button>
            </>
          ))}
          <button type="button" onClick={sel.clear} className="text-accent hover:underline">{t('bulk.clear')}</button>
        </div>
      )}
      <ConfirmDialog open={askDeliver} tone="primary" onCancel={() => setAskDeliver(false)} onConfirm={() => void deliverDrafts()}
        title={t('bulk.deliverTitle')} message={t('bulk.deliverAsk', { n: drafts.length })} confirmLabel={t('bulk.deliverConfirm', { n: drafts.length })} />
      {error ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : (
        <DataTable
          id="bl"
          rows={data ?? []}
          columns={columns}
          getRowId={(b) => b.id}
          loading={isLoading}
          serverPaging={serverPaging}
          onRowClick={(b) => navigate(`/sales/delivery/${b.id}`)}
          facets={[
            { id: 'statut', label: t('delivery.filterStatus'), accessor: (b) => b.statut, options: BL_STATUTS, format: label('status.bl') },
            { id: 'type_bl', label: t('delivery.filterType'), accessor: (b) => b.type_bl, options: ['OF', 'STOCK'], format: label('delivery.type') },
          ]}
          exportName="bons-livraison"
          empty={{ text: t('empty.delivery'), action: canCreate && <Link to="/sales/delivery/new" className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.delivery')}</Link> }}
        />
      )}
    </div>
  )
}

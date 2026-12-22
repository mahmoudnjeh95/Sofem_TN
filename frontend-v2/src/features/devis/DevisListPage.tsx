import { useState } from 'react'
import { Copy, Plus, Send, ShoppingCart } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { money } from '../../lib/format'
import { DEVIS_STATUTS, useConvertDevisRow, useDevisPage, useDevisStatutRow, type Devis } from './devisApi'
import { runBulk, useRowSelection } from './rowSelect'
import { BulkPrintButton } from './BulkPrintButton'

export function DevisListPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { data, isLoading, error, refetch, serverPaging } = useDevisPage(params.get('statut'))
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)
  const sel = useRowSelection<Devis>((d) => d.id, (d) => t('bulk.select', { numero: d.numero }), t('bulk.selectCol'), data)
  const convert = useConvertDevisRow()
  const setStatut = useDevisStatutRow()
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string; orderId?: number } | null>(null)
  const [askSent, setAskSent] = useState(false)
  const rows = data ?? []
  const drafts = sel.ids.filter((id) => rows.find((d) => d.id === id)?.statut === 'BROUILLON')

  const convertRow = async (d: Devis) => {
    setNote(null)
    try {
      const o = await convert.mutateAsync(d.id)
      setNote({ kind: 'ok', text: t('quotes.converted', { numero: o.numero }), orderId: o.id })
    } catch (e) { setNote({ kind: 'err', text: (e as Error).message }) }
  }
  const markSent = async () => {
    setNote(null); setAskSent(false)
    const r = await runBulk(drafts, (id) => setStatut.mutateAsync({ id, statut: 'ENVOYE', version: rows.find((d) => d.id === id)?.version }))
    sel.clear()
    setNote(r.failed ? { kind: 'err', text: t('bulk.partial', { ok: r.ok, failed: r.failed, error: r.firstError }) } : { kind: 'ok', text: t('bulk.sentDone', { n: r.ok }) })
  }
  const rowBtn = 'inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs font-medium hover:border-accent'

  const columns: Col<Devis>[] = [
    sel.column,
    { id: 'numero', header: t('quotes.number'), accessor: (d) => d.numero, cell: (d) => <span className="num font-medium">{d.numero}</span> },
    { id: 'client', header: t('quotes.customer'), accessor: (d) => d.client_name ?? d.client_nom },
    { id: 'date', header: t('quotes.date'), accessor: (d) => d.date_devis },
    { id: 'validite', header: t('quotes.validUntil'), accessor: (d) => d.date_validite },
    { id: 'ht', header: t('quotes.subtotal'), numeric: true, accessor: (d) => Number(d.montant_ht), cell: (d) => fmt(d.montant_ht) },
    { id: 'ttc', header: t('quotes.total'), numeric: true, accessor: (d) => Number(d.montant_ttc), cell: (d) => fmt(d.montant_ttc) },
    { id: 'statut', header: t('customers.status'), accessor: (d) => d.statut, cell: (d) => <StatusBadge kind="devis" value={d.statut} /> },
    { id: 'actions', header: t('bulk.actions'), sortable: false, accessor: () => '', cell: (d) => (
      <span className="flex gap-2" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <Link to={`/sales/quotes/new?from=${d.id}`} className={rowBtn} aria-label={t('quotes.duplicateRow', { numero: d.numero })}><Copy size={12} aria-hidden />{t('quotes.duplicate')}</Link>
        {d.statut === 'ACCEPTE' && <button type="button" disabled={convert.isPending} onClick={() => void convertRow(d)} className={rowBtn} aria-label={t('quotes.convertRow', { numero: d.numero })}><ShoppingCart size={12} aria-hidden />{t('quotes.convert')}</button>}
      </span>
    ) },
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
      {note && (
        <p role={note.kind === 'ok' ? 'status' : 'alert'} className={`mb-4 flex flex-wrap items-center gap-3 rounded-md px-4 py-3 ${note.kind === 'ok' ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>
          {note.text}
          {note.orderId && <Link to={`/sales/orders/${note.orderId}`} className="font-semibold underline">{t('quotes.openOrderLink')}</Link>}
        </p>
      )}
      {sel.count > 0 && (
        <div role="toolbar" aria-label={t('bulk.bar')} className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-accent bg-accent-bg px-4 py-2 text-sm">
          <span className="font-medium">{t('bulk.selected', { n: sel.count })}</span>
          <button type="button" disabled={drafts.length === 0 || setStatut.isPending} onClick={() => setAskSent(true)} className="inline-flex items-center gap-2 rounded-md bg-accent px-3 py-1.5 font-semibold text-on-accent disabled:opacity-50"><Send size={14} aria-hidden />{t('bulk.markSent', { n: drafts.length })}</button>
          <BulkPrintButton kind="devis" ids={sel.ids} onError={(m) => setNote({ kind: 'err', text: m })} />
          <button type="button" onClick={sel.clear} className="text-accent hover:underline">{t('bulk.clear')}</button>
        </div>
      )}
      <ConfirmDialog open={askSent} tone="primary" onCancel={() => setAskSent(false)} onConfirm={() => void markSent()}
        title={t('bulk.markSentTitle')} message={t('bulk.markSentAsk', { n: drafts.length })} confirmLabel={t('bulk.markSentConfirm', { n: drafts.length })} />
      {error ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : (
        <DataTable
          id="devis"
          rows={rows}
          columns={columns}
          getRowId={(d) => d.id}
          loading={isLoading}
          serverPaging={serverPaging}
          onRowClick={(d) => navigate(`/sales/quotes/${d.id}`)}
          facets={[{ id: 'statut', label: t('quotes.filterStatus'), accessor: (d) => d.statut, options: DEVIS_STATUTS, format: (v) => (i18n.exists(`status.devis.${v}`) ? t(`status.devis.${v}`) : String(v)) }]}
          exportName="devis"
          empty={{ text: t('empty.quotes'), action: <Link to="/sales/quotes/new" className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.quotes')}</Link> }}
        />
      )}
    </div>
  )
}
export { DEVIS_STATUTS }

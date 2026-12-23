import { useState } from 'react'
import { FilePlus2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { Stat, StatGrid } from '../../components/Stat'
import { fmtDate, money } from '../../lib/format'
import { runBulkRows } from '../devis/rowSelect'
import { useCreateDraft, useToInvoice, type ToInvoice } from './facturesApi'

const DAY = 86_400_000
const age = (d: string | null) => (d ? Math.max(0, Math.floor((Date.now() - new Date(d.slice(0, 10)).getTime()) / DAY)) : null)

/** Work delivered or finished and not invoiced yet: tick the rows, get one draft each. */
export function ToInvoicePage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data, isLoading, error, refetch } = useToInvoice()
  const create = useCreateDraft()
  const [picked, setPicked] = useState<string[]>([])
  const [asking, setAsking] = useState(false)
  const [running, setRunning] = useState(false)
  const [note, setNote] = useState<{ ok: number; refused: string[] } | null>(null)
  const rows = data ?? []
  const fmt = (n: number) => money(n, 'TND', i18n.language)
  const chosen = rows.filter((r) => !r.blocage && picked.includes(r.cle))
  const total = (l: ToInvoice[]) => l.reduce((s, r) => s + r.montant_ht, 0)
  const ages = rows.map((r) => age(r.depuis)).filter((n): n is number => n != null)
  const name = (r: ToInvoice) => `${r.client_nom ?? t('toInv.noCustomer')} (${r.documents[0]})`

  /** Where the row is prepared by hand (choose the notes, the date, type a missing price). */
  const open = (r: ToInvoice) => navigate(r.type === 'BL' ? `/sales/invoices/new?client=${r.id}` : r.type === 'OF' ? `/sales/invoices/new?of=${r.id}` : `/sales/orders/${r.id}`)

  async function run() {
    setAsking(false); setNote(null); setRunning(true)
    const list = chosen
    try {
      const r = await runBulkRows(list.map((_, i) => i), (i) => create.mutateAsync(list[i]))
      setNote({ ok: r.ok, refused: r.errors.map((e) => t('bulk.rowRefused', { numero: name(list[e.id]), error: e.message })) })
      setPicked([])
    } finally { setRunning(false) }
  }

  const columns: Col<ToInvoice>[] = [
    {
      id: 'select', header: t('bulk.selectCol'), sortable: false, accessor: () => '',
      headerCell: (page) => {
        const free = page.filter((r) => !r.blocage).map((r) => r.cle)
        const all = free.length > 0 && free.every((k) => picked.includes(k))
        return <input type="checkbox" aria-label={t('bulk.selectAll')} checked={all} disabled={free.length === 0} onChange={() => setPicked((s) => (all ? s.filter((k) => !free.includes(k)) : [...new Set([...s, ...free])]))} />
      },
      cell: (r) => <input type="checkbox" aria-label={t('bulk.select', { numero: name(r) })} disabled={!!r.blocage || running} checked={!r.blocage && picked.includes(r.cle)}
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onChange={() => setPicked((s) => (s.includes(r.cle) ? s.filter((k) => k !== r.cle) : [...s, r.cle]))} />,
    },
    { id: 'client', header: t('invoices.customer'), accessor: (r) => r.client_nom ?? t('toInv.noCustomer') },
    { id: 'type', header: t('toInv.kind'), accessor: (r) => t(`toInv.type.${r.type}`) },
    {
      id: 'documents', header: t('toInv.documents'), accessor: (r) => r.documents.join(', '),
      cell: (r) => <><span className="num">{r.documents.join(', ')}</span>{r.blocage && <span className="block text-sm text-danger">{r.blocage}</span>}</>,
    },
    { id: 'depuis', header: t('toInv.since'), accessor: (r) => r.depuis, cell: (r) => (r.depuis ? <>{fmtDate(r.depuis)} <span className="text-muted">{t('toInv.days', { n: age(r.depuis) })}</span></> : '—') },
    { id: 'montant', header: t('toInv.amount'), numeric: true, accessor: (r) => r.montant_ht, cell: (r) => fmt(r.montant_ht) },
  ]

  return (
    <div>
      <PageHeader title={t('nav.i.toInvoice')} subtitle={t('toInv.hint')} />
      {rows.length > 0 && (
        <StatGrid cols={3} className="mb-4">
          <Stat label={t('toInv.kpi.total')} value={total(rows)} format={fmt} tone="warning" />
          <Stat label={t('toInv.kpi.drafts')} value={rows.length} />
          <Stat label={t('toInv.kpi.oldest')} value={Math.max(0, ...ages)} hint={t('toInv.kpi.oldestHint')} />
        </StatGrid>
      )}
      {note && note.ok > 0 && <p role="status" className="mb-4 rounded-md bg-success-bg px-4 py-3 text-success">{t('toInv.done', { n: note.ok })} <Link to="/sales/invoices?statut=BROUILLON" className="font-medium underline">{t('toInv.seeDrafts')}</Link></p>}
      {note && note.refused.length > 0 && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{t('toInv.refused', { n: note.refused.length, details: note.refused.join(' ; ') })}</p>}
      {(chosen.length > 0 || running) && (
        <div role="toolbar" aria-label={t('bulk.bar')} className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-accent bg-accent-bg px-4 py-2 text-sm">
          <span className="font-medium">{t('bulk.selected', { n: chosen.length })} · {fmt(total(chosen))}</span>
          <button type="button" disabled={running} onClick={() => setAsking(true)} className="inline-flex items-center gap-2 rounded-md bg-accent px-3 py-1.5 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60"><FilePlus2 size={14} aria-hidden />{t('toInv.create', { n: chosen.length })}</button>
          <button type="button" disabled={running} onClick={() => setPicked([])} className="text-accent hover:underline">{t('bulk.clear')}</button>
        </div>
      )}
      <ConfirmDialog open={asking} tone="primary" title={t('toInv.create', { n: chosen.length })} message={t('toInv.ask', { n: chosen.length, total: fmt(total(chosen)) })} confirmLabel={t('toInv.create', { n: chosen.length })} onCancel={() => setAsking(false)} onConfirm={() => void run()} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="to-invoice" rows={rows} columns={columns} getRowId={(r) => r.cle} loading={isLoading} onRowClick={open} exportName="a-facturer"
          facets={[{ id: 'type', label: t('toInv.kind'), accessor: (r) => r.type, format: (v) => t(`toInv.type.${v}`) }]} empty={{ text: t('toInv.empty') }} />
      )}
    </div>
  )
}

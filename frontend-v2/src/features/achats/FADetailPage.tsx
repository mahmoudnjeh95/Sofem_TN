import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { FileDown } from 'lucide-react'
import { useT } from '../../i18n'
import { PageHeader } from '../../components/PageHeader'
import { PurchaseFlow } from '../../components/DocFlow'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError } from '../../lib/api'
import { previewPdf } from '../../lib/pdfViewer'
import { money, fmtDate } from '../../lib/format'
import { useFA } from './achatsApi'
import { FAFiles } from './FAFiles'
import { FAHistory } from './FAHistory'
import { FAMatch } from './FAMatch'

const th = 'pb-2 font-medium'

export function FADetailPage() {
  const { t, i18n } = useT()
  const id = Number(useParams().id)
  const { data: f, isLoading, error, refetch } = useFA(id)
  const [err, setErr] = useState('')
  const scanError = (useLocation().state as { scanError?: string } | null)?.scanError   // booked from the form, but its scan was refused
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  if (isLoading) return <p className="text-muted">{t('common.loading')}</p>
  if (error instanceof ApiError && error.status === 404) return <div className="mt-12 text-center"><p className="mb-3 font-medium">{t('pinv.notFound')}</p><Link to="/purchasing/invoices" className="text-accent hover:underline">{t('pinv.backToList')}</Link></div>
  if (error || !f) return <QueryError error={error} onRetry={() => refetch()} />
  const reste = Number(f.montant_ttc) - Number(f.montant_paye ?? 0)
  return (
    <div className="max-w-6xl">
      <PageHeader back={{ to: '/purchasing/invoices', label: t('nav.i.purchaseInvoices') }} title={`${t('doc.pinvoice')} ${f.fa_numero ?? f.numero}`} subtitle={f.fournisseur}
        actions={<button type="button" className="inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent" onClick={async () => { setErr(''); try { await previewPdf(`/api/achats/fa/${id}/pdf`, { title: `${t('doc.pinvoice')} ${f.fa_numero ?? f.numero}` }) } catch (e) { setErr((e as Error).message) } }}><FileDown size={16} aria-hidden />{t('pinv.pdf')}</button>} />
      <PurchaseFlow kind="fa" id={id} />
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
        <StatusBadge kind="fa" value={f.statut} />
        {f.numero_fournisseur && <span>{t('pinv.supplierNumber')} : <span className="num text-fg">{f.numero_fournisseur}</span></span>}
        <span>{t('pinv.date')} : <span className="num text-fg">{fmtDate(f.date_facture)}</span></span>
        {f.date_echeance && <span>{t('pinv.due')} : <span className="num text-fg">{fmtDate(f.date_echeance)}</span></span>}
        {f.bc_numero && <span>{t('po.number')} : <span className="num text-fg">{f.bc_numero}</span></span>}
      </div>
      {err && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
      <section aria-label={t('pinv.lines')} className="rounded-xl border border-line bg-surface p-5">
        <table className="stack-phone w-full text-start">
          <thead><tr className="text-sm text-muted"><th className={th}>{t('pinv.description')}</th><th className={`${th} text-end`}>{t('pinv.qty')}</th><th className={`${th} text-end`}>{t('pinv.unitPrice')}</th><th className={`${th} text-end`}>{t('pinv.vatRate')}</th><th className={`${th} text-end`}>{t('pinv.lineTotal')}</th></tr></thead>
          <tbody>{(f.lignes ?? []).map((l, i) => <tr key={l.id ?? i} className="border-t border-line"><td className="py-2">{l.description}</td><td className="num py-2 text-end">{l.quantite}</td><td className="num py-2 text-end">{fmt(l.prix_unitaire_snapshot)}</td><td className="num py-2 text-end">{l.taux_tva ?? ''}</td><td className="num py-2 text-end font-medium">{fmt(l.montant)}</td></tr>)}</tbody>
        </table>
        <dl className="mt-4 ms-auto w-full max-w-xs space-y-1">
          <div className="flex justify-between"><dt className="text-muted">{t('pinv.ht')}</dt><dd className="num">{fmt(f.montant_ht)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('pinv.vat')}</dt><dd className="num">{fmt(f.montant_tva)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('pinv.stamp')}</dt><dd className="num">{fmt(f.timbre)}</dd></div>
          <div className="flex justify-between border-t border-line pt-1 text-lg font-semibold"><dt>{t('pinv.ttc')}</dt><dd data-testid="total-ttc" className="num">{fmt(f.montant_ttc)}</dd></div>
          <div className="flex justify-between text-sm"><dt className="text-muted">{t('pinv.paid')}</dt><dd className="num">{fmt(f.montant_paye)}</dd></div>
          <div className="flex justify-between font-semibold"><dt>{t('pinv.remaining')}</dt><dd data-testid="remaining" className="num">{fmt(reste)}</dd></div>
        </dl>
      </section>
      {scanError && <p role="alert" className="mt-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{t('pinv.files.failed', { error: scanError })}</p>}
      <FAFiles id={id} />
      <FAMatch id={id} fmt={fmt} />
      {reste > 0.001 && f.statut !== 'ANNULEE' && (f.fournisseur_id != null ? <p className="mt-4"><Link to={`/purchasing/payments?supplier=${f.fournisseur_id}`} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">{t('pinv.pay')}</Link></p> : <p className="mt-4 text-sm text-muted">{t('pinv.payHint')}</p>)}
      <FAHistory id={id} fmt={fmt} />
    </div>
  )
}

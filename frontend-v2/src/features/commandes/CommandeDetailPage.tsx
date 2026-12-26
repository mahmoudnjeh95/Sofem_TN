import { PriceEdit } from '../../components/PriceEdit'
import { mayPrice } from '../../lib/priceRoles'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Flash } from '../../components/Flash'
import { useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { FileDown, FileText, Factory, Receipt, Trash2 } from 'lucide-react'
import { useT } from '../../i18n'
import { inputCls } from '../../components/Field'
import { ProductStock } from '../../components/ProductStock'
import { PageHeader } from '../../components/PageHeader'
import { DocFlow } from '../../components/DocFlow'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError, getSession } from '../../lib/api'
import { previewPdf } from '../../lib/pdfViewer'
import { money, fmtDate, fmtCode, fmtNum } from '../../lib/format'
import { useBLFromCommande } from '../bl/blApi'
import { useCommande, useCommandeReference, useCommandeStatut, useCreateCommandeProducts, useDeleteCommande, useLaunchProduction } from './commandesApi'
import { NewProductsCreated } from '../devis/NewProductsCreated'
import { vatRatesLabel, type ProduitCree } from '../devis/devisApi'
import { AcomptesSection } from './AcomptesSection'
import { InvoiceOrderPanel } from './InvoiceOrderPanel'
import { DeliverAndInvoiceButton } from './DeliverAndInvoiceButton'
import { canDeliverAndInvoice, isDeliverable } from './deliverInvoice'

const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const primary = 'inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover'
const th = 'pb-2 font-medium'

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="mt-4 rounded-xl border border-line bg-surface p-5">
      <h2 className="mb-3 text-base font-semibold">{label}</h2>
      {children}
    </section>
  )
}

/** The customer's own order number: shown, and editable at any time because it often arrives after the order. */
function CustomerRef({ id, value, onError }: { id: number; value: string; onError: (m: string) => void }) {
  const { t } = useT()
  const save = useCommandeReference(id)
  const [text, setText] = useState<string | null>(null)
  if (text === null) return (
    <span>{t('orders.customerRef')} : {value && <span className="num me-2 text-fg">{value}</span>}
      <button type="button" onClick={() => setText(value)} className="text-accent hover:underline" aria-label={t('orders.customerRefEdit')}>{t(value ? 'common.edit' : 'orders.customerRefAdd')}</button></span>
  )
  return (
    <form className="flex items-center gap-2" onSubmit={async (e) => { e.preventDefault(); onError(''); try { await save.mutateAsync(text.trim()); setText(null) } catch (x) { onError((x as Error).message) } }}>
      <label htmlFor="cc-ref">{t('orders.customerRef')}</label>
      <span className="w-44"><input id="cc-ref" autoFocus maxLength={80} value={text} onChange={(e) => setText(e.target.value)} className={`${inputCls} py-1`} /></span>
      <button type="submit" disabled={save.isPending} className="rounded-md border border-line px-3 py-1 font-medium text-fg hover:border-accent">{t('common.save')}</button>
      <button type="button" onClick={() => setText(null)} className="px-1">{t('common.cancel')}</button>
    </form>
  )
}

/** Remounted for each record: a message, a reason or an open dialog never carries over to another one. */
export function CommandeDetailPage() {
  const id = useParams().id
  return <CommandeDetail key={id} />
}

function CommandeDetail() {
  const { t, i18n } = useT()
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const { data: c, isLoading, error, refetch } = useCommande(id)
  const launch = useLaunchProduction(id)
  const statut = useCommandeStatut(id)
  const del = useDeleteCommande(id)
  const makeBL = useBLFromCommande()
  const makeProducts = useCreateCommandeProducts(id)
  const canCreateProducts = ['ADMIN', 'MANAGER'].includes((getSession()?.role ?? '').toUpperCase())
  const canInvoice = ['ADMIN', 'MANAGER', 'FINANCE'].includes((getSession()?.role ?? '').toUpperCase())
  const [invoicing, setInvoicing] = useState(false)
  // Just created (form) or products just made here: the products to complete, pinned at the top.
  const nav = useLocation().state as { flash?: string; produitsCrees?: ProduitCree[]; enAttente?: number } | null
  const [created, setCreated] = useState<ProduitCree[]>(nav?.produitsCrees ?? [])
  const [msg, setMsg] = useState(nav?.flash ?? '')
  const [err, setErr] = useState('')
  const [asking, setAsking] = useState<'cancel' | 'delete' | null>(null)
  const [reason, setReason] = useState('')
  const fmt = (n: number | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const run = async (fn: () => Promise<unknown>) => { setErr(''); try { await fn() } catch (e) { setErr((e as Error).message) } }

  if (isLoading) return <p className="text-muted">{t('common.loading')}</p>
  if (error instanceof ApiError && error.status === 404)
    return (
      <div className="mt-12 text-center">
        <p className="mb-3 font-medium">{t('orders.notFound')}</p>
        <Link to="/sales/orders" className="text-accent hover:underline">{t('orders.backToList')}</Link>
      </div>
    )
  if (error || !c) return <QueryError error={error} onRetry={() => refetch()} />

  const cancelled = c.statut === 'ANNULEE'
  const pendingNew = c.lignes.filter((l) => l.produit_id == null && l.nouveau_produit)
  // Product sheets are a manager's job (the Products page is theirs).
  const toComplete = canCreateProducts ? c.lignes.filter((l) => l.produit_id != null && l.produit_a_completer && !created.some((p) => p.id === l.produit_id)) : []
  const doMakeProducts = () => run(async () => {
    const r = await makeProducts.mutateAsync()
    setCreated(r.produits_crees)
  })
  const canLaunch = !cancelled && c.ordres_fabrication.length === 0 && c.lignes.length > 0
  const doLaunch = () => run(async () => {
    const r = await launch.mutateAsync()
    setMsg(t('orders.launched', { count: r.count }) + (r.skipped.length ? ` — ${t('orders.skipped', { names: r.skipped.join(', ') })}` : ''))
  })

  return (
    <div className="max-w-6xl">
      <PageHeader back={{ to: '/sales/orders', label: t('nav.i.orders') }}
        title={`${t('doc.order')} ${c.numero}`}
        subtitle={c.client_name}
        actions={
          <>
            {!cancelled && c.lignes.length > 0 && <button type="button" className={btn} onClick={() => run(async () => { const r = await makeBL.mutateAsync(id); navigate(`/sales/delivery/${r.id}`) })}>{t('delivery.fromOrder')}</button>}
            {canDeliverAndInvoice(getSession()?.role ?? '') && isDeliverable(c.statut_global) && c.client_id != null && c.lignes.length > 0 && <DeliverAndInvoiceButton commandeId={id} numero={c.numero} onError={(m) => setErr(m)} className={`${btn} inline-flex items-center gap-2`} />}
            {!cancelled && canInvoice && c.lignes.length > 0 && <button type="button" className={`${btn} inline-flex items-center gap-2`} onClick={() => setInvoicing(true)}><Receipt size={16} aria-hidden />{t('orders.invoice.open')}</button>}
            {canLaunch && <button type="button" className={primary} onClick={doLaunch}><Factory size={16} aria-hidden />{t('orders.launch')}</button>}
            <button type="button" className={`${btn} inline-flex items-center gap-2`} onClick={() => run(() => previewPdf(`/api/commandes-client/${id}/pdf`, { title: `${t('doc.order')} ${c.numero}` }))}><FileDown size={16} aria-hidden />{t('orders.pdf')}</button>
            {c.lignes.length > 0 && <button type="button" className={`${btn} inline-flex items-center gap-2`} onClick={() => run(() => previewPdf(`/api/commandes-client/${id}/proforma/pdf`, { title: `${t('doc.proforma')} ${c.numero}` }))}><FileText size={16} aria-hidden />{t('doc.proforma')}</button>}
          </>
        }
      />
      <DocFlow kind="commande" id={id} />
      {invoicing && <InvoiceOrderPanel commandeId={id} onClose={() => setInvoicing(false)} />}
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
        <StatusBadge kind="commande" value={c.statut_global} />
        <span>{t('orders.production')} <StatusBadge kind="production" value={c.statut_production} /></span>
        <span>{t('orders.invoicing')} <StatusBadge kind="facturation" value={c.statut_facturation} /></span>
        <span>{t('orders.payment')} <StatusBadge kind="paiement" value={c.statut_paiement} /></span>
        {c.devis_id && <Link to={`/sales/quotes/${c.devis_id}`} className="text-accent hover:underline">{t('orders.fromQuote', { numero: c.devis_numero })}</Link>}
        <span>{t('orders.date')} : <span className="num text-fg">{fmtDate(c.date_commande)}</span></span>
        {c.date_livraison_prevue && <span>{t('orders.delivery')} : <span className="num text-fg">{fmtDate(c.date_livraison_prevue)}</span></span>}
        <CustomerRef key={c.reference_client ?? ''} id={id} value={c.reference_client ?? ''} onError={setErr} />
      </div>

      <Flash text={msg} />
      {err && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
      <NewProductsCreated created={created} pending={0} />
      {toComplete.length > 0 && (
        <section role="status" data-testid="products-to-complete" className="mb-4 rounded-md bg-accent-bg px-4 py-3 text-sm text-accent">
          {t('orders.toComplete')}{' '}
          {toComplete.map((l, i) => <span key={l.id ?? i}>{i > 0 && ', '}<Link to={`/stock/products?edit=${l.produit_id}`} className="font-semibold underline">{l.designation}</Link></span>)}
        </section>
      )}
      {pendingNew.length > 0 && (
        <section role="status" data-testid="pending-new-products" className="mb-4 flex flex-wrap items-center gap-3 rounded-md bg-warning-bg px-4 py-3 text-sm text-warning">
          <span>{t(canCreateProducts ? 'orders.pendingNew' : 'orders.pendingNewAsk', { lines: pendingNew.map((l) => `« ${l.designation} »`).join(', ') })}</span>
          {canCreateProducts && <button type="button" className={primary} disabled={makeProducts.isPending} onClick={doMakeProducts}>{t('orders.createProducts')}</button>}
        </section>
      )}

      <Section label={t('orders.lines')}>
        <div className="overflow-x-auto"><table className="stack-phone w-full min-w-[36rem] text-start">
          <thead><tr className="text-sm text-muted"><th className={th}>{t('quotes.designation')}</th><th className={`${th} text-end`}>{t('quotes.qty')}</th><th className={`${th} text-end`}>{t('quotes.unitPrice')}</th><th className={`${th} text-end`}>{t('quotes.lineTotal')}</th></tr></thead>
          <tbody>
            {c.lignes.map((l, i) => (
              <tr key={l.id ?? i} className="border-t border-line"><td className="py-2">{l.designation}{l.produit_id == null
                ? (l.nouveau_produit && <span className="ms-2 rounded bg-warning-bg px-1.5 py-0.5 text-xs text-warning">{t('orders.tagPending')}</span>)
                : l.produit_a_completer && canCreateProducts && <Link to={`/stock/products?edit=${l.produit_id}`} className="ms-2 rounded bg-accent-bg px-1.5 py-0.5 text-xs text-accent hover:underline">{t('prd.toComplete')}</Link>}</td><td className="num py-2 text-end">{fmtNum(l.quantite)}</td><td className="num py-2 text-end whitespace-nowrap">{fmt(l.prix_unitaire_ht)}{!cancelled && l.id != null && mayPrice() && <PriceEdit url={`/api/commandes-client/${id}/lignes/${l.id}/prix`} price={l.prix_unitaire_ht} label={l.designation} versionKey={['commandes', id]} catalogue={l.produit_id != null} />}</td><td className="num py-2 text-end font-medium">{fmt(l.montant_ht)}</td></tr>
            ))}
          </tbody>
        </table></div>
        <dl className="mt-4 ms-auto w-full max-w-xs space-y-1">
          <div className="flex justify-between"><dt className="text-muted">{t('quotes.subtotal')}</dt><dd className="num">{fmt(c.montant_ht)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('quotes.fodec')}</dt><dd className="num">{fmt(c.montant_fodec)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('quotes.vat')} ({vatRatesLabel(c.lignes, c.taux_tva)})</dt><dd className="num">{fmt(c.montant_tva)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('quotes.stamp')}</dt><dd className="num">{fmt(c.timbre)}</dd></div>
          <div className="flex justify-between border-t border-line pt-1 text-lg font-semibold"><dt>{t('quotes.total')}</dt><dd data-testid="total-ttc" className="num">{fmt(c.montant_ttc)}</dd></div>
          {(c.montant_facture ?? 0) > 0 && <div className="flex justify-between text-sm"><dt className="text-muted">{t('orders.invoiced')}</dt><dd className="num">{fmt(c.montant_facture)}</dd></div>}
          {(c.montant_paye_total ?? 0) > 0 && <div className="flex justify-between text-sm"><dt className="text-muted">{t('orders.paid')}</dt><dd className="num">{fmt(c.montant_paye_total)}</dd></div>}
        </dl>
      </Section>

      <AcomptesSection commandeId={id} montantHt={Number(c.montant_ht) || 0} disabled={cancelled} />

      {c.ordres_fabrication.length > 0 && (
        <Section label={t('orders.ofs')}>
          <div className="overflow-x-auto"><table className="stack-phone w-full min-w-[36rem] text-start">
            <thead><tr className="text-sm text-muted"><th className={th}>{t('orders.of.number')}</th><th className={th}>{t('orders.status')}</th><th className={`${th} text-end`}>{t('orders.of.qty')}</th><th className={`${th} text-end`}>{t('orders.of.delivered')}</th><th className={th}>{t('orders.of.bl')}</th><th className={th}>{t('orders.of.invoice')}</th></tr></thead>
            <tbody>
              {c.ordres_fabrication.map((o) => (
                <tr key={o.id} className="border-t border-line"><td className="num py-2 font-medium">{o.numero}</td><td className="py-2"><StatusBadge kind="of" value={o.statut} /></td><td className="num py-2 text-end">{o.quantite}</td><td className="num py-2 text-end">{o.quantite_livree ?? 0}</td><td className="num py-2">{o.bl_numero ?? '—'}</td><td className="num py-2">{o.facture_numero ?? '—'}</td></tr>
              ))}
            </tbody>
          </table></div>
        </Section>
      )}

      {c.bons_livraison.length > 0 && (
        <Section label={t('orders.deliveries')}>
          <ul className="divide-y divide-line">
            {c.bons_livraison.map((b) => (
              <li key={b.id} className="flex flex-wrap justify-between gap-2 py-2"><span className="num font-medium">{b.numero}</span><span className="text-muted">{fmtDate(b.date_livraison) || ''}</span><span className="num">{fmt(b.montant_ttc)}</span><span className="num text-muted">{b.facture_numero ?? '—'}</span></li>
            ))}
          </ul>
        </Section>
      )}

      {c.restes.length > 0 && (
        <Section label={t('orders.remaining')}>
          <div className="overflow-x-auto"><table className="stack-phone w-full min-w-[36rem] text-start">
            <thead><tr className="text-sm text-muted"><th className={th}>{t('orders.remaining.line')}</th><th className={`${th} text-end`}>{t('orders.remaining.ordered')}</th><th className={`${th} text-end`}>{t('orders.remaining.delivered')}</th><th className={`${th} text-end`}>{t('orders.remaining.planned')}</th><th className={`${th} text-end`}>{t('orders.remaining.left')}</th></tr></thead>
            <tbody>
              {c.restes.map((r) => (
                <tr key={r.id} className="border-t border-line"><td className="py-2">{r.designation}{!cancelled && r.reste > 0 && r.produit_id != null && !r.service && !r.avec_of && <ProductStock produitId={r.produit_id} nom={r.designation} asked={r.reste} />}</td><td className="num py-2 text-end">{fmtNum(r.quantite)}</td><td className="num py-2 text-end">{fmtNum(r.livre)}</td><td className="num py-2 text-end">{fmtNum(r.prevu)}</td><td className="num py-2 text-end font-medium">{fmtNum(r.reste)}</td></tr>
              ))}
            </tbody>
          </table></div>
        </Section>
      )}

      {c.encaissements.length > 0 && (
        <Section label={t('orders.payments')}>
          <ul className="divide-y divide-line">
            {c.encaissements.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 py-2"><span className="num font-medium">{e.numero}</span><span className="text-muted">{fmtCode(e.methode)} · {fmtDate(e.date_paiement)}</span><span className="num">{fmt(e.montant_affecte ?? e.montant)}</span></li>
            ))}
          </ul>
        </Section>
      )}

      {c.notes && <Section label={t('quotes.notes')}><p>{c.notes}</p></Section>}

      <section className="mt-8 flex flex-wrap items-center gap-3 border-t border-line pt-4">
        {!cancelled && <button type="button" onClick={() => { setErr(''); setReason(''); setAsking('cancel') }} className={btn}>{t('orders.cancel')}</button>}
        {c.ordres_fabrication.every((o) => o.statut === 'CANCELLED') && c.bons_livraison.length === 0 && <button type="button" onClick={() => { setErr(''); setAsking('delete') }} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-danger hover:bg-danger-bg"><Trash2 size={16} aria-hidden />{t('orders.delete')}</button>}
      </section>
      <ConfirmDialog open={asking === 'cancel'} title={t('orders.cancel')} message={t('orders.cancelAsk')} confirmLabel={t('orders.confirmCancel')} confirmDisabled={reason.trim().length < 5 || statut.isPending} onCancel={() => setAsking(null)}
        onConfirm={() => void run(async () => { await statut.mutateAsync({ statut: 'ANNULEE', reason: reason.trim() }); setAsking(null) })}>
        {c.ordres_fabrication.some((o) => o.statut !== 'CANCELLED') && <p role="status" className="mb-2 text-sm text-warning">{t('orders.cancelOfs', { n: c.ordres_fabrication.filter((o) => o.statut !== 'CANCELLED').length })}</p>}
        <label className="flex flex-col gap-1 text-sm">{t('orders.cancelReason')}
          <input value={reason} onChange={(e) => setReason(e.target.value)} className="rounded-md border border-line bg-bg px-3 py-2" />
        </label>
        {err && <p role="alert" className="mt-2 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      </ConfirmDialog>
      <ConfirmDialog open={asking === 'delete'} title={t('orders.delete')} message={t('orders.deleteAsk')} confirmLabel={t('orders.confirmDelete')} confirmDisabled={del.isPending} onCancel={() => setAsking(null)}
        onConfirm={() => void run(async () => { await del.mutateAsync(); navigate('/sales/orders') })}>
        {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      </ConfirmDialog>
    </div>
  )
}

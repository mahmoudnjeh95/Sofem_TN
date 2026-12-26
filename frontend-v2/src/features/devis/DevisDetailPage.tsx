import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Flash } from '../../components/Flash'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Copy, FileDown, FileText, Pencil, Trash2 } from 'lucide-react'
import { useT } from '../../i18n'
import { PageHeader } from '../../components/PageHeader'
import { DocFlow } from '../../components/DocFlow'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError, getSession } from '../../lib/api'
import { previewPdf } from '../../lib/pdfViewer'
import { money, fmtDate, fmtNum } from '../../lib/format'
import { isVersionConflict } from '../../lib/version'
import { type ProduitCree, useConvertDevis, useDeleteDevis, useDevis, useDevisStatut, vatRatesLabel, type DevisStatut } from './devisApi'
import { CHOOSE_CUSTOMER_ID, ChooseCustomer } from './ChooseCustomer'
import { NewProductsCreated } from './NewProductsCreated'
import { NewProductsForm } from './NewProductsForm'
import { draftsError, draftsFor, draftsPayload, type NewProductDraft } from './newProducts'
import { EmailDocument } from '../../components/EmailDocument'
import { useClients } from '../../lib/queries'

const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover'
/** Same rule as the server: an accepted or converted quote is the record of the customer's agreement. */
const DELETABLE = new Set(['BROUILLON'])  // once sent, the number is known to the customer

/** Remounted for each record: a message, a reason or an open dialog never carries over to another one. */
export function DevisDetailPage() {
  const id = useParams().id
  return <DevisDetail key={id} />
}

function DevisDetail() {
  const { t, i18n } = useT()
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const flash = (useLocation().state as { flash?: string } | null)?.flash
  const { data: d, isLoading, error, refetch } = useDevis(id)
  const customers = useClients()
  const statut = useDevisStatut(id)
  const convert = useConvertDevis(id)
  const del = useDeleteDevis(id)
  const [msg, setMsg] = useState<{ text: string; orderId: number; created: ProduitCree[]; pending: number } | null>(null)
  const [err, setErr] = useState('')
  const [asking, setAsking] = useState(false)
  const [confirmConvert, setConfirmConvert] = useState(false)
  const [drafts, setDrafts] = useState<NewProductDraft[]>([])
  const canCreateProducts = ['ADMIN', 'MANAGER'].includes((getSession()?.role ?? '').toUpperCase())
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)

  const run = async (fn: () => Promise<unknown>) => {
    setErr('')
    try { await fn() } catch (e) { setErr((e as Error).message); if (isVersionConflict(e)) void refetch() }
  }

  if (isLoading) return <p className="text-muted">{t('common.loading')}</p>
  if (error instanceof ApiError && error.status === 404)
    return (
      <div className="mt-12 text-center">
        <p className="mb-3 font-medium">{t('quotes.notFound')}</p>
        <Link to="/sales/quotes" className="text-accent hover:underline">{t('quotes.backToList')}</Link>
      </div>
    )
  if (error || !d) return <QueryError error={error} onRetry={() => refetch()} />

  const freeText = (d.lignes ?? []).filter((l) => l.produit_id == null && !l.nouveau_produit)
  const typedNew = (d.lignes ?? []).filter((l) => l.produit_id == null && l.nouveau_produit)
  const prospect = !d.client_id
  const noCustomer = !d.client_id && !d.client_nom?.trim() && !d.commande_id
  const change = (s: DevisStatut) => run(() => statut.mutateAsync(s))
  // Only managers add to the catalogue: for anyone else the typed new products stay pending on the order.
  const openConvert = () => {
    // No customer yet: bring the user to the field instead of letting the server refuse.
    if (noCustomer) { document.getElementById(CHOOSE_CUSTOMER_ID)?.focus(); return }
    setDrafts(canCreateProducts ? draftsFor(d.lignes ?? []) : []); setConfirmConvert(true)
  }
  const doConvert = () => run(async () => {
    const problem = draftsError(drafts, (k, o) => String(t(k, o ?? {})))
    if (problem) throw new Error(problem)
    const payload = draftsPayload(drafts)
    const o = await convert.mutateAsync(payload.length ? { nouveaux_produits: payload } : undefined)
    setConfirmConvert(false)
    setMsg({ text: t('quotes.converted', { numero: o.numero }), orderId: o.id, created: o.produits_crees ?? [], pending: o.produits_en_attente ?? 0 })
  })

  return (
    <div className="max-w-6xl">
      <PageHeader back={{ to: '/sales/quotes', label: t('nav.i.quotes') }}
        title={`${t('doc.quote')} ${d.numero}`}
        subtitle={d.client_name ?? d.client_nom ?? undefined}
        actions={
          <>
            {d.statut === 'BROUILLON' && (
              <>
                <Link to={`/sales/quotes/${id}/edit`} className={`${btn} inline-flex items-center gap-2`}><Pencil size={16} aria-hidden />{t('quotes.edit')}</Link>
                <button type="button" className={primary} onClick={() => change('ENVOYE')}>{t('quotes.markSent')}</button>
              </>
            )}
            {d.statut === 'ENVOYE' && (
              <>
                <button type="button" className={primary} onClick={() => run(async () => { await statut.mutateAsync('ACCEPTE'); openConvert() })}>{t('quotes.acceptAndOrder')}</button>
                <button type="button" className={btn} onClick={() => change('ACCEPTE')}>{t('quotes.markAccepted')}</button>
                <button type="button" className={btn} onClick={() => change('REFUSE')}>{t('quotes.markRefused')}</button>
                <button type="button" className={btn} onClick={() => change('BROUILLON')}>{t('quotes.backToDraft')}</button>
              </>
            )}
            {(d.statut === 'REFUSE' || d.statut === 'EXPIRE') && <button type="button" className={btn} onClick={() => change('BROUILLON')}>{t('quotes.backToDraft')}</button>}
            {d.statut === 'ACCEPTE' && <button type="button" className={primary} onClick={openConvert}>{t('quotes.convert')}</button>}
            {d.statut === 'CONVERTI' && (d.commande_id
              ? <Link to={`/sales/orders/${d.commande_id}`} className={primary}>{t('quotes.openOrderNum', { numero: d.commande_numero ?? '' })}</Link>
              : <button type="button" className={primary} onClick={noCustomer ? openConvert : doConvert}>{t('quotes.recreateOrder')}</button>)}
            <Link to={`/sales/quotes/new?from=${id}`} className={`${btn} inline-flex items-center gap-2`}><Copy size={16} aria-hidden />{t('quotes.duplicate')}</Link>
            <button type="button" className={`${btn} inline-flex items-center gap-2`} onClick={() => run(() => previewPdf(`/api/devis/${id}/pdf`, { title: `${t('doc.quote')} ${d.numero}` }))}><FileDown size={16} aria-hidden />{t('quotes.pdf')}</button>
            <button type="button" className={`${btn} inline-flex items-center gap-2`} onClick={() => run(() => previewPdf(`/api/devis/${id}/proforma/pdf`, { title: `${t('doc.proforma')} ${d.numero}` }))}><FileText size={16} aria-hidden />{t('doc.proforma')}</button>
          </>
        }
      />
      {['BROUILLON', 'ENVOYE', 'ACCEPTE'].includes(d.statut) && ['ADMIN', 'MANAGER', 'FINANCE'].includes((getSession()?.role ?? '').toUpperCase()) && (
        <EmailDocument path={`/api/devis/${id}/email`} email={customers.data?.find((c) => c.id === d.client_id)?.email}
          sendLabel={d.statut === 'BROUILLON' ? t('mail.sendMark') : undefined} after={d.statut === 'BROUILLON' ? () => change('ENVOYE') : undefined} />
      )}
      {noCustomer && <ChooseCustomer devisId={id} />}
      <DocFlow kind="devis" id={id} />
      <div className="mb-4 flex flex-wrap items-center gap-4 text-sm text-muted">
        <StatusBadge kind="devis" value={d.statut} />
        <span>{t('quotes.date')} : <span className="num text-fg">{fmtDate(d.date_devis)}</span></span>
        <span>{t('quotes.validUntil')} : <span className="num text-fg">{fmtDate(d.date_validite) || '—'}</span></span>
      </div>

      <Flash text={msg ? '' : flash} />
      <Flash text={msg?.text} link={msg ? { to: `/sales/orders/${msg.orderId}`, label: t('quotes.openOrderLink') } : null} />
      {msg && <NewProductsCreated created={msg.created} pending={msg.pending} />}
      {err && !confirmConvert && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}

      {confirmConvert && (
        <section role="dialog" aria-label={t('quotes.convert')} className="mb-4 space-y-3 rounded-xl border border-accent bg-surface p-5">
          <p className="font-medium">{t('quotes.convertAsk', { numero: d.numero, total: fmt(d.montant_ttc) })}</p>
          {prospect && <p className="rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">{t('quotes.convertProspect', { nom: d.client_nom ?? '' })}</p>}
          {drafts.length > 0 && <NewProductsForm drafts={drafts} onChange={setDrafts} />}
          {!canCreateProducts && typedNew.length > 0 && <p className="rounded-md bg-accent-bg px-3 py-2 text-sm text-accent">{t('quotes.np.pendingForManager', { lines: typedNew.map((l) => `« ${l.designation} »`).join(', ') })}</p>}
          {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{err}</p>}
          <div className="flex gap-3">
            <button type="button" className={primary} disabled={convert.isPending} onClick={doConvert}>{t('quotes.convertConfirm')}</button>
            <button type="button" className={btn} onClick={() => setConfirmConvert(false)}>{t('common.cancel')}</button>
          </div>
        </section>
      )}

      {typedNew.length > 0 && !confirmConvert && d.statut !== 'CONVERTI' && (
        <p role="status" className="mb-4 rounded-md bg-accent-bg px-4 py-3 text-sm text-accent">{t('quotes.newProductsInfo', { lines: typedNew.map((l) => `« ${l.designation} »`).join(', ') })}</p>
      )}
      {freeText.length > 0 && !confirmConvert && d.statut !== 'CONVERTI' && (
        <p role="status" className="mb-4 rounded-md bg-warning-bg px-4 py-3 text-sm text-warning">{t('quotes.freeTextWarn', { lines: freeText.map((l) => `« ${l.designation} »`).join(', ') })}</p>
      )}

      <section className="rounded-xl border border-line bg-surface p-5">
        <div className="overflow-x-auto"><table className="stack-phone w-full min-w-[36rem] text-start">
          <thead><tr className="text-sm text-muted"><th className="pb-2 font-medium">{t('quotes.designation')}</th><th className="pb-2 text-end font-medium">{t('quotes.qty')}</th><th className="pb-2 text-end font-medium">{t('quotes.unitPrice')}</th><th className="pb-2 text-end font-medium">{t('quotes.lineTotal')}</th></tr></thead>
          <tbody>
            {(d.lignes ?? []).map((l, i) => (
              <tr key={l.id ?? i} className="border-t border-line">
                <td className="py-2">{l.designation}{l.produit_id == null && (l.nouveau_produit
                  ? <span className="ms-2 rounded bg-accent-bg px-1.5 py-0.5 text-xs text-accent">{t('quotes.newTag')}</span>
                  : <span className="ms-2 rounded bg-warning-bg px-1.5 py-0.5 text-xs text-warning">{t('quotes.offCatalogue')}</span>)}</td>
                <td className="num py-2 text-end">{fmtNum(l.quantite)}</td>
                <td className="num py-2 text-end">{fmt(l.prix_unitaire_ht)}</td>
                <td className="num py-2 text-end font-medium">{fmt(l.montant_ht ?? l.quantite * l.prix_unitaire_ht)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <dl className="mt-4 ms-auto w-full max-w-xs space-y-1">
          <div className="flex justify-between"><dt className="text-muted">{t('quotes.subtotal')}</dt><dd className="num">{fmt(d.montant_ht)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('quotes.fodec')}</dt><dd className="num">{fmt(d.montant_fodec)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('quotes.vat')} ({vatRatesLabel(d.lignes, d.taux_tva)})</dt><dd className="num">{fmt(d.montant_tva)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('quotes.stamp')}</dt><dd className="num">{fmt(d.timbre)}</dd></div>
          <div className="flex justify-between border-t border-line pt-1 text-lg font-semibold"><dt>{t('quotes.total')}</dt><dd data-testid="total-ttc" className="num">{fmt(d.montant_ttc)}</dd></div>
        </dl>
      </section>

      {d.notes && <section className="mt-4 rounded-xl border border-line bg-surface p-5"><h2 className="mb-1 text-sm font-medium text-muted">{t('quotes.notes')}</h2><p>{d.notes}</p></section>}

      {DELETABLE.has(d.statut) && (
        <section className="mt-8 border-t border-line pt-4">
          <button type="button" onClick={() => setAsking(true)} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-danger hover:bg-danger-bg"><Trash2 size={16} aria-hidden />{t('quotes.delete')}</button>
          <ConfirmDialog open={asking} title={t('quotes.delete')} message={t('quotes.deleteAsk')} confirmLabel={t('quotes.confirmDelete')} confirmDisabled={del.isPending} onCancel={() => setAsking(false)}
            onConfirm={async () => { await run(async () => { await del.mutateAsync(); navigate('/sales/quotes') }); setAsking(false) }} />
        </section>
      )}
    </div>
  )
}

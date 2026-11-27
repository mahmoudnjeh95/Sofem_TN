import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { FileDown } from 'lucide-react'
import { useT } from '../../i18n'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError, getSession, openDocument } from '../../lib/api'
import { money } from '../../lib/format'
import { useAnnulerBL, useBL, useValiderBL } from './blApi'

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover'
const th = 'pb-2 font-medium'

export function BLDetailPage() {
  const { t, i18n } = useT()
  const id = Number(useParams().id)
  const { data: b, isLoading, error, refetch } = useBL(id)
  const valider = useValiderBL(id)
  const annuler = useAnnulerBL(id)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [creditBlocked, setCreditBlocked] = useState(false)
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const role = getSession()?.role ?? ''
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const run = async (fn: () => Promise<unknown>) => { setErr(''); setMsg(''); try { await fn() } catch (e) { setErr((e as Error).message); return false } return true }

  if (isLoading) return <p className="text-muted">{t('common.loading')}</p>
  if (error instanceof ApiError && error.status === 404)
    return (
      <div className="mt-12 text-center">
        <p className="mb-3 font-medium">{t('delivery.notFound')}</p>
        <Link to="/sales/delivery" className="text-accent hover:underline">{t('delivery.backToList')}</Link>
      </div>
    )
  if (error || !b) return <QueryError error={error} onRetry={() => refetch()} />

  const stock = b.type_bl === 'STOCK'
  const canForce = role === 'ADMIN' || role === 'MANAGER'
  const canCancel = stock && b.statut !== 'ANNULE' && ['ADMIN', 'MANAGER', 'FINANCE'].includes(role)
  const pdf = (prices: boolean) => openDocument(`/api/bl/${id}/${stock ? 'pdf-stock' : 'pdf'}?avec_prix=${prices ? 1 : 0}`)

  const deliver = async (force: boolean) => {
    setCreditBlocked(false)
    const ok = await run(() => valider.mutateAsync(force))
    if (ok) setMsg(t('delivery.validated'))
    else setCreditBlocked(true)
  }
  const cancel = async () => {
    if (!reason.trim()) return setErr(t('delivery.cancelNeedReason'))
    if (await run(() => annuler.mutateAsync(reason.trim()))) { setAsking(false); setMsg(t('delivery.cancelled')) }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title={`${t('nav.i.delivery')} ${b.numero}`}
        subtitle={b.client_nom ?? undefined}
        actions={
          <>
            {stock && b.statut === 'DRAFT' && <button type="button" className={primary} onClick={() => deliver(false)}>{t('delivery.validate')}</button>}
            <button type="button" className={btn} onClick={() => run(() => pdf(false))}><FileDown size={16} aria-hidden />{t('delivery.pdf')}</button>
            <button type="button" className={btn} onClick={() => run(() => pdf(true))}>{t('delivery.pdfPrices')}</button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
        <StatusBadge kind="bl" value={b.statut} />
        {b.commande_numero && <span>{t('delivery.order')} : <span className="num text-fg">{b.commande_numero}</span></span>}
        {b.of_numero && <span>{t('delivery.of')} : <span className="num text-fg">{b.of_numero}</span></span>}
        {b.facture_numero && <span>{t('delivery.invoice')} : <span className="num text-fg">{b.facture_numero}</span></span>}
        {b.date_livraison && <span>{t('delivery.date')} : <span className="num text-fg">{b.date_livraison}</span></span>}
        {b.marge != null && <span>{t('delivery.margin')} : <span className="num text-fg">{fmt(b.marge)}</span></span>}
      </div>

      {msg && <p role="status" className="mb-4 rounded-md bg-success-bg px-4 py-3 text-success">{msg}</p>}
      {err && (
        <div role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">
          <p>{err}</p>
          {creditBlocked && canForce && /plafond/i.test(err) && (
            <button type="button" onClick={() => deliver(true)} className="mt-2 rounded-md border border-danger px-3 py-1.5 font-medium">{t('delivery.force')}</button>
          )}
        </div>
      )}

      <section className="rounded-xl border border-line bg-surface p-5">
        <p className="mb-3 text-sm text-muted">{[b.destinataire, b.adresse].filter(Boolean).join(' — ')}</p>
        {stock ? (
          <>
            <table className="w-full text-left">
              <thead><tr className="text-sm text-muted"><th className={th}>{t('delivery.designation')}</th><th className={`${th} text-right`}>{t('delivery.qty')}</th><th className={`${th} text-right`}>{t('delivery.unitPrice')}</th><th className={`${th} text-right`}>{t('delivery.lineTotal')}</th></tr></thead>
              <tbody>
                {b.lignes.map((l) => (
                  <tr key={l.id} className="border-t border-line"><td className="py-2">{l.designation}</td><td className="num py-2 text-right">{l.quantite}</td><td className="num py-2 text-right">{fmt(l.prix_unitaire_ht)}</td><td className="num py-2 text-right font-medium">{fmt(l.montant_ht)}</td></tr>
                ))}
              </tbody>
            </table>
            <dl className="mt-4 ml-auto w-full max-w-xs space-y-1">
              <div className="flex justify-between"><dt className="text-muted">{t('quotes.subtotal')}</dt><dd className="num">{fmt(b.montant_ht)}</dd></div>
              <div className="flex justify-between border-t border-line pt-1 text-lg font-semibold"><dt>{t('quotes.total')}</dt><dd data-testid="total-ttc" className="num">{fmt(b.montant_ttc)}</dd></div>
            </dl>
          </>
        ) : (
          <>
            <p className="font-medium">{b.produit_nom} <span className="num text-muted">× {b.quantite}</span></p>
            <p className="mt-3 text-sm text-muted">{t('delivery.legacyOf')} <a href="/admin/" className="text-accent hover:underline">{t('soon.legacy')}</a></p>
          </>
        )}
      </section>

      {canCancel && (
        <section className="mt-8 border-t border-line pt-4">
          {!asking ? (
            <button type="button" onClick={() => setAsking(true)} className={btn}>{t('delivery.cancel')}</button>
          ) : (
            <div className="space-y-3">
              <label htmlFor="bl-reason" className="block text-sm font-medium text-muted">{t('delivery.cancelReason')}</label>
              <input id="bl-reason" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-md border border-line bg-surface px-3 py-2 text-fg focus:border-accent" />
              <div className="flex gap-2">
                <button type="button" onClick={cancel} className="rounded-md bg-danger px-3 py-2 font-semibold text-bg">{t('delivery.confirmCancel')}</button>
                <button type="button" onClick={() => setAsking(false)} className={btn}>{t('common.cancel')}</button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

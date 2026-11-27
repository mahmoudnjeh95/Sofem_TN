import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { FileDown, Trash2 } from 'lucide-react'
import { useT } from '../../i18n'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError, openDocument } from '../../lib/api'
import { money } from '../../lib/format'
import { useConvertDevis, useDeleteDevis, useDevis, useDevisStatut, type DevisStatut } from './devisApi'

const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover'

export function DevisDetailPage() {
  const { t, i18n } = useT()
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const { data: d, isLoading, error, refetch } = useDevis(id)
  const statut = useDevisStatut(id)
  const convert = useConvertDevis(id)
  const del = useDeleteDevis(id)
  const [msg, setMsg] = useState<{ text: string; orderId: number } | null>(null)
  const [err, setErr] = useState('')
  const [asking, setAsking] = useState(false)
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)

  const run = async (fn: () => Promise<unknown>) => {
    setErr('')
    try { await fn() } catch (e) { setErr((e as Error).message) }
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

  const change = (s: DevisStatut) => run(() => statut.mutateAsync(s))
  const doConvert = () => run(async () => {
    const o = await convert.mutateAsync()
    setMsg({ text: t(d.statut === 'CONVERTI' ? 'quotes.order' : 'quotes.converted', { numero: o.numero }), orderId: o.id })
  })

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title={`${t('nav.i.quotes')} ${d.numero}`}
        subtitle={d.client_name ?? d.client_nom ?? undefined}
        actions={
          <>
            {d.statut === 'BROUILLON' && <button type="button" className={primary} onClick={() => change('ENVOYE')}>{t('quotes.markSent')}</button>}
            {d.statut === 'ENVOYE' && (
              <>
                <button type="button" className={primary} onClick={() => change('ACCEPTE')}>{t('quotes.markAccepted')}</button>
                <button type="button" className={btn} onClick={() => change('REFUSE')}>{t('quotes.markRefused')}</button>
              </>
            )}
            {d.statut === 'ACCEPTE' && <button type="button" className={primary} onClick={doConvert}>{t('quotes.convert')}</button>}
            {d.statut === 'CONVERTI' && <button type="button" className={primary} onClick={doConvert}>{t('quotes.openOrder')}</button>}
            <button type="button" className={`${btn} inline-flex items-center gap-2`} onClick={() => run(() => openDocument(`/api/devis/${id}/pdf`))}><FileDown size={16} aria-hidden />{t('quotes.pdf')}</button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-4 text-sm text-muted">
        <StatusBadge kind="devis" value={d.statut} />
        <span>{t('quotes.date')} : <span className="num text-fg">{d.date_devis}</span></span>
        <span>{t('quotes.validUntil')} : <span className="num text-fg">{d.date_validite ?? '—'}</span></span>
      </div>

      {msg && (
        <p role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-md bg-success-bg px-4 py-3 text-success">
          {msg.text}
          <Link to={`/sales/orders/${msg.orderId}`} className="font-semibold underline">{t('quotes.openOrderLink')}</Link>
        </p>
      )}
      {err && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}

      <section className="rounded-xl border border-line bg-surface p-5">
        <table className="w-full text-left">
          <thead><tr className="text-sm text-muted"><th className="pb-2 font-medium">{t('quotes.designation')}</th><th className="pb-2 text-right font-medium">{t('quotes.qty')}</th><th className="pb-2 text-right font-medium">{t('quotes.unitPrice')}</th><th className="pb-2 text-right font-medium">{t('quotes.lineTotal')}</th></tr></thead>
          <tbody>
            {(d.lignes ?? []).map((l, i) => (
              <tr key={l.id ?? i} className="border-t border-line">
                <td className="py-2">{l.designation}</td>
                <td className="num py-2 text-right">{l.quantite}</td>
                <td className="num py-2 text-right">{fmt(l.prix_unitaire_ht)}</td>
                <td className="num py-2 text-right font-medium">{fmt(l.montant_ht ?? l.quantite * l.prix_unitaire_ht)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="mt-4 ml-auto w-full max-w-xs space-y-1">
          <div className="flex justify-between"><dt className="text-muted">{t('quotes.subtotal')}</dt><dd className="num">{fmt(d.montant_ht)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('quotes.fodec')}</dt><dd className="num">{fmt(d.montant_fodec)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('quotes.vat')} ({d.taux_tva} %)</dt><dd className="num">{fmt(d.montant_tva)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('quotes.stamp')}</dt><dd className="num">{fmt(d.timbre)}</dd></div>
          <div className="flex justify-between border-t border-line pt-1 text-lg font-semibold"><dt>{t('quotes.total')}</dt><dd data-testid="total-ttc" className="num">{fmt(d.montant_ttc)}</dd></div>
        </dl>
      </section>

      {d.notes && <section className="mt-4 rounded-xl border border-line bg-surface p-5"><h2 className="mb-1 text-sm font-medium text-muted">{t('quotes.notes')}</h2><p>{d.notes}</p></section>}

      <section className="mt-8 border-t border-line pt-4">
        {!asking ? (
          <button type="button" onClick={() => setAsking(true)} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-danger hover:bg-danger-bg"><Trash2 size={16} aria-hidden />{t('quotes.delete')}</button>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p>{t('quotes.deleteAsk')}</p>
            <button type="button" className="rounded-md bg-danger px-3 py-2 font-semibold text-bg" onClick={() => run(async () => { await del.mutateAsync(); navigate('/sales/quotes') })}>{t('quotes.confirmDelete')}</button>
            <button type="button" className={btn} onClick={() => setAsking(false)}>{t('common.cancel')}</button>
          </div>
        )}
      </section>
    </div>
  )
}

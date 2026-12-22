import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { FileDown, Mail } from 'lucide-react'
import { useT } from '../../i18n'
import { PageHeader } from '../../components/PageHeader'
import { PurchaseFlow } from '../../components/DocFlow'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { api, ApiError } from '../../lib/api'
import { inputCls } from '../../components/Field'
import { previewPdf } from '../../lib/pdfViewer'
import { useBC, useBCStatut, useCancelBC } from './achatsApi'
import { fmtDate } from '../../lib/format'

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover'
const th = 'pb-2 font-medium'

export function BCDetailPage() {
  const { t } = useT()
  const id = Number(useParams().id)
  const { data: b, isLoading, error, refetch } = useBC(id)
  const statut = useBCStatut(id)
  const cancel = useCancelBC(id)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [to, setTo] = useState<string | null>(null)   // null: the e-mail panel is closed
  const [sending, setSending] = useState(false)
  const run = async (fn: () => Promise<unknown>) => { setErr(''); setMsg(''); try { await fn(); return true } catch (e) { setErr((e as Error).message); return false } }

  if (isLoading) return <p className="text-muted">{t('common.loading')}</p>
  if (error instanceof ApiError && error.status === 404)
    return <div className="mt-12 text-center"><p className="mb-3 font-medium">{t('po.notFound')}</p><Link to="/purchasing/orders" className="text-accent hover:underline">{t('po.backToList')}</Link></div>
  if (error || !b) return <QueryError error={error} onRetry={() => refetch()} />

  const canCancel = b.statut === 'DRAFT' || b.statut === 'ENVOYE'
  async function send() {
    if (sending) return
    setSending(true)
    const address = (to ?? '').trim()
    const ok = await run(async () => {
      await api(`/api/achats/bc/${id}/email`, { method: 'POST', body: { to: address } })
      setTo(null)
      // Only once the message is accepted: a refused address leaves the order as a draft.
      if (b!.statut === 'DRAFT') await statut.mutateAsync('ENVOYE')
    })
    if (ok) setMsg(t('po.emailQueued', { to: address }))
    setSending(false)
  }
  return (
    <div className="max-w-6xl">
      <PageHeader back={{ to: '/purchasing/orders', label: t('nav.i.purchaseOrders') }} title={`${t('doc.po')} ${b.numero}`} subtitle={b.fournisseur}
        actions={<>
          {b.statut === 'DRAFT' && <button type="button" className={primary} onClick={async () => { if (await run(() => statut.mutateAsync('ENVOYE'))) setMsg(t('po.sent')) }}>{t('po.send')}</button>}
          {canCancel && <button type="button" className={btn} onClick={() => { setMsg(''); setErr(''); setTo(b.fournisseur_email ?? '') }}><Mail size={16} aria-hidden />{t('po.email')}</button>}
          <button type="button" className={btn} onClick={() => run(() => previewPdf(`/api/achats/bc/${id}/pdf`, { title: `${t('doc.po')} ${b.numero}` }))}><FileDown size={16} aria-hidden />{t('po.pdf')}</button>
        </>} />
      <PurchaseFlow kind="bc" id={id} />
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
        <StatusBadge kind="bc" value={b.statut} />
        {b.date_commande && <span>{t('po.date')} : <span className="num text-fg">{fmtDate(b.date_commande)}</span></span>}
        {b.date_livraison_prevue && <span>{t('po.expected')} : <span className="num text-fg">{fmtDate(b.date_livraison_prevue)}</span></span>}
        {b.da_numero && <span>{t('po.fromRequest')} : <span className="num text-fg">{b.da_numero}</span></span>}
      </div>
      {msg && <p role="status" className="mb-4 rounded-md bg-success-bg px-4 py-3 text-success">{msg}</p>}
      {err && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
      {to !== null && (
        <form onSubmit={(e) => { e.preventDefault(); void send() }} className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-accent bg-surface p-5">
          <label className="min-w-64 flex-1 text-sm font-medium">{t('po.emailTo')}<input type="email" required autoFocus value={to} onChange={(e) => setTo(e.target.value)} className={`${inputCls} mt-1`} /></label>
          <button type="submit" disabled={sending || !to.trim()} className={`${primary} disabled:opacity-60`}>{t(b.statut === 'DRAFT' ? 'po.emailSendMark' : 'po.emailSend')}</button>
          <button type="button" className={btn} onClick={() => setTo(null)}>{t('common.cancel')}</button>
        </form>
      )}
      <section aria-label={t('po.lines')} className="rounded-xl border border-line bg-surface p-5">
        <table className="stack-phone w-full text-start">
          <thead><tr className="text-sm text-muted"><th className={th}>{t('po.description')}</th><th className={`${th} text-end`}>{t('po.qty')}</th><th className={th}>{t('po.unit')}</th></tr></thead>
          <tbody>{(b.lignes ?? []).map((l, i) => <tr key={l.id ?? i} className="border-t border-line"><td className="py-2">{l.description}</td><td className="num py-2 text-end">{l.quantite}</td><td className="py-2 text-muted">{l.unite}</td></tr>)}</tbody>
        </table>
        <p className="mt-3 text-sm text-muted">{t('po.priceHint')}</p>
      </section>
      {b.notes && <section className="mt-4 rounded-xl border border-line bg-surface p-5"><h2 className="mb-1 text-sm font-medium text-muted">{t('po.notes')}</h2><p>{b.notes}</p></section>}
      {canCancel && (
        <section className="mt-8 border-t border-line pt-4">
          {!asking ? <button type="button" onClick={() => setAsking(true)} className={btn}>{t('po.cancel')}</button> : (
            <div className="space-y-3">
              <label htmlFor="bc-reason" className="block text-sm font-medium text-muted">{t('po.cancelReason')}</label>
              <input id="bc-reason" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-md border border-line bg-surface px-3 py-2 text-fg focus:border-accent" />
              <div className="flex gap-2">
                <button type="button" className="rounded-md bg-danger px-3 py-2 font-semibold text-bg" onClick={async () => { if (!reason.trim()) return setErr(t('po.cancelNeedReason')); if (await run(() => cancel.mutateAsync(reason.trim()))) { setAsking(false); setMsg(t('po.cancelled')) } }}>{t('po.confirmCancel')}</button>
                <button type="button" className={btn} onClick={() => setAsking(false)}>{t('common.cancel')}</button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

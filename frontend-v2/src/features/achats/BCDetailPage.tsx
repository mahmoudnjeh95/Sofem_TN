import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Flash } from '../../components/Flash'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { FileDown } from 'lucide-react'
import { useT } from '../../i18n'
import { PageHeader } from '../../components/PageHeader'
import { PurchaseFlow } from '../../components/DocFlow'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError } from '../../lib/api'
import { previewPdf } from '../../lib/pdfViewer'
import { isLateBC, useBC, useBCDate, useBCStatut, useCancelBC } from './achatsApi'
import { DateInput } from '../../components/DateInput'
import { inputCls } from '../../components/Field'
import { getSession } from '../../lib/api'
import { fmtDate } from '../../lib/format'
import { EmailDocument } from '../../components/EmailDocument'

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover'
const th = 'pb-2 font-medium'

export function BCDetailPage() {
  const { t } = useT()
  const id = Number(useParams().id)
  const { data: b, isLoading, error, refetch } = useBC(id)
  const statut = useBCStatut(id)
  const cancel = useCancelBC(id)
  const setDate = useBCDate(id)
  const [newDate, setNewDate] = useState<string | null>(null)   // null: not editing
  const canPlan = ['ADMIN', 'MANAGER', 'WAREHOUSE_MANAGER'].includes((getSession()?.role ?? '').toUpperCase())
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const run = async (fn: () => Promise<unknown>) => { setErr(''); setMsg(''); try { await fn(); return true } catch (e) { setErr((e as Error).message); return false } }

  if (isLoading) return <p className="text-muted">{t('common.loading')}</p>
  if (error instanceof ApiError && error.status === 404)
    return <div className="mt-12 text-center"><p className="mb-3 font-medium">{t('po.notFound')}</p><Link to="/purchasing/orders" className="text-accent hover:underline">{t('po.backToList')}</Link></div>
  if (error || !b) return <QueryError error={error} onRetry={() => refetch()} />

  const open = ['DRAFT', 'ENVOYE', 'RECU_PARTIEL'].includes(b.statut)
  const late = isLateBC(b)
  const canCancel = b.statut === 'DRAFT' || b.statut === 'ENVOYE'
  return (
    <div className="max-w-6xl">
      <PageHeader back={{ to: '/purchasing/orders', label: t('nav.i.purchaseOrders') }} title={`${t('doc.po')} ${b.numero}`} subtitle={b.fournisseur}
        actions={<>
          {b.statut === 'DRAFT' && <button type="button" className={primary} onClick={async () => { if (await run(() => statut.mutateAsync('ENVOYE'))) setMsg(t('po.sent')) }}>{t('po.send')}</button>}
          <button type="button" className={btn} onClick={() => run(() => previewPdf(`/api/achats/bc/${id}/pdf`, { title: `${t('doc.po')} ${b.numero}` }))}><FileDown size={16} aria-hidden />{t('po.pdf')}</button>
        </>} />
      <PurchaseFlow kind="bc" id={id} />
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
        <StatusBadge kind="bc" value={b.statut} />
        {b.date_commande && <span>{t('po.date')} : <span className="num text-fg">{fmtDate(b.date_commande)}</span></span>}
        {newDate === null ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            {b.date_livraison_prevue && <span>{t('po.expected')} : <span className={`num ${late ? 'font-semibold text-danger' : 'text-fg'}`}>{fmtDate(b.date_livraison_prevue)}</span>{late && <span className="font-semibold text-danger"> · {t('po.late')}</span>}</span>}
            {open && canPlan && <button type="button" onClick={() => setNewDate(b.date_livraison_prevue?.slice(0, 10) ?? '')} className="text-accent hover:underline">{t(b.date_livraison_prevue ? 'po.changeDate' : 'po.addDate')}</button>}
          </span>
        ) : (
          <form className="flex flex-wrap items-center gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => setDate.mutateAsync(newDate || null))) { setNewDate(null); setMsg(t('po.dateSaved')) } }}>
            <label htmlFor="bc-date">{t('po.expected')}</label>
            <span className="w-44"><DateInput id="bc-date" value={newDate} onChange={(e) => setNewDate(e.target.value)} className={inputCls} /></span>
            <button type="submit" disabled={setDate.isPending} className="rounded-md bg-accent px-3 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('common.save')}</button>
            <button type="button" onClick={() => setNewDate(null)} className="text-accent hover:underline">{t('common.cancel')}</button>
          </form>
        )}
        {b.da_numero && <span>{t('po.fromRequest')} : <span className="num text-fg">{b.da_numero}</span></span>}
      </div>
      <Flash text={msg} />
      {err && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
      {canCancel && <EmailDocument path={`/api/achats/bc/${id}/email`} email={b.fournisseur_email}
        sendLabel={b.statut === 'DRAFT' ? t('mail.sendMark') : undefined}
        // Only once the message is accepted: a refused address leaves the order as a draft.
        after={b.statut === 'DRAFT' ? () => statut.mutateAsync('ENVOYE') : undefined} />}
      {late && b.statut !== 'DRAFT' && <EmailDocument path={`/api/achats/bc/${id}/email`} email={b.fournisseur_email} openLabel={t('po.chase')} sendLabel={t('po.chaseSend')} extra={{ relance: true }} />}
      <section aria-label={t('po.lines')} className="rounded-xl border border-line bg-surface p-5">
        <table className="stack-phone w-full text-start">
          <thead><tr className="text-sm text-muted"><th className={th}>{t('po.description')}</th><th className={`${th} text-end`}>{t('po.qty')}</th><th className={`${th} ps-4`}>{t('po.unit')}</th></tr></thead>
          <tbody>{(b.lignes ?? []).map((l, i) => <tr key={l.id ?? i} className="border-t border-line"><td className="py-2">{l.description}</td><td className="num py-2 text-end">{l.quantite}</td><td className="py-2 ps-4 text-muted">{l.unite}</td></tr>)}</tbody>
        </table>
        <p className="mt-3 text-sm text-muted">{t('po.priceHint')}</p>
      </section>
      {b.notes && <section className="mt-4 rounded-xl border border-line bg-surface p-5"><h2 className="mb-1 text-sm font-medium text-muted">{t('po.notes')}</h2><p>{b.notes}</p></section>}
      {canCancel && (
        <section className="mt-8 border-t border-line pt-4">
          <button type="button" onClick={() => { setErr(''); setAsking(true) }} className={btn}>{t('po.cancel')}</button>
          <ConfirmDialog open={asking} title={t('po.cancel')} message={t('po.cancelAsk')} confirmLabel={t('po.confirmCancel')} confirmDisabled={cancel.isPending} onCancel={() => setAsking(false)} onConfirm={async () => { if (!reason.trim()) return setErr(t('po.cancelNeedReason')); if (await run(() => cancel.mutateAsync(reason.trim()))) { setAsking(false); setMsg(t('po.cancelled')) } }}>
        <label htmlFor="bc-reason" className="mb-1 block text-sm font-medium">{t('po.cancelReason')}</label>
        <input id="bc-reason" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-md border border-line bg-surface px-3 py-2 text-fg focus:border-accent" />
        {err && <p role="alert" className="mt-2 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
          </ConfirmDialog>
        </section>
      )}
    </div>
  )
}

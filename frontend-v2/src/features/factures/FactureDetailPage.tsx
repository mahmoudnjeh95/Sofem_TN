import { Flash } from '../../components/Flash'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Copy, FileDown } from 'lucide-react'
import { useT } from '../../i18n'
import { PageHeader } from '../../components/PageHeader'
import { DocFlow } from '../../components/DocFlow'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError } from '../../lib/api'
import { previewPdf } from '../../lib/pdfViewer'
import { money, fmtDate, fmtNum } from '../../lib/format'
import { AvoirDrawer } from './AvoirDrawer'
import { FactureHistory } from './FactureHistory'
import { useQueryClient } from '@tanstack/react-query'
import { Drawer } from '../../components/Drawer'
import { PaymentForm } from '../creances/ClientCreancesDrawer'
import { useDeleteFacture, useFacture, useFactureStatut } from './facturesApi'
import { usePhone } from '../../lib/useMediaQuery'
import { DateInput } from '../../components/DateInput'
import { PriceChange, type PriceResult } from '../ventes/PriceChange'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { EmailDocument } from '../../components/EmailDocument'
import { getSession } from '../../lib/api'
import { useClients } from '../../lib/queries'

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover'
const th = 'pb-2 font-medium'

/** Remounted for each record: a message, a reason or an open dialog never carries over to another one. */
export function FactureDetailPage() {
  const id = useParams().id
  return <FactureDetail key={id} />
}

function FactureDetail() {
  const { t, i18n } = useT()
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const { data: f, isLoading, error, refetch } = useFacture(id)
  const customers = useClients()
  const statut = useFactureStatut(id)
  const qc = useQueryClient()
  const del = useDeleteFacture(id)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [asking, setAsking] = useState(false)
  const [creditOpen, setCreditOpen] = useState(false)
  const [confirmIssue, setConfirmIssue] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [issueDate, setIssueDate] = useState('')
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const phone = usePhone()
  const run = async (fn: () => Promise<unknown>) => { setErr(''); setMsg(''); try { await fn(); return true } catch (e) { setErr((e as Error).message); return false } }

  if (isLoading) return <p className="text-muted">{t('common.loading')}</p>
  if (error instanceof ApiError && error.status === 404)
    return (
      <div className="mt-12 text-center">
        <p className="mb-3 font-medium">{t('invoices.notFound')}</p>
        <Link to="/sales/invoices" className="text-accent hover:underline">{t('invoices.backToList')}</Link>
      </div>
    )
  if (error || !f) return <QueryError error={error} onRetry={() => refetch()} />

  const draft = f.statut === 'BROUILLON'
  const canCredit = ['ENVOYEE', 'EN_REGLEMENT', 'PARTIELLE', 'PAYEE'].includes(f.statut)
  const collecting = ['ENVOYEE', 'EN_REGLEMENT', 'PARTIELLE'].includes(f.statut)
  const canPrice = f.statut !== 'ANNULEE' && !['ACOMPTE', 'COMPLEMENT', 'OUVERTURE'].includes(f.source ?? '')
  const priced = (r: PriceResult, text: string) => { setErr(''); if (r.mode === 'COMPLEMENT') navigate(`/sales/invoices/${r.documents[0].id}`); else setMsg(text) }
  const pencil = (l: (typeof f.lignes)[number]) => canPrice && l.acompte_facture_id == null && <PriceChange source="facture" lineId={l.id} label={l.designation} price={l.prix_unitaire_ht} onDone={priced} />
  const nonCash: [string, number][] = [[t('invoices.paidCredit'), Number(f.montant_avoir) || 0], [t('invoices.paidWithholding'), Number(f.montant_retenue) || 0], [t('invoices.paidWriteoff'), Number(f.montant_abandon) || 0]]
  const cash = (Number(f.montant_paye) || 0) - nonCash.reduce((a, [, v]) => a + v, 0)
  const settled: [string, number][] = nonCash.some(([, v]) => v > 0.0005) ? [[t('invoices.paidCash'), cash], ...nonCash.filter(([, v]) => v > 0.0005)] : []

  return (
    <div className="max-w-6xl">
      <PageHeader back={{ to: '/sales/invoices', label: t('nav.i.invoices') }}
        title={`${f.source === 'ACOMPTE' ? t('doc.downPayment') : f.source === 'COMPLEMENT' ? t('doc.priceComplement') : t('doc.invoice')} ${f.numero}`}
        subtitle={f.client_name}
        actions={
          <>
            {draft && <button type="button" className={primary} onClick={() => { setIssueDate(''); setConfirmIssue(true) }}>{t('invoices.issue')}</button>}
            {collecting && f.client_id != null && Number(f.reste_a_payer) > 0.001 && <button type="button" className={primary} onClick={() => setPayOpen(true)}>{t('invoices.recordPayment')}</button>}
            {canCredit && <button type="button" className={btn} onClick={() => setCreditOpen(true)}>{t('credit.create')}</button>}
            {f.client_id != null && f.source !== 'ACOMPTE' && <Link to={`/sales/invoices/new?client=${f.client_id}`} className={btn}>{t('invoices.newForCustomer')}</Link>}
            <button type="button" className={btn} onClick={() => run(() => previewPdf(`/api/factures/${id}/pdf`, { title: `${t('doc.invoice')} ${f.numero}` }))}><FileDown size={16} aria-hidden />{t('invoices.pdf')}</button>
            {!draft && f.statut !== 'ANNULEE' && <button type="button" className={btn} onClick={() => run(() => previewPdf(`/api/factures/${id}/pdf?duplicata=1`, { title: `${t('doc.invoice')} ${f.numero} - ${t('invoices.duplicata')}` }))}><Copy size={16} aria-hidden />{t('invoices.duplicata')}</button>}
          </>
        }
      />
      {!['BROUILLON', 'ANNULE', 'ANNULEE'].includes(f.statut) && ['ADMIN', 'MANAGER', 'FINANCE'].includes((getSession()?.role ?? '').toUpperCase()) && (
        <EmailDocument path={`/api/factures/${id}/email`} email={customers.data?.find((c) => c.id === f.client_id)?.email} />
      )}
      <DocFlow kind="facture" id={id} />
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
        <StatusBadge kind="facture" value={f.statut} />
        <span>{t('invoices.date')} : <span className="num text-fg">{fmtDate(f.date_facture)}</span></span>
        {f.date_echeance && <span>{t('invoices.due')} : <span className="num text-fg">{fmtDate(f.date_echeance)}</span></span>}
        {f.commande_numero && <span>{t('delivery.order')} : <span className="num text-fg">{f.commande_numero}</span></span>}
        {f.facture_origine_id != null && <span>{t('price.origin')} : <Link to={`/sales/invoices/${f.facture_origine_id}`} className="num text-accent hover:underline">{f.facture_origine_numero}</Link></span>}
        {/* The flow bar above names two delivery notes at most; list them all here only when there are more. */}
        {f.bls?.length > 2 && <span>{t('invoices.deliveries')} : {f.bls.map((b) => <Link key={b.id} to={`/sales/delivery/${b.id}`} className="num me-2 text-accent hover:underline">{b.numero}</Link>)}</span>}
      </div>

      <ConfirmDialog open={confirmIssue} onCancel={() => setConfirmIssue(false)} tone="primary" confirmDisabled={statut.isPending}
        title={t('invoices.issue')} message={`${t('invoices.issueAsk', { numero: f.numero, total: fmt(f.montant_ttc) })}\n${t('invoices.issueWarn')}\n${t('invoices.issueNumbering')}`}
        confirmLabel={t('invoices.issueConfirm')}
        onConfirm={async () => {
          const body = issueDate && issueDate !== String(f.date_facture).slice(0, 10) ? { statut: 'ENVOYEE', date_facture: issueDate } : 'ENVOYEE'
          const ok = await run(() => statut.mutateAsync(body))
          setConfirmIssue(false) // a refusal is shown on the page, behind the dialog
          if (ok) setMsg(t('invoices.issued'))
        }}>
        <label className="flex items-center gap-3 text-sm">
          <span>{t('invoices.issueDate')}</span>
          <DateInput className="rounded-md border border-line bg-bg px-2 py-1" value={issueDate || String(f.date_facture).slice(0, 10)} onChange={(e) => setIssueDate(e.target.value)} />
          </label>
      </ConfirmDialog>
      <Flash text={msg} />
      {err && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}

      <section aria-label={t('invoices.lines')} className="rounded-xl border border-line bg-surface p-5">
        {phone ? (
          // Phones: one card per line, so no column is cut off.
          <ul className="divide-y divide-line">
            {f.lignes.map((l, i) => (
              <li key={l.id ?? i} data-testid="line-card" className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 font-medium">{l.designation}</span>
                  <span className="num shrink-0 font-semibold">{fmt(l.montant_ht)}</span>
                </div>
                <p className="mt-1 font-mono text-sm text-muted tabular-nums">
                  {fmtNum(l.quantite)} × {fmt(l.prix_unitaire_ht)}{pencil(l)}
                  {Number(l.remise_pct) > 0 && <> · {t('invoices.discount')} : {l.remise_pct}</>}
                  {l.taux_tva != null && <> · {t('invoices.vatPct')} : {l.taux_tva}</>}
                  {l.bl_numero && <> · <span className="whitespace-nowrap">{l.bl_numero}</span></>}
                </p>
              </li>
            ))}
          </ul>
        ) : <div className="overflow-x-auto"><table className="w-full min-w-[36rem] text-start">
          <thead><tr className="text-sm text-muted"><th className={th}>{t('invoices.designation')}</th><th className={`${th} text-end`}>{t('invoices.qty')}</th><th className={`${th} text-end`}>{t('invoices.unitPrice')}</th><th className={`${th} text-end`}>{t('invoices.discount')}</th><th className={`${th} text-end`}>{t('invoices.vatPct')}</th><th className={`${th} text-end`}>{t('invoices.lineTotal')}</th></tr></thead>
          <tbody>
            {f.lignes.map((l, i) => (
              <tr key={l.id ?? i} className="border-t border-line">
                <td className="py-2">{l.designation}{l.bl_numero && <span className="num ms-2 text-xs text-muted">{l.bl_numero}</span>}</td>
                <td className="num py-2 text-end">{fmtNum(l.quantite)}</td><td className="num py-2 text-end">{fmt(l.prix_unitaire_ht)}{pencil(l)}</td>
                <td className="num py-2 text-end">{l.remise_pct ?? 0}</td><td className="num py-2 text-end">{l.taux_tva ?? ''}</td><td className="num py-2 text-end font-medium">{fmt(l.montant_ht)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>}
        <dl className="mt-4 ms-auto w-full max-w-xs space-y-1">
          <div className="flex justify-between"><dt className="text-muted">{t('invoices.subtotal')}</dt><dd className="num">{fmt(f.montant_ht)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('invoices.fodec')}</dt><dd className="num">{fmt(f.montant_fodec)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('invoices.vat')}</dt><dd className="num">{fmt(f.montant_tva)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{t('invoices.stamp')}</dt><dd className="num">{fmt(f.timbre)}</dd></div>
          <div className="flex justify-between border-t border-line pt-1 text-lg font-semibold"><dt>{t('invoices.total')}</dt><dd data-testid="total-ttc" className="num">{fmt(f.montant_ttc)}</dd></div>
          <div className="flex justify-between text-sm"><dt className="text-muted">{t('invoices.paid')}</dt><dd className="num">{fmt(f.montant_paye)}</dd></div>
          {settled.length > 0 && (
            // "Payé" also holds credit notes, withholding and write-offs: say how much of it is money received.
            <div data-testid="paid-breakdown" className="space-y-0.5 border-s-2 border-line ps-3 text-xs text-muted">
              {settled.map(([label, v]) => <div key={label} className="flex justify-between"><dt>{label}</dt><dd className="num">{fmt(v)}</dd></div>)}
            </div>
          )}
          <div className="flex justify-between font-semibold"><dt>{t('invoices.remaining')}</dt><dd data-testid="remaining" className="num">{fmt(f.reste_a_payer)}</dd></div>
          {Number(f.en_attente ?? 0) > 0.001 && <div className="flex justify-between text-sm text-warning" title={f.en_attente_numeros ?? ''}><dt>{t('invoices.pendingCollection')}</dt><dd data-testid="pending" className="num">{fmt(Number(f.en_attente))}</dd></div>}
        </dl>
      </section>

      {f.tva_recap?.length > 0 && (
        <section aria-label={t('invoices.vatRecap')} className="mt-4 rounded-xl border border-line bg-surface p-5">
          <h2 className="mb-2 text-base font-semibold">{t('invoices.vatRecap')}</h2>
          <table className="w-full text-start text-sm">
            <thead><tr className="text-muted"><th className={th}>{t('invoices.vatRate')}</th><th className={`${th} text-end`}>{t('invoices.vatBase')}</th><th className={`${th} text-end`}>{t('invoices.vat')}</th></tr></thead>
            <tbody>{f.tva_recap.map((r) => <tr key={r.taux_tva} className="border-t border-line"><td className="num py-1.5">{r.taux_tva} %</td><td className="num py-1.5 text-end">{fmt(r.base)}</td><td className="num py-1.5 text-end">{fmt(r.montant_tva)}</td></tr>)}</tbody>
          </table>
        </section>
      )}

      {f.mention_fiscale && <p data-testid="mention-fiscale" className="mt-4 rounded-md border border-line bg-surface px-4 py-2 text-sm font-medium">{f.mention_fiscale}</p>}
      <FactureHistory id={id} fmt={fmt} />

      {collecting && <p className="mt-4 text-sm text-muted">{t('invoices.payHint')}</p>}

      {canCredit && <p className="mt-6 text-sm text-muted">{t('invoices.cancelByCredit')}</p>}
      {draft && (
        <section className="mt-8 flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <button type="button" onClick={() => setAsking(true)} className="rounded-md border border-line px-3 py-2 text-danger hover:bg-danger-bg">{t('invoices.deleteDraft')}</button>
          <ConfirmDialog open={asking} title={t('invoices.deleteDraft')} message={t('invoices.deleteAsk')} confirmLabel={t('invoices.confirm')} confirmDisabled={del.isPending} onCancel={() => setAsking(false)}
            onConfirm={async () => { if (await run(() => del.mutateAsync())) navigate('/sales/invoices'); else setAsking(false) }} />
        </section>
      )}
      <Drawer open={payOpen} onOpenChange={setPayOpen} title={t('invoices.recordPaymentFor', { numero: f.numero })} width="max-w-2xl">
        {payOpen && f.client_id != null && (
          <PaymentForm clientId={f.client_id} fmt={fmt} initialAmount={Math.max(0, Number(f.reste_a_payer) - Number(f.en_attente ?? 0))}
            factures={[{ id: f.id, numero: f.numero, date_facture: f.date_facture, date_echeance: f.date_echeance, montant_ttc: Number(f.montant_ttc), montant_paye: Number(f.montant_paye), reste: Number(f.reste_a_payer), en_attente: f.en_attente, en_attente_numeros: f.en_attente_numeros, statut: f.statut, jours_retard: 0 }]}
            onDone={(m) => { setPayOpen(false); setMsg(m); void qc.invalidateQueries({ queryKey: ['factures', id] }) }} onBack={() => setPayOpen(false)} />
        )}
      </Drawer>
      <AvoirDrawer factureId={id} open={creditOpen} onOpenChange={setCreditOpen} onCreated={(n) => { setErr(''); setMsg(n ? `${t('credit.created')} ${n}` : t('credit.created')) }} />
    </div>
  )
}

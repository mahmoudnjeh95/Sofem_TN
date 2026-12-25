import { PriceEdit } from '../../components/PriceEdit'
import { mayPrice } from '../../lib/priceRoles'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Flash } from '../../components/Flash'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { FileDown } from 'lucide-react'
import { useT } from '../../i18n'
import { PageHeader } from '../../components/PageHeader'
import { DocFlow } from '../../components/DocFlow'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError, getSession } from '../../lib/api'
import { previewPdf } from '../../lib/pdfViewer'
import { money, fmtDate, fmtNum } from '../../lib/format'
import { Field, inputCls } from '../../components/Field'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { isoToday } from '../../lib/dates'
import { useAnnulerBL, useBL, useLivrerOF, useStockDisponible, useValiderBL, type BLDetail, type BLLigne, type LigneLivree, type StockDisponible } from './blApi'
import { DateInput } from '../../components/DateInput'
import { EmailDocument } from '../../components/EmailDocument'

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover'
const th = 'pb-2 font-medium'
/** Roles accepted by /api/bl/{id}/livrer. */
const CAN_DELIVER_OF = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER']

/** Remounted for each record: a message, a reason or an open dialog never carries over to another one. */
export function BLDetailPage() {
  const id = useParams().id
  return <BLDetail key={id} />
}

function BLDetail() {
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
  const [picker, setPicker] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [pendingLignes, setPendingLignes] = useState<LigneLivree[] | undefined>(undefined)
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
  const delivered = ['LIVRE', 'LIVRE_PARTIEL'].includes(b?.statut ?? '')
  const canForce = role === 'ADMIN' || role === 'MANAGER'
  const canCancel = stock && b.statut !== 'ANNULE' && ['ADMIN', 'MANAGER', 'FINANCE'].includes(role)
  const pdf = (prices: boolean) => previewPdf(`/api/bl/${id}/${stock ? 'pdf-stock' : 'pdf'}?avec_prix=${prices ? 1 : 0}`, { title: `${t('doc.delivery')} ${b?.numero ?? ''}` })

  const deliver = async (force: boolean, lignes?: LigneLivree[]) => {
    setCreditBlocked(false)
    setPendingLignes(lignes)
    const ok = await run(() => valider.mutateAsync({ forcer: force, lignes }))
    if (ok) { setMsg(t('delivery.validated')); setPicker(false) }
    else setCreditBlocked(true)
  }
  const cancel = async () => {
    if (!reason.trim()) return setErr(t('delivery.cancelNeedReason'))
    if (await run(() => annuler.mutateAsync(reason.trim()))) { setAsking(false); setMsg(t('delivery.cancelled')) }
  }

  return (
    <div className="max-w-6xl">
      <PageHeader back={{ to: '/sales/delivery', label: t('nav.i.delivery') }}
        title={`${t('doc.delivery')} ${b.numero}`}
        subtitle={b.client_nom ?? undefined}
        actions={
          <>
            {stock && b.statut === 'DRAFT' && <Link to={`/sales/delivery/${id}/edit`} className={btn}>{t('delivery.editBtn')}</Link>}
            {stock && b.statut === 'DRAFT' && <button type="button" className={btn} onClick={() => setPicker((o) => !o)}>{t('delivery.detailed')}</button>}
            {stock && b.statut === 'DRAFT' && <button type="button" className={primary} onClick={() => { setPicker(false); setConfirming(true) }}>{t('delivery.validate')}</button>}
            {stock && delivered && !b.facture_numero && b.client_id != null && ['ADMIN', 'MANAGER', 'FINANCE'].includes(role) && (
              <Link to={`/sales/invoices/new?client=${b.client_id}`} className={primary}>{t('delivery.createInvoice')}</Link>
            )}
            <button type="button" className={btn} onClick={() => run(() => pdf(false))}><FileDown size={16} aria-hidden />{t('delivery.pdf')}</button>
            <button type="button" className={btn} onClick={() => run(() => pdf(true))}>{t('delivery.pdfPrices')}</button>
          </>
        }
      />
      {b.statut !== 'ANNULE' && ['ADMIN', 'MANAGER', 'FINANCE'].includes((getSession()?.role ?? '').toUpperCase()) && <EmailDocument path={`/api/bl/${id}/email`} email={b.client_email} />}
      <DocFlow kind="bl" id={id} />
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
        <StatusBadge kind="bl" value={b.statut} />
        {b.commande_numero && <span>{t('delivery.order')} : <span className="num text-fg">{b.commande_numero}</span></span>}
        {b.of_numero && <span>{t('delivery.of')} : <span className="num text-fg">{b.of_numero}</span></span>}
        {b.facture_numero && <span>{t('delivery.invoice')} : <span className="num text-fg">{b.facture_numero}</span></span>}
        {b.date_livraison && <span>{t('delivery.date')} : <span className="num text-fg">{fmtDate(b.date_livraison)}</span></span>}
        {b.marge != null && <span>{t('delivery.margin')} : <span className="num text-fg">{fmt(b.marge)}</span></span>}
      </div>

      <ConfirmDialog open={confirming && !!stock && b.statut === 'DRAFT'} tone="primary" title={t('delivery.validate')} message={t('delivery.validateAsk', { numero: b.numero })} confirmLabel={t('delivery.validateConfirm')}
        confirmDisabled={valider.isPending} onCancel={() => setConfirming(false)} onConfirm={async () => { await deliver(false); setConfirming(false) }}>
        <p className="text-sm text-muted">{t('delivery.validateWarn')}</p>
      </ConfirmDialog>
      <Flash text={msg} />
      {err && (
        <div role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">
          <p>{err}</p>
          {creditBlocked && canForce && /plafond/i.test(err) && (
            <button type="button" onClick={() => deliver(true, pendingLignes)} className="mt-2 rounded-md border border-danger px-3 py-1.5 font-medium">{t('delivery.force')}</button>
          )}
        </div>
      )}

      {picker && stock && b.statut === 'DRAFT' && <LotPicker lignes={b.lignes} onSubmit={(l) => deliver(false, l)} onFail={(m) => { setMsg(''); setErr(m) }} />}

      <section className="rounded-xl border border-line bg-surface p-5">
        <p className="mb-3 text-sm text-muted">{[b.destinataire, b.adresse].filter(Boolean).join(' — ')}</p>
        {stock ? (
          <>
            <div className="overflow-x-auto"><table className="stack-phone w-full min-w-[36rem] text-start">
              <thead><tr className="text-sm text-muted"><th className={th}>{t('delivery.designation')}</th><th className={`${th} text-end`}>{t('delivery.qty')}</th><th className={`${th} text-end`}>{t('delivery.unitPrice')}</th><th className={`${th} text-end`}>{t('delivery.lineTotal')}</th></tr></thead>
              <tbody>
                {b.lignes.map((l) => (
                  <tr key={l.id} className="border-t border-line"><td className="py-2">{l.designation}</td><td className="num py-2 text-end"><DeliveredQty planned={l.quantite} delivered={delivered ? l.quantite_livree : null} /></td><td className="num py-2 text-end whitespace-nowrap">{fmt(l.prix_unitaire_ht)}{b.statut !== 'ANNULE' && mayPrice() && <PriceEdit url={`/api/bl/${b.id}/lignes/${l.id}/prix`} price={l.prix_unitaire_ht} label={l.designation} catalogue={l.produit_id != null} />}</td><td className="num py-2 text-end font-medium">{fmt(l.montant_ht)}</td></tr>
                ))}
              </tbody>
            </table></div>
            <dl className="mt-4 ms-auto w-full max-w-xs space-y-1">
              <div className="flex justify-between"><dt className="text-muted">{t('quotes.subtotal')}</dt><dd className="num">{fmt(b.montant_ht)}</dd></div>
              <div className="flex justify-between border-t border-line pt-1 text-lg font-semibold"><dt>{t('quotes.total')}</dt><dd data-testid="total-ttc" className="num">{fmt(b.montant_ttc)}</dd></div>
            </dl>
          </>
        ) : (
          <>
            <p className="font-medium">{b.produit_nom} <span className="num text-muted">× <DeliveredQty planned={b.quantite} delivered={delivered ? b.quantite_livree : null} /></span></p>
            {CAN_DELIVER_OF.includes(role.toUpperCase()) && !['LIVRE', 'LIVRE_PARTIEL', 'ANNULE', 'CANCELLED'].includes(b.statut) && <OfDeliveryForm b={b} onDone={(m) => { setErr(''); setMsg(m) }} onFail={(m) => { setMsg(''); setErr(m) }} />}
          </>
        )}
      </section>

      {canCancel && (
        <section className="mt-8 border-t border-line pt-4">
          <button type="button" onClick={() => { setErr(''); setReason(''); setAsking(true) }} className={btn}>{t('delivery.cancel')}</button>
          <ConfirmDialog open={asking} title={t('delivery.cancel')} message={t('delivery.cancelAsk')} confirmLabel={t('delivery.confirmCancel')} confirmDisabled={annuler.isPending} onCancel={() => setAsking(false)} onConfirm={() => void cancel()}>
        <label htmlFor="bl-reason" className="mb-1 block text-sm font-medium">{t('delivery.cancelReason')}</label>
        <input id="bl-reason" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-md border border-line bg-surface px-3 py-2 text-fg focus:border-accent" />
        {err && <p role="alert" className="mt-2 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
          </ConfirmDialog>
        </section>
      )}
    </div>
  )
}

function OfDeliveryForm({ b, onDone, onFail }: { b: BLDetail; onDone: (m: string) => void; onFail: (m: string) => void }) {
  const { t } = useT()
  const livrer = useLivrerOF(b.id)
  const [date, setDate] = useState(isoToday())
  const [dest, setDest] = useState(b.destinataire ?? '')
  const [adr, setAdr] = useState(b.adresse ?? '')
  const [notes, setNotes] = useState('')
  const [qty, setQty] = useState('')
  async function submit() {
    if (!dest.trim() || !adr.trim()) return onFail(t('delivery.of.needRecipient'))
    const q = qty.trim() === '' ? null : parseNumber(qty) ?? null
    if (q !== null && b.quantite != null && q > Number(b.quantite)) return onFail(t('delivery.of.qtyTooHigh', { max: b.quantite }))
    try {
      const r = await livrer.mutateAsync({ destinataire: dest.trim(), adresse: adr.trim(), date_livraison: date || isoToday(), notes: notes.trim() || null, quantite_livree: q })
      onDone(r.nouveau_bl ? t('delivery.of.partial', { numero: r.nouveau_bl.numero, qty: r.nouveau_bl.quantite }) : t('delivery.of.done'))
    } catch (e) { onFail((e as Error).message) }
  }
  return (
    <div className="mt-4 grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
      <h3 className="font-semibold sm:col-span-2">{t('delivery.of.title')}</h3>
      <Field label={t('delivery.recipient')} htmlFor="of-dest"><input id="of-dest" value={dest} onChange={(e) => setDest(e.target.value)} className={inputCls} /></Field>
      <Field label={t('delivery.date')} htmlFor="of-date"><DateInput id="of-date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
      <Field label={t('delivery.address')} htmlFor="of-adr" className="sm:col-span-2"><input id="of-adr" value={adr} onChange={(e) => setAdr(e.target.value)} className={inputCls} /></Field>
      <Field label={t('delivery.of.qtyDelivered')} htmlFor="of-qty"><input id="of-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} className={`${inputCls} num`} /></Field>
      <Field label={t('delivery.notes')} htmlFor="of-notes"><input id="of-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field>
      <div className="sm:col-span-2"><button type="button" onClick={submit} disabled={livrer.isPending} className={primary}>{t('delivery.of.deliver')}</button></div>
    </div>
  )
}

function LineLots({ l, qty, setQty, picks, setPicks, onData }: { l: BLLigne; qty: string; setQty: (v: string) => void; picks: Record<string, string>; setPicks: (p: Record<string, string>) => void; onData: (d: StockDisponible) => void }) {
  const { t } = useT()
  const service = l.materiau_id === null // the server sends null for a line with no stock article
  const q = useStockDisponible(service ? null : l.produit_id)
  useEffect(() => { if (q.data) onData(q.data) }, [q.data]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="font-medium">{l.designation}</p>
        <Field label={t('delivery.lots.deliver')} htmlFor={`lq-${l.id}`} className="w-32"><input id={`lq-${l.id}`} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} className={`${inputCls} num`} /></Field>
      </div>
      {service && <p className="mt-2 text-sm text-muted">{t('delivery.serviceLine')}</p>}
      {!service && q.data && !q.data.stocke && <p className="mt-2 text-sm text-warning">{t('delivery.lots.noStock')}</p>}
      {q.data?.stocke && q.data.lots.length === 0 && <p className="mt-2 text-sm text-muted">{t('delivery.lots.none')}</p>}
      {q.data?.stocke && q.data.lots.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {q.data.lots.map((lot) => {
            const key = lot.lot_numero ?? ''
            const name = lot.lot_numero ?? t('delivery.lots.noLot')
            return (
              <li key={key} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="num w-28 font-medium">{name}</span>
                <span className="text-muted">{t('delivery.lots.available', { qty: lot.quantite })}</span>
                {lot.date_expiration && <span className="text-muted">{t('delivery.lots.expires', { date: lot.date_expiration })}</span>}
                <input aria-label={t('delivery.lots.take', { lot: name })} inputMode="decimal" value={picks[key] ?? ''} onChange={(e) => setPicks({ ...picks, [key]: e.target.value })} className={`${inputCls} num ms-auto w-28`} />
              </li>
            )
          })}
        </ul>
      )}
    </li>
  )
}

function LotPicker({ lignes, onSubmit, onFail }: { lignes: BLLigne[]; onSubmit: (l: LigneLivree[]) => void; onFail: (m: string) => void }) {
  const { t } = useT()
  const [qty, setQty] = useState<Record<number, string>>(() => Object.fromEntries(lignes.map((l) => [l.id, String(l.quantite)])))
  const [picks, setPicks] = useState<Record<number, Record<string, string>>>({})
  const data = useRef<Record<number, StockDisponible>>({})

  function submit() {
    const out: LigneLivree[] = []
    for (const l of lignes) {
      const livre = parseNumber(qty[l.id] ?? '') ?? Number(l.quantite)
      if (livre < 0) return onFail(t('delivery.lots.negative', { name: l.designation }))
      const chosen = Object.entries(picks[l.id] ?? {}).map(([k, v]) => ({ key: k, q: parseNumber(v) ?? 0 })).filter((x) => x.q > 0)
      const entry: LigneLivree = { id: l.id, quantite_livree: livre }
      if (chosen.length > 0) {
        const sum = Math.round(chosen.reduce((s, x) => s + x.q, 0) * 1000) / 1000
        if (Math.abs(sum - livre) > 0.001) return onFail(t('delivery.lots.mismatch', { name: l.designation, sum, qty: livre }))
        for (const c of chosen) {
          const lot = data.current[l.id]?.lots.find((x) => (x.lot_numero ?? '') === c.key)
          if (lot && c.q > Number(lot.quantite) + 0.0001) return onFail(t('delivery.lots.over', { name: l.designation, lot: lot.lot_numero ?? t('delivery.lots.noLot'), max: lot.quantite }))
        }
        entry.lots = chosen.map((c) => ({ lot_numero: c.key === '' ? null : c.key, quantite: c.q }))
      }
      out.push(entry)
    }
    onSubmit(out)
  }

  return (
    <section className="mb-4 rounded-xl border border-line bg-surface p-5">
      <ul className="divide-y divide-line">
        {lignes.map((l) => (
          <LineLots key={l.id} l={l} qty={qty[l.id] ?? ''} setQty={(v) => setQty((s) => ({ ...s, [l.id]: v }))} picks={picks[l.id] ?? {}} setPicks={(p) => setPicks((s) => ({ ...s, [l.id]: p }))} onData={(d) => { data.current[l.id] = d }} />
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">{t('delivery.lots.fefo')}</p>
      <button type="button" onClick={submit} className={`${primary} mt-3`}>{t('delivery.lots.confirm')}</button>
    </section>
  )
}

/** After delivery, show what actually left (and what was planned when it differs). */
function DeliveredQty({ planned, delivered }: { planned?: number | null; delivered?: number | null }) {
  const { t } = useT()
  if (delivered == null) return <>{planned == null ? '—' : fmtNum(planned)}</>
  if (planned == null || Number(delivered) === Number(planned)) return <>{fmtNum(delivered)}</>
  return <>{fmtNum(delivered)} <span className="text-xs text-muted">{t('delivery.plannedQty', { qty: fmtNum(planned) })}</span></>
}

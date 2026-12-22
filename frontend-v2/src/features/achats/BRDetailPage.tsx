import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { FileDown } from 'lucide-react'
import { useT } from '../../i18n'
import { Field, inputCls } from '../../components/Field'
import { LineGrid, type GridCol } from '../../components/line-grid'
import { PageHeader } from '../../components/PageHeader'
import { PurchaseFlow } from '../../components/DocFlow'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { previewPdf } from '../../lib/pdfViewer'
import { money, fmtDate } from '../../lib/format'
import { useConfirm } from '../../components/confirmContext'
import { ApiError } from '../../lib/api'
import { useBR, useCancelBR, useConfirmBR, type BRLigne } from './achatsApi'

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'
type St = { qty?: number; price?: number; priceAuto: boolean; lot: string; expiry: string }
type Row = BRLigne & St
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function BRDetailPage() {
  const { t, i18n } = useT()
  const id = Number(useParams().id)
  const { data: br, isLoading, error, refetch } = useBR(id)
  const confirm = useConfirmBR(id)
  const cancel = useCancelBR(id)
  const ask = useConfirm()
  const [st, setSt] = useState<St[]>([])
  const [notes, setNotes] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [filled, setFilled] = useState<number | null>(null)
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)

  // Filled during render, not in an effect: the table must never be drawn with empty quantities first.
  if (br && filled !== br.id) {
    setFilled(br.id)
    setSt(br.lignes.map((l) => {
      const wac = Number(l.prix_wac) || 0
      const own = Number(l.prix_unitaire) || 0
      return { qty: Number(l.quantite_commandee), price: own > 0 ? own : wac > 0 ? wac : undefined, priceAuto: own <= 0 && wac > 0, lot: '', expiry: '' }
    }))
  }

  if (isLoading) return <p className="text-muted">{t('common.loading')}</p>
  if (error && !(error instanceof ApiError && error.status === 404)) return <QueryError error={error} onRetry={() => refetch()} />
  if (!br) return <div className="mt-12 text-center"><p className="mb-3 font-medium">{t('gr.notFound')}</p><Link to="/purchasing/receipts" className="text-accent hover:underline">{t('gr.backToList')}</Link></div>

  const open = (br.statut === 'EN_ATTENTE' || br.statut === 'PARTIEL') && !br.posted_to_stock
  const rows: Row[] = br.lignes.map((l, i) => ({ ...l, ...(st[i] ?? { priceAuto: false, lot: '', expiry: '' }) }))
  const patch = (i: number, p: Partial<St>) => setSt((s) => s.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const run = async (fn: () => Promise<unknown>) => { setErr(''); setMsg(''); try { await fn(); return true } catch (e) { setErr((e as Error).message); return false } }

  const cols: GridCol<Row>[] = [
    { id: 'description', header: t('gr.description'), kind: 'readonly', value: (r) => r.description, render: (r) => <span className="text-fg">{r.description}</span> },
    { id: 'cmd', header: t('gr.ordered'), kind: 'readonly', align: 'right', width: 'w-24', value: (r) => r.quantite_commandee },
    ...(open
      ? ([
          { id: 'qty', header: t('gr.received'), kind: 'number', align: 'right', width: 'w-32', ariaLabel: t('gr.received'), value: (r) => r.qty },
          { id: 'price', header: t('gr.price'), kind: 'number', align: 'right', width: 'w-36', ariaLabel: t('gr.price'), value: (r) => r.price },
          { id: 'lot', header: t('gr.lot'), kind: 'text', width: 'w-36', ariaLabel: t('gr.lot'), value: (r) => r.lot },
          { id: 'expiry', header: t('gr.expiry'), kind: 'date', width: 'w-40', ariaLabel: t('gr.expiry'), value: (r) => r.expiry },
        ] as GridCol<Row>[])
      : ([
          { id: 'recu', header: t('gr.received'), kind: 'readonly', align: 'right', width: 'w-32', value: (r) => r.quantite_recue },
          { id: 'pu', header: t('gr.price'), kind: 'readonly', align: 'right', width: 'w-36', value: (r) => r.prix_unitaire, render: (r) => (r.prix_unitaire ? fmt(r.prix_unitaire) : '—') },
        ] as GridCol<Row>[])),
  ]

  async function submit() {
    setErr(''); setMsg('')
    const chosen = rows.filter((r) => (r.qty ?? 0) > 0)
    if (chosen.length === 0) return setErr(t('gr.needQty'))
    // A date that could not be read never reaches the rows: look at the fields themselves.
    const unreadable = [...document.querySelectorAll<HTMLInputElement>('[data-cell$=":expiry"][aria-invalid="true"]')].map((el) => rows[Number(el.dataset.cell!.split(':')[0])])[0]
    const badDate = unreadable ?? chosen.find((r) => r.expiry.trim() && !DATE.test(r.expiry.trim()))
    if (badDate) return setErr(t('gr.badExpiry', { name: badDate.description }))
    const noPrice = chosen.find((r) => !(r.price != null && r.price > 0))
    if (noPrice) return setErr(t('gr.needPrice', { name: noPrice.description }))
    const short = rows.filter((r) => (r.qty ?? 0) < Number(r.quantite_commandee) - 0.0001)
    const partial = short.length > 0
    // Posting to stock cannot be undone, and quantities arrive pre-filled from the order: ask first.
    const booked = chosen.map((r) => `${r.description} : ${r.qty} / ${Number(r.quantite_commandee)}`).join(' ; ')
    const yes = await ask({ title: t('gr.confirm'), message: t(partial ? 'gr.askPartial' : 'gr.askFull', { lines: booked }), confirmLabel: t('gr.confirm') })
    if (!yes) return
    const ok = await run(() => confirm.mutateAsync({
      quantite_recue: 0, prix_unitaire: 0, notes: notes.trim() || null,
      lignes: rows.map((r) => ({ br_ligne_id: r.id, quantite_recue: r.qty ?? 0, prix_unitaire: r.price ?? 0, ...(r.lot.trim() ? { lot_numero: r.lot.trim() } : {}), ...(r.expiry.trim() ? { date_expiration: r.expiry.trim() } : {}) })),
    }))
    if (ok) setMsg(t(partial ? 'gr.confirmedPartial' : 'gr.confirmed'))
  }

  return (
    <div className="max-w-6xl">
      <PageHeader back={{ to: '/purchasing/receipts', label: t('nav.i.receipts') }} title={`${t('doc.receipt')} ${br.numero}`} subtitle={br.fournisseur}
        actions={<>
          {br.posted_to_stock && br.fournisseur_id != null && <Link to={`/purchasing/invoices/new?supplier=${br.fournisseur_id}`} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">{t('gr.invoice')}</Link>}
          <button type="button" className={btn} onClick={() => run(() => previewPdf(`/api/achats/br/${id}/pdf`, { title: `${t('doc.receipt')} ${br.numero}` }))}><FileDown size={16} aria-hidden />{t('gr.pdf')}</button>
        </>} />
      <PurchaseFlow kind="br" id={id} />
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
        <StatusBadge kind="br" value={br.statut} />
        <span>{t('gr.order')} : <Link to={`/purchasing/orders/${br.bc_id}`} className="num text-accent hover:underline">{br.bc_numero}</Link></span>
        {br.date_reception && <span>{t('gr.date')} : <span className="num text-fg">{fmtDate(br.date_reception)}</span></span>}
        {br.posted_to_stock && <span className="font-medium text-success">{t('gr.posted')}</span>}
      </div>
      {msg && <p role="status" className="mb-4 rounded-md bg-success-bg px-4 py-3 text-success">{msg}</p>}
      {err && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
      <section aria-label={t('gr.lines')} className="rounded-xl border border-line bg-surface p-5">
        <LineGrid fixedRows rows={rows} columns={cols} addLabel="" removeLabel="" onAdd={() => {}} onRemove={() => {}} minWidth="min-w-[640px]"
          isAuto={(i, c) => open && c === 'price' && !!st[i]?.priceAuto}
          onCell={(i, c, v) => {
            if (c === 'qty') patch(i, { qty: v === '' || v == null ? undefined : Number(v) })
            else if (c === 'price') patch(i, { price: v === '' || v == null ? undefined : Number(v), priceAuto: false })
            else if (c === 'lot') patch(i, { lot: String(v ?? '') })
            else if (c === 'expiry') patch(i, { expiry: String(v ?? '') })
          }} />
        {open && <p className="mt-3 text-sm text-muted">{t('gr.priceAuto')}</p>}
        {open && (
          <>
            <div className="mt-4 max-w-md"><Field label={t('gr.notes')} htmlFor="gr-notes"><input id="gr-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field></div>
            <div className="mt-4"><button type="button" onClick={submit} disabled={confirm.isPending} className={primary}>{t('gr.confirm')}</button></div>
          </>
        )}
      </section>
      {open && br.statut === 'EN_ATTENTE' && (
        <section className="mt-8 border-t border-line pt-4">
          {!asking ? <button type="button" onClick={() => setAsking(true)} className={btn}>{t('gr.cancel')}</button> : (
            <div className="space-y-3">
              <label htmlFor="br-reason" className="block text-sm font-medium text-muted">{t('gr.cancelReason')}</label>
              <input id="br-reason" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-md border border-line bg-surface px-3 py-2 text-fg focus:border-accent" />
              <div className="flex gap-2">
                <button type="button" className="rounded-md bg-danger px-3 py-2 font-semibold text-bg" onClick={async () => { if (!reason.trim()) return setErr(t('gr.cancelNeedReason')); if (await run(() => cancel.mutateAsync(reason.trim()))) { setAsking(false); setMsg(t('gr.cancelled')) } }}>{t('gr.confirmCancel')}</button>
                <button type="button" className={btn} onClick={() => setAsking(false)}>{t('common.cancel')}</button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

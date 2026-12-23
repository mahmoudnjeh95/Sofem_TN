import { Flash } from '../../components/Flash'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useT } from '../../i18n'
import { Drawer } from '../../components/Drawer'
import { Field, inputCls } from '../../components/Field'
import { LineGrid, type GridCol } from '../../components/line-grid'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { SmartSelect } from '../../components/smart-select'
import { QueryError } from '../../components/QueryState'
import { isoToday } from '../../lib/dates'
import { money, fmtDate, fmtCode, fmtNum } from '../../lib/format'
import { useClientCreances, useEmailReminder, useRecordPayment, useRecordPromise, useRecordReminder, type CreanceRow, type OpenInvoice } from './creancesApi'
import { allocate, available, reminderLetter } from './receivablesLogic'
import { printText } from '../../lib/print'
import { NewAbandonDrawer, NewRemboursementDrawer, NewRetenueDrawer } from '../ventes/adjustments/NewDrawers'
import { CHIEF, FINANCE, hasRole } from '../ventes/adjustments/roles'
import { RetenueDrawer } from '../ventes/adjustments/RetenuesPage'
import type { Retenue } from '../ventes/adjustments/adjustApi'
import { certificatsAttendus } from '../ventes/adjustments/adjustLogic'
import { StatusBadge } from '../../components/StatusBadge'
import { NEEDS_DUE_DATE } from '../ventes/payments/paymentsApi'
import { DateInput } from '../../components/DateInput'

const METHODS = ['VIREMENT', 'CHEQUE', 'ESPECES', 'TRAITE']
const CHANNELS = ['EMAIL', 'TELEPHONE', 'COURRIER', 'VISITE']
const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'
type Mode = 'detail' | 'pay' | 'remind' | 'promise'
type Adj = 'retenue' | 'abandon' | 'refund' | null

export function ClientCreancesDrawer({ row, onClose }: { row: CreanceRow | null; onClose: () => void }) {
  const { t, i18n } = useT()
  const { data, error, refetch } = useClientCreances(row?.client_id ?? null)
  const [mode, setMode] = useState<Mode>('detail')
  const [msg, setMsg] = useState('')
  const [adj, setAdj] = useState<Adj>(null)
  const [ret, setRet] = useState<Retenue | null>(null)
  const retenues = (data?.retenues ?? []).filter((r) => r.statut !== 'ANNULE')
  const waiting = certificatsAttendus(retenues)
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)

  return (
    <Drawer open={row != null} onOpenChange={(o) => { if (!o) { setMode('detail'); setMsg(''); onClose() } }} title={row?.client_nom ?? ''} width="max-w-3xl">
      {row && error && <QueryError error={error} onRetry={() => refetch()} />}
      {row && data && (
        <div className="space-y-5">
          <Flash text={msg} className="" />
          {mode === 'detail' && (
            <>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primary} onClick={() => { setMsg(''); setMode('pay') }}>{t('receivables.collect')}</button>
                <button type="button" className={btn} onClick={() => { setMsg(''); setMode('remind') }}>{t('receivables.remind')}</button>
                <button type="button" className={btn} onClick={() => { setMsg(''); setMode('promise') }}>{t('receivables.promiseAdd')}</button>
                {hasRole(FINANCE) && <button type="button" className={btn} onClick={() => { setMsg(''); setAdj('retenue') }}>{t('vadj.entry.retenue')}</button>}
                {hasRole(CHIEF) && <button type="button" className={btn} onClick={() => { setMsg(''); setAdj('abandon') }}>{t('vadj.entry.abandon')}</button>}
                {hasRole(FINANCE) && <button type="button" className={btn} onClick={() => { setMsg(''); setAdj('refund') }}>{t('vadj.entry.refund')}</button>}
              </div>
              <section>
                <h3 className="mb-2 font-semibold">{t('receivables.openInvoices')}</h3>
                {data.factures.length === 0 ? <p className="text-muted">{t('receivables.noOpen')}</p> : (
                  <table className="stack-phone w-full text-start text-sm">
                    <thead><tr className="text-muted"><th className="pb-1 font-medium">{t('receivables.invoice')}</th><th className="pb-1 font-medium">{t('receivables.dueDate')}</th><th className="pb-1 text-end font-medium">{t('receivables.balance')}</th><th /></tr></thead>
                    <tbody>
                      {data.factures.map((f) => (
                        <tr key={f.id} className="border-t border-line">
                          <td className="py-1.5"><Link to={`/sales/invoices/${f.id}`} className="num font-medium text-accent hover:underline">{f.numero}</Link></td>
                          <td className="num py-1.5">{fmtDate(f.date_echeance) || '—'}</td>
                          <td className="num py-1.5 text-end">{fmt(f.reste)}</td>
                          <td className="py-1.5 text-end text-danger">{f.jours_retard > 0 ? t('receivables.daysLate', { n: f.jours_retard }) : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
              {data.paiements.length > 0 && (
                <section>
                  <h3 className="mb-2 font-semibold">{t('receivables.payments')}</h3>
                  <ul className="divide-y divide-line text-sm">{data.paiements.map((p) => <li key={`${p.source}-${p.id}`} className="flex justify-between py-1.5"><span className="num">{p.numero}</span><span className="text-muted">{fmtCode(p.type)} · {fmtDate(p.date_paiement)}</span><span className="num">{fmt(p.montant)}</span></li>)}</ul>
                </section>
              )}
              {retenues.length > 0 && (
                <section>
                  <h3 className="mb-2 font-semibold">{t('receivables.withholdings')}</h3>
                  <ul className="divide-y divide-line text-sm">{retenues.map((r) => (
                    <li key={r.id}>
                      <button type="button" onClick={() => setRet(r)} className="flex w-full flex-wrap items-center justify-between gap-2 py-1.5 text-start hover:bg-surface-2">
                        <span className="num">{r.facture_numero}</span>
                        <span className="text-muted">{r.numero_certificat ? `${t('receivables.certNo', { numero: r.numero_certificat })} · ${fmtDate(r.date_certificat)}` : `${Number(r.taux)} %`}</span>
                        <StatusBadge kind="vadj" value={r.statut} />
                        <span className="num">{fmt(r.montant)}</span>
                      </button>
                    </li>
                  ))}</ul>
                  {waiting.nb > 0 && <p className="mt-2 text-sm text-warning">{t('vadj.ret.waiting', { count: waiting.nb, amount: fmt(waiting.montant) })}</p>}
                </section>
              )}
              {(data.promesses ?? []).length > 0 && (
                <section>
                  <h3 className="mb-2 font-semibold">{t('receivables.promises')}</h3>
                  <ul className="divide-y divide-line text-sm">{(data.promesses ?? []).map((p) => <li key={p.id} className="py-1.5"><span className="num font-medium">{fmtDate(p.date_promesse)}</span>{p.montant != null && <span className="num text-muted"> · {fmt(p.montant)}</span>}{p.note && <p>{p.note}</p>}</li>)}</ul>
                </section>
              )}
              {data.relances.length > 0 && (
                <section>
                  <h3 className="mb-2 font-semibold">{t('receivables.reminders')}</h3>
                  <ul className="divide-y divide-line text-sm">{data.relances.map((r) => <li key={r.id} className="py-1.5"><span className="font-medium">{t('receivables.levelN', { n: r.niveau })}</span> <span className="text-muted">· {t(`receivables.channel.${r.canal}`, { defaultValue: fmtCode(r.canal) })} · {fmtDate(r.date_relance)}</span>{r.notes && <p>{r.notes}</p>}</li>)}</ul>
                </section>
              )}
            </>
          )}
          {mode === 'pay' && <PaymentForm clientId={row.client_id} factures={data.factures} onDone={(m) => { setMsg(m); setMode('detail') }} onBack={() => setMode('detail')} fmt={fmt} />}
          {mode === 'promise' && <PromiseForm row={row} onDone={(m) => { setMsg(m); setMode('detail') }} onBack={() => setMode('detail')} />}
          {mode === 'remind' && <ReminderForm row={row} email={data.client.email} factures={data.factures} fmt={fmt} onDone={(m) => { setMsg(m); setMode('detail') }} onBack={() => setMode('detail')} />}
        </div>
      )}
      <RetenueDrawer row={ret} onClose={() => setRet(null)} canWrite={hasRole(FINANCE)} />
      {row && <NewRetenueDrawer open={adj === 'retenue'} onOpenChange={(o) => !o && setAdj(null)} clientId={row.client_id} onCreated={setMsg} />}
      {row && <NewAbandonDrawer open={adj === 'abandon'} onOpenChange={(o) => !o && setAdj(null)} clientId={row.client_id} onCreated={setMsg} />}
      {row && <NewRemboursementDrawer open={adj === 'refund'} onOpenChange={(o) => !o && setAdj(null)} clientId={row.client_id} onCreated={setMsg} />}
    </Drawer>
  )
}

/** Record a customer payment and allocate it to open invoices. Also used from an invoice page (one invoice, amount pre-filled). */
export function PaymentForm({ clientId, factures, onDone, onBack, fmt, initialAmount }: { clientId: number; factures: OpenInvoice[]; onDone: (m: string) => void; onBack: () => void; fmt: (n: number) => string; initialAmount?: number }) {
  const { t } = useT()
  const record = useRecordPayment()
  const [methode, setMethode] = useState('VIREMENT')
  const [montant, setMontant] = useState(initialAmount ? fmtNum(initialAmount).replace(/[\s\u202f\u00a0]/g, '') : '')
  const [date, setDate] = useState(isoToday())
  const [echeance, setEcheance] = useState('')
  const [banque, setBanque] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [locked, setLocked] = useState<Record<number, number>>({})
  const [error, setError] = useState('')
  const needsDue = NEEDS_DUE_DATE.includes(methode)
  const total = parseNumber(montant) ?? 0
  const alloc = useMemo(() => allocate(total, factures.map((f) => ({ id: f.id, reste: available(f) })), locked), [total, factures, locked])
  const methodOptions = METHODS.map((m) => ({ value: m, label: t(`receivables.method.${m}`) }))

  const cols: GridCol<OpenInvoice>[] = [
    { id: 'numero', header: t('receivables.invoice'), kind: 'readonly', value: (f) => f.numero, render: (f) => <span className="num font-medium text-fg">{f.numero}</span> },
    { id: 'echeance', header: t('receivables.dueDate'), kind: 'readonly', width: 'w-32', value: (f) => f.date_echeance, render: (f) => <span className="num text-fg">{fmtDate(f.date_echeance) || '—'}</span> },
    { id: 'reste', header: t('receivables.balance'), kind: 'readonly', align: 'right', width: 'w-36', value: (f) => available(f), render: (f) => fmt(available(f)) },
    { id: 'affecte', header: t('receivables.allocated'), kind: 'number', align: 'right', width: 'w-36', ariaLabel: t('receivables.allocated'), value: (f) => alloc.amounts[f.id] ?? 0 },
  ]

  async function submit() {
    setError('')
    if (total <= 0) return setError(t('receivables.needAmount'))
    if (needsDue && !echeance) return setError(t('venc.enc.needDueDate'))
    const bad = factures.find((f) => (alloc.amounts[f.id] ?? 0) > available(f) + 0.001)
    if (bad) return setError(t('receivables.overBalance', { numero: bad.numero }))
    if (alloc.over > 0.001) return setError(t('receivables.overAllocated', { amount: fmt(alloc.over) }))
    const body = {
      methode, montant: total, devise: 'TND', client_id: clientId, date_paiement: date || isoToday(), ...(needsDue ? { date_echeance: echeance } : {}), banque: banque.trim() || null,
      reference: reference.trim() || null, notes: notes.trim() || null,
      affectations: factures.filter((f) => (alloc.amounts[f.id] ?? 0) > 0).map((f) => ({ facture_id: f.id, montant_affecte: alloc.amounts[f.id] })),
    }
    try {
      await record.mutateAsync(body)
      onDone(t('receivables.paid'))
    } catch (e) {
      const m = (e as Error).message
      // same cheque / bill number already recorded: ask before recording it a second time
      if (/doublon/i.test(m) && window.confirm(t('venc.enc.dupConfirm', { msg: m }))) {
        try { await record.mutateAsync({ ...body, confirmer_doublon: true }); onDone(t('receivables.paid')) } catch (y) { setError((y as Error).message) }
        return
      }
      setError(m)
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('receivables.method')} htmlFor="pay-method"><SmartSelect id="pay-method" options={methodOptions} value={methode} onChange={(v) => setMethode(v === null ? 'VIREMENT' : String(v))} /></Field>
        <Field label={t('receivables.amount')} htmlFor="pay-amount"><input id="pay-amount" inputMode="decimal" value={montant} onChange={(e) => { setMontant(e.target.value); setLocked({}) }} className={`${inputCls} num`} /></Field>
        <Field label={t('receivables.payDate')} htmlFor="pay-date"><DateInput id="pay-date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
        {needsDue && <Field label={t('venc.enc.instrumentDue')} htmlFor="pay-due"><DateInput id="pay-due" value={echeance} onChange={(e) => setEcheance(e.target.value)} className={inputCls} /></Field>}
        <Field label={t('receivables.bank')} htmlFor="pay-bank"><input id="pay-bank" value={banque} onChange={(e) => setBanque(e.target.value)} className={inputCls} /></Field>
        <Field label={t('receivables.reference')} htmlFor="pay-ref" className="sm:col-span-2"><input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} className={inputCls} /></Field>
      </div>
      <section>
        <h3 className="mb-2 font-semibold">{t('receivables.allocation')}</h3>
        <LineGrid
          fixedRows minWidth="min-w-[480px]" rows={factures} columns={cols} addLabel="" removeLabel="" onAdd={() => {}} onRemove={() => {}}
          isAuto={(i, c) => c === 'affecte' && locked[factures[i].id] === undefined && total > 0}
          onCell={(i, _c, v) => setLocked((l) => { const next = { ...l }; next[factures[i].id] = v === undefined || v === null || v === '' ? 0 : Number(v); return next })}
        />
        <p className="mt-2 text-sm text-muted">{t('receivables.allocatedAuto')}</p>
        {factures.filter((f) => Number(f.en_attente ?? 0) > 0.001).map((f) => (
          <p key={f.id} role="note" className="mt-1 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">
            {t('receivables.pendingCover', { numero: f.numero, amount: fmt(Number(f.en_attente)), payments: f.en_attente_numeros ?? '' })}
          </p>
        ))}
        {alloc.advance > 0.001 && <p className="mt-1 font-medium text-warning">{t('receivables.advance', { amount: fmt(alloc.advance) })}</p>}
      </section>
      <Field label={t('receivables.notes')} htmlFor="pay-notes"><textarea id="pay-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field>
      {error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={submit} disabled={record.isPending} className={primary}>{t('receivables.record')}</button>
        <button type="button" onClick={onBack} className={btn}>{t('receivables.back')}</button>
      </div>
    </div>
  )
}

function ReminderForm({ row, email, factures, fmt, onDone, onBack }: { row: CreanceRow; email?: string | null; factures: OpenInvoice[]; fmt: (n: number) => string; onDone: (m: string) => void; onBack: () => void }) {
  const { t } = useT()
  const record = useRecordReminder()
  const mail = useEmailReminder()
  const [to, setTo] = useState(email ?? '')
  const [edited, setEdited] = useState<string | null>(null)   // null: still the ready-made text of the level
  const [niveau, setNiveau] = useState(Math.max(1, row.niveau_relance))
  const [canal, setCanal] = useState('EMAIL')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const levels = [1, 2, 3, 4].map((n) => ({ value: n, label: t('receivables.levelN', { n }) }))
  const channels = CHANNELS.map((c) => ({ value: c, label: t(`receivables.channel.${c}`) }))
  const { due, text: ready } = reminderLetter(t, niveau, factures, fmt)
  const message = edited ?? ready
  async function send() {
    setError('')
    if (!to.trim()) return setError(t('receivables.mail.needAddress'))
    if (due <= 0) return setError(t('receivables.mail.nothing'))
    try {
      await mail.mutateAsync({ client_id: row.client_id, niveau, to: to.trim(), subject: t('receivables.mail.subject', { n: niveau }), message, montant_du: Number(row.total_du) })
      onDone(t('receivables.mail.sent', { to: to.trim() }))
    } catch (e) { setError((e as Error).message) }
  }
  function print() {
    setError('')
    if (due <= 0) return setError(t('receivables.mail.nothing'))
    if (!printText(t('receivables.mail.subject', { n: niveau }), [row.client_nom, fmtDate(isoToday())], message)) setError(t('receivables.print.blocked'))
  }
  async function submit() {
    setError('')
    try {
      await record.mutateAsync({ client_id: row.client_id, niveau, canal, montant_du: Number(row.total_du), notes: notes.trim() || null })
      onDone(t('receivables.reminderSaved'))
    } catch (e) { setError((e as Error).message) }
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('receivables.reminderLevel')} htmlFor="rem-level"><SmartSelect id="rem-level" options={levels} value={niveau} onChange={(v) => setNiveau(v === null ? 1 : Number(v))} /></Field>
        <Field label={t('receivables.channel')} htmlFor="rem-canal"><SmartSelect id="rem-canal" options={channels} value={canal} onChange={(v) => setCanal(v === null ? 'EMAIL' : String(v))} /></Field>
      </div>
      {canal === 'EMAIL' && (
        <section className="space-y-3 rounded-md border border-line p-3">
          <Field label={t('mail.to')} htmlFor="rem-to"><input id="rem-to" type="email" value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} /></Field>
          <Field label={t('receivables.mail.message')} htmlFor="rem-msg"><textarea id="rem-msg" rows={9} value={message} onChange={(e) => setEdited(e.target.value)} className={inputCls} /></Field>
          <button type="button" onClick={send} disabled={mail.isPending} className={primary}>{t('receivables.mail.send')}</button>
        </section>
      )}
      {canal === 'COURRIER' && (
        <section className="space-y-3 rounded-md border border-line p-3">
          <Field label={t('receivables.print.letter')} htmlFor="rem-letter"><textarea id="rem-letter" rows={9} value={message} onChange={(e) => setEdited(e.target.value)} className={inputCls} /></Field>
          <button type="button" onClick={print} className={btn}>{t('receivables.print.button')}</button>
        </section>
      )}
      <Field label={t('receivables.notes')} htmlFor="rem-notes"><textarea id="rem-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field>
      {error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={submit} disabled={record.isPending} className={primary}>{t('receivables.saveReminder')}</button>
        <button type="button" onClick={onBack} className={btn}>{t('receivables.back')}</button>
      </div>
    </div>
  )
}

function PromiseForm({ row, onDone, onBack }: { row: CreanceRow; onDone: (m: string) => void; onBack: () => void }) {
  const { t } = useT()
  const record = useRecordPromise()
  const [date, setDate] = useState('')
  const [montant, setMontant] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  async function submit() {
    setError('')
    if (!date) return setError(t('receivables.promiseNeedDate'))
    const m = montant.trim() === '' ? null : parseNumber(montant)
    if (montant.trim() !== '' && (m === undefined || m === null || m < 0)) return setError(t('receivables.promiseBadAmount'))
    try {
      await record.mutateAsync({ client_id: row.client_id, date_promesse: date, montant: m ?? null, note: note.trim() || null })
      onDone(t('receivables.promiseSaved'))
    } catch (e) { setError((e as Error).message) }
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('receivables.promiseDate')} htmlFor="prom-date"><DateInput id="prom-date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
        <Field label={t('receivables.promiseAmount')} htmlFor="prom-amount"><input id="prom-amount" inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value)} className={`${inputCls} num`} /></Field>
      </div>
      <Field label={t('receivables.notes')} htmlFor="prom-note"><textarea id="prom-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></Field>
      {error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={submit} disabled={record.isPending} className={primary}>{t('receivables.promiseSave')}</button>
        <button type="button" onClick={onBack} className={btn}>{t('receivables.back')}</button>
      </div>
    </div>
  )
}

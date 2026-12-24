import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Wallet } from 'lucide-react'
import { useT } from '../../../i18n'
import { DateInput } from '../../../components/DateInput'
import { Field, inputCls } from '../../../components/Field'
import { parseNumber } from '../../../components/line-grid/gridLogic'
import { SmartSelect } from '../../../components/smart-select'
import { api, getSession } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { fmtDate, money } from '../../../lib/format'
import { accountOptions, useComptes } from '../payroll/api'

export type TaxPaid = { id: number; date_mvt: string; montant: number; reference?: string | null; compte?: string | null }

/** "Paid on … from …" or the button that records the payment of a return: one bank movement, once per period. */
export function TaxPayment({ code, periode, due, paid }: { code: 'DECLARATION' | 'CNSS'; periode: string; due: number; paid?: TaxPaid | null }) {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const chief = ['ADMIN', 'MANAGER'].includes(getSession()?.role ?? '')
  const fmt = (n: number) => money(n, 'TND', i18n.language)
  if (paid) return <p className="rounded-md bg-success-bg px-3 py-2 text-success">{t('taxpay.paid', { amount: fmt(Number(paid.montant)), date: fmtDate(paid.date_mvt), account: paid.compte ?? '—' })}</p>
  if (!chief || due <= 0) return null
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 font-medium hover:border-accent"><Wallet size={16} aria-hidden />{t('taxpay.open')}</button>
  return <PayForm code={code} periode={periode} due={due} onClose={() => setOpen(false)} onDone={() => { setOpen(false); for (const k of ['vat', 'tva', 'paie-cnss', 'acct', 'tresorerie']) void qc.invalidateQueries({ queryKey: [k] }) }} />
}

function PayForm({ code, periode, due, onClose, onDone }: { code: string; periode: string; due: number; onClose: () => void; onDone: () => void }) {
  const { t, i18n } = useT()
  const comptes = useComptes()
  const options = accountOptions(comptes.data?.comptes, 'VIREMENT')
  const [picked, setPicked] = useState<number | null>(null)
  const compte = picked ?? (options.length === 1 ? Number(options[0].value) : null)
  const [day, setDay] = useState(isoToday())
  const [amount, setAmount] = useState(due.toFixed(3).replace('.', i18n.language === 'en' ? '.' : ','))
  const [ref, setRef] = useState('')
  const n = parseNumber(amount)
  const save = useMutation({
    mutationFn: () => api('/api/tva/paiements', { method: 'POST', body: { code, periode, compte_id: compte, montant: n, date_paiement: day, ...(ref.trim() ? { reference: ref.trim() } : {}) } }),
    onSuccess: onDone,
  })
  return (
    <section aria-label={t('taxpay.open')} className="space-y-3 rounded-xl border border-accent bg-surface p-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={t('taxpay.account')} htmlFor="tax-compte"><SmartSelect id="tax-compte" options={options} value={compte} loading={comptes.isLoading} onChange={(v) => setPicked(v === null ? null : Number(v))} /></Field>
        <Field label={t('taxpay.date')} htmlFor="tax-date"><DateInput id="tax-date" value={day} onChange={(e) => setDay(e.target.value)} className={inputCls} /></Field>
        <Field label={t('taxpay.amount')} htmlFor="tax-amount" hint={t('taxpay.amountHint')}><input id="tax-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} num`} /></Field>
        <Field label={t('taxpay.reference')} htmlFor="tax-ref"><input id="tax-ref" value={ref} onChange={(e) => setRef(e.target.value)} className={inputCls} /></Field>
      </div>
      {save.error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{save.error.message}</p>}
      <div className="flex gap-3">
        <button type="button" disabled={compte === null || !n || n <= 0 || !day || save.isPending} onClick={() => save.mutate()} className="rounded-md bg-accent px-3 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50">{save.isPending ? t('common.saving') : t('taxpay.save')}</button>
        <button type="button" onClick={onClose} className="rounded-md border border-line px-3 py-2 font-medium hover:border-accent">{t('common.cancel')}</button>
      </div>
    </section>
  )
}

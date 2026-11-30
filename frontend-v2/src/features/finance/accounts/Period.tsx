import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Lock, Unlock } from 'lucide-react'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import { api } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { fmtDay, useRefresh } from './api'
import { DateInput } from '../../../components/DateInput'

/** Closed period (période clôturée): nothing dated on or before it can be written. Only ADMIN can close or reopen. */
export function PeriodPanel({ lockedUntil, isAdmin }: { lockedUntil: string | null; isAdmin: boolean }) {
  const { t } = useT()
  const refresh = useRefresh()
  const [date, setDate] = useState('')
  const [step, setStep] = useState<'close' | 'reopen' | null>(null)
  const [err, setErr] = useState('')
  const put = useMutation({
    mutationFn: (jusqu_au: string | null) => api('/api/tresorerie/periode', { method: 'PUT', body: { jusqu_au } }),
    onSuccess: () => { refresh(); setStep(null); setDate('') },
  })
  async function run(jusqu: string | null) {
    setErr('')
    try { await put.mutateAsync(jusqu) } catch (x) { setErr((x as Error).message) }
  }
  function askClose() {
    setErr('')
    if (!date || date >= isoToday()) return setErr(t('acct.period.pickDate'))
    setStep('close')
  }

  return (
    <section className="space-y-4 rounded-xl border border-line bg-surface p-4">
      <h2 className="flex items-center gap-2 font-semibold">
        {lockedUntil ? <Lock size={18} aria-hidden /> : <Unlock size={18} aria-hidden />}
        {t('acct.period.title')}
      </h2>
      <p className={lockedUntil ? 'text-warning' : 'text-muted'}>{lockedUntil ? t('acct.locked', { date: fmtDay(lockedUntil) }) : t('acct.unlocked')}</p>
      <p className="text-sm text-muted">{t('acct.period.help')}</p>
      {!isAdmin ? <p className="text-sm text-muted">{t('acct.period.adminOnly')}</p> : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t('acct.period.until')} htmlFor="acct-period-date"><DateInput id="acct-period-date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
            <button type="button" onClick={askClose} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">{t('acct.period.close')}</button>
            {lockedUntil && <button type="button" onClick={() => setStep('reopen')} className="rounded-md border border-line px-4 py-2 hover:border-accent">{t('acct.period.reopen')}</button>}
          </div>
          {step === 'close' && (
            <div className="space-y-2 rounded-md bg-surface-2 p-3">
              <p className="font-medium">{t('acct.period.closeText', { date: fmtDay(date) })}</p>
              <button type="button" onClick={() => run(date)} disabled={put.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('acct.period.confirmClose')}</button>
            </div>
          )}
          {step === 'reopen' && (
            <div className="space-y-2 rounded-md bg-surface-2 p-3">
              <p className="font-medium">{t('acct.period.reopenText')}</p>
              <button type="button" onClick={() => run(null)} disabled={put.isPending} className="rounded-md bg-danger px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('acct.period.confirmReopen')}</button>
            </div>
          )}
          {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
        </div>
      )}
    </section>
  )
}

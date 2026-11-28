import { useState, type ReactNode } from 'react'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'

export const btn = 'rounded-md border border-line px-3 py-2 hover:bg-surface-3 disabled:opacity-60'
export const btnPrimary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'
export const btnDanger = 'rounded-md bg-danger px-4 py-2 font-semibold text-on-accent disabled:opacity-60'
export const alertCls = 'rounded-md bg-danger-bg px-3 py-2 text-danger'
export const okCls = 'rounded-md bg-success-bg px-3 py-2 text-success'

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mb-5 space-y-3 rounded-xl border border-line bg-surface-2 p-4"><h2 className="font-semibold">{title}</h2>{children}</section>
}

/** In-page cancellation: a reason of at least 3 characters is required (never window.confirm / prompt). */
export function CancelPanel({ title, hint, onConfirm, onClose }: { title: string; hint?: string; onConfirm: (motif: string) => Promise<void>; onClose: () => void }) {
  const { t } = useT()
  const [motif, setMotif] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function run() {
    setErr(''); setBusy(true)
    try { await onConfirm(motif.trim()) } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <Panel title={title}>
      {hint && <p className="text-muted">{hint}</p>}
      <Field label={t('pay.cancelReason')} htmlFor="pay-motif"><input id="pay-motif" value={motif} onChange={(e) => setMotif(e.target.value)} className={inputCls} autoFocus /></Field>
      {err && <p role="alert" className={alertCls}>{err}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={run} disabled={busy || motif.trim().length < 3} className={btnDanger}>{t('pay.cancelConfirm')}</button>
        <button type="button" onClick={onClose} className={btn}>{t('pay.keep')}</button>
      </div>
    </Panel>
  )
}

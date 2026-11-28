import { useState, type ReactNode } from 'react'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import { getSession } from '../../../lib/api'
import { motifOk } from './adjustLogic'
import { useCancel } from './adjustApi'

export const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
export const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'
export const addBtn = 'inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover'

export const FINANCE = ['ADMIN', 'MANAGER', 'FINANCE']
export const CHIEF = ['ADMIN', 'MANAGER']
export const hasRole = (roles: string[]) => roles.includes(getSession()?.role ?? '')

export const Alert = ({ children }: { children: ReactNode }) => <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{children}</p>

/** In-page cancellation: the reason is mandatory (3+ characters, like the API). */
export function CancelBox({ path, what, label, onDone }: { path: string; what: string; label: string; onDone: () => void }) {
  const { t } = useT()
  const [step, setStep] = useState(false)
  const [motif, setMotif] = useState('')
  const [err, setErr] = useState('')
  const cancel = useCancel(path)
  async function run() {
    setErr('')
    if (!motifOk(motif)) return setErr(t('vadj.cancel.reasonShort'))
    try { await cancel.mutateAsync(motif.trim()); onDone() } catch (x) { setErr((x as Error).message) }
  }
  return (
    <section className="border-t border-line pt-5">
      {!step ? <button type="button" onClick={() => setStep(true)} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{label}</button> : (
        <div className="space-y-3">
          <p className="font-medium">{t('vadj.cancel.confirm', { what })}</p>
          <Field label={t('vadj.cancel.reason')} htmlFor="vadj-cancel-motif"><input id="vadj-cancel-motif" value={motif} onChange={(e) => setMotif(e.target.value)} className={inputCls} autoFocus /></Field>
          {err && <Alert>{err}</Alert>}
          <div className="flex gap-2">
            <button type="button" onClick={run} disabled={cancel.isPending} className="rounded-md bg-danger px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('vadj.cancel.go')}</button>
            <button type="button" onClick={() => { setStep(false); setErr('') }} className={btn}>{t('vadj.cancel.keep')}</button>
          </div>
        </div>
      )}
    </section>
  )
}

export const Dl = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-1.5 text-sm">
    {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="num">{v ?? '—'}</dd></div>)}
  </dl>
)

import { useId, useState } from 'react'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'

/** Reason box for a reversal or cancellation: the reason is mandatory, the action is only sent when it is filled. */
export function MotifForm({ confirmLabel, onConfirm, pending, error }: { confirmLabel: string; onConfirm: (motif: string) => void; pending?: boolean; error?: string }) {
  const { t } = useT()
  const id = useId()
  const [motif, setMotif] = useState('')
  const [local, setLocal] = useState('')
  const shown = local || error
  return (
    <form onSubmit={(e) => {
      e.preventDefault()
      if (motif.trim().length < 3) return setLocal(t('acct.cancel.motifRequired'))
      setLocal('')
      onConfirm(motif.trim())
    }} className="space-y-3" noValidate>
      <Field label={t('acct.cancel.motif')} htmlFor={id}>
        <input id={id} value={motif} onChange={(e) => setMotif(e.target.value)} className={inputCls} />
      </Field>
      {shown && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{shown}</p>}
      <button type="submit" disabled={pending} className="rounded-md bg-danger px-4 py-2 font-semibold text-on-accent hover:opacity-90 disabled:opacity-60">{confirmLabel}</button>
    </form>
  )
}

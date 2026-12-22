import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react'
import { DateInput } from './DateInput'
import { useT } from '../i18n'

export function AutoBadge() {
  const { t } = useT()
  return <span title={t('common.autoHint')} className="rounded bg-accent-bg px-1.5 py-0.5 text-xs font-medium text-accent">{t('common.auto')}</span>
}

/** Label + control. A native input / select / textarea child is linked to its label automatically (id) and, with `error`
 *  or `hint`, to its message (aria-describedby / aria-invalid); custom controls keep using `htmlFor`. */
export function Field({ label, htmlFor, children, className, error, hint, required }: { label: string; required?: boolean; htmlFor?: string; children: ReactNode; className?: string; error?: string; hint?: string }) {
  const uid = useId()
  const msgId = `${uid}-msg`
  const native = isValidElement(children) && typeof children.type === 'string' && ['input', 'select', 'textarea'].includes(children.type)
  const child = native ? (children as ReactElement<Record<string, unknown>>) : null
  const id = htmlFor ?? (child?.props.id as string | undefined) ?? uid
  const message = error ?? hint
  const control = child
    ? cloneElement(child, {
        id,
        ...(message ? { 'aria-describedby': [child.props['aria-describedby'], msgId].filter(Boolean).join(' ') } : {}),
        ...(error ? { 'aria-invalid': true } : {}),
        ...(required ? { 'aria-required': true } : {}),
      })
    : children
  return (
    <div className={className}>
      <label htmlFor={native || htmlFor ? id : undefined} className={`mb-1 block text-sm font-medium text-muted ${required ? "after:text-danger after:content-['_*']" : ''}`}>{label}</label>
      {control}
      {message && <p id={msgId} role={error ? 'alert' : undefined} className={`mt-1 text-sm ${error ? 'text-danger' : 'text-muted'}`}>{message}</p>}
    </div>
  )
}

export const inputCls =
  'w-full rounded-md border border-line bg-surface px-3 py-2 text-fg outline-none placeholder:text-placeholder focus:border-accent focus:ring-2 focus:ring-accent/30 aria-[invalid=true]:border-danger disabled:text-disabled'

/** Text/number input that shows an "auto" mark and accent border while its value is auto-filled. */
export function AutoInput({ auto, ...props }: { auto?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  if (props.type === 'date') {
    const { type: _type, value, onChange, ...rest } = props
    void _type
    return (
      <div className="relative">
        <DateInput {...rest} value={value as string} onChange={onChange} className={`${inputCls} ${auto ? 'border-accent' : ''} ${props.className ?? ''}`} />
        {auto && <span className="pointer-events-none absolute top-1/2 end-10 -translate-y-1/2 max-sm:end-12"><AutoBadge /></span>}
      </div>
    )
  }
  return (
    <div className="relative">
      <input {...props} className={`${inputCls} ${auto ? 'border-accent pe-14' : ''} ${props.className ?? ''}`} />
      {auto && <span className="pointer-events-none absolute top-1/2 end-2 -translate-y-1/2"><AutoBadge /></span>}
    </div>
  )
}

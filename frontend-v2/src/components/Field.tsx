import type { ReactNode } from 'react'
import { DateInput } from './DateInput'
import { useT } from '../i18n'

export function AutoBadge() {
  const { t } = useT()
  return <span title={t('common.autoHint')} className="rounded bg-accent-bg px-1.5 py-0.5 text-xs font-medium text-accent">{t('common.auto')}</span>
}

export function Field({ label, htmlFor, children, className }: { label: string; htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-muted">{label}</label>
      {children}
    </div>
  )
}

export const inputCls =
  'w-full rounded-md border border-line bg-surface px-3 py-2 text-fg outline-none placeholder:text-placeholder focus:border-accent focus:ring-2 focus:ring-accent/30 disabled:text-disabled'

/** Text/number input that shows an "auto" mark and accent border while its value is auto-filled. */
export function AutoInput({ auto, ...props }: { auto?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  if (props.type === 'date') {
    const { type: _type, value, onChange, ...rest } = props
    void _type
    return (
      <div className="relative">
        <DateInput {...rest} value={value as string} onChange={onChange} className={`${inputCls} ${auto ? 'border-accent' : ''} ${props.className ?? ''}`} />
        {auto && <span className="pointer-events-none absolute top-1/2 right-10 -translate-y-1/2 max-sm:right-12"><AutoBadge /></span>}
      </div>
    )
  }
  return (
    <div className="relative">
      <input {...props} className={`${inputCls} ${auto ? 'border-accent pr-14' : ''} ${props.className ?? ''}`} />
      {auto && <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2"><AutoBadge /></span>}
    </div>
  )
}

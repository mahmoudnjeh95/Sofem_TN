import { CalendarDays } from 'lucide-react'
import { useRef, useState, type ChangeEvent, type InputHTMLAttributes } from 'react'
import { inputCls } from './Field'
import { isoToDisplay, parseDateText } from './dateText'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: string | null | undefined
  onChange?: (e: ChangeEvent<HTMLInputElement>) => void
}

/** Date field showing jj/mm/aaaa (a native date input follows the browser language, e.g. 11/29/2026).
 *  Same contract as <input type="date">: `value` is ISO and `onChange` receives an event whose
 *  `target.value` is ISO ('' when cleared). A calendar button opens the browser's date picker. */
export function DateInput({ value, onChange, className, min, max, disabled, required, ...rest }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const emit = (iso: string) => onChange?.({ target: { value: iso }, currentTarget: { value: iso } } as unknown as ChangeEvent<HTMLInputElement>)

  const commit = (text: string) => {
    const iso = parseDateText(text)
    if (iso === null) { setInvalid(true); return }
    setInvalid(false)
    if (iso !== (value ?? '')) emit(iso)
  }

  return (
    <div className="relative">
      <input
        {...rest}
        type="text" inputMode="numeric" autoComplete="off" placeholder={rest.placeholder ?? 'jj/mm/aaaa'}
        disabled={disabled} required={required} aria-invalid={invalid || undefined}
        value={draft ?? isoToDisplay(value)}
        onChange={(e) => {
          setDraft(e.target.value)
          const iso = parseDateText(e.target.value)
          // While typing, only a complete date (4-digit year) is passed on, so "29/11/20" is not taken for 2020.
          const complete = iso === '' || /^\d{4}-|[/.\- ]\d{4}$|^\d{8}$/.test(e.target.value.trim())
          if (iso !== null && complete) {
            setInvalid(false)
            if (iso !== (value ?? '')) emit(iso)
          }
        }}
        // A date that cannot be read stays on screen, marked, instead of silently going back to the old one.
        onBlur={(e) => { commit(e.target.value); if (parseDateText(e.target.value) !== null) setDraft(null); rest.onBlur?.(e) }}
        className={`${className ?? inputCls} num pe-10 max-sm:pe-12 ${invalid ? 'border-danger' : ''}`}
      />
      <button type="button" tabIndex={-1} disabled={disabled} aria-hidden
        onClick={() => { try { picker.current?.showPicker() } catch { picker.current?.focus() } }}
        className="absolute top-1/2 end-2 -translate-y-1/2 rounded p-1 text-muted hover:text-fg disabled:opacity-40 max-sm:end-0 max-sm:grid max-sm:place-items-center">
        <CalendarDays size={16} />
      </button>
      <input ref={picker} type="date" tabIndex={-1} aria-hidden value={value ?? ''} min={min as string | undefined} max={max as string | undefined}
        onChange={(e) => { setDraft(null); setInvalid(false); emit(e.target.value) }}
        className="pointer-events-none absolute end-0 bottom-0 h-0 w-0 opacity-0" />
    </div>
  )
}

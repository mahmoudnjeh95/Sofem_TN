import { CalendarDays } from 'lucide-react'
import { useRef, useState, type ChangeEvent, type InputHTMLAttributes } from 'react'
import { inputCls } from './Field'

/** "2026-11-29" → "29/11/2026" (the format used everywhere in the app, whatever the browser language). */
export function isoToDisplay(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

/** Accepts "29/11/2026", "29-11-2026", "29.11.26", "29112026" or ISO "2026-11-29". Returns ISO, '' for empty, null if invalid. */
export function parseDateText(text: string): string | null {
  const s = text.trim()
  if (s === '') return ''
  let d: number, m: number, y: number
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s)
  if (r) { y = +r[1]; m = +r[2]; d = +r[3] } else {
    r = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{2}|\d{4})$/.exec(s) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(s)
    if (!r) return null
    d = +r[1]; m = +r[2]; y = +r[3]; if (y < 100) y += 2000
  }
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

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
        onBlur={(e) => { commit(e.target.value); setDraft(null); rest.onBlur?.(e) }}
        className={`${className ?? inputCls} num pr-10 ${invalid ? 'border-danger' : ''}`}
      />
      <button type="button" tabIndex={-1} disabled={disabled} aria-hidden
        onClick={() => { try { picker.current?.showPicker() } catch { picker.current?.focus() } }}
        className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted hover:text-fg disabled:opacity-40">
        <CalendarDays size={16} />
      </button>
      <input ref={picker} type="date" tabIndex={-1} aria-hidden value={value ?? ''} min={min as string | undefined} max={max as string | undefined}
        onChange={(e) => { setDraft(null); setInvalid(false); emit(e.target.value) }}
        className="pointer-events-none absolute right-0 bottom-0 h-0 w-0 opacity-0" />
    </div>
  )
}

import { useId, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Check, Eye, EyeOff, LockKeyhole, X } from 'lucide-react'
import { chooseLang } from '../lib/lang'
import { LANGS, LANG_LABEL, useT } from '../i18n'
import { inputCls } from '../components/Field'
import { passwordChecks, passwordScore, type PasswordRule } from '../lib/password'

export function LangSwitch({ dark = false }: { dark?: boolean }) {
  const { t, i18n } = useT()
  return (
    <div role="group" aria-label={t('common.language')} className={`flex overflow-hidden rounded-md border ${dark ? 'border-white/20' : 'border-line'}`}>
      {LANGS.map((l) => (
        <button key={l} type="button" aria-pressed={i18n.language === l} onClick={() => chooseLang(l)}
          className={`px-2.5 py-1.5 text-xs font-semibold ${i18n.language === l ? 'bg-accent text-on-accent' : dark ? 'text-white/70 hover:text-white' : 'text-muted hover:text-fg'}`}><span lang={l}>{LANG_LABEL[l]}</span></button>
      ))}
    </div>
  )
}

/** Password field with show/hide toggle and a Caps Lock warning. */
export function PasswordInput({ id, label, value, onChange, autoComplete, inputRef, describedBy }: {
  id: string; label: string; value: string; onChange: (v: string) => void; autoComplete: string
  inputRef?: React.Ref<HTMLInputElement>; describedBy?: string
}) {
  const { t } = useT()
  const [show, setShow] = useState(false)
  const [caps, setCaps] = useState(false)
  const capsId = useId()
  const onKey = (e: ReactKeyboardEvent<HTMLInputElement>) => setCaps(typeof e.getModifierState === 'function' && e.getModifierState('CapsLock'))
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-muted">{label}</label>
      <div className="relative">
        <LockKeyhole size={16} aria-hidden className="pointer-events-none absolute top-1/2 start-3 -translate-y-1/2 text-muted" />
        <input id={id} ref={inputRef} type={show ? 'text' : 'password'} autoComplete={autoComplete} value={value} maxLength={128}
          onChange={(e) => onChange(e.target.value)} onKeyUp={onKey} onKeyDown={onKey} onBlur={() => setCaps(false)}
          aria-describedby={[caps ? capsId : '', describedBy ?? ''].filter(Boolean).join(' ') || undefined}
          className={`${inputCls} pe-10 ps-9`} />
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? t('login.hidePassword') : t('login.showPassword')} aria-pressed={show}
          className="absolute top-1/2 end-1.5 grid size-8 -translate-y-1/2 place-items-center rounded text-muted hover:text-fg">
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
      {caps && <p id={capsId} className="mt-1 text-xs text-warning">{t('login.capsLock')}</p>}
    </div>
  )
}

const RULES: PasswordRule[] = ['length', 'lower', 'upper', 'digit', 'symbol', 'username', 'common']

/** Live checklist + strength meter for a new password. */
export function PasswordRules({ password, username, id }: { password: string; username: string; id?: string }) {
  const { t } = useT()
  const checks = passwordChecks(password, username)
  const score = passwordScore(password, username)
  const colors = ['bg-line', 'bg-danger', 'bg-warning', 'bg-success', 'bg-success']
  return (
    <div id={id} className="space-y-2">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3, 4].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${i <= score ? colors[score] : 'bg-line'}`} />)}
      </div>
      <p className="text-xs text-muted">{t('password.strength')} : <span className="font-medium text-fg">{t(`password.score${score}`)}</span></p>
      <ul className="grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
        {RULES.map((r) => (
          <li key={r} className={`flex items-center gap-1.5 ${checks[r] ? 'text-success' : 'text-muted'}`}>
            {checks[r] ? <Check size={13} aria-hidden /> : <X size={13} aria-hidden />}
            <span>{t(`password.rule.${r}`)}</span>
            <span className="sr-only">{checks[r] ? t('password.ok') : t('password.missing')}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

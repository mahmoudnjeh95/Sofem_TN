import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Delete } from 'lucide-react'
import { setLang, useT } from '../i18n'
import { ApiError } from '../lib/api'
import { inputCls } from '../components/Field'
import { useAuth } from './AuthProvider'

const PIN_LEN = 4

export function LoginPage() {
  const { t, i18n } = useT()
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const [pin, setPin] = useState('')
  const [username, setUsername] = useState('')
  const [showUser, setShowUser] = useState(false)
  const [mfa, setMfa] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = useCallback(
    async (p: string, code?: string) => {
      setBusy(true)
      setError('')
      try {
        await signIn(p, { username: username || undefined, mfaCode: code })
        const back = sessionStorage.getItem('sofem-return-to')
        sessionStorage.removeItem('sofem-return-to')
        navigate(back || '/', { replace: true })
      } catch (e) {
        const err = e as ApiError
        if (err.mfaRequired) setMfa('')
        else setPin('')
        setError(err.status === 429 && err.retryAfter ? t('login.retryIn', { s: err.retryAfter }) : err.message || t('login.wrongPin'))
      } finally {
        setBusy(false)
      }
    },
    [signIn, username, navigate, t],
  )

  const press = useCallback(
    (d: string) => {
      if (busy || mfa !== null) return
      setPin((cur) => {
        if (cur.length >= PIN_LEN) return cur
        const next = cur + d
        if (next.length === PIN_LEN) void submit(next)
        return next
      })
    },
    [busy, mfa, submit],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
      if (/^[0-9]$/.test(e.key)) press(e.key)
      if (e.key === 'Backspace') setPin((p) => p.slice(0, -1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [press])

  return (
    <main className="grid min-h-full place-items-center bg-bg p-6">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-8 shadow-xl">
        <div className="mb-6 flex items-center justify-between gap-3">
          <img src={`${import.meta.env.BASE_URL}sofem-logo.png`} alt="SOFEM" className="h-14 w-auto rounded-md bg-white p-1" />
          <div role="group" aria-label={t('common.language')} className="flex overflow-hidden rounded-md border border-line">
            {(['fr', 'en'] as const).map((l) => (
              <button key={l} type="button" aria-pressed={i18n.language === l} onClick={() => setLang(l)}
                className={`px-2.5 py-1.5 text-xs font-semibold ${i18n.language === l ? 'bg-accent text-on-accent' : 'text-muted hover:text-fg'}`}>{l.toUpperCase()}</button>
            ))}
          </div>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">{t('login.title')}</h1>
        <p className="mb-6 text-muted">{t('login.subtitle')}</p>

        <div role="status" className="mb-6 flex justify-center gap-3">
          {Array.from({ length: PIN_LEN }, (_, i) => (
            <span key={i} aria-hidden className={`size-4 rounded-full border-2 ${i < pin.length ? 'border-accent bg-accent' : 'border-line'}`} />
          ))}
          <span className="sr-only">{pin.length}/{PIN_LEN}</span>
        </div>

        {error && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-3 py-2 text-center text-danger">{error}</p>}

        {showUser && (
          <input aria-label={t('login.username')} placeholder={t('login.username')} value={username} onChange={(e) => setUsername(e.target.value)} className={`${inputCls} mb-4`} />
        )}

        <div className="grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} type="button" aria-label={t('login.digit', { n: d })} onClick={() => press(d)} className="num rounded-xl border border-line bg-surface-2 py-4 text-xl font-medium hover:border-accent hover:bg-accent-bg">{d}</button>
          ))}
          <span />
          <button type="button" aria-label={t('login.digit', { n: 0 })} onClick={() => press('0')} className="num rounded-xl border border-line bg-surface-2 py-4 text-xl font-medium hover:border-accent hover:bg-accent-bg">0</button>
          <button type="button" aria-label={t('login.delete')} onClick={() => setPin((p) => p.slice(0, -1))} className="grid place-items-center rounded-xl text-muted hover:text-fg"><Delete size={20} /></button>
        </div>

        {mfa !== null && (
          <form className="mt-6 space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(pin, mfa) }}>
            <label htmlFor="mfa" className="block text-sm font-medium text-muted">{t('login.mfa')}</label>
            <input id="mfa" autoFocus inputMode="numeric" autoComplete="one-time-code" value={mfa} onChange={(e) => setMfa(e.target.value)} className={`${inputCls} num`} />
            <button type="submit" disabled={busy || !mfa} className="w-full rounded-md bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-50">{t('login.submit')}</button>
          </form>
        )}

        {!showUser && (
          <button type="button" onClick={() => setShowUser(true)} className="mt-6 w-full text-center text-sm text-accent hover:underline">{t('login.useUsername')}</button>
        )}
      </div>
    </main>
  )
}

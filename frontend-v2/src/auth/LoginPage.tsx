import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, KeyRound, Loader2, LockKeyhole, ShieldCheck, User } from 'lucide-react'
import { useT } from '../i18n'
import { ApiError, mfaSetupFinish, type Session } from '../lib/api'
import { inputCls } from '../components/Field'
import { InstallApp } from '../components/InstallApp'
import { IndustrialBackdrop, Gear } from '../components/brand/Gear'
import { passwordOk } from '../lib/password'
import { LangSwitch, PasswordInput, PasswordRules } from './PasswordFields'
import { useAuth } from './authContext'
import { MfaEnroll } from './MfaEnroll'
import { mfaSetupStart } from './mfaApi'

type Step = 'credentials' | 'mfa' | 'setup' | 'mfaSetup'

const logoSrc = `${import.meta.env.BASE_URL}sofem-logo.png`

export function LoginPage() {
  const { t } = useT()
  const { signIn, completePasswordSetup, adoptSession } = useAuth()
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>('credentials')
  const [username, setUsername] = useState(() => localStorage.getItem('sofem-last-username') ?? '')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(() => !!localStorage.getItem('sofem-last-username'))
  const [mfa, setMfa] = useState('')
  const [setupToken, setSetupToken] = useState('')
  const [mfaSetupToken, setMfaSetupToken] = useState('')
  const enrolled = useRef<Session | null>(null)         // the session of a finished enrolment, started once the backup codes were kept
  const [error, setError] = useState('')
  const [shakeKey, setShakeKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const userRef = useRef<HTMLInputElement>(null)
  const pwRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // Focus the first empty field: returning users go straight to the password.
    ;(username ? pwRef : userRef).current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const fail = (msg: string) => { setError(msg); setShakeKey((k) => k + 1) }

  const finish = () => {
    if (remember) localStorage.setItem('sofem-last-username', username.trim())
    else localStorage.removeItem('sofem-last-username')
    const back = sessionStorage.getItem('sofem-return-to')
    sessionStorage.removeItem('sofem-return-to')
    navigate(back && back.startsWith('/') && !back.startsWith('//') ? back : '/', { replace: true })
  }

  const explain = (err: ApiError, fallback: string) =>
    err.status === 429 && err.retryAfter ? t('login.retryIn', { s: err.retryAfter }) : err.message || fallback

  async function submitCredentials(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!username.trim() || !password) { fail(t('login.missing')); return }
    setBusy(true); setError('')
    try {
      await signIn(username, password, step === 'mfa' ? { mfaCode: mfa } : undefined)
      finish()
    } catch (x) {
      const err = x as ApiError
      if (err.mfaRequired && step !== 'mfa') { setStep('mfa'); setError('') }
      else if (err.setupToken) { setSetupToken(err.setupToken); setStep('setup'); setError('') }
      else if (err.mfaSetupToken) { setMfaSetupToken(err.mfaSetupToken); setStep('mfaSetup'); setError('') }
      else {
        if (step === 'mfa') setMfa('')
        else setPassword('')
        fail(explain(err, t('login.wrong')))
        if (step !== 'mfa') pwRef.current?.focus()
      }
    } finally {
      setBusy(false)
    }
  }

  async function submitSetup(newPassword: string) {
    setBusy(true); setError('')
    try {
      await completePasswordSetup(setupToken, newPassword)
      finish()
    } catch (x) {
      const err = x as ApiError
      if (err.status === 401) { setStep('credentials'); setPassword(''); setSetupToken('') }
      fail(explain(err, t('login.setupFailed')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="relative grid min-h-full bg-steel text-white lg:grid-cols-[1.1fr_1fr]">
      {/* Brand panel */}
      <section className="relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12">
        <IndustrialBackdrop />
        <Link to="/welcome" className="relative z-10 inline-flex w-fit items-center gap-2 text-sm text-white/70 hover:text-white">
          <ArrowLeft size={16} /> {t('login.backToWelcome')}
        </Link>
        <div className="relative z-10 max-w-lg anim-fade-up">
          <div className="relative mb-8 size-28">
            <Gear size={112} teeth={16} speed={30} className="absolute inset-0 text-brand/30" />
            <img src={logoSrc} alt="" className="absolute inset-[18px] size-[76px] rounded-full bg-white object-contain p-1.5 shadow-lg" />
          </div>
          <p className="mb-3 text-sm font-semibold tracking-[0.25em] text-brand-light uppercase">{t('welcome.kicker')}</p>
          <h2 className="text-4xl leading-tight font-semibold tracking-tight">{t('login.brandTitle')}</h2>
          <p className="mt-4 text-lg text-white/70">{t('login.brandText')}</p>
        </div>
        <ul className="relative z-10 flex flex-wrap gap-2 text-sm text-white/80 stagger">
          {(['production', 'quality', 'stock', 'finance'] as const).map((k) => (
            <li key={k} className="rounded-full border border-white/15 bg-white/5 px-3 py-1 backdrop-blur">{t(`welcome.chip.${k}`)}</li>
          ))}
        </ul>
      </section>

      {/* Form panel */}
      <section className="relative flex items-center justify-center bg-bg p-6 text-fg">
        {/* Phones: the brand panel is hidden, so the brand line, the way back and the logo live here. */}
        <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand via-brand/70 to-accent lg:hidden" />
        <Link to="/welcome" className="absolute top-5 start-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-accent lg:hidden">
          <ArrowLeft size={16} aria-hidden /> {t('login.backToWelcome')}
        </Link>
        <div className="absolute top-4 end-4"><LangSwitch /></div>
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <img src={logoSrc} alt="SOFEM" className="h-14 w-auto rounded-xl bg-white p-1.5 shadow-sm ring-1 ring-line" />
            <div>
              <p className="text-lg font-bold tracking-tight">Sofem</p>
              <p className="text-xs font-semibold tracking-[0.2em] text-muted uppercase">{t('welcome.kicker')}</p>
            </div>
          </div>

          <div key={step} className="anim-fade-up">
            {step === 'mfaSetup' ? (
              <div className="space-y-5">
                <header>
                  <div className="mb-4 grid size-11 place-items-center rounded-xl bg-accent-bg text-accent"><ShieldCheck size={22} /></div>
                  <h1 className="text-2xl font-semibold tracking-tight">{t('login.mfaSetupTitle')}</h1>
                  <p className="mt-1 text-muted">{t('login.mfaSetupSubtitle')}</p>
                </header>
                <MfaEnroll
                  start={() => mfaSetupStart(mfaSetupToken).catch((x: ApiError) => { if (x.status === 401) { setStep('credentials'); setPassword(''); setMfaSetupToken(''); fail(x.message) } throw x })}
                  confirm={async (code) => { const r = await mfaSetupFinish(mfaSetupToken, code); enrolled.current = r.session; return r.backupCodes }}
                  onDone={() => { if (enrolled.current) { adoptSession(enrolled.current); enrolled.current = null; finish() } }}
                  onCancel={() => { setStep('credentials'); setPassword(''); setMfaSetupToken(''); setError('') }} />
              </div>
            ) : step === 'setup' ? (
              <PasswordSetupForm username={username} busy={busy} error={error} shakeKey={shakeKey} onSubmit={submitSetup}
                onCancel={() => { setStep('credentials'); setPassword(''); setSetupToken(''); setError('') }} />
            ) : (
              <form onSubmit={submitCredentials} noValidate className="space-y-5" aria-describedby={error ? 'login-error' : undefined}>
                <header>
                  <div className="mb-4 grid size-11 place-items-center rounded-xl bg-accent-bg text-accent">
                    {step === 'mfa' ? <ShieldCheck size={22} /> : <LockKeyhole size={22} />}
                  </div>
                  <h1 className="text-2xl font-semibold tracking-tight">{step === 'mfa' ? t('login.mfaTitle') : t('login.title')}</h1>
                  <p className="mt-1 text-muted">{step === 'mfa' ? t('login.mfaSubtitle') : t('login.subtitle')}</p>
                </header>

                {error && (
                  <p key={shakeKey} id="login-error" role="alert" className="anim-shake rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>
                )}

                {step === 'credentials' ? (
                  <>
                    <div>
                      <label htmlFor="login-username" className="mb-1 block text-sm font-medium text-muted">{t('login.username')}</label>
                      <div className="relative">
                        <User size={16} aria-hidden className="pointer-events-none absolute top-1/2 start-3 -translate-y-1/2 text-muted" />
                        <input id="login-username" ref={userRef} name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
                          value={username} onChange={(e) => setUsername(e.target.value)} maxLength={80} className={`${inputCls} ps-9`} />
                      </div>
                    </div>
                    <PasswordInput id="login-password" inputRef={pwRef} label={t('login.password')} value={password} onChange={setPassword} autoComplete="current-password" />
                    <label className="flex items-center gap-2 text-sm text-muted">
                      <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                      {t('login.remember')}
                    </label>
                  </>
                ) : (
                  <div>
                    <label htmlFor="mfa" className="mb-1 block text-sm font-medium text-muted">{t('login.mfa')}</label>
                    <input id="mfa" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={12} value={mfa}
                      onChange={(e) => setMfa(e.target.value.replace(/\s/g, ''))} className={`${inputCls} num text-center text-lg tracking-[0.4em]`} />
                  </div>
                )}

                <button type="submit" disabled={busy || (step === 'mfa' && !mfa)}
                  className="flex w-full items-center justify-center gap-2 rounded-md bg-accent px-4 py-2.5 font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-50">
                  {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
                  {t('login.submit')}
                </button>
                {step === 'mfa' && (
                  <button type="button" onClick={() => { setStep('credentials'); setMfa(''); setError('') }} className="w-full text-center text-sm text-accent hover:underline">
                    {t('login.back')}
                  </button>
                )}
                <p className="flex items-start gap-2 text-xs text-muted"><KeyRound size={14} className="mt-0.5 shrink-0" aria-hidden />{t('login.help')}</p>
                <InstallApp className="flex w-full items-center justify-center gap-2 rounded-md border border-line px-3 py-2 text-sm font-medium hover:border-accent" />
              </form>
            )}
          </div>
        </div>
      </section>
    </main>
  )
}

function PasswordSetupForm({ username, busy, error, shakeKey, onSubmit, onCancel }: {
  username: string; busy: boolean; error: string; shakeKey: number; onSubmit: (pw: string) => void; onCancel: () => void
}) {
  const { t } = useT()
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const mismatch = confirm.length > 0 && confirm !== pw
  const ok = passwordOk(pw, username) && pw === confirm
  return (
    <form className="space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); if (ok && !busy) onSubmit(pw) }}>
      <header>
        <div className="mb-4 grid size-11 place-items-center rounded-xl bg-accent-bg text-accent"><KeyRound size={22} /></div>
        <h1 className="text-2xl font-semibold tracking-tight">{t('login.setupTitle')}</h1>
        <p className="mt-1 text-muted">{t('login.setupSubtitle')}</p>
      </header>
      {error && <p key={shakeKey} role="alert" className="anim-shake rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
      <PasswordInput id="new-password" label={t('password.new')} value={pw} onChange={setPw} autoComplete="new-password" describedBy="new-password-rules" />
      <PasswordRules id="new-password-rules" password={pw} username={username} />
      <div>
        <PasswordInput id="confirm-password" label={t('password.confirm')} value={confirm} onChange={setConfirm} autoComplete="new-password" />
        {mismatch && <p className="mt-1 text-xs text-danger">{t('password.mismatch')}</p>}
      </div>
      <button type="submit" disabled={!ok || busy}
        className="flex w-full items-center justify-center gap-2 rounded-md bg-accent px-4 py-2.5 font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-50">
        {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
        {t('login.setupSubmit')}
      </button>
      <button type="button" onClick={onCancel} className="w-full text-center text-sm text-accent hover:underline">{t('login.back')}</button>
    </form>
  )
}

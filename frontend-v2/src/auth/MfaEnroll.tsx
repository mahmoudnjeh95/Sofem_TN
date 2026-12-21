import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, Copy, Download, Loader2 } from 'lucide-react'
import { useT } from '../i18n'
import { inputCls } from '../components/Field'
import type { MfaStart } from './mfaApi'

const btn = 'inline-flex items-center justify-center gap-2 rounded-md bg-accent px-4 py-2.5 font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-50'
const btnLine = 'inline-flex items-center gap-2 rounded-md border border-line px-3 py-1.5 text-sm hover:bg-surface-3'

/** The QR code as an <img> (a data: URI: no inline markup, so the strict Content-Security-Policy is unaffected). */
const qrSrc = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
/** JBSW Y3DP EHPK 3PXP: easier to type by hand. */
const grouped = (secret: string) => secret.replace(/(.{4})/g, '$1 ').trim()

/**
 * Self-service enrolment, in three moments: scan the QR code (or type the key), confirm with a real code, then keep the
 * backup codes (shown ONCE). MFA only turns on at the confirmation, so an unfinished enrolment locks nobody out.
 * `start` asks the server for a fresh secret, `confirm` checks the code and returns the backup codes, `onDone` runs after
 * the user said they saved the codes.
 */
export function MfaEnroll({ start, confirm, onDone, onCancel }: {
  start: () => Promise<MfaStart>; confirm: (code: string) => Promise<string[]>; onDone: () => void; onCancel?: () => void
}) {
  const { t } = useT()
  const [secret, setSecret] = useState<MfaStart | null>(null)
  const [code, setCode] = useState('')
  const [codes, setCodes] = useState<string[] | null>(null)
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return           // one secret per screen, even if React renders twice
    started.current = true
    start().then(setSecret).catch((e: Error) => setError(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || !/^\d{6}$/.test(code)) return
    setBusy(true); setError('')
    try {
      setCodes(await confirm(code))
    } catch (x) {
      setError((x as Error).message)
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    try { await navigator.clipboard.writeText((codes ?? []).join('\n')); setCopied(true) } catch { /* the codes stay on screen */ }
  }
  const download = () => {
    const href = URL.createObjectURL(new Blob([`SOFEM MES: ${t('mfa.codesFile')}\n\n${(codes ?? []).join('\n')}\n`], { type: 'text/plain' }))
    const a = document.createElement('a')
    a.href = href; a.download = 'sofem-backup-codes.txt'; a.click()
    setTimeout(() => URL.revokeObjectURL(href), 10_000)
  }

  if (codes) {
    return (
      <div className="space-y-4">
        <p role="status" className="flex items-center gap-2 rounded-md bg-success-bg px-3 py-2 text-success"><Check size={16} aria-hidden />{t('mfa.enabledOk')}</p>
        <div>
          <h2 className="font-semibold">{t('mfa.codesTitle')}</h2>
          <p className="mt-1 text-sm text-muted">{t('mfa.codesHelp')}</p>
        </div>
        <ul className="num grid grid-cols-2 gap-2 rounded-md border border-line bg-surface-2 p-3 text-center" aria-label={t('mfa.codesTitle')}>
          {codes.map((c) => <li key={c} className="tracking-wider">{c}</li>)}
        </ul>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void copy()} className={btnLine}><Copy size={14} aria-hidden />{copied ? t('mfa.copied') : t('mfa.copy')}</button>
          <button type="button" onClick={download} className={btnLine}><Download size={14} aria-hidden />{t('mfa.download')}</button>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-1" />
          {t('mfa.savedCodes')}
        </label>
        <button type="button" disabled={!saved} onClick={onDone} className={`${btn} w-full`}>{t('mfa.continue')}</button>
      </div>
    )
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <ol className="list-decimal space-y-1 ps-5 text-sm text-muted">
        <li>{t('mfa.step1')}</li>
        <li>{t('mfa.step2')}</li>
      </ol>
      {error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
      {!secret && !error && <p className="flex items-center gap-2 text-muted"><Loader2 size={16} className="animate-spin" aria-hidden />{t('common.loading')}</p>}
      {secret && (
        <>
          <div className="flex justify-center">
            <img src={qrSrc(secret.qr_svg)} alt={t('mfa.qrAlt')} width={192} height={192} className="rounded-md bg-white p-2 shadow-sm ring-1 ring-line" />
          </div>
          <div>
            <p className="mb-1 text-sm font-medium text-muted">{t('mfa.manualKey')}</p>
            <p className="num select-all rounded-md border border-line bg-surface-2 px-3 py-2 text-center text-sm tracking-wider" data-testid="mfa-key">{grouped(secret.mfa_secret)}</p>
          </div>
          <div>
            <label htmlFor="mfa-confirm" className="mb-1 block text-sm font-medium text-muted">{t('mfa.confirmCode')}</label>
            <input id="mfa-confirm" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code}
              onChange={(e) => setCode(e.target.value.replace(/\s/g, ''))} className={`${inputCls} num text-center text-lg tracking-[0.4em]`} />
          </div>
        </>
      )}
      <button type="submit" disabled={busy || !secret || !/^\d{6}$/.test(code)} className={`${btn} w-full`}>
        {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}{t('mfa.confirm')}
      </button>
      {onCancel && <button type="button" onClick={onCancel} className="w-full text-center text-sm text-accent hover:underline">{t('login.back')}</button>}
    </form>
  )
}

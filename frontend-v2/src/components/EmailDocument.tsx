import { Flash } from './Flash'
import { useState } from 'react'
import { Mail } from 'lucide-react'
import { useT } from '../i18n'
import { api } from '../lib/api'
import { inputCls } from './Field'

/** "Send by e-mail": the address is prefilled, the server attaches the PDF. `after` runs once it is accepted. */
export function EmailDocument({ path, email, after, sendLabel, openLabel, extra }: { path: string; email?: string | null; after?: () => Promise<unknown>; sendLabel?: string; openLabel?: string; extra?: Record<string, unknown> }) {
  const { t } = useT()
  const [to, setTo] = useState<string | null>(null)   // null: closed
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState('')
  const [err, setErr] = useState('')
  async function send(e: React.FormEvent) {
    e.preventDefault()
    const address = (to ?? '').trim()
    if (!address || busy) return
    setBusy(true); setErr('')
    try {
      await api(path, { method: 'POST', body: { to: address, ...extra } })
      setTo(null); setSent(address)
      await after?.()
    } catch (x) { setErr((x as Error).message) }
    setBusy(false)
  }
  const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
  return (
    <div className="mb-4 space-y-3">
      {to === null && <button type="button" className={btn} onClick={() => { setSent(''); setErr(''); setTo(email ?? '') }}><Mail size={16} aria-hidden />{openLabel ?? t('mail.send')}</button>}
      {to !== null && (
        <form onSubmit={send} className="flex flex-wrap items-end gap-3 rounded-xl border border-accent bg-surface p-4">
          <label className="min-w-64 flex-1 text-sm font-medium">{t('mail.to')}<input type="email" required autoFocus value={to} onChange={(e) => setTo(e.target.value)} className={`${inputCls} mt-1`} /></label>
          <button type="submit" disabled={busy || !to.trim()} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{sendLabel ?? t('mail.sendPdf')}</button>
          <button type="button" className={btn} onClick={() => setTo(null)}>{t('common.cancel')}</button>
        </form>
      )}
      <Flash text={sent ? t('mail.queued', { to: sent }) : ''} className="" />
      {err && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
    </div>
  )
}

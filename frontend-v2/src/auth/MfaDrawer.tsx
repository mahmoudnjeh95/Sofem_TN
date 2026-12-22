import { useState, type FormEvent } from 'react'
import { Loader2, ShieldCheck, ShieldOff } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../i18n'
import { Drawer } from '../components/Drawer'
import { inputCls } from '../components/Field'
import { fmtDate } from '../lib/format'
import { MfaEnroll } from './MfaEnroll'
import { MFA_STATUS_KEY, mfaConfirm, mfaDisable, mfaEnroll, mfaNewBackupCodes, mfaStatus } from './mfaApi'

const btnLine = 'rounded-md border border-line px-4 py-2 hover:bg-surface-3 disabled:opacity-60'

/** "My account › Two-factor authentication": status, enrol, new backup codes, turn off. */
export function MfaDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const status = useQuery({ queryKey: MFA_STATUS_KEY, queryFn: mfaStatus, enabled: open, retry: false })
  const [mode, setMode] = useState<'view' | 'enroll' | 'codes' | 'disable' | 'newcodes'>('view')
  const [code, setCode] = useState('')
  const [fresh, setFresh] = useState<string[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const s = status.data

  const close = (o: boolean) => {
    if (!o) { setMode('view'); setCode(''); setFresh(null); setError('') }
    onOpenChange(o)
  }
  const refresh = () => qc.invalidateQueries({ queryKey: MFA_STATUS_KEY })

  async function submitCode(e: FormEvent) {
    e.preventDefault()
    if (busy || !code.trim()) return
    setBusy(true); setError('')
    try {
      if (mode === 'disable') { await mfaDisable(code.trim()); setMode('view') }
      else { setFresh(await mfaNewBackupCodes(code.trim())); setMode('codes') }
      setCode(''); await refresh()
    } catch (x) {
      setError((x as Error).message); setCode('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer open={open} onOpenChange={close} title={t('mfa.title')} width="max-w-md">
      {status.isLoading && <p className="text-muted">{t('common.loading')}</p>}
      {status.error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{(status.error as Error).message}</p>}

      {s && mode === 'enroll' && (
        <MfaEnroll start={mfaEnroll} confirm={mfaConfirm} onCancel={() => setMode('view')}
          onDone={() => { setMode('view'); void refresh() }} />
      )}

      {s && mode === 'codes' && fresh && (
        <div className="space-y-4">
          <h2 className="font-semibold">{t('mfa.codesTitle')}</h2>
          <p className="text-sm text-muted">{t('mfa.codesHelp')}</p>
          <ul className="num grid grid-cols-2 gap-2 rounded-md border border-line bg-surface-2 p-3 text-center">{fresh.map((c) => <li key={c} className="tracking-wider">{c}</li>)}</ul>
          <button type="button" onClick={() => { setFresh(null); setMode('view') }} className={btnLine}>{t('common.close')}</button>
        </div>
      )}

      {s && (mode === 'view' || mode === 'disable' || mode === 'newcodes') && (
        <div className="space-y-5">
          <p className={`flex items-center gap-2 rounded-md px-3 py-2 ${s.enabled ? 'bg-success-bg text-success' : 'bg-surface-2 text-muted'}`}>
            {s.enabled ? <ShieldCheck size={18} aria-hidden /> : <ShieldOff size={18} aria-hidden />}
            <span className="font-medium">{s.enabled ? t('mfa.on') : t('mfa.off')}</span>
          </p>
          {s.required && !s.enabled && (
            <p role="status" className="rounded-md bg-warning-bg px-3 py-2 text-warning">
              {s.in_grace && s.grace_until ? t('mfa.requiredBy', { date: fmtDate(s.grace_until) }) : t('mfa.requiredNow')}
            </p>
          )}
          {s.enabled && <p className="text-sm text-muted">{t('mfa.codesLeft', { count: s.backup_codes_left })}{s.enrolled_at ? ` · ${t('mfa.since', { date: fmtDate(s.enrolled_at, true) })}` : ''}</p>}
          <p className="text-sm text-muted">{t('mfa.explain')}</p>

          {!s.enabled && mode === 'view' && <button type="button" onClick={() => setMode('enroll')} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">{t('mfa.activate')}</button>}

          {s.enabled && mode === 'view' && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { setMode('newcodes'); setError('') }} className={btnLine}>{t('mfa.newCodes')}</button>
              {!s.required && <button type="button" onClick={() => { setMode('disable'); setError('') }} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('mfa.disable')}</button>}
            </div>
          )}
          {s.enabled && s.required && mode === 'view' && <p className="text-xs text-muted">{t('mfa.cannotDisable')}</p>}

          {(mode === 'disable' || mode === 'newcodes') && (
            <form onSubmit={submitCode} noValidate className="space-y-3 rounded-md border border-line p-4">
              <p className="font-medium">{mode === 'disable' ? t('mfa.disableAsk') : t('mfa.newCodesAsk')}</p>
              {error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
              <label htmlFor="mfa-current" className="block text-sm font-medium text-muted">{t('mfa.currentCode')}</label>
              <input id="mfa-current" autoFocus inputMode="text" autoComplete="one-time-code" maxLength={16} value={code} onChange={(e) => setCode(e.target.value)} className={`${inputCls} num text-center text-lg tracking-[0.3em]`} />
              <div className="flex gap-2">
                <button type="submit" disabled={busy || !code.trim()} className={`inline-flex items-center gap-2 rounded-md px-4 py-2 font-semibold disabled:opacity-60 ${mode === 'disable' ? 'bg-danger text-on-accent' : 'bg-accent text-on-accent'}`}>
                  {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}{mode === 'disable' ? t('mfa.disableOk') : t('mfa.newCodesOk')}
                </button>
                <button type="button" onClick={() => { setMode('view'); setCode(''); setError('') }} className={btnLine}>{t('common.cancel')}</button>
              </div>
            </form>
          )}
        </div>
      )}
      <span className="sr-only">{i18n.language}</span>
    </Drawer>
  )
}

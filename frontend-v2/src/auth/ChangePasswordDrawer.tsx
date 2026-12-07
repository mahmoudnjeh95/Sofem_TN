import { useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { useT } from '../i18n'
import { changePassword } from '../lib/api'
import { passwordOk } from '../lib/password'
import { Drawer } from '../components/Drawer'
import { PasswordInput, PasswordRules } from './PasswordFields'

const FORM = 'change-password-form'

/** Self-service password change (current password required). */
export function ChangePasswordDrawer({ open, onOpenChange, username = '' }: { open: boolean; onOpenChange: (o: boolean) => void; username?: string }) {
  const { t } = useT()
  const [current, setCurrent] = useState('')
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const ok = !!current && passwordOk(pw, username) && pw === confirm

  const reset = (o: boolean) => {
    if (!o) { setCurrent(''); setPw(''); setConfirm(''); setError(''); setDone(false) }
    onOpenChange(o)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ok || busy) return
    setBusy(true); setError('')
    try {
      await changePassword(current, pw)
      setDone(true); setCurrent(''); setPw(''); setConfirm('')
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer open={open} onOpenChange={reset} title={t('password.change')} width="max-w-md"
      footer={<>
        <button type="button" onClick={() => reset(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{done ? t('common.close') : t('common.cancel')}</button>
        {!done && (
          <button type="submit" form={FORM} disabled={!ok || busy} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">
            {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}{t('password.save')}
          </button>
        )}
      </>}>
      {done ? (
        <p role="status" className="anim-scale-in rounded-md bg-success-bg px-3 py-2 text-success">{t('password.changed')}</p>
      ) : (
        <form id={FORM} onSubmit={submit} noValidate className="space-y-4">
          {error && <p role="alert" className="anim-shake rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{error}</p>}
          <PasswordInput id="cp-current" label={t('password.current')} value={current} onChange={setCurrent} autoComplete="current-password" />
          <PasswordInput id="cp-new" label={t('password.new')} value={pw} onChange={setPw} autoComplete="new-password" describedBy="cp-rules" />
          <PasswordRules id="cp-rules" password={pw} username={username} />
          <div>
            <PasswordInput id="cp-confirm" label={t('password.confirm')} value={confirm} onChange={setConfirm} autoComplete="new-password" />
            {confirm && confirm !== pw && <p className="mt-1 text-xs text-danger">{t('password.mismatch')}</p>}
          </div>
        </form>
      )}
    </Drawer>
  )
}

import { ShieldAlert } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useT } from '../i18n'
import { fmtDate } from '../lib/format'

import { MFA_STATUS_KEY, mfaStatus } from './mfaApi'

/** During the grace period: a role that must use MFA signs in normally and is reminded, until it enrols. */
export function MfaReminder({ onSetup }: { onSetup: () => void }) {
  const { t } = useT()
  const q = useQuery({ queryKey: MFA_STATUS_KEY, queryFn: mfaStatus, retry: false, staleTime: 5 * 60_000 })
  const s = q.data
  if (!s || !s.required || s.enabled || !s.in_grace) return null
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-md bg-warning-bg px-4 py-3 text-warning">
      <ShieldAlert size={18} aria-hidden />
      <span className="font-medium">{t('mfa.reminder', { date: s.grace_until ? fmtDate(s.grace_until) : '' })}</span>
      <button type="button" onClick={onSetup} className="ms-auto rounded-md border border-warning px-3 py-1 text-sm font-semibold hover:bg-surface">{t('mfa.setupNow')}</button>
    </div>
  )
}

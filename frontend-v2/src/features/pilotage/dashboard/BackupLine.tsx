import { useQuery } from '@tanstack/react-query'
import { DatabaseBackup } from 'lucide-react'
import { useT } from '../../../i18n'
import { api } from '../../../lib/api'
import { fmtDate } from '../../../lib/format'

type Status = { faite_le: string | null; en_retard: boolean }

/** Last nightly backup proven to restore. On the home page (`onlyLate`) it speaks up only when it is too old. */
export function BackupLine({ onlyLate }: { onlyLate?: boolean }) {
  const { t } = useT()
  const { data } = useQuery({ queryKey: ['backup-status'], queryFn: () => api<Status>('/api/admin/backups/status'), retry: false })
  if (!data || (onlyLate && !data.en_retard)) return null
  const text = !data.faite_le ? t('backup.unknown') : t(data.en_retard ? 'backup.late' : 'backup.ok', { date: fmtDate(data.faite_le) })
  return (
    <p role={data.en_retard ? 'alert' : undefined} className={`flex items-center gap-2 rounded-xl px-4 py-3 ${data.en_retard ? 'bg-danger-bg text-danger' : 'border border-line bg-surface text-muted'}`}>
      <DatabaseBackup size={18} aria-hidden className="shrink-0" />{text}
    </p>
  )
}

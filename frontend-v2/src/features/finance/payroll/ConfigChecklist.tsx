import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Circle } from 'lucide-react'
import { useT } from '../../../i18n'
import { api } from '../../../lib/api'

export type ConfigItem = { code: string; ok: boolean; libelle: string; lien: string; detail?: string | null; bloquant: boolean }
type ConfigResp = { date: string; complet: boolean; manquants: number; items: ConfigItem[] }

/** "Configuration de la paie" (user decision 3): what is still missing before validated slips, attestations and
 *  transfer orders can be printed, each item linked to the screen where it is filled in. */
export function ConfigChecklist({ open = false }: { open?: boolean }) {
  const { t } = useT()
  const q = useQuery({ queryKey: ['paie', 'configuration'], queryFn: () => api<ConfigResp>('/api/paie/configuration') })
  const d = q.data
  if (!d) return null
  const todo = d.items.filter((i) => !i.ok)
  const label = (i: ConfigItem) => (i.code.startsWith('smig_') ? i.libelle : t(`pay.cfg.${i.code}`, { defaultValue: i.libelle }))
  return (
    <details open={open || undefined} className={`mb-4 rounded-md border border-line px-3 py-2 text-sm ${todo.length ? 'bg-warning-bg' : 'bg-success-bg'}`} data-testid="pay-config">
      <summary className={`cursor-pointer font-semibold ${todo.length ? 'text-warning' : 'text-success'}`}>
        {todo.length ? <AlertTriangle size={14} className="mr-1 inline" aria-hidden /> : <CheckCircle2 size={14} className="mr-1 inline" aria-hidden />}
        {todo.length ? t('pay.cfg.todo', { n: todo.length }) : t('pay.cfg.done')}
      </summary>
      <ul className="mt-2 space-y-1">
        {d.items.map((i) => (
          <li key={i.code} className="flex items-start gap-2">
            {i.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-success" aria-label={t('pay.cfg.ok')} />
              : i.bloquant ? <AlertTriangle size={14} className="mt-0.5 shrink-0 text-danger" aria-label={t('pay.cfg.missing')} />
                : <Circle size={14} className="mt-0.5 shrink-0 text-warning" aria-label={t('pay.cfg.advice')} />}
            <span className={i.ok ? 'text-muted' : 'text-fg'}>
              {i.ok ? label(i) : <Link to={i.lien} className="underline hover:text-accent">{label(i)}</Link>}
              {!i.ok && i.detail && <span className="block text-xs text-muted">{i.detail}</span>}
            </span>
          </li>
        ))}
      </ul>
      {todo.some((i) => i.bloquant) && <p className="mt-2 text-xs text-muted">{t('pay.cfg.hint')}</p>}
    </details>
  )
}

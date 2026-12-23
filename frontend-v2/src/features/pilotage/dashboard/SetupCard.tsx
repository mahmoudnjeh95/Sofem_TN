import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertTriangle, ChevronRight } from 'lucide-react'
import { useT } from '../../../i18n'
import { api } from '../../../lib/api'

/** For the administrator: what is still missing on this installation. Gone once everything is filled in. */
export function SetupCard() {
  const { t } = useT()
  const setup = useQuery({ queryKey: ['settings', 'setup'], queryFn: () => api<{ email: boolean; matricule: boolean }>('/api/settings/setup'), retry: false })
  const params = useQuery({ queryKey: ['parametres-financiers', 'setup'], queryFn: () => api<{ a_confirmer?: string[] }>('/api/parametres-financiers'), retry: false })
  const unconfirmed = params.data?.a_confirmer?.length ?? 0
  const items = [
    setup.data && !setup.data.email && { id: 'email', to: '/admin/settings', text: t('setup.email') },
    setup.data && !setup.data.matricule && { id: 'matricule', to: '/admin/settings', text: t('setup.matricule') },
    unconfirmed > 0 && { id: 'params', to: '/finance/parameters', text: t('setup.params', { count: unconfirmed }) },
  ].filter((i): i is { id: string; to: string; text: string } => !!i)
  if (!items.length) return null
  return (
    <section aria-label={t('setup.title')} className="rounded-xl border border-warning bg-surface">
      <h2 className="flex items-center gap-2 border-b border-line px-5 py-3 text-base font-semibold"><AlertTriangle size={16} aria-hidden className="text-warning" />{t('setup.title')}</h2>
      <ul className="divide-y divide-line">
        {items.map((i) => (
          <li key={i.id}>
            <Link to={i.to} className="group flex items-center gap-3 px-5 py-2.5 hover:bg-surface-2">
              <span className="min-w-0 flex-1">{i.text}</span>
              <ChevronRight size={16} aria-hidden className="text-muted group-hover:text-accent" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

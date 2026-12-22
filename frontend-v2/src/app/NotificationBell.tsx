import * as Popover from '@radix-ui/react-popover'
import { useQuery } from '@tanstack/react-query'
import { Bell } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useT } from '../i18n'
import { api } from '../lib/api'
import { mayCall } from '../auth/roles'
import { notifLink, useNotifText, type Notifs } from '../features/pilotage/my-space/notifications'
import { nKey, useNotifRead } from '../features/pilotage/my-space/useNotifRead'

/** Late orders and stock-outs are seen while working elsewhere: unread count in the top bar. */
export function NotificationBell({ role }: { role?: string }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const allowed = mayCall('notifications', role)
  const q = useQuery({ queryKey: ['me', 'notifications'], enabled: allowed, queryFn: () => api<Notifs>('/api/notifications'), refetchInterval: 5 * 60_000, retry: false })
  const { isRead, markRead } = useNotifRead(allowed)
  const text = useNotifText()
  if (!allowed) return null
  const unread = (q.data?.items ?? []).filter((n) => !isRead(nKey(n)))
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" aria-label={t('bell.label', { n: unread.length })} className="relative rounded-md border border-line p-2 text-muted hover:text-fg">
          <Bell size={18} aria-hidden />
          {unread.length > 0 && <span aria-hidden className="absolute -end-1.5 -top-1.5 min-w-5 rounded-full bg-danger px-1 text-center text-xs font-bold text-bg">{unread.length > 99 ? '99+' : unread.length}</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} className="anim-scale-in z-50 w-[min(22rem,92vw)] rounded-xl border border-line bg-surface-2 p-2 text-fg shadow-2xl">
          {unread.length === 0 ? <p className="px-3 py-4 text-center text-muted">{t('bell.none')}</p> : (
            <ul className="max-h-80 overflow-auto">
              {unread.slice(0, 20).map((n) => {
                const { title, detail } = text(n)
                return (
                  <li key={nKey(n)}>
                    <Link to={notifLink(n)} onClick={() => { markRead([nKey(n)]); setOpen(false) }} className="block rounded-md px-3 py-2 hover:bg-surface-3">
                      <span className="block font-medium">{title}</span>
                      {detail && <span className="block text-sm text-muted">{detail}</span>}
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
          <div className="border-t border-line pt-1">
            <Link to="/my-space" onClick={() => setOpen(false)} className="block rounded-md px-3 py-2 text-center text-sm font-semibold text-accent hover:bg-surface-3">{t('bell.all')}</Link>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

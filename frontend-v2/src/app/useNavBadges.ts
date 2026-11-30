import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { NavEntry, NavItem } from './nav'

/** Kinds of "to do" counts a page can show in the menu. */
export type BadgeKind = 'approvals'

/**
 * Counts shown on menu rows and workspace tabs. A workspace shows the sum of its tabs.
 * Polled every minute; the key sits under ['approvals'] so approving or rejecting refreshes it at once.
 * A failed count shows nothing rather than an error: the menu must never break.
 */
export function useNavBadges(): (i: NavItem | NavEntry) => number {
  const { data } = useQuery({
    queryKey: ['approvals', 'pending-count'],
    queryFn: () => api<{ count: number }>('/api/approvals/pending-count'),
    refetchInterval: 60_000,
    retry: false,
  })
  const counts: Record<BadgeKind, number> = { approvals: Number(data?.count) || 0 }
  const own = (i: NavItem) => (i.badge ? counts[i.badge] : 0)
  return (i) => ('tabs' in i && i.tabs ? i.tabs.reduce((n, tab) => n + own(tab), 0) : own(i))
}

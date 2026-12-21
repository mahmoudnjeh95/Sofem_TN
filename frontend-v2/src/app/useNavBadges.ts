import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { mayCall } from '../auth/roles'
import type { FactureStats } from '../features/factures/facturesApi'
import type { NavEntry, NavItem } from './nav'

/** Kinds of "to do" counts a page can show in the menu. */
export type BadgeKind = 'approvals' | 'overdueInvoices' | 'lowStock' | 'lateWorkOrders' | 'openNonConformities' | 'productsToComplete' | 'failedJobs'


/** Total count, and the count per kind (for the accessible name). */
export type Badge = { n: number; parts: [BadgeKind, number][] }

/**
 * Counts shown on menu rows and workspace tabs. A workspace shows the sum of its tabs.
 * Polled every minute, and keyed like the pages that change them so a save refreshes them at once:
 * ['approvals', …] for approvals, ['factures-stats'] (shared with the invoices page) for overdue invoices,
 * ['inventory', …] for materials below their minimum, ['of', …] for late work orders, ['qualite', …] for open
 * non-conformities, ['produits', …] for products created from an order whose sheet is still to complete.
 * A failed count shows nothing rather than an error: the menu must never break.
 */
export function useNavBadges(role: string): (i: NavItem | NavEntry) => Badge {
  const counts = useBadgeCounts(role)
  return (i) => {
    const parts = (('tabs' in i && i.tabs) || [i]).flatMap((p): [BadgeKind, number][] => (p.badge && counts[p.badge] > 0 ? [[p.badge, counts[p.badge]]] : []))
    return { n: parts.reduce((s, [, c]) => s + c, 0), parts }
  }
}

/** The raw "to do" counts behind the badges (also listed on the dashboard), plus draft invoices. Same queries, so no extra requests. */
export function useBadgeCounts(role: string): Record<BadgeKind | 'draftInvoices', number> {
  const approvals = useQuery({
    queryKey: ['approvals', 'pending-count'],
    queryFn: () => api<{ count: number }>('/api/approvals/pending-count'),
    refetchInterval: 60_000,
    retry: false,
    enabled: mayCall('approvals', role),
  })
  const invoices = useQuery({
    queryKey: ['factures-stats'],
    queryFn: () => api<FactureStats>('/api/factures/stats'),
    refetchInterval: 60_000,
    retry: false,
    enabled: mayCall('invoiceStats', role),
  })
  const workOrders = useQuery({
    queryKey: ['of', 'late-count'],
    queryFn: () => api<{ count: number }>('/api/of/late-count'),
    refetchInterval: 60_000,
    retry: false,
    enabled: mayCall('lateWorkOrders', role),
  })
  const quality = useQuery({
    queryKey: ['qualite', 'nc', 'open-count'],
    queryFn: () => api<{ count: number }>('/api/qualite/nc/open-count'),
    refetchInterval: 60_000,
    retry: false,
    enabled: mayCall('openNonConformities', role),
  })
  const stock = useQuery({
    queryKey: ['inventory', 'low-stock-count'],
    queryFn: () => api<{ count: number }>('/api/inventory/low-stock-count'),
    refetchInterval: 60_000,
    retry: false,
    enabled: mayCall('lowStock', role),
  })
  const products = useQuery({
    queryKey: ['produits', 'to-complete-count'],
    queryFn: () => api<{ count: number }>('/api/produits/a-completer/count'),
    refetchInterval: 60_000,
    retry: false,
    enabled: mayCall('productsToComplete', role),
  })
  const jobs = useQuery({
    queryKey: ['admin-jobs', 'failed-count'],
    queryFn: () => api<{ stats: { counts: { failed: number } } }>('/api/admin/jobs', { params: { status: 'failed', limit: 1 } }),
    refetchInterval: 60_000,
    retry: false,
    enabled: mayCall('failedJobs', role),
  })
  return {
    failedJobs: Number(jobs.data?.stats?.counts?.failed) || 0,
    approvals: Number(approvals.data?.count) || 0,
    draftInvoices: Number(invoices.data?.brouillon) || 0,
    overdueInvoices: Number(invoices.data?.en_retard) || 0,
    lowStock: Number(stock.data?.count) || 0,
    lateWorkOrders: Number(workOrders.data?.count) || 0,
    openNonConformities: Number(quality.data?.count) || 0,
    productsToComplete: Number(products.data?.count) || 0,
  }
}

/** Accessible name for a row or tab with a count: "Comptes clients (2 factures en retard)". */
export const badgeLabel = (label: string, b: Badge, t: (k: string, o: { n: number }) => string) =>
  b.n > 0 ? `${label} (${b.parts.map(([k, n]) => t(`nav.badge.${k}`, { n })).join(', ')})` : undefined

/** Counts of several rows added up kind by kind (folded group header). */
export function sumBadges(list: Badge[]): Badge {
  const by = new Map<BadgeKind, number>()
  for (const b of list) for (const [k, c] of b.parts) by.set(k, (by.get(k) ?? 0) + c)
  const parts = [...by.entries()]
  return { n: parts.reduce((s, [, c]) => s + c, 0), parts }
}

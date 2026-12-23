import { useQueries } from '@tanstack/react-query'
import { api, ApiError } from '../../../lib/api'
import { mapRows, type CalEvent, type CalType } from './calendarLogic'

type Source = { type: CalType; path: string; params?: Record<string, number>; roles?: string[] }

/**
 * One list per event type. Roles mirror the backend decorators, so a role that the API would refuse is
 * never asked (the achats lists, OF and BR/BC/DA reads are open to every signed-in role). There is no date filter in the API: each list is read as its 500 newest rows.
 */
export const SOURCES: Source[] = [
  { type: 'of', path: '/api/of', params: { limit: 500 } },
  { type: 'da', path: '/api/achats/da', params: { limit: 500 } },
  { type: 'bc', path: '/api/achats/bc', params: { limit: 500 } },
  { type: 'br', path: '/api/achats/br', params: { limit: 500 } },
  { type: 'qc', path: '/api/qualite/controles', roles: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'QUALITY_MANAGER', 'CHEF_ATELIER'] },
  { type: 'maint', path: '/api/maintenance', roles: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER'] },
  { type: 'slot', path: '/api/planning', roles: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER'] },
]

const allowed = (s: Source, role: string) => !s.roles || s.roles.includes(role)

/** ready: data shown. restricted: the role is not allowed (not requested). forbidden: refused by the API. */
export type SourceState = 'loading' | 'ready' | 'restricted' | 'forbidden' | 'error'

export function useCalendarEvents(role: string) {
  const queries = useQueries({
    queries: SOURCES.map((s) => ({
      queryKey: ['calendar', s.type],
      queryFn: () => api<unknown>(s.path, { params: s.params }),
      enabled: allowed(s, role),
    })),
  })

  const states = {} as Record<CalType, SourceState>
  SOURCES.forEach((s, i) => {
    const q = queries[i]
    states[s.type] = !allowed(s, role) ? 'restricted'
      : q.isError ? (q.error instanceof ApiError && q.error.status === 403 ? 'forbidden' : 'error')
      : q.isPending ? 'loading' : 'ready'
  })

  const events: CalEvent[] = SOURCES.flatMap((s, i) => (queries[i].isSuccess ? mapRows(s.type, queries[i].data) : []))

  const retry = () => queries.forEach((q) => { if (q.isError) void q.refetch() })

  return { events, states, retry }
}

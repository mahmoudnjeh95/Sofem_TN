import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { api } from '../../../lib/api'
import { money } from '../../../lib/format'

export const card = 'rounded-xl border border-line bg-surface p-4'

/** Series colours (CSS tokens, legible on both themes). Charts always add a legend + tooltip: never colour alone. */
export const SERIES = ['var(--color-accent)', 'var(--color-info)', 'var(--color-success)', 'var(--color-warning)', 'var(--color-danger)']

export const axisTick = { fill: 'var(--color-muted)', fontSize: 12 }

export const gridStroke = 'var(--color-line)'

export const tipStyle = { background: 'var(--color-surface)', border: '1px solid var(--color-line)', color: 'var(--color-fg)', borderRadius: 8 }

export const legendStyle = { color: 'var(--color-fg)', fontSize: 12 }

export const num = (v: unknown): number => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}

export const dayOf = (s?: string | null) => (s ?? '').slice(0, 10)

/** Number / money / percent formatters bound to the active language. */
export function useFmt() {
  const { i18n } = useT()
  const lang = i18n.language
  const loc = lang === 'en' ? 'en-GB' : 'fr-FR'
  const n = (v: unknown, d = 2) => new Intl.NumberFormat(loc, { maximumFractionDigits: d }).format(num(v))
  return { n, m: (v: unknown) => money(num(v), 'TND', lang), pct: (v: unknown, d = 1) => `${n(v, d)} %`, signed: (v: number) => `${v > 0 ? '+' : ''}${n(v, 1)}` }
}

/** GET /api/analytics<path> as a query. `key` identifies it in the cache. */
export function useAna<T>(path: string, key: unknown[] = [], enabled = true): UseQueryResult<T> {
  return useQuery({ queryKey: ['analytics', path, ...key], queryFn: () => api<T>(`/api/analytics${path}`), enabled })
}

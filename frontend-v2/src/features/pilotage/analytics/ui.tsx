import type { ReactNode } from 'react'
import { ResponsiveContainer } from 'recharts'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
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

/** Loading / error / content for one analytics query. */
export function Load<T>({ q, children }: { q: UseQueryResult<T>; children: (d: T) => ReactNode }) {
  const { t } = useT()
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />
  if (q.isLoading || q.data === undefined) return <p className="text-muted">{t('common.loading')}</p>
  return <>{children(q.data)}</>
}

const TONE = { danger: 'text-danger', success: 'text-success', warning: 'text-warning' }
export function Kpi({ id, label, value, sub, tone }: { id: string; label: string; value: ReactNode; sub?: ReactNode; tone?: 'danger' | 'success' | 'warning' }) {
  return (
    <div className={card}>
      <p className="text-sm text-muted">{label}</p>
      <p data-testid={`kpi-${id}`} className={`num mt-1 text-xl font-semibold ${tone ? TONE[tone] : ''}`}>{value}</p>
      {sub && <p className="num mt-0.5 text-sm text-muted">{sub}</p>}
    </div>
  )
}

export const KpiGrid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{children}</div>

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className={card}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2>{actions}</div>
      {children}
    </section>
  )
}

/** Chart frame: an accessible name, and an empty state. Pair every chart with its table or a legend. */
export function ChartBox({ label, empty, children, height = 'h-60' }: { label: string; empty?: boolean; children: React.ReactElement; height?: string }) {
  const { t } = useT()
  if (empty) return <p className="text-muted">{t('ana.noData')}</p>
  return <div role="img" aria-label={label} className={height}><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>
}

/** Day-count / scope selector backed by a SmartSelect. */
export function PeriodSelect({ value, onChange, label, days = [7, 30, 90, 365] }: { value: string; onChange: (v: string) => void; label: string; days?: number[] }) {
  const { t } = useT()
  return (
    <div className="w-44">
      <SmartSelect ariaLabel={label} placeholder={label} value={value} onChange={(v) => onChange(String(v ?? value))} options={days.map((d) => ({ value: String(d), label: t('common.days', { n: d }) }))} />
    </div>
  )
}

/** Month-over-month delta, always signed text + arrow. `lowerIsBetter` flips the colour. */
export function Delta({ v, unit = '%', lowerIsBetter = false }: { v: number | null | undefined; unit?: string; lowerIsBetter?: boolean }) {
  const { signed } = useFmt()
  if (v === null || v === undefined) return <span className="text-muted">—</span>
  const good = lowerIsBetter ? v < 0 : v > 0
  const cls = v === 0 ? 'text-muted' : good ? 'text-success' : 'text-danger'
  return <span className={`num font-semibold ${cls}`}>{v > 0 ? '▲' : v < 0 ? '▼' : '■'} {signed(v)} {unit}</span>
}

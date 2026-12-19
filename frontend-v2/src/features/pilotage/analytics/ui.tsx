import type { ReactNode } from 'react'
import { ResponsiveContainer } from 'recharts'
import type { UseQueryResult } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { QueryError } from '../../../components/QueryState'
import { ChartCaption } from '../../../components/ChartCaption'
import { SmartSelect } from '../../../components/smart-select'
import { Amount } from '../../../components/Stat'
import { isZeroText } from '../../../lib/format'
import { card, useFmt } from './chartKit'

/** Loading / error / content for one analytics query. */
export function Load<T>({ q, children }: { q: UseQueryResult<T>; children: (d: T) => ReactNode }) {
  const { t } = useT()
  if (q.error) return <QueryError error={q.error} onRetry={() => void q.refetch()} />
  if (q.isLoading || q.data === undefined) return <p className="text-muted">{t('common.loading')}</p>
  return <>{children(q.data)}</>
}

const TONE = { danger: 'text-danger', success: 'text-success', warning: 'text-warning' }

/** One figure tile, in the same style as the dashboard's (components/Stat): text values get a smaller unit. */
export function Kpi({ id, label, value, sub, tone }: { id: string; label: string; value: ReactNode; sub?: ReactNode; tone?: 'danger' | 'success' | 'warning' }) {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : null
  const color = text != null && isZeroText(text) ? 'text-muted' : tone ? TONE[tone] : ''
  return (
    <div className="min-w-0 bg-surface p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd data-testid={`kpi-${id}`} className={`num mt-1 text-lg leading-tight font-semibold break-words sm:text-xl ${color}`}>{text != null ? <Amount text={text} /> : value}</dd>
      {sub && <p className="mt-0.5 text-sm text-muted tabular-nums">{sub}</p>}
    </div>
  )
}

export const KpiGrid = ({ children }: { children: ReactNode }) => <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-4">{children}</dl>

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className={card}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2>{actions}</div>
      {children}
    </section>
  )
}

/** Chart frame: an accessible name, an empty state, and `read`: how to read it (axes, bars, curve, points). Pair every chart with a legend. */
export function ChartBox({ label, empty, children, height = 'h-60', read }: { label: string; empty?: boolean; children: React.ReactElement; height?: string; read?: string }) {
  const { t } = useT()
  if (empty) return <p className="text-muted">{t('ana.noData')}</p>
  return <><div role="img" dir="ltr" aria-label={label} className={height}><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>{read && <ChartCaption>{read}</ChartCaption>}</>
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

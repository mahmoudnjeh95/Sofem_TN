import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { TrendingDown, TrendingUp } from 'lucide-react'
import { CountUp } from './CountUp'
import { isZeroText } from '../lib/format'

/** "12 500,000 TND" → ["12 500,000", "TND"]; "45 %" → ["45", "%"]; text without a unit → [text, '']. */
function splitUnit(text: string): [string, string] {
  const m = /^(.*?\d)[\s  ]*([A-Z]{3}|%|[a-zA-Z]{1,4})$/.exec(text.trim())
  return m ? [m[1], m[2]] : [text, '']
}

/** A formatted amount with its unit drawn smaller and lighter, so the figure reads first. */
export function Amount({ text, className = '' }: { text: string; className?: string }) {
  const [n, unit] = splitUnit(text)
  return (
    // The figure never breaks, but on a narrow tile the unit may drop below it instead of being cut off.
    <span className={`num ${className}`} style={{ whiteSpace: 'normal' }}>
      <span className="whitespace-nowrap">{n}</span>
      {unit && <>{' '}<span className="whitespace-nowrap text-[0.68em] font-medium text-muted">{unit}</span></>}
    </span>
  )
}

/** Row of figure tiles: 2 per row on phones, `cols` from `lg` up. Tiles share hairline separators. */
export function StatGrid({ cols = 4, label, className = '', children }: { cols?: 2 | 3 | 4 | 5 | 6; label?: string; className?: string; children: ReactNode }) {
  const lg = { 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4', 5: 'lg:grid-cols-5', 6: 'lg:grid-cols-6' }[cols]
  // Middle widths only where the tiles fill whole rows (3 → 3, 4 → 4, 6 → 3 + 3); 5 stays two by two until lg.
  const md = { 2: '', 3: 'md:grid-cols-3', 4: 'md:grid-cols-4', 5: '', 6: 'md:grid-cols-3' }[cols]
  // Two by two, an odd last tile spans the row instead of leaving an empty grey cell.
  const odd = md ? 'max-md:[&>*:last-child:nth-child(odd)]:col-span-2' : 'max-lg:[&>*:last-child:nth-child(odd)]:col-span-2'
  const grid = <dl className={`grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line ${odd} ${md} ${lg} ${label ? '' : className}`}>{children}</dl>
  // A labelled row is a named region, so assistive tech (and tests) can jump to it.
  return label ? <section aria-label={label} className={className}>{grid}</section> : grid
}

const TONE = { danger: 'text-danger', warning: 'text-warning', success: 'text-success', accent: 'text-accent', info: 'text-info' }
export type StatTone = keyof typeof TONE

/**
 * One figure tile. `value`: a number (counts up, formatted by `format`) or ready-made text/content.
 * A zero is drawn muted so real figures stand out. `trend`: change against a reference, in percent.
 * The figure shrinks on phones so long amounts never overflow the tile.
 */
export function Stat({ label, value, format, to, tone, trend, trendLabel, hint, active, testId }: {
  label: string
  value: number | string | null | undefined
  format?: (n: number) => string
  to?: string
  tone?: StatTone
  trend?: number | null
  trendLabel?: string
  hint?: ReactNode
  active?: boolean
  testId?: string
}) {
  const isNum = typeof value === 'number'
  const zero = isNum ? Math.abs(value) < 0.0005 : typeof value === 'string' && isZeroText(value)
  const color = zero ? 'text-muted' : tone ? TONE[tone] : ''
  const body = (
    <>
      <dt className="text-sm text-muted">{label}</dt>
      <dd data-testid={testId} className={`mt-1 text-lg leading-tight font-semibold break-words sm:text-2xl ${color}`}>
        {value == null || value === ''
          ? <span className="num text-muted">—</span>
          : isNum
            ? <CountUp value={value} format={format} render={(s) => <Amount text={s} />} />
            : <Amount text={String(value)} />}
      </dd>
      {trend != null && Number.isFinite(trend) && <Trend v={trend} label={trendLabel} />}
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </>
  )
  return (
    <div className={`min-w-0 p-4 transition-colors ${active ? 'bg-surface-2' : 'bg-surface'} ${to ? 'hover:bg-surface-2' : ''}`}>
      {to ? <Link to={to} className="block rounded-sm hover:text-accent">{body}</Link> : body}
    </div>
  )
}

/** Signed change with an arrow, always text + colour. */
export function Trend({ v, label, lowerIsBetter = false }: { v: number; label?: string; lowerIsBetter?: boolean }) {
  const r = Math.round(v * 10) / 10
  const good = lowerIsBetter ? r < 0 : r > 0
  const cls = r === 0 ? 'bg-surface-3 text-muted' : good ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'
  const Icon = r < 0 ? TrendingDown : TrendingUp
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
      <span className={`num inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-semibold ${cls}`}>
        <Icon size={12} aria-hidden />{r > 0 ? '+' : ''}{r.toLocaleString()} %
      </span>
      {label}
    </p>
  )
}

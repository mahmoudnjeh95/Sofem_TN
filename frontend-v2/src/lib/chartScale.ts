/** Round axis ticks for money charts: 0, 100 k, 200 k… instead of the uneven steps a chart library
 *  picks from the data (85 k, 170 k, 255 k…), and amounts that say their unit. */

/** Ticks from 0 to the first round value at or above `max`, about `count` steps, each 1, 2, 2.5 or 5 × 10ⁿ. */
export function niceTicks(max: number, count = 4): number[] {
  if (!Number.isFinite(max) || max <= 0) return [0]
  const raw = max / count
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw * (1 - 1e-9))!
  const ticks: number[] = []
  for (let i = 0; i * step <= max + step * (1 - 1e-9); i++) ticks.push(Math.round(i * step * 1e6) / 1e6)
  return ticks
}

/** "300 k TND", "1,5 M TND" (French) / "300K TND" (English): short enough for an axis. */
export function compactMoney(v: number, lang: string): string {
  const loc = lang === 'en' ? 'en-GB' : 'fr-FR'
  return `${new Intl.NumberFormat(loc, { notation: 'compact', maximumFractionDigits: 1 }).format(v)} TND`
}

/** Props for the value axis of a money chart whose values are all ≥ 0: round ticks and amounts with
 *  their unit. With a negative value, or nothing above 0, it leaves the ticks to the chart and only
 *  formats them. */
export function moneyAxis(values: number[], lang: string) {
  const tickFormatter = (v: number) => (v === 0 ? '0' : compactMoney(v, lang))
  const finite = values.filter(Number.isFinite)
  const max = Math.max(0, ...finite)
  if (finite.some((v) => v < 0) || max === 0) return { tickFormatter, width: 72 }
  const ticks = niceTicks(max)
  return { ticks, domain: [0, ticks[ticks.length - 1]] as [number, number], tickFormatter, width: 72 }
}


/** Axis titles: every chart names what its axes measure (and in which unit). Spread after the other axis props.
 *  `axisX` sits under the horizontal axis, `axisY` beside the vertical one (`right` for a second value axis). */
const axisLabelStyle = { fill: 'var(--color-muted)', fontSize: 12, fontWeight: 600 } as const
export const axisX = (text: string) => ({ height: 54, label: { value: text, position: 'insideBottom' as const, offset: 0, ...axisLabelStyle } })
export const axisY = (text: string, width = 96, right = false) => ({
  width,
  label: { value: text, angle: right ? 90 : -90, position: (right ? 'insideRight' : 'insideLeft') as 'insideRight' | 'insideLeft', style: { textAnchor: 'middle' as const }, ...axisLabelStyle },
})

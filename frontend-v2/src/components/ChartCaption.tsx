import type { ReactNode } from 'react'
import { useT } from '../i18n'

/** One sentence under a chart saying how to read it: what the axes, bars, curve, points or bubbles stand for. */
export function ChartCaption({ children }: { children: ReactNode }) {
  const { t } = useT()
  return <p className="mt-2 text-sm text-muted"><span className="font-semibold text-fg">{t('chart.read')}</span> {children}</p>
}

/** A colour key for charts whose bars take their colour from the data (steps, age buckets): a swatch and a name each. */
export function ChartKey({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm">
      {items.map((i) => <li key={i.label} className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-3 rounded-sm" style={{ background: i.color }} />{i.label}</li>)}
    </ul>
  )
}

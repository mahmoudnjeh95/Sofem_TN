import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useT } from '../../../i18n'

/** What a clicked bubble or block stands for: its name, the figures behind it, how they map to the chart, and where to act. */
export function DetailPanel({ title, rows, explains, links, onClose }: {
  title: string; rows: [string, ReactNode][]; explains: string
  links: { to: string; label: string }[]; onClose: () => void
}) {
  const { t } = useT()
  return (
    <aside aria-live="polite" className="mt-3 rounded-xl border border-accent bg-surface-2 p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg font-semibold">{title}</h3>
        <button type="button" onClick={onClose} className="rounded-md border border-line px-2 py-0.5 text-sm hover:bg-surface-3">{t('studio.detail.close')}</button>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-3">
        {rows.map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="num font-semibold">{v}</dd></div>)}
      </dl>
      <p className="mt-3 text-sm text-muted">{explains}</p>
      <p className="mt-3 flex flex-wrap gap-3 text-sm">{links.map((l) => <Link key={l.to} to={l.to} className="text-accent underline">{l.label}</Link>)}</p>
    </aside>
  )
}

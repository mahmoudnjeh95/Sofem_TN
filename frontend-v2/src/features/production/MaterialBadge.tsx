import { useT } from '../../i18n'
import type { MaterialState } from './materials'

const TONE = { PRET: 'bg-success-bg text-success', ATTENDU: 'bg-warning-bg text-warning', MANQUE: 'bg-danger-bg text-danger' }

/** Ready / on order / missing, and what is short. */
export function MaterialBadge({ m, detail }: { m: MaterialState | undefined; detail?: boolean }) {
  const { t, i18n } = useT()
  if (!m) return null
  const fmt = (n: number) => new Intl.NumberFormat(i18n.language === 'en' ? 'en-GB' : 'fr-FR', { maximumFractionDigits: 3 }).format(n)
  const list = m.manques.map((x) => t(x.attendu ? 'wo.mat.lineComing' : 'wo.mat.line', { nom: x.materiau_nom, n: fmt(x.manque), unite: x.unite ?? '' }))
  return (
    <span className={detail ? 'inline-flex flex-wrap items-center gap-2' : undefined}>
      <span title={list.join('\n') || undefined} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONE[m.etat]}`}>{t(`wo.mat.${m.etat}`)}</span>
      {detail && list.length > 0 && <span className="text-sm">{list.join(', ')}</span>}
    </span>
  )
}

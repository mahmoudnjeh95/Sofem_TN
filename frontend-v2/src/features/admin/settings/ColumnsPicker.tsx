import { ArrowLeft, ArrowRight, X, Plus } from 'lucide-react'
import { useT } from '../../../i18n'
import { INVOICE_COLUMNS, parseColumns } from './settingsSchema'

/** Choose and order the invoice table's columns (the designation always comes first). Value: "qte,pu,…". */
export function ColumnsPicker({ id, value, onChange, disabled }: { id?: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const { t } = useT()
  const cols = parseColumns(value)
  const set = (next: string[]) => onChange(next.join(','))
  const move = (i: number, d: -1 | 1) => {
    const next = [...cols]
    const j = i + d
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j], next[i]]
    set(next)
  }
  const missing = INVOICE_COLUMNS.filter((c) => !cols.includes(c))
  const chip = 'inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-1 text-sm'
  const icon = 'rounded p-0.5 text-muted hover:bg-surface-3 hover:text-fg disabled:opacity-40'
  return (
    <div id={id} className="space-y-2">
      <ol aria-label={t('set.cols.chosen')} className="flex flex-wrap gap-2">
        <li className={`${chip} font-medium text-muted`}>{t('set.col.designation')}</li>
        {cols.map((c, i) => (
          <li key={c} className={chip}>
            <button type="button" className={icon} disabled={disabled || i === 0} aria-label={t('set.cols.left', { col: t(`set.col.${c}`) })} onClick={() => move(i, -1)}><ArrowLeft size={14} aria-hidden /></button>
            <span>{t(`set.col.${c}`)}</span>
            <button type="button" className={icon} disabled={disabled || i === cols.length - 1} aria-label={t('set.cols.right', { col: t(`set.col.${c}`) })} onClick={() => move(i, 1)}><ArrowRight size={14} aria-hidden /></button>
            <button type="button" className={icon} disabled={disabled || cols.length <= 1} aria-label={t('set.cols.remove', { col: t(`set.col.${c}`) })} onClick={() => set(cols.filter((x) => x !== c))}><X size={14} aria-hidden /></button>
          </li>
        ))}
      </ol>
      {missing.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted">{t('set.cols.add')}</span>
          {missing.map((c) => (
            <button key={c} type="button" disabled={disabled} className="inline-flex items-center gap-1 rounded-md border border-dashed border-line px-2 py-1 text-sm text-muted hover:border-accent hover:text-fg disabled:opacity-60" onClick={() => set([...cols, c])}>
              <Plus size={14} aria-hidden />{t(`set.col.${c}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

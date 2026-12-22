import { useQuery } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { api } from '../../lib/api'
import { fmtDate } from '../../lib/format'

type Movement = { id: number; type: string; quantite: number | string; motif?: string | null; of_numero?: string | null; created_at: string }

/** The last movements of one item: why the quantity is what it is. */
export function MovementHistory({ materialId, unit }: { materialId: number; unit?: string }) {
  const { t } = useT()
  const q = useQuery({ queryKey: ['movements', materialId], queryFn: () => api<Movement[]>('/api/materiaux/mouvements', { params: { materiau_id: materialId, limit: 10 } }) })
  const rows = Array.isArray(q.data) ? q.data : []
  return (
    <section className="mt-5 border-t border-line pt-4" aria-label={t('mat.history')}>
      <h4 className="mb-2 font-semibold">{t('mat.history')}</h4>
      {q.isLoading ? <p className="text-sm text-muted">{t('common.loading')}</p>
        : q.error ? <p className="text-sm text-danger">{(q.error as Error).message}</p>
        : rows.length === 0 ? <p className="text-sm text-muted">{t('mat.historyNone')}</p> : (
          <ul className="text-sm">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 border-t border-line py-1.5 first:border-t-0">
                <span className="num text-muted">{fmtDate(r.created_at)}</span>
                <span className="font-medium">{t(`mat.move.${r.type}`, { defaultValue: r.type })}</span>
                <span className="num">{Number(r.quantite)} {unit}</span>
                <span className="text-muted">{[r.of_numero, r.motif].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}

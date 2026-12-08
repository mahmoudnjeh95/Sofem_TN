import { HistoryTimeline } from '../../components/HistoryTimeline'
import { useT } from '../../i18n'
import { getSession } from '../../lib/api'
import { fmtCode } from '../../lib/format'
import { useFAHistorique } from './achatsApi'

/** Roles allowed by GET /api/achats/fa/{id}/historique (ACH_ROLES in routes/achats_finance.py). */
const ROLES = new Set(['ADMIN', 'MANAGER', 'FINANCE'])

/** Everything that happened to a supplier invoice, newest first: receipts invoiced, payments, credit notes, creation. */
export function FAHistory({ id, fmt }: { id: number; fmt: (n: number | null | undefined) => string }) {
  const { t, i18n } = useT()
  const allowed = ROLES.has((getSession()?.role ?? '').toUpperCase())
  const { data, isLoading } = useFAHistorique(id, allowed)
  const tr = (key: string, code?: string | null) => (i18n.exists(key) ? t(key) : fmtCode(code))
  if (!allowed) return null
  return (
    <HistoryTimeline
      events={data}
      isLoading={isLoading}
      fmt={fmt}
      label={(e) => t(`pinv.event.${e.type}`)}
      status={(e) => (e.type === 'RECEPTION' ? tr(`status.br.${e.statut}`, e.statut) : tr(`status.venc.${e.statut}`, e.statut))}
      // Payments list their means ("Virement, Retenue à la source"); the creation shows the supplier's own number.
      detail={(e) => {
        if (!e.detail) return ''
        if (e.type === 'PAIEMENT') return e.detail.split(',').map((m) => tr(`spay.method.${m.trim()}`, m.trim())).join(', ')
        if (e.type === 'CREATION') return `${t('pinv.supplierNumber')} ${e.detail}`
        return e.detail
      }}
    />
  )
}

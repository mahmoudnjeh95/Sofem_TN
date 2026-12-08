import { HistoryTimeline } from '../../components/HistoryTimeline'
import { useT } from '../../i18n'
import { fmtCode } from '../../lib/format'
import { useFactureHistorique } from './facturesApi'

/** Everything that happened to an invoice, newest first: payments, credit notes, withholding, write-offs, creation. */
export function FactureHistory({ id, fmt }: { id: number; fmt: (n: number | null | undefined) => string }) {
  const { t, i18n } = useT()
  const { data, isLoading } = useFactureHistorique(id)
  return (
    <HistoryTimeline
      events={data}
      isLoading={isLoading}
      fmt={fmt}
      label={(e) => t(`invoices.event.${e.type}`)}
      // Withholding uses the certificate wording ("Certificat reçu"); the other events the payment statuses.
      status={(e) => {
        const key = `status.${e.type === 'RETENUE' ? 'vadj' : 'venc'}.${e.statut}`
        return i18n.exists(key) ? t(key) : fmtCode(e.statut)
      }}
      detail={(e) => (e.detail && e.type === 'ENCAISSEMENT' ? fmtCode(e.detail) : e.detail ?? '')}
    />
  )
}

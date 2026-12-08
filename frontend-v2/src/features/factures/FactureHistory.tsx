import { Banknote, BadgePercent, Eraser, FileMinus, FilePlus2, Landmark, Wallet, type LucideIcon } from 'lucide-react'
import { useT } from '../../i18n'
import { fmtCode, fmtDate } from '../../lib/format'
import { useFactureHistorique, type FactureEvent } from './facturesApi'

const ICON: Record<FactureEvent['type'], LucideIcon> = {
  CREATION: FilePlus2, ENCAISSEMENT: Wallet, CHEQUE: Landmark, ESPECES: Banknote, AVOIR: FileMinus, RETENUE: BadgePercent, ABANDON: Eraser,
}
const TONE: Record<FactureEvent['type'], string> = {
  CREATION: 'bg-surface-3 text-muted', ENCAISSEMENT: 'bg-success-bg text-success', CHEQUE: 'bg-success-bg text-success', ESPECES: 'bg-success-bg text-success',
  AVOIR: 'bg-warning-bg text-warning', RETENUE: 'bg-info-bg text-info', ABANDON: 'bg-danger-bg text-danger',
}
const VOID = new Set(['ANNULE', 'ANNULEE', 'REFUSE'])

/** Everything that happened to an invoice, newest first: payments, credit notes, withholding, write-offs, creation. */
export function FactureHistory({ id, fmt }: { id: number; fmt: (n: number | null | undefined) => string }) {
  const { t, i18n } = useT()
  const { data, isLoading } = useFactureHistorique(id)
  // Withholding uses the certificate wording ("Certificat reçu"); the other events the payment statuses.
  const statusText = (e: FactureEvent) => {
    const kind = e.type === 'RETENUE' ? 'vadj' : 'venc'
    const key = `status.${kind}.${e.statut}`
    return i18n.exists(key) ? t(key) : fmtCode(e.statut)
  }
  if (!isLoading && !data) return null
  return (
    <section aria-label={t('invoices.history')} className="mt-4 rounded-xl border border-line bg-surface p-5">
      <h2 className="mb-3 text-base font-semibold">{t('invoices.history')}</h2>
      {isLoading ? (
        <div className="space-y-2">{[0, 1].map((i) => <div key={i} className="skeleton h-10" />)}</div>
      ) : (
        <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-[15px] before:w-px before:bg-line">
          {data!.map((e, i) => {
            const Icon = ICON[e.type] ?? FilePlus2
            const voided = VOID.has(String(e.statut ?? ''))
            return (
              <li key={i} className="relative flex gap-3">
                <span className={`relative z-10 grid size-8 shrink-0 place-items-center rounded-full ring-4 ring-surface ${TONE[e.type] ?? TONE.CREATION}`}><Icon size={15} aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <p className={`font-medium ${voided ? 'text-muted line-through' : ''}`}>
                      {t(`invoices.event.${e.type}`)}
                      {e.numero && e.type !== 'CREATION' && <span className="num ml-2 text-sm text-muted">{e.numero}</span>}
                    </p>
                    {e.montant != null && e.type !== 'CREATION' && (
                      <span className={`num font-semibold ${voided ? 'text-muted line-through' : ''}`}>− {fmt(e.montant)}</span>
                    )}
                  </div>
                  <p className="text-sm text-muted">
                    <span className="num">{fmtDate(e.date ?? '', String(e.date ?? '').length > 10)}</span>
                    {e.detail && <> · {e.type === 'ENCAISSEMENT' ? fmtCode(e.detail) : e.detail}</>}
                    {e.statut && <> · {statusText(e)}</>}
                  </p>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

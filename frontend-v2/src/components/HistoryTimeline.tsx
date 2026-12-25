import { Banknote, BadgePercent, Eraser, FileMinus, FilePlus2, Landmark, PackageCheck, Pencil, Wallet, type LucideIcon } from 'lucide-react'
import { useT } from '../i18n'
import { fmtDate } from '../lib/format'

/** One line of a document's history, as the /historique routes return it. */
export type HistoryEvent = { type: string; date?: string | null; numero?: string | null; montant?: number | null; statut?: string | null; detail?: string | null }

const ICON: Record<string, LucideIcon> = {
  CREATION: FilePlus2, ENCAISSEMENT: Wallet, PAIEMENT: Wallet, CHEQUE: Landmark, ESPECES: Banknote, AVOIR: FileMinus,
  RETENUE: BadgePercent, ABANDON: Eraser, RECEPTION: PackageCheck, MODIFICATION: Pencil,
}
const TONE: Record<string, string> = {
  CREATION: 'bg-surface-3 text-muted', RECEPTION: 'bg-surface-3 text-muted',
  ENCAISSEMENT: 'bg-success-bg text-success', PAIEMENT: 'bg-success-bg text-success', CHEQUE: 'bg-success-bg text-success', ESPECES: 'bg-success-bg text-success',
  AVOIR: 'bg-warning-bg text-warning', RETENUE: 'bg-info-bg text-info', ABANDON: 'bg-danger-bg text-danger', MODIFICATION: 'bg-warning-bg text-warning',
}
const VOID = new Set(['ANNULE', 'ANNULEE', 'REFUSE', 'REJETE'])
/** Events that only mark a step: no number repeated, no amount taken off the balance. */
const MARKERS = new Set(['CREATION', 'RECEPTION'])

/**
 * Everything that happened to a document, newest first, as a vertical timeline.
 * Amounts are shown as "− amount" (they reduce what is owed); creation and receipts show none.
 */
export function HistoryTimeline({ events, isLoading, fmt, label, status, detail }: {
  events: HistoryEvent[] | undefined
  isLoading: boolean
  fmt: (n: number | null | undefined) => string
  label: (e: HistoryEvent) => string
  status: (e: HistoryEvent) => string
  detail?: (e: HistoryEvent) => string
}) {
  const { t } = useT()
  if (!isLoading && !Array.isArray(events)) return null
  return (
    <section aria-label={t('invoices.history')} className="mt-4 rounded-xl border border-line bg-surface p-5">
      <h2 className="mb-3 text-base font-semibold">{t('invoices.history')}</h2>
      {isLoading ? (
        <div className="space-y-2">{[0, 1].map((i) => <div key={i} className="skeleton h-10" />)}</div>
      ) : (
        <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:start-[15px] before:w-px before:bg-line">
          {events!.map((e, i) => {
            const Icon = ICON[e.type] ?? FilePlus2
            const voided = VOID.has(String(e.statut ?? ''))
            const extra = detail ? detail(e) : e.detail
            return (
              <li key={i} className="relative flex gap-3">
                <span className={`relative z-10 grid size-8 shrink-0 place-items-center rounded-full ring-4 ring-surface ${TONE[e.type] ?? TONE.CREATION}`}><Icon size={15} aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <p className={`font-medium ${voided ? 'text-muted line-through' : ''}`}>
                      {label(e)}
                      {e.numero && e.type !== 'CREATION' && <span className="num ms-2 text-sm text-muted">{e.numero}</span>}
                    </p>
                    {e.montant != null && !MARKERS.has(e.type) && (
                      <span className={`num font-semibold ${voided ? 'text-muted line-through' : ''}`}>− {fmt(e.montant)}</span>
                    )}
                  </div>
                  <p className="text-sm text-muted">
                    <span className="num">{fmtDate(e.date ?? '', String(e.date ?? '').length > 10)}</span>
                    {extra && <> · {extra}</>}
                    {e.statut && <> · {status(e)}</>}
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

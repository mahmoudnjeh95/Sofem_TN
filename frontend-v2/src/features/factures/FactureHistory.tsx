import { HistoryTimeline } from '../../components/HistoryTimeline'
import { useT } from '../../i18n'
import { fmtCode, fmtDate } from '../../lib/format'
import { previewPdf } from '../../lib/pdfViewer'
import { useFactureHistorique, useFactureVersions } from './facturesApi'

/** Everything that happened to an invoice, newest first: payments, credit notes, withholding, write-offs, creation. */
export function FactureHistory({ id, fmt }: { id: number; fmt: (n: number | null | undefined) => string }) {
  const { t, i18n } = useT()
  const { data, isLoading } = useFactureHistorique(id)
  const versions = useFactureVersions(id).data
  return (<>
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
    {Array.isArray(versions) && versions.length > 0 && (
      <section aria-label={t('invoices.versions')} className="mt-4 rounded-xl border border-line bg-surface p-5">
        <h2 className="mb-2 text-base font-semibold">{t('invoices.versions')}</h2>
        <ul className="divide-y divide-line">
          {versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span>{t('invoices.versionUntil', { date: fmtDate(v.created_at, true) })} <span className="text-sm text-muted">{[v.motif, v.par_nom].filter(Boolean).join(' · ')}</span></span>
              <span className="flex items-center gap-4"><span className="num">{fmt(v.montant_ttc)}</span>
                <button type="button" className="text-accent hover:underline" onClick={() => { previewPdf(`/api/factures/${id}/versions/${v.id}/pdf`, { title: t('invoices.versions') }).catch(() => {}) }}>{t('invoices.pdf')}</button></span>
            </li>
          ))}
        </ul>
      </section>
    )}
  </>)
}

import { useState } from 'react'
import { Printer } from 'lucide-react'
import { useT } from '../../i18n'
import { previewPdf } from '../../lib/pdfViewer'

export type PrintKind = 'devis' | 'commande' | 'facture' | 'bl'
/** Same cap as the server (backend/routes/pdf_bulk.py MAX_DOCS). */
export const BULK_PRINT_MAX = 50

/** "Print selected": merges the ticked documents into one PDF and shows it in the shared viewer. */
export function BulkPrintButton({ kind, ids, onError }: { kind: PrintKind; ids: number[]; onError: (message: string) => void }) {
  const { t } = useT()
  const [busy, setBusy] = useState(false)
  const tooMany = ids.length > BULK_PRINT_MAX
  const run = async () => {
    setBusy(true)
    try {
      await previewPdf('/api/documents/pdf-bulk', {
        body: { items: ids.map((id) => ({ kind, id })) },
        title: t('bulk.printTitle', { n: ids.length }),
        filename: 'documents.pdf',
      })
    } catch (e) { onError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <button type="button" disabled={ids.length === 0 || tooMany || busy} onClick={() => void run()}
      title={tooMany ? t('bulk.printMax', { max: BULK_PRINT_MAX }) : undefined}
      className="inline-flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-1.5 font-medium hover:border-accent disabled:opacity-50">
      <Printer size={14} aria-hidden />{t('bulk.print', { n: ids.length })}
    </button>
  )
}

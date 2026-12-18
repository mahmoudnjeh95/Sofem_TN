import * as Dialog from '@radix-ui/react-dialog'
import { Download, Printer, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useT } from '../i18n'
import { subscribePdf, type PdfDoc } from '../lib/pdfViewer'
import { PdfPages } from './PdfPages'

/** Phones and tablets: their browsers cannot print a PDF from inside the page (and iOS shows no PDF in an iframe). */
const isTouch = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches

/** One viewer for the whole app: every "PDF" / "Aperçu" button shows the document here first,
 *  so it can be checked before printing or downloading. Mounted once, in App. */
export function PdfViewerHost() {
  const { t } = useT()
  const [doc, setDoc] = useState<PdfDoc | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const frame = useRef<HTMLIFrameElement>(null)

  // The object URL is made when a document arrives and released when it is replaced or closed.
  useEffect(() => subscribePdf((d) => { setDoc(d); setUrl(URL.createObjectURL(d.blob)) }), [])
  useEffect(() => (url ? () => URL.revokeObjectURL(url) : undefined), [url])

  const close = () => { setDoc(null); setUrl(null) }
  const print = () => {
    if (!url) return
    // On a phone the PDF opens in the system viewer, which has Print and Share.
    if (isTouch()) { window.open(url, '_blank', 'noopener'); return }
    const w = frame.current?.contentWindow
    try {
      w?.focus()
      w?.print()
    } catch {
      window.open(url, '_blank', 'noopener')
    }
  }

  return (
    <Dialog.Root open={!!doc} onOpenChange={(o) => { if (!o) close() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/60" />
        <Dialog.Content aria-describedby={undefined} className="fixed inset-2 z-[70] flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl sm:inset-6">
          <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
            <Dialog.Title className="me-auto text-lg font-semibold">
              {doc?.title ?? t('pdf.title')}
              {doc?.draft && <span className="ms-3 rounded bg-warning-bg px-2 py-0.5 align-middle text-sm font-medium text-warning">{t('pdf.draftBadge')}</span>}
            </Dialog.Title>
            <button type="button" onClick={print} disabled={!url} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">
              <Printer size={16} aria-hidden />{t('pdf.print')}
            </button>
            {url && (
              <a href={url} download={doc?.filename ?? 'document.pdf'} className="inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent">
                <Download size={16} aria-hidden />{t('pdf.download')}
              </a>
            )}
            <Dialog.Close aria-label={t('drawer.close')} className="rounded-md p-2 text-muted hover:bg-surface-3 hover:text-fg"><X size={18} /></Dialog.Close>
          </header>
          {doc?.draft && <p className="border-b border-line bg-warning-bg px-4 py-2 text-sm text-warning">{t('pdf.draftHint')}</p>}
          <div className="relative min-h-0 flex-1 bg-surface-2">
            {doc && <PdfPages blob={doc.blob} title={doc.title} />}
            {/* Desktop printing only: the browser prints the PDF itself from this hidden frame. */}
            {url && !isTouch() && (
              <iframe ref={frame} title={t('pdf.print')} src={url} aria-hidden tabIndex={-1} className="pointer-events-none absolute bottom-0 start-0 h-px w-px border-0 opacity-0" />
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

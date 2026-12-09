import { useEffect, useRef, useState } from 'react'
import { useT } from '../i18n'

/**
 * Draws every page of a PDF as images inside the page, with pdf.js.
 *
 * Why not an <iframe src="blob:…">: Safari on iPhone and iPad shows nothing (or only a frozen
 * first page) for a PDF inside an iframe, and many Android browsers download it instead.
 * Drawing the pages ourselves looks the same everywhere.
 *
 * pdf.js is loaded only when a preview opens, so it never weighs on the first page load.
 * The "legacy" build is used because it also runs on older iOS Safari versions.
 */
export function PdfPages({ blob, title }: { blob: Blob; title: string }) {
  const { t } = useT()
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    let cancelled = false
    let destroy: (() => void) | undefined
    const host = box.current
    if (!host) return
    setState('loading')
    host.replaceChildren()

    ;(async () => {
      try {
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
        const worker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default
        const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) })
        destroy = () => { void task.destroy() }
        const pdf = await task.promise
        // Sharp on high-density phone screens, without huge canvases on big PDFs.
        const ratio = Math.min(window.devicePixelRatio || 1, 2)
        const width = Math.max(280, host.clientWidth - 16)
        for (let n = 1; n <= pdf.numPages; n++) {
          if (cancelled) return
          const page = await pdf.getPage(n)
          const base = page.getViewport({ scale: 1 })
          const viewport = page.getViewport({ scale: (width / base.width) * ratio })
          const canvas = document.createElement('canvas')
          canvas.width = Math.floor(viewport.width)
          canvas.height = Math.floor(viewport.height)
          canvas.style.width = `${Math.floor(viewport.width / ratio)}px`
          canvas.className = 'mx-auto mb-3 block max-w-full bg-white shadow'
          canvas.setAttribute('role', 'img')
          canvas.setAttribute('aria-label', `${title} — ${t('pdf.page', { n, total: pdf.numPages })}`)
          host.appendChild(canvas)
          await page.render({ canvas, viewport }).promise
          if (n === 1 && !cancelled) setState('ready')
        }
        if (!cancelled) setState('ready')
      } catch (e) {
        if (!cancelled) {
          console.error('PDF preview failed', e)
          setState('error')
        }
      }
    })()

    return () => { cancelled = true; destroy?.() }
  }, [blob, title, t])

  return (
    <div className="h-full overflow-auto p-2" data-testid="pdf-pages">
      {state === 'loading' && <p className="p-6 text-center text-muted">{t('pdf.loading')}</p>}
      {state === 'error' && <p role="alert" className="p-6 text-center text-danger">{t('pdf.renderError')}</p>}
      <div ref={box} />
    </div>
  )
}

import { ApiError } from './api'

export type PdfDoc = { blob: Blob; title: string; filename: string; draft?: boolean }

type Listener = (doc: PdfDoc) => void
const listeners = new Set<Listener>()

export function subscribePdf(fn: Listener): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

async function errorOf(res: Response): Promise<ApiError> {
  const body = await res.json().catch(() => null)
  const msg = (body && (typeof body.detail === 'string' ? body.detail : typeof body.error === 'string' ? body.error : null)) || `Erreur ${res.status}`
  return new ApiError(msg, res.status, body)
}

/**
 * Fetch a PDF and show it in the in-app viewer (Print / Download / Close).
 *  - GET a saved document:      previewPdf('/api/devis/12/pdf', { title: 'Devis DEV-2026-012' })
 *  - POST the form being typed: previewPdf('/api/devis/preview/pdf', { body, draft: true })
 * The token travels in a header, never in the URL. Non-PDF answers are refused.
 */
export async function previewPdf(url: string, opts: { body?: unknown; title?: string; filename?: string; draft?: boolean } = {}): Promise<void> {
  const token = localStorage.getItem('token')
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(url, {
    method: opts.body !== undefined ? 'POST' : 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  if (!res.ok) throw await errorOf(res)
  const blob = await res.blob()
  if (!/^application\/pdf/i.test(blob.type)) throw new Error('Réponse inattendue (pas un PDF)')
  const title = opts.title ?? 'Document'
  const filename = opts.filename ?? `${title.replace(/[^\w.-]+/g, '_')}.pdf`
  const doc: PdfDoc = { blob: new Blob([blob], { type: 'application/pdf' }), title, filename, draft: opts.draft }
  if (listeners.size === 0) {
    // No viewer mounted (should not happen in the app): fall back to a new tab.
    const href = URL.createObjectURL(doc.blob)
    window.open(href, '_blank', 'noopener')
    setTimeout(() => URL.revokeObjectURL(href), 120_000)
    return
  }
  listeners.forEach((l) => l(doc))
}

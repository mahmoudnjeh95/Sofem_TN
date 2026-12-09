import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { PdfViewerHost } from './PdfViewer'
import { previewPdf } from '../lib/pdfViewer'

// pdf.js cannot run in jsdom: a fake that "renders" N pages and records what it was given.
const rendered: number[] = []
let pages = 2
let fail = false
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', () => ({ default: '/worker.mjs' }))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: () => ({
    destroy: () => Promise.resolve(),
    promise: fail
      ? Promise.reject(new Error('bad pdf'))
      : Promise.resolve({
          numPages: pages,
          getPage: (n: number) => Promise.resolve({
            getViewport: ({ scale }: { scale: number }) => ({ width: 595 * scale, height: 842 * scale }),
            render: () => { rendered.push(n); return { promise: Promise.resolve() } },
          }),
        }),
  }),
}))

const pdfBlob = () => {
  const b = new Blob(['%PDF-1.4 fake'], { type: 'application/pdf' })
  if (!b.arrayBuffer) (b as any).arrayBuffer = () => Promise.resolve(new ArrayBuffer(8))
  return b
}
const pdfResponse = () => ({ ok: true, status: 200, blob: () => Promise.resolve(pdfBlob()) })

let touch = false
beforeEach(() => {
  rendered.length = 0; pages = 2; fail = false; touch = false
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(pdfResponse())))
  URL.createObjectURL = vi.fn(() => 'blob:doc')
  URL.revokeObjectURL = vi.fn()
  window.matchMedia = vi.fn((q: string) => ({ matches: touch && q.includes('coarse'), media: q, addEventListener() {}, removeEventListener() {} })) as never
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({})) as never
})
afterEach(() => vi.unstubAllGlobals())

test('draws every page of the PDF inside the dialog (no blank iframe preview)', async () => {
  pages = 3
  render(<PdfViewerHost />)
  await act(() => previewPdf('/api/devis/preview/pdf', { body: { lignes: [] }, title: 'Aperçu du devis', draft: true }))
  expect(await screen.findByRole('dialog', { name: /Aperçu du devis/ })).toBeInTheDocument()
  await waitFor(() => expect(rendered).toEqual([1, 2, 3]))
  expect(screen.getAllByRole('img', { name: /Aperçu du devis — page \d sur 3/ })).toHaveLength(3)
  expect(screen.getByRole('link', { name: /Télécharger/ })).toHaveAttribute('href', 'blob:doc')
})

test('on a phone there is no PDF iframe, and Imprimer opens the PDF in the system viewer', async () => {
  touch = true
  const open = vi.spyOn(window, 'open').mockImplementation(() => null)
  render(<PdfViewerHost />)
  await act(() => previewPdf('/api/commandes-client/preview/pdf', { body: {}, title: 'Aperçu de la commande', draft: true }))
  await screen.findByRole('dialog', { name: /Aperçu de la commande/ })
  await waitFor(() => expect(rendered).toEqual([1, 2]))
  expect(document.querySelector('iframe')).toBeNull()
  screen.getByRole('button', { name: /Imprimer/ }).click()
  expect(open).toHaveBeenCalledWith('blob:doc', '_blank', 'noopener')
})

test('on a desktop a hidden frame is kept for printing only', async () => {
  render(<PdfViewerHost />)
  await act(() => previewPdf('/api/devis/3/pdf', { title: 'Devis DEV-2026-003' }))
  await screen.findByRole('dialog', { name: /Devis DEV-2026-003/ })
  const frame = document.querySelector('iframe')!
  expect(frame).toHaveAttribute('aria-hidden')
  expect(frame).toHaveAttribute('src', 'blob:doc')
})

test('a PDF that cannot be drawn says so and points to Télécharger', async () => {
  fail = true
  vi.spyOn(console, 'error').mockImplementation(() => {})
  render(<PdfViewerHost />)
  await act(() => previewPdf('/api/bl/3/pdf', { title: 'BL' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/Impossible d'afficher l'aperçu.*Télécharger/)
})

import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '../../test/mockApi'
import { BulkPrintButton, BULK_PRINT_MAX } from './BulkPrintButton'

const previewPdf = vi.fn(async (..._a: unknown[]) => undefined)
vi.mock('../../lib/pdfViewer', () => ({ previewPdf: (...a: unknown[]) => previewPdf(...a) }))
beforeEach(() => { previewPdf.mockClear(); previewPdf.mockImplementation(async () => undefined) })

test('posts the ticked documents once and opens the merged PDF in the viewer', async () => {
  const u = userEvent.setup()
  renderWithProviders(<BulkPrintButton kind="facture" ids={[3, 5]} onError={() => {}} />)
  await u.click(screen.getByRole('button', { name: /Imprimer la sélection \(2\)/ }))
  expect(previewPdf).toHaveBeenCalledTimes(1)
  const [url, opts] = previewPdf.mock.calls[0] as [string, { body: unknown }]
  expect(url).toBe('/api/documents/pdf-bulk')
  expect(opts.body).toEqual({ items: [{ kind: 'facture', id: 3 }, { kind: 'facture', id: 5 }] })
})
test('a server refusal is reported, not swallowed', async () => {
  const u = userEvent.setup()
  const onError = vi.fn()
  previewPdf.mockRejectedValueOnce(new Error('Facture #5 : Facture introuvable'))
  renderWithProviders(<BulkPrintButton kind="facture" ids={[5]} onError={onError} />)
  await u.click(screen.getByRole('button', { name: /Imprimer/ }))
  expect(onError).toHaveBeenCalledWith('Facture #5 : Facture introuvable')
})
test('more than the server cap is refused before any request', () => {
  renderWithProviders(<BulkPrintButton kind="devis" ids={Array.from({ length: BULK_PRINT_MAX + 1 }, (_, i) => i + 1)} onError={() => {}} />)
  expect(screen.getByRole('button', { name: /Imprimer/ })).toBeDisabled()
})

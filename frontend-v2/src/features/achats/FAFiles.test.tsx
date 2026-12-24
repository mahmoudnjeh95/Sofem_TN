import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { FAFiles } from './FAFiles'

const pdf = () => new File(['%PDF-1.4'], 'facture.pdf', { type: 'application/pdf' })
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('a scan is attached to the invoice as the server expects it', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/achats/fa/5/files': [], 'POST /api/achats/fa/5/files': { id: 1 } })
  renderWithProviders(<FAFiles id={5} />)
  expect(await screen.findByText(/Aucun fichier/)).toBeInTheDocument()
  await u.upload(screen.getByLabelText('Joindre un fichier'), pdf())
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ filename: 'facture.pdf', content_type: 'application/pdf', file_data: btoa('%PDF-1.4') })
})

test('the reason of a refusal is shown', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/achats/fa/5/files': [], 'POST /api/achats/fa/5/files': fail(400, 'Fichier trop volumineux (max 5 Mo)') })
  renderWithProviders(<FAFiles id={5} />)
  await u.upload(await screen.findByLabelText('Joindre un fichier'), pdf())
  expect(await screen.findByRole('alert')).toHaveTextContent('max 5 Mo')
})

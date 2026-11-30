import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { FA_DETAIL } from './faFixtures'
import { FADetailPage } from './FADetailPage'

const mount = () => renderWithProviders(<Routes><Route path="/purchasing/invoices/:id" element={<FADetailPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes>, '/purchasing/invoices/50')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('shows lines, totals, balance and where to pay', async () => {
  mockApi({ 'GET /api/achats/fa/50': FA_DETAIL })
  mount()
  expect(await screen.findByRole('heading', { name: /FA-0050/ })).toBeInTheDocument()
  expect(screen.getByText('Tôle acier S355 10 mm')).toBeInTheDocument()
  expect(screen.getByText('F-2026-889')).toBeInTheDocument()
  expect(screen.getByTestId('total-ttc').textContent).toMatch(/2\D?285[,.]800/)
  expect(screen.getByTestId('remaining').textContent).toMatch(/2\D?285[,.]800/)
  expect(screen.getByText('Les règlements s’enregistrent depuis « Règlements fournisseurs ».')).toBeInTheDocument()
})
test('a paid invoice shows a zero balance and no payment hint', async () => {
  mockApi({ 'GET /api/achats/fa/50': { ...FA_DETAIL, statut: 'PAYEE', montant_paye: 2285.8 } })
  mount()
  await screen.findByRole('heading', { name: /FA-0050/ })
  expect(screen.getByTestId('remaining').textContent).toMatch(/^0[,.]000/)
  expect(screen.queryByText(/Les règlements s’enregistrent/)).toBeNull()
})
test('PDF uses the Authorization header', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'T0K')
  const calls = mockApi({ 'GET /api/achats/fa/50': FA_DETAIL, 'GET /api/achats/fa/50/pdf': new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }) })
  const win = { location: { href: '' }, close: vi.fn(), document: { write: vi.fn() } }
  const open = vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window)
  URL.createObjectURL = vi.fn(() => 'blob:fa')
  mount()
  await u.click(await screen.findByRole('button', { name: 'Télécharger le PDF' }))
  await waitFor(() => expect(open).toHaveBeenCalledWith('blob:fa', '_blank', 'noopener'))
  expect(calls.find((c) => c.path === '/api/achats/fa/50/pdf')!.url).not.toMatch(/token=/)
  open.mockRestore()
})
test('a missing invoice says so with a way back', async () => {
  mockApi({ 'GET /api/achats/fa/50': () => fail(404, 'FA non trouvée') })
  mount()
  expect(await screen.findByText('Facture d’achat introuvable')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Retour aux factures d’achat' })).toHaveAttribute('href', '/purchasing/invoices')
})

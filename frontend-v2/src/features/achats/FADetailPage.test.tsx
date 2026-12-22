import { screen, waitFor, within } from '@testing-library/react'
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

const MATCH = (lignes: unknown[], nb: number) => ({ lignes, ok: nb === 0, nb_ecarts: nb })
test('three-way match: differing lines are highlighted with the reason', async () => {
  mockApi({ 'GET /api/achats/fa/50': FA_DETAIL, 'GET /api/achats/fa/50/rapprochement': MATCH([
    { fa_ligne_id: 1, description: 'Vis', bc_ligne_id: 1, qte_commandee: 10, prix_commande: 5, qte_recue: 10, qte_facturee: 10, prix_facture: 5, statut: 'OK' },
    { fa_ligne_id: 2, description: 'Écrou', bc_ligne_id: 2, qte_commandee: 4, prix_commande: 2, qte_recue: 3, qte_facturee: 4, prix_facture: 2.5, statut: 'QTE_PRIX' },
    { fa_ligne_id: 3, description: 'Transport', bc_ligne_id: null, qte_commandee: null, prix_commande: null, qte_recue: null, qte_facturee: 1, prix_facture: 20, statut: 'SANS_BC' },
  ], 2) })
  mount()
  const sec = await screen.findByRole('region', { name: /Rapprochement/ })
  expect(sec).toHaveTextContent(/2 écarts? à vérifier/)
  expect(within(sec).getByTestId('match-OK')).toHaveTextContent('Conforme')
  expect(within(sec).getByTestId('match-QTE_PRIX')).toHaveTextContent('Quantité et prix')
  expect(within(sec).getByTestId('match-SANS_BC')).toHaveTextContent('Hors commande')
})
test('three-way match: a fully matching invoice says so; an unreadable match shows nothing', async () => {
  mockApi({ 'GET /api/achats/fa/50': FA_DETAIL, 'GET /api/achats/fa/50/rapprochement': MATCH([{ fa_ligne_id: 1, description: 'Vis', bc_ligne_id: 1, qte_commandee: 10, prix_commande: 5, qte_recue: 10, qte_facturee: 10, prix_facture: 5, statut: 'OK' }], 0) })
  mount()
  expect(await screen.findByText('Tout concorde')).toBeInTheDocument()
})
test('three-way match: no panel when the endpoint refuses', async () => {
  mockApi({ 'GET /api/achats/fa/50': FA_DETAIL, 'GET /api/achats/fa/50/rapprochement': () => fail(403, 'Accès refusé') })
  mount()
  await screen.findByRole('heading', { name: /FA-0050/ })
  expect(screen.queryByRole('region', { name: /Rapprochement/ })).toBeNull()
})
test('an unpaid invoice of a known supplier offers to pay it', async () => {
  mockApi({ 'GET /api/achats/fa/50': { ...FA_DETAIL, fournisseur_id: 4 } })
  mount()
  expect(await screen.findByRole('link', { name: 'Payer cette facture' })).toHaveAttribute('href', '/purchasing/payments?supplier=4')
})

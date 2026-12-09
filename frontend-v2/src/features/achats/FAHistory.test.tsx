import { screen } from '@testing-library/react'
import { mockApi, renderWithProviders } from '../../test/mockApi'
import { FAHistory } from './FAHistory'

const fmt = (n: number | null | undefined) => `${Number(n ?? 0).toFixed(3)} TND`
const EVENTS = [
  { type: 'PAIEMENT', date: '2026-12-07', numero: 'PF-2026-001', montant: 200, statut: 'VALIDE', detail: 'VIREMENT, RETENUE' },
  { type: 'RECEPTION', date: '2026-12-07', numero: 'BR-2026-001', montant: null, statut: 'COMPLET', detail: null },
  { type: 'CREATION', date: '2026-12-07T10:00:00', numero: 'FA-2026-001', montant: 629.32, statut: null, detail: 'FF-1' },
]
beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 't') })

test('lists payments with their means, receipts and the creation, newest first', async () => {
  localStorage.setItem('role', 'FINANCE')
  mockApi({ 'GET /api/achats/fa/1/historique': EVENTS })
  renderWithProviders(<FAHistory id={1} fmt={fmt} />)
  expect(await screen.findByText('Règlement')).toBeInTheDocument()
  expect(screen.getByText(/Virement, Retenue à la source/)).toBeInTheDocument()
  expect(screen.getByText('− 200.000 TND')).toBeInTheDocument()
  expect(screen.getByText('Réception facturée')).toBeInTheDocument()
  expect(screen.getByText(/N° facture fournisseur FF-1/)).toBeInTheDocument()
  // Only payments carry an amount: the creation and the receipt do not.
  expect(screen.getAllByText(/^− /)).toHaveLength(1)
})
test('roles outside buying and finance do not ask for the history', () => {
  localStorage.setItem('role', 'CHEF_ATELIER')
  const calls = mockApi({ 'GET /api/achats/fa/1/historique': EVENTS })
  const { container } = renderWithProviders(<FAHistory id={1} fmt={fmt} />)
  expect(container).toBeEmptyDOMElement()
  expect(calls.length).toBe(0)
})

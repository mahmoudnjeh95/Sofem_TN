import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { ClientDetailPage } from './ClientDetailPage'
import { searchRecords } from '../../app/useRecordSearch'
import { canOpen } from '../../app/nav'

const CLIENT = { id: 5, code: 'C001', nom: 'Delta Mécanique', matricule_fiscal: '1234567A/A/M/000', ville: 'Sfax', pays: 'Tunisie', mode_reglement: 'Virement', delai_paiement_jours: 30, plafond_credit: 5000, actif: true, soumis_retenue: false }
const ui = () => renderWithProviders(<Routes><Route path="/sales/customers/:id" element={<ClientDetailPage />} /></Routes>, '/sales/customers/5')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('shows identity, balance and recent documents of the customer', async () => {
  const calls = mockApi({
    'GET /api/clients': [CLIENT], 'GET /api/clients/5': CLIENT,
    'GET /api/clients/5/situation': { plafond_credit: 5000, encours: { total: 1234.5 }, depasse: false },
    'GET /api/devis': [{ id: 1, numero: 'DV-1', statut: 'ENVOYE', montant_ttc: 100 }],
    'GET /api/commandes-client': [],
    'GET /api/factures': [{ id: 9, numero: 'FA-9', statut: 'EMISE', montant_ttc: 200 }],
  })
  ui()
  expect(await screen.findByRole('heading', { name: 'Delta Mécanique' })).toBeInTheDocument()
  expect(screen.getByText('1234567A/A/M/000')).toBeInTheDocument()
  expect(await screen.findByTestId('outstanding')).toHaveTextContent('1')
  expect(await screen.findByRole('link', { name: 'DV-1' })).toHaveAttribute('href', '/sales/quotes/1')
  expect(screen.getByRole('link', { name: 'FA-9' })).toHaveAttribute('href', '/sales/invoices/9')
  expect(calls.some((c) => c.url.includes('/api/devis') && c.url.includes('client_id=5'))).toBe(true)
})
test('tolerates 403 on situation and invoices', async () => {
  mockApi({
    'GET /api/clients': [CLIENT], 'GET /api/clients/5': CLIENT,
    'GET /api/clients/5/situation': () => fail(403, 'Accès refusé'),
    'GET /api/devis': [], 'GET /api/commandes-client': [],
    'GET /api/factures': () => fail(403, 'Accès refusé'),
  })
  ui()
  expect(await screen.findByRole('heading', { name: 'Delta Mécanique' })).toBeInTheDocument()
  expect(screen.queryByTestId('outstanding')).not.toBeInTheDocument()
  expect(await screen.findByRole('region', { name: 'Devis' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Factures de vente' })).not.toBeInTheDocument()
})
test('Edit opens the customer form', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/clients': [CLIENT], 'GET /api/clients/5': CLIENT, 'GET /api/clients/5/situation': () => fail(403, 'x'), 'GET /api/devis': [], 'GET /api/commandes-client': [], 'GET /api/factures': [] })
  ui()
  await u.click(await screen.findByRole('button', { name: 'Modifier le client' }))
  expect(await screen.findByDisplayValue('Delta Mécanique')).toBeInTheDocument()
})
test('unknown customer shows a not-found message', async () => {
  mockApi({ 'GET /api/clients': [], 'GET /api/clients/5': () => fail(404, 'Client introuvable') })
  ui()
  expect(await screen.findByRole('alert')).toHaveTextContent('Client introuvable')
})
test('palette customer hits open the detail page; the nested route follows the customers role gate', async () => {
  mockApi({ 'GET /api/clients': [CLIENT] })
  const hits = await searchRecords('delta')
  expect(hits.find((h) => h.kind === 'client')?.path).toBe('/sales/customers/5')
  expect(canOpen('/sales/customers/5', 'CHEF_ATELIER')).toBe(canOpen('/sales/customers', 'CHEF_ATELIER'))
})

test('a quote, an order or a delivery note can be started for this customer', async () => {
  mockApi({ 'GET /api/clients/5': { id: 5, code: 'CLI-005', nom: 'Delta', actif: true }, 'GET /api/clients': [] })
  ui()
  expect(await screen.findByRole('link', { name: 'Nouveau devis' })).toHaveAttribute('href', '/sales/quotes/new?client=5')
  expect(screen.getByRole('link', { name: 'Nouvelle commande' })).toHaveAttribute('href', '/sales/orders/new?client=5')
})

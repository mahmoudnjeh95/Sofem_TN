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
    'GET /api/clients': [CLIENT],
    'GET /api/clients/5/situation': { plafond_credit: 5000, encours: { total: 1234.5, factures: 1000, brouillons: 144.5, bl_non_factures: 90, }, depasse: false },
    'GET /api/devis': [{ id: 1, numero: 'DV-1', statut: 'ENVOYE', montant_ttc: 100 }],
    'GET /api/commandes-client': [],
    'GET /api/factures': [{ id: 9, numero: 'FA-9', statut: 'EMISE', montant_ttc: 200 }],
  })
  ui()
  expect(await screen.findByRole('heading', { name: 'Delta Mécanique' })).toBeInTheDocument()
  expect(screen.getByText('1234567A/A/M/000')).toBeInTheDocument()
  expect(await screen.findByTestId('outstanding')).toHaveTextContent('1')
  // the parts of the total are listed, so it can be reconciled with the receivables screen
  const parts = await screen.findByTestId('outstanding-breakdown')
  expect(parts).toHaveTextContent('Factures émises impayées')
  expect(parts).toHaveTextContent('Factures brouillon')
  expect(parts).toHaveTextContent('Livraisons non facturées')
  expect(await screen.findByRole('link', { name: 'DV-1' })).toHaveAttribute('href', '/sales/quotes/1')
  expect(screen.getByRole('link', { name: 'FA-9' })).toHaveAttribute('href', '/sales/invoices/9')
  expect(calls.some((c) => c.url.includes('/api/devis') && c.url.includes('client_id=5'))).toBe(true)
})
test('tolerates 403 on situation and invoices', async () => {
  mockApi({
    'GET /api/clients': [CLIENT],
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
  mockApi({ 'GET /api/clients': [CLIENT], 'GET /api/clients/5/situation': () => fail(403, 'x'), 'GET /api/devis': [], 'GET /api/commandes-client': [], 'GET /api/factures': [] })
  ui()
  await u.click(await screen.findByRole('button', { name: 'Modifier le client' }))
  expect(await screen.findByDisplayValue('Delta Mécanique')).toBeInTheDocument()
})
test('unknown customer shows a not-found message', async () => {
  mockApi({ 'GET /api/clients': [] })
  ui()
  expect(await screen.findByRole('alert')).toHaveTextContent('Client introuvable')
})
test('palette customer hits open the detail page; the nested route follows the customers role gate', async () => {
  mockApi({ 'GET /api/clients': [CLIENT] })
  const hits = await searchRecords('delta')
  expect(hits.find((h) => h.kind === 'client')?.path).toBe('/sales/customers/5')
  expect(canOpen('/sales/customers/5', 'CHEF_ATELIER')).toBe(canOpen('/sales/customers', 'CHEF_ATELIER'))
})

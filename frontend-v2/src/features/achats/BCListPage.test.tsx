import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { BC_LIST } from './bcFixtures'
import { BCListPage } from './BCListPage'

const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/purchasing/orders" element={<BCListPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/purchasing/orders')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')

test('lists purchase orders with supplier, dates and translated status', async () => {
  mockApi({ 'GET /api/achats/bc': BC_LIST })
  mount()
  expect(await screen.findByText('BC-0014')).toBeInTheDocument()
  expect(screen.getByText('Aciers du Sahel')).toBeInTheDocument()
  expect(screen.getByText('Brouillon')).toBeInTheDocument()
  expect(screen.getByText('Reçu')).toBeInTheDocument()
})
test('status and supplier filters are dropdowns', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/achats/bc': BC_LIST })
  mount()
  await screen.findByText('BC-0014')
  await u.click(screen.getByLabelText('Filtrer par statut'))
  await u.click(screen.getByRole('option', { name: 'Reçu' }))
  expect(bodyRows()).toHaveLength(1)
})
test('row click opens the order, New is a link', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/achats/bc': BC_LIST })
  mount()
  expect(await screen.findByRole('link', { name: 'Nouveau bon de commande' })).toHaveAttribute('href', '/purchasing/orders/new')
  await u.click(await screen.findByText('BC-0015'))
  expect(screen.getByTestId('loc').textContent).toBe('/purchasing/orders/15')
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/achats/bc': () => fail(403, 'Accès refusé') })
  mount()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
test('late orders are marked; the alert opens the list on them alone', async () => {
  mockApi({ 'GET /api/achats/bc': [{ ...BC_LIST[0], date_livraison_prevue: '2020-01-05', statut: 'ENVOYE' }, { ...BC_LIST[1], date_livraison_prevue: '2020-01-05' }] })
  renderWithProviders(<Routes><Route path="/purchasing/orders" element={<BCListPage />} /></Routes>, '/purchasing/orders?late=1')
  expect(await screen.findByText('BC-0014')).toBeInTheDocument()
  expect(bodyRows()).toHaveLength(1) // BC-0015 is received: not late
  expect(within(bodyRows()[0]).getByText(/En retard/)).toBeInTheDocument()
})

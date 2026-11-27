import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { BR_LIST } from './brFixtures'
import { BRListPage } from './BRListPage'

const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/purchasing/receipts" element={<BRListPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/purchasing/receipts')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('lists goods receipts with order, supplier and translated status', async () => {
  mockApi({ 'GET /api/achats/br': BR_LIST })
  mount()
  expect(await screen.findByText('BR-0030')).toBeInTheDocument()
  expect(screen.getAllByText('BC-0014').length).toBe(2)
  expect(screen.getByText('En attente')).toBeInTheDocument()
  expect(screen.getByText('Complet')).toBeInTheDocument()
})
test('status filter works and row click opens the receipt', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/achats/br': BR_LIST })
  mount()
  await screen.findByText('BR-0030')
  await u.click(screen.getByLabelText('Filtrer par statut'))
  await u.click(screen.getByRole('option', { name: 'Complet' }))
  expect(within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')).toHaveLength(1)
  await u.click(screen.getByText('BR-0031'))
  expect(screen.getByTestId('loc').textContent).toBe('/purchasing/receipts/31')
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/achats/br': () => fail(403, 'Accès refusé') })
  mount()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

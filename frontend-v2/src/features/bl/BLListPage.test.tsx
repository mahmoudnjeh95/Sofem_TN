import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { BL_LIST } from './blFixtures'
import { BLListPage } from './BLListPage'

const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/sales/delivery" element={<BLListPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/delivery')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')

test('lists stock sales and production deliveries with kind and status', async () => {
  mockApi({ 'GET /api/bl': BL_LIST })
  mount()
  expect(await screen.findByText('BL-0010')).toBeInTheDocument()
  expect(screen.getByText('BL-0011')).toBeInTheDocument()
  expect(screen.getByText('Vente depuis stock')).toBeInTheDocument()
  expect(screen.getByText('Production')).toBeInTheDocument()
  expect(screen.getByText('Brouillon')).toBeInTheDocument()
  expect(screen.getByText('Livré')).toBeInTheDocument()
})
test('status filter is a translated dropdown', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/bl': BL_LIST })
  mount()
  await screen.findByText('BL-0010')
  await u.click(screen.getByLabelText('Filtrer par statut'))
  await u.click(screen.getByRole('option', { name: 'Livré' }))
  expect(bodyRows()).toHaveLength(1)
})
test('row click opens the note, New leads to the form', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/bl': BL_LIST })
  mount()
  await u.click(await screen.findByText('BL-0011'))
  expect(screen.getByTestId('loc').textContent).toBe('/sales/delivery/11')
})
test('the new button is a link to the form', async () => {
  mockApi({ 'GET /api/bl': BL_LIST })
  mount()
  await screen.findByText('BL-0010')
  expect(screen.getByRole('link', { name: 'Nouveau bon de livraison' })).toHaveAttribute('href', '/sales/delivery/new')
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/bl': () => fail(403, 'Accès refusé') })
  mount()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

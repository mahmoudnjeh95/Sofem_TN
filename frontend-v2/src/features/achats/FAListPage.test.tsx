import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { FA_LIST } from './faFixtures'
import { FAListPage } from './FAListPage'

const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/purchasing/invoices" element={<FAListPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/purchasing/invoices')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('lists purchase invoices with supplier invoice number, balance and translated status', async () => {
  mockApi({ 'GET /api/achats/fa': FA_LIST })
  mount()
  expect(await screen.findByText('FA-0050')).toBeInTheDocument()
  expect(screen.getAllByText('F-2026-889').length).toBeGreaterThan(0)
  expect(screen.getByText('À payer')).toBeInTheDocument()
  expect(screen.getByText('Payée')).toBeInTheDocument()
})
test('status filter works, row click opens the invoice and New is a link', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/achats/fa': FA_LIST })
  mount()
  expect(await screen.findByRole('link', { name: 'Nouvelle facture d’achat' })).toHaveAttribute('href', '/purchasing/invoices/new')
  await u.click(screen.getByLabelText('Filtrer par statut'))
  await u.click(screen.getByRole('option', { name: 'Payée' }))
  expect(within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')).toHaveLength(1)
  await u.click(screen.getByText('FA-0051'))
  expect(screen.getByTestId('loc').textContent).toBe('/purchasing/invoices/51')
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/achats/fa': () => fail(403, 'Accès refusé') })
  mount()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

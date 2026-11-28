import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { DP_LIST } from './rfqFixtures'
import { RFQListPage } from './RFQListPage'

const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/purchasing/rfq" element={<RFQListPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/purchasing/rfq')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('lists price requests with replies received out of suppliers asked and translated status', async () => {
  mockApi({ 'GET /api/achats/demandes-prix': DP_LIST })
  mount()
  expect(await screen.findByText('DP-2026-005')).toBeInTheDocument()
  expect(screen.getByText('2 / 2')).toBeInTheDocument()
  expect(screen.getByText('Ouverte')).toBeInTheDocument()
  expect(screen.getByText('Commandée')).toBeInTheDocument()
})
test('status filter, row click and the New link', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/achats/demandes-prix': DP_LIST })
  mount()
  expect(await screen.findByRole('link', { name: 'Nouvelle demande de prix' })).toHaveAttribute('href', '/purchasing/rfq/new')
  await u.click(screen.getByLabelText('Filtrer par statut'))
  await u.click(screen.getByRole('option', { name: 'Commandée' }))
  expect(within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')).toHaveLength(1)
  await u.click(screen.getByText('DP-2026-006'))
  expect(screen.getByTestId('loc').textContent).toBe('/purchasing/rfq/6')
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/achats/demandes-prix': () => fail(403, 'Accès refusé') })
  mount()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

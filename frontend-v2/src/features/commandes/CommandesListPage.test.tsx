import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { CMD } from './commandesFixtures'
import { CommandesListPage } from './CommandesListPage'

const LIST = [CMD, { ...CMD, id: 41, numero: 'CMD-0041', client_name: 'Tunisie Câbles', statut_global: 'LIVREE', statut_production: 'LIVRE' }]
const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/sales/orders" element={<CommandesListPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/orders')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')

test('lists orders with the headline status and quote reference', async () => {
  mockApi({ 'GET /api/commandes-client': LIST })
  mount()
  expect(await screen.findByText('CMD-0040')).toBeInTheDocument()
  expect(screen.getAllByText('DEV-0003')).toHaveLength(2)
  expect(screen.getByText('Confirmée')).toBeInTheDocument()
  expect(screen.getByText('Livrée')).toBeInTheDocument()
})
test('status filter is a dropdown with translated labels', async () => {
  const u = userEvent.setup()
  // Server mode: the status filter is sent to the API, which does the filtering.
  const byStatus = (field: string) => ({ url }: { url: string }) => { const s = new URL(url, 'http://x').searchParams.get('statut'); return s ? LIST.filter((r: any) => r[field] === s) : LIST }
  const calls = mockApi({ 'GET /api/commandes-client': byStatus('statut_global') })
  mount()
  await screen.findByText('CMD-0040')
  await u.click(screen.getByLabelText('Filtrer par statut'))
  await u.click(screen.getByRole('option', { name: 'Livrée' }))
  await waitFor(() => expect(bodyRows().length).toBe(1))
  expect(calls.at(-1)!.url).toContain('statut=LIVREE')
})
test('row click opens the order', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/commandes-client': LIST })
  mount()
  await u.click(await screen.findByText('CMD-0041'))
  expect(screen.getByTestId('loc').textContent).toBe('/sales/orders/41')
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/commandes-client': () => fail(403, 'Accès refusé') })
  mount()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

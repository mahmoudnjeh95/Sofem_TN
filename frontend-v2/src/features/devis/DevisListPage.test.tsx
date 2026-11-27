import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { mockApi, renderWithProviders, fail } from '../../test/mockApi'
import { DevisListPage } from './DevisListPage'

const DEVIS = [
  { id: 1, numero: 'DEV-0001', client_name: 'Delta Mécanique', date_devis: '2026-11-01', date_validite: '2026-12-01', montant_ht: 250, montant_ttc: 301.475, statut: 'ENVOYE' },
  { id: 2, numero: 'DEV-0002', client_name: 'Tunisie Câbles', date_devis: '2026-11-05', date_validite: '2026-12-05', montant_ht: 100, montant_ttc: 121.19, statut: 'ACCEPTE' },
]
const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/sales/quotes" element={<DevisListPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/quotes')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')

test('lists quotes with translated status badges and TND amounts', async () => {
  mockApi({ 'GET /api/devis': DEVIS })
  mount()
  expect(await screen.findByText('DEV-0001')).toBeInTheDocument()
  expect(screen.getByText('Envoyé')).toBeInTheDocument()
  expect(screen.getByText('Accepté')).toBeInTheDocument()
  expect(screen.getByText(/301[,.]475/)).toBeInTheDocument()
})
test('status filter is a dropdown with translated labels', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/devis': DEVIS })
  mount()
  await screen.findByText('DEV-0001')
  await u.click(screen.getByLabelText('Filtrer par statut'))
  await u.click(screen.getByRole('option', { name: 'Accepté' }))
  expect(bodyRows().length).toBe(1)
  expect(within(bodyRows()[0]).getByText('DEV-0002')).toBeInTheDocument()
})
test('New quote and row click navigate', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/devis': DEVIS })
  mount()
  await screen.findByText('DEV-0001')
  await u.click(screen.getByRole('link', { name: 'Nouveau devis' }))
  expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes/new')
})
test('row click opens the quote', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/devis': DEVIS })
  mount()
  await u.click(await screen.findByText('DEV-0002'))
  expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes/2')
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/devis': () => fail(403, 'Accès refusé') })
  mount()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

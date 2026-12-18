import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { DASH } from './stockFixtures'
import { InventoryPage } from './InventoryPage'

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('shows the headline figures and the scope of the period', async () => {
  mockApi({ 'GET /api/inventory/dashboard': DASH })
  renderWithProviders(<InventoryPage />)
  expect(await screen.findByText('Valeur du stock')).toBeInTheDocument()
  expect(screen.getByText(/15\D?250/)).toBeInTheDocument()
  expect(screen.getByText('12 derniers mois')).toBeInTheDocument()
  expect(screen.getByTestId('kpi-alerts')).toHaveTextContent('2')
  expect(screen.getByTestId('kpi-net')).toHaveTextContent('75')
  expect(screen.getByTestId('kpi-adj')).toHaveTextContent('-3')
})
test('lists items below their threshold with their level, and the recent movements with translated types', async () => {
  mockApi({ 'GET /api/inventory/dashboard': DASH })
  renderWithProviders(<InventoryPage />)
  await screen.findByText('Articles sous le seuil')
  expect(screen.getAllByText('Tôle acier S355').length).toBeGreaterThan(0)
  expect(screen.getByText('0 %')).toBeInTheDocument()
  expect(screen.getByText('60 %')).toBeInTheDocument()
  expect(screen.getByText('Entrée')).toBeInTheDocument()
  expect(screen.getByText('Sortie')).toBeInTheDocument()
  expect(screen.getByText('OF-12')).toBeInTheDocument()
})
test('changing the period asks the server for that period', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/inventory/dashboard': DASH })
  renderWithProviders(<InventoryPage />)
  await screen.findByText('Valeur du stock')
  await u.click(screen.getByRole('button', { name: 'Semaine' }))
  await screen.findByText('Valeur du stock')
  expect(calls.some((c) => c.url.includes('period=week'))).toBe(true)
  expect(screen.getByRole('button', { name: 'Semaine' })).toHaveAttribute('aria-pressed', 'true')
})
test('empty states say so', async () => {
  mockApi({ 'GET /api/inventory/dashboard': { ...DASH, alerts_list: [], movements: [], top_movers: [], timeline: [] } })
  renderWithProviders(<InventoryPage />)
  expect(await screen.findByText('Aucun article sous le seuil.')).toBeInTheDocument()
  expect(screen.getByText('Aucun mouvement sur cette période.')).toBeInTheDocument()
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/inventory/dashboard': () => fail(403, 'Accès refusé') })
  renderWithProviders(<InventoryPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

test('suggests reorders for items under their threshold, using the reorder quantity when set', async () => {
  mockApi({
    'GET /api/inventory/dashboard': DASH,
    'GET /api/materiaux': [
      { id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', stock_actuel: 12, stock_minimum: 20, reorder_qty: 50, fournisseur: 'Aciers du Sahel' },
      { id: 3, code: 'M-003', nom: 'Bronze CuSn8', unite: 'kg', stock_actuel: 80, stock_minimum: 30 },
    ],
  })
  renderWithProviders(<InventoryPage />)
  const sec = await screen.findByRole('region', { name: 'Réapprovisionnement suggéré' })
  expect(await within(sec).findByText(/50\s*m²/)).toBeInTheDocument()
  expect(within(sec).queryByText('Bronze CuSn8')).toBeNull()
  expect(within(sec).getByRole('button', { name: 'Exporter en CSV' })).toBeInTheDocument()
})

test('reorder suggestions also include MRP shortages, labelled by source', async () => {
  mockApi({
    'GET /api/inventory/dashboard': DASH,
    'GET /api/materiaux': [{ id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', stock_actuel: 12, stock_minimum: 20, reorder_qty: 50 }],
    'GET /api/mrp/run': { rows: [{ id: 9, code: 'M-009', nom: 'Inox 304', unite: 'kg', on_hand: 40, reserved: 100, incoming: 0, reorder_point: 10, net: -60, suggested_qty: 70 }], nb_suggestions: 1, total_materials: 2 },
  })
  renderWithProviders(<InventoryPage />)
  const sec = await screen.findByRole('region', { name: 'Réapprovisionnement suggéré' })
  expect(await within(sec).findByText('Inox 304')).toBeInTheDocument()
  expect(within(sec).getByText('MRP (besoins OF)')).toBeInTheDocument()
  expect(within(sec).getByText('Seuil de stock')).toBeInTheDocument()
})

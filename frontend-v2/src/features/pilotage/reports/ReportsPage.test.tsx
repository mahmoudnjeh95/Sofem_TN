import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { ReportsPage } from './ReportsPage'

const MENSUEL = [{ mois: '2026-10', total: 8, completes: 5 }, { mois: '2026-11', total: 12, completes: 7 }]
const OPS = [{ operateur: 'Sami Trabelsi', specialite: 'Fraisage', total_ops: 14, etapes_completes: 11, duree_moy_min: 42 }]
const STOCK = [{ id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', stock_actuel: 12, stock_minimum: 20, pct: 60 }]
const base = { 'GET /api/rapports/production-mensuelle': MENSUEL, 'GET /api/rapports/operateurs': OPS, 'GET /api/rapports/stock-alertes': STOCK }

test('catalogue is grouped by domain and lists the three reports', () => {
  mockApi(base)
  renderWithProviders(<ReportsPage />)
  for (const n of ['Production', 'Ressources humaines', 'Stock']) expect(screen.getByRole('heading', { name: n })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Production mensuelle/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Performance des opérateurs/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Alertes de stock/ })).toBeInTheDocument()
})
test('nothing is fetched until a report is generated, then the preview table appears', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  renderWithProviders(<ReportsPage />)
  expect(calls).toHaveLength(0)
  await u.click(screen.getByRole('button', { name: /Performance des opérateurs/ }))
  expect(calls).toHaveLength(0)
  await u.click(screen.getByRole('button', { name: 'Générer le rapport' }))
  expect(await screen.findByText('Sami Trabelsi')).toBeInTheDocument()
  expect(calls.map((c) => c.path)).toEqual(['/api/rapports/operateurs'])
  expect(screen.getByText('Fraisage')).toBeInTheDocument()
})
test('stock alerts show the shortfall percentage', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<ReportsPage />)
  await u.click(screen.getByRole('button', { name: /Alertes de stock/ }))
  await u.click(screen.getByRole('button', { name: 'Générer le rapport' }))
  const row = (await screen.findByText('Tôle acier S355')).closest('tr')!
  expect(within(row).getByText('60 %')).toBeInTheDocument()
})
test('monthly production renders a chart section and table', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<ReportsPage />)
  await u.click(screen.getByRole('button', { name: /Production mensuelle/ }))
  await u.click(screen.getByRole('button', { name: 'Générer le rapport' }))
  expect(await screen.findByText('2026-11')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Ordres de fabrication par mois' })).toBeInTheDocument()
})
test('shows the empty state for stock with no alert and the 403 explanation', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'GET /api/rapports/stock-alertes': [], 'GET /api/rapports/operateurs': () => fail(403, 'Accès refusé') })
  renderWithProviders(<ReportsPage />)
  await u.click(screen.getByRole('button', { name: /Alertes de stock/ }))
  await u.click(screen.getByRole('button', { name: 'Générer le rapport' }))
  expect(await screen.findByText('Tous les stocks sont au-dessus du minimum.')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: /Performance des opérateurs/ }))
  await u.click(screen.getByRole('button', { name: 'Générer le rapport' }))
  expect(await screen.findByRole('alert')).toBeInTheDocument()
})

import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { MATERIAUX } from '../achats/bcFixtures'
import { ATP } from './stockFixtures'
import { AvailabilityPage } from './AvailabilityPage'

const base = { 'GET /api/atp/overview': ATP, 'GET /api/materiaux': MATERIAUX }
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')

test('shows availability per item with the situation: short now, shortfall expected, available', async () => {
  mockApi(base)
  renderWithProviders(<AvailabilityPage />)
  expect(await screen.findByText('Tôle acier S355')).toBeInTheDocument()
  expect(screen.getByText('En rupture')).toBeInTheDocument()
  expect(screen.getByText('Disponible')).toBeInTheDocument()
  expect(screen.getAllByText('Rupture prévue').length).toBeGreaterThan(0)
})
test('the situation filter is a dropdown', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<AvailabilityPage />)
  await screen.findByText('Tôle acier S355')
  await u.click(screen.getByLabelText('Filtrer par situation'))
  await u.click(screen.getByRole('option', { name: 'Disponible' }))
  expect(bodyRows()).toHaveLength(1)
})
test('"only at-risk items" asks the server for just those', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/atp/overview': (c: { url: string }) => (c.url.includes('only_constrained=true') ? [ATP[0]] : ATP) })
  renderWithProviders(<AvailabilityPage />)
  await screen.findByText('Bronze CuSn8')
  await u.click(screen.getByRole('checkbox', { name: 'Seulement les articles à risque' }))
  await screen.findByText('Tôle acier S355')
  expect(calls.some((c) => c.url.includes('only_constrained=true'))).toBe(true)
  expect(screen.queryByText('Bronze CuSn8')).toBeNull()
})
test('the promise checker answers "yes now"', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/atp/check': { can_promise_now: true, can_promise_projected: true, shortfall: 0, available: 70, projected: 70 } })
  renderWithProviders(<AvailabilityPage />)
  await screen.findByText('Tôle acier S355')
  const box = within(screen.getByRole('region', { name: 'Puis-je promettre cette quantité ?' }))
  await u.click(box.getByLabelText('Article à vérifier'))
  await u.click(await screen.findByRole('option', { name: /Bronze/ }))
  await u.type(box.getByLabelText('Quantité demandée'), '50')
  await u.click(box.getByRole('button', { name: 'Vérifier' }))
  expect(await box.findByText('Oui, disponible maintenant.')).toBeInTheDocument()
  expect(calls.find((c) => c.path.endsWith('/check'))!.url).toMatch(/materiau_id=3.*quantity=50|quantity=50.*materiau_id=3/)
})
test('the checker distinguishes "not now but with incoming" from "no" and shows the shortfall', async () => {
  const u = userEvent.setup()
  let n = 0
  mockApi({ ...base, 'GET /api/atp/check': () => (++n === 1 ? { can_promise_now: false, can_promise_projected: true, shortfall: 8, available: 2, projected: 20 } : { can_promise_now: false, can_promise_projected: false, shortfall: 30, available: -18, projected: -13 }) })
  renderWithProviders(<AvailabilityPage />)
  await screen.findByText('Tôle acier S355')
  const box = within(screen.getByRole('region', { name: 'Puis-je promettre cette quantité ?' }))
  await u.click(box.getByLabelText('Article à vérifier'))
  await u.click(await screen.findByRole('option', { name: /Tôle/ }))
  await u.type(box.getByLabelText('Quantité demandée'), '10')
  await u.click(box.getByRole('button', { name: 'Vérifier' }))
  expect(await box.findByText('Pas maintenant, mais oui avec les réceptions attendues.')).toBeInTheDocument()
  expect(box.getByText('Manque : 8')).toBeInTheDocument()
  await u.click(box.getByRole('button', { name: 'Vérifier' }))
  expect(await box.findByText('Non, même avec les réceptions attendues.')).toBeInTheDocument()
})
test('403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/atp/overview': () => fail(403, 'Accès refusé') })
  renderWithProviders(<AvailabilityPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

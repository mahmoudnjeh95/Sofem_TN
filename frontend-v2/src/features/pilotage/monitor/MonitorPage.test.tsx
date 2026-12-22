import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { MonitorPage } from './MonitorPage'

const OFS = [
  { id: 1, numero: 'OF-001', statut: 'IN_PROGRESS', produit_nom: 'Axe 120', quantite: 10, client_nom: 'ACME', date_echeance: '2020-01-01', created_at: '2026-11-01T08:00:00',
    operations: [
      { id: 11, of_id: 1, ordre: 1, operation_nom: 'Tournage', statut: 'COMPLETED', machine_id: 1 },
      { id: 12, of_id: 1, ordre: 2, operation_nom: 'Fraisage', statut: 'IN_PROGRESS', debut: '2026-11-28T08:00:00', machine_id: 1, machine_nom: 'Tour CNC', operateurs_noms: 'Sami Trabelsi' },
      { id: 13, of_id: 1, ordre: 3, operation_nom: 'Contrôle', statut: 'PENDING', machine_id: null },
    ] },
  { id: 2, numero: 'OF-002', statut: 'COMPLETED', produit_nom: 'Bague', quantite: 5, created_at: '2026-10-01T08:00:00', operations: [] },
]
const MACHINES = [
  { id: 1, code: 'M1', nom: 'Tour CNC', statut: 'OPERATIONNELLE' },
  { id: 2, code: 'M2', nom: 'Fraiseuse', statut: 'EN_PANNE' },
]
const base = { 'GET /api/of': OFS, 'GET /api/machines': MACHINES }

beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true) })
afterEach(() => vi.restoreAllMocks())

test('shows machines, running OFs, operators and alerts', async () => {
  mockApi(base)
  renderWithProviders(<MonitorPage />)
  const link = await screen.findByRole('link', { name: 'OF-001' })
  expect(link).toHaveAttribute('href', '/production/work-orders/1')
  expect(screen.queryByText('OF-002')).not.toBeInTheDocument()
  expect(screen.getByText('Sami Trabelsi')).toBeInTheDocument()
  expect(screen.getByText('Fraiseuse : En panne')).toBeInTheDocument()
  expect(screen.getByText(/OF-001 est en retard/)).toBeInTheDocument()
  expect(screen.getByText(/Mis à jour à/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Gérer les machines' })).toHaveAttribute('href', '/production/machines')
})
test('the filter can show completed OFs', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<MonitorPage />)
  await screen.findByText('OF-001')
  await u.click(screen.getByLabelText('Afficher'))
  await u.click(await screen.findByRole('option', { name: 'Terminés' }))
  expect(await screen.findByText('OF-002')).toBeInTheDocument()
  expect(screen.queryByText('OF-001')).not.toBeInTheDocument()
})
test('advancing a pending operation sends only the new status', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/of/1/operations/13': { message: 'ok' } })
  renderWithProviders(<MonitorPage />)
  await u.click(await screen.findByRole('button', { name: 'Démarrer Contrôle' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ statut: 'IN_PROGRESS' })
})
test('a server refusal on advance is shown', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'PUT /api/of/1/operations/12': () => fail(409, 'Précédente non démarrée') })
  renderWithProviders(<MonitorPage />)
  await u.click(await screen.findByRole('button', { name: 'Terminer Fraisage' }))
  expect(await within(await screen.findByRole('alert')).findByText('Précédente non démarrée')).toBeInTheDocument()
})
test('shows an error panel when loading fails', async () => {
  mockApi({ 'GET /api/of': () => fail(403, 'no'), 'GET /api/machines': MACHINES })
  renderWithProviders(<MonitorPage />)
  expect(await screen.findByRole('alert')).toBeInTheDocument()
})

test('finishing an operation asks first; refusing changes nothing', async () => {
  const u = userEvent.setup()
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const calls = mockApi({ 'GET /api/of': [{ id: 1, numero: 'OF-1', statut: 'IN_PROGRESS', operations: [{ id: 2, operation_nom: 'Tournage', statut: 'IN_PROGRESS' }] }], 'GET /api/machines': [] })
  renderWithProviders(<MonitorPage />)
  await u.click(await screen.findByRole('button', { name: 'Terminer Tournage' }))
  expect(ask).toHaveBeenCalled()
  expect(calls.every((c) => c.method === 'GET')).toBe(true)
})

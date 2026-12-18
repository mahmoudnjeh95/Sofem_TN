import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { MaintenancePage } from './MaintenancePage'

const OMS = [
  { id: 1, om_numero: 'OM-2026-0001', titre: 'Roulement tour', type_maintenance: 'CORRECTIVE', priorite: 'HAUTE', statut: 'PLANIFIE', machine_id: 1, machine_nom: 'Tour CNC', technicien_id: 2, technicien_nom: 'Gharbi', technicien_prenom: 'Leila', date_planifiee: '2026-12-01', duree_estimee: 90, cout_estime: 50, description: 'Bruit' },
  { id: 2, om_numero: 'OM-2026-0002', titre: 'Révision', type_maintenance: 'PREVENTIVE', priorite: 'NORMAL', statut: 'TERMINE', machine_id: 2, machine_nom: 'Fraiseuse', date_planifiee: '2026-10-01', duree_estimee: 30 },
]
const MACHINES = [{ id: 1, code: 'MCH-1', nom: 'Tour CNC', atelier: 'Atelier A' }, { id: 2, code: 'MCH-2', nom: 'Fraiseuse', atelier: 'Atelier B' }]
const OPS = [{ id: 2, nom: 'Gharbi', prenom: 'Leila', role: 'TECHNICIEN' }, { id: 1, nom: 'Trabelsi', prenom: 'Sami', role: 'OPERATEUR' }]
const base = { 'GET /api/maintenance': OMS, 'GET /api/maintenance/stats/overview': { total: 2, en_cours: 0, planifies: 1, urgences: 0, by_type: [], cout_total: 0 }, 'GET /api/machines': MACHINES, 'GET /api/operateurs': OPS }
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))

test('lists orders with translated type, priority and status, and the headline counts', async () => {
  mockApi(base)
  renderWithProviders(<MaintenancePage />)
  expect(await screen.findByText('Roulement tour')).toBeInTheDocument()
  expect(screen.getByText('Haute')).toBeInTheDocument()
  expect(screen.getByText('Terminé')).toBeInTheDocument()
  expect(await screen.findByTestId('kpi-planned')).toHaveTextContent('1')
})
test('a new order posts the exact body; title and machine are required', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/maintenance': { id: 3, om_numero: 'OM-2026-0003' } })
  renderWithProviders(<MaintenancePage />)
  await screen.findByText('Roulement tour')
  await u.click(screen.getByRole('button', { name: 'Nouvel ordre de maintenance' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le titre est requis.')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Titre'), 'Graissage')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Choisissez une machine.')).toBeInTheDocument()
  await u.click(dlg().getByLabelText('Machine'))
  await u.click(await screen.findByRole('option', { name: /Fraiseuse/ }))
  await u.click(dlg().getByLabelText('Technicien'))
  await u.click(await screen.findByRole('option', { name: /Gharbi/ }))
  await u.type(dlg().getByLabelText('Date planifiée'), '2026-12-05')
  await u.clear(dlg().getByLabelText('Durée estimée (min)'))
  await u.type(dlg().getByLabelText('Durée estimée (min)'), '45')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ machine_id: 2, type_maintenance: 'CORRECTIVE', titre: 'Graissage', priorite: 'NORMAL', technicien_id: 2, date_planifiee: '2026-12-05', duree_estimee: 45 })
})
test('choosing "Urgence" raises the priority to urgent unless it was set by hand', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/maintenance': { id: 3 } })
  renderWithProviders(<MaintenancePage />)
  await screen.findByText('Roulement tour')
  await u.click(screen.getByRole('button', { name: 'Nouvel ordre de maintenance' }))
  await u.click(dlg().getByLabelText('Type'))
  await u.click(await screen.findByRole('option', { name: 'Urgence' }))
  await u.type(dlg().getByLabelText('Titre'), 'Panne')
  await u.click(dlg().getByLabelText('Machine'))
  await u.click(await screen.findByRole('option', { name: /Tour/ }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ type_maintenance: 'URGENCE', priorite: 'URGENT' })
})
test('a conflict warning from the server is shown before closing', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/maintenance': { id: 3, warning: 'x', of_conflicts: [{ of_numero: 'OF-1' }, { of_numero: 'OF-2' }] } })
  renderWithProviders(<MaintenancePage />)
  await screen.findByText('Roulement tour')
  await u.click(screen.getByRole('button', { name: 'Nouvel ordre de maintenance' }))
  await u.type(dlg().getByLabelText('Titre'), 'Panne')
  await u.click(dlg().getByLabelText('Machine'))
  await u.click(await screen.findByRole('option', { name: /Tour/ }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText(/2 ordres de fabrication actifs/)).toBeInTheDocument()
  expect(dlg().getByText('OF-1', { exact: false })).toBeInTheDocument()
})
test('finishing an order records the actual cost', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/maintenance/1': { message: 'ok' } })
  renderWithProviders(<MaintenancePage />)
  await u.click(await screen.findByText('Roulement tour'))
  await u.click(dlg().getByLabelText('Statut'))
  await u.click(await screen.findByRole('option', { name: 'Terminé' }))
  await u.type(await dlg().findByLabelText('Coût réel'), '80.5')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ statut: 'TERMINE', cout_reel: 80.5, titre: 'Roulement tour', priorite: 'HAUTE' })
})
test('cancelling needs a reason and sends it', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/maintenance/1/cancel': { message: 'ok' } })
  renderWithProviders(<MaintenancePage />)
  await u.click(await screen.findByText('Roulement tour'))
  await u.click(await dlg().findByRole('button', { name: 'Annuler l’ordre' }))
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’annulation' }))
  expect(await dlg().findByText('Le motif est obligatoire.')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Motif de l’annulation'), 'doublon')
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’annulation' }))
  await waitFor(() => expect(calls.some((c) => c.path.endsWith('/cancel'))).toBe(true))
  expect(calls.find((c) => c.path.endsWith('/cancel'))!.body).toEqual({ reason: 'doublon' })
})
test('a finished order cannot be cancelled', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<MaintenancePage />)
  await u.click(await screen.findByText('Révision'))
  await dlg().findByLabelText('Titre')
  expect(dlg().queryByRole('button', { name: 'Annuler l’ordre' })).toBeNull()
})
test('403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/maintenance': () => fail(403, 'Accès refusé') })
  renderWithProviders(<MaintenancePage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

test('open preventive orders due soon or overdue are flagged and summed in a banner', async () => {
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const prev = (id: number, n: number) => ({ id, om_numero: `OM-P${id}`, titre: `Graissage ${id}`, type_maintenance: 'PREVENTIVE', priorite: 'NORMAL', statut: 'PLANIFIE', machine_id: 1, machine_nom: 'Tour CNC', date_planifiee: day(n), duree_estimee: 30 })
  mockApi({ ...base, 'GET /api/maintenance': [prev(10, -3), prev(11, 2), prev(12, 30)] })
  renderWithProviders(<MaintenancePage />)
  await screen.findByText('Graissage 10')
  expect(screen.getByText('Maintenance préventive à échéance : 1 en retard, 1 sous 7 jours.')).toBeInTheDocument()
  expect(screen.getByText('En retard de 3 j')).toBeInTheDocument()
  expect(screen.getByText('Dans 2 j')).toBeInTheDocument()
})

test('banner flags machines due by running hours', async () => {
  mockApi({ 'GET /api/maintenance': [], 'GET /api/machines': [{ id: 1, code: 'M1', nom: 'Tour', compteur_heures: 1190, intervalle_heures: 200, dernier_entretien_heures: 1000 }], 'GET /api/maintenance/stats/overview': { total: 0, en_cours: 0, planifies: 0, urgences: 0 }, 'GET /api/operateurs': [] })
  renderWithProviders(<MaintenancePage />)
  expect(await screen.findByTestId('hours-banner')).toHaveTextContent('0 en retard, 1 sous 50 h')
})

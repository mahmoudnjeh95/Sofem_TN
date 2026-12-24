import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { MachinesPage } from './MachinesPage'

const MACHINES = [
  { id: 1, code: 'MCH-0001', nom: 'Tour CNC', type: 'Tour', atelier: 'Atelier A', marque: 'Mazak', modele: 'QT-200', numero_serie: 'S1', statut: 'OPERATIONNELLE', date_acquisition: '2022-03-01', notes: 'RAS' },
  { id: 2, code: 'MCH-0002', nom: 'Fraiseuse', type: 'Fraiseuse', atelier: 'Atelier B', statut: 'EN_PANNE' },
]
const base = { 'GET /api/machines': MACHINES, 'GET /api/machines/1': { ...MACHINES[0], historique_maintenance: [{ id: 5, om_numero: 'OM-1', titre: 'Vidange', type_maintenance: 'PREVENTIVE', statut: 'TERMINE', created_at: '2026-10-01T10:00:00', technicien_nom: 'Ben' }] } }
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))

test('lists machines with translated status', async () => {
  mockApi(base)
  renderWithProviders(<MachinesPage />)
  expect(await screen.findByText('Tour CNC')).toBeInTheDocument()
  expect(screen.getByText('Opérationnelle')).toBeInTheDocument()
  expect(screen.getByText('En panne')).toBeInTheDocument()
})
test('a new machine posts only the filled fields; the name is required', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/machines': { id: 3 } })
  renderWithProviders(<MachinesPage />)
  await screen.findByText('Tour CNC')
  await u.click(screen.getByRole('button', { name: 'Nouvelle machine' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le nom est requis.')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Nom'), 'Presse')
  await u.click(dlg().getByLabelText('Atelier'))
  await u.click(await screen.findByRole('option', { name: 'Atelier B' }))
  await u.type(dlg().getByLabelText('Marque'), 'Bosch')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ nom: 'Presse', atelier: 'Atelier B', marque: 'Bosch', statut: 'OPERATIONNELLE' })
})
test('editing shows maintenance history and saves the changed status', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/machines/1': { message: 'ok' } })
  renderWithProviders(<MachinesPage />)
  await u.click(await screen.findByText('Tour CNC'))
  expect(await dlg().findByText('OM-1')).toBeInTheDocument()
  await u.click(dlg().getByLabelText('Statut'))
  await u.click(await screen.findByRole('option', { name: 'En panne' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ nom: 'Tour CNC', statut: 'EN_PANNE', atelier: 'Atelier A' })
})
test('deactivation needs a confirmation and shows the server refusal', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'DELETE /api/machines/1': () => fail(400, 'Machine liée à 1 ordre de maintenance actif') })
  renderWithProviders(<MachinesPage />)
  await u.click(await screen.findByText('Tour CNC'))
  await u.click(await dlg().findByRole('button', { name: 'Désactiver' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await u.type(dlg().getByLabelText('Motif (facultatif)'), 'vendue')
  await u.click(dlg().getByRole('button', { name: 'Confirmer la désactivation' }))
  expect(await dlg().findByText('Machine liée à 1 ordre de maintenance actif')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'DELETE')!.body).toEqual({ reason: 'vendue' })
})
test('403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/machines': () => fail(403, 'Accès refusé') })
  renderWithProviders(<MachinesPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
test('hour counter: shows the overdue badge and records a service at the current counter', async () => {
  const u = userEvent.setup()
  const due = { ...MACHINES[0], compteur_heures: 1250, intervalle_heures: 200, dernier_entretien_heures: 1000 }
  const calls = mockApi({ ...base, 'GET /api/machines': [due, MACHINES[1]], 'GET /api/machines/1': due, 'PUT /api/machines/1/heures': { message: 'ok' } })
  renderWithProviders(<MachinesPage />)
  expect(await screen.findByText('En retard de 50 h')).toBeInTheDocument()
  await u.click(screen.getByText('Tour CNC'))
  await u.click(await dlg().findByRole('button', { name: 'Entretien effectué' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ intervalle_heures: 200, entretien_fait: true }))
})
test('a broken-down machine gives its waiting work to another one', async () => {
  const u = userEvent.setup()
  const op = (id: number, statut = 'PENDING') => ({ id, operation_nom: `Op ${id}`, statut, of_id: 9, of_numero: 'OF-9' })
  const calls = mockApi({ ...base, 'GET /api/machines/2': MACHINES[1], 'GET /api/machines/2/operations': [op(1, 'IN_PROGRESS'), op(2), op(3)], 'POST /api/machines/2/transferer': { deplacees: 1, creneaux: 2 } })
  renderWithProviders(<MachinesPage />)
  await u.click(await screen.findByText('Fraiseuse', { selector: '.font-medium' }))
  expect(await dlg().findAllByRole('checkbox')).toHaveLength(2) // the running one cannot be moved
  await u.click(dlg().getByRole('checkbox', { name: 'OF-9 Op 3' }))
  await u.click(dlg().getByLabelText('Donner à une autre machine')); await u.click(await screen.findByRole('option', { name: /Tour CNC/ }))
  await u.click(dlg().getByRole('button', { name: 'Déplacer (1)' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ vers: 1, operation_ids: [2] }))
  expect(await dlg().findByText(/1 opération déplacée vers Tour CNC.*Planning/)).toBeInTheDocument()
})

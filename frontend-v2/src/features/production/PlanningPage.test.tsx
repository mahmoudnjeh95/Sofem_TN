import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { PlanningPage } from './PlanningPage'

const ROWS = [
  { id: 1, type: 'PRODUCTION', titre: 'OF-7 · Axe', priorite: 'HAUTE', of_id: 7, of_numero: 'OF-7', produit_nom: 'Axe', machine_id: 1, machine_nom: 'Tour CNC', operateur_id: 1, operateur_nom: 'Trabelsi', operateur_prenom: 'Sami', date_debut: '2026-12-02T08:00:00', date_fin: '2026-12-04T17:00:00', statut: 'PLANIFIE', progression: 20 },
  { id: 2, type: 'MAINTENANCE', titre: 'Graissage', priorite: 'NORMALE', machine_id: 2, machine_nom: 'Fraiseuse', date_debut: '2026-12-03T08:00:00', date_fin: '2026-12-03T12:00:00', statut: 'EN_COURS' },
  { id: 3, type: 'LIVRAISON', titre: 'Livraison client', priorite: 'NORMALE', date_debut: '2026-12-05T08:00:00', date_fin: '2026-12-05T10:00:00', statut: 'PLANIFIE' },
]
const base = { 'GET /api/planning': ROWS, 'GET /api/of': [{ id: 7, numero: 'OF-7', produit_nom: 'Axe' }], 'GET /api/machines': [{ id: 1, code: 'M1', nom: 'Tour CNC' }, { id: 2, code: 'M2', nom: 'Fraiseuse' }], 'GET /api/operateurs': [{ id: 1, nom: 'Trabelsi', prenom: 'Sami', role: 'OPERATEUR' }] }
beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-01T09:00:00')) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
const dlg = () => within(screen.getByRole('dialog'))
const user = () => userEvent.setup()

test('timeline: one lane per machine with a bar per slot, machine-less slots in their own lane', async () => {
  mockApi(base)
  renderWithProviders(<PlanningPage />)
  expect(await screen.findByRole('button', { name: /OF-7 · Axe/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Graissage/ })).toBeInTheDocument()
  expect(screen.getByText('Tour CNC')).toBeInTheDocument()
  expect(screen.getByText('Sans machine')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Livraison client/ })).toBeInTheDocument()
})
test('moving the window hides slots outside it', async () => {
  const u = user()
  mockApi(base)
  renderWithProviders(<PlanningPage />)
  await screen.findByRole('button', { name: /OF-7 · Axe/ })
  await u.click(screen.getByRole('button', { name: 'Suivant' }))
  await u.click(screen.getByRole('button', { name: 'Suivant' }))
  expect(screen.queryByRole('button', { name: /OF-7 · Axe/ })).toBeNull()
  expect(screen.getByText('Aucun créneau sur cette période.')).toBeInTheDocument()
})
test('list view shows type, status and progress', async () => {
  const u = user()
  mockApi(base)
  renderWithProviders(<PlanningPage />)
  await screen.findByRole('button', { name: /OF-7 · Axe/ })
  await u.click(screen.getByRole('button', { name: 'Liste' }))
  expect(await screen.findByText('En cours')).toBeInTheDocument()
  expect(screen.getByText('Maintenance')).toBeInTheDocument()
})
test('a new slot: picking a work order fills the title; the end follows the start; exact body', async () => {
  const u = user()
  const calls = mockApi({ ...base, 'POST /api/planning': { id: 4 } })
  renderWithProviders(<PlanningPage />)
  await screen.findByRole('button', { name: /OF-7 · Axe/ })
  await u.click(screen.getByRole('button', { name: 'Nouveau créneau' }))
  await u.click(dlg().getByLabelText('Ordre de fabrication'))
  await u.click(await screen.findByRole('option', { name: /OF-7/ }))
  expect(dlg().getByLabelText('Titre')).toHaveValue('OF-7 · Axe')
  fireEvent.change(dlg().getByLabelText('Début'), { target: { value: '2026-12-10T08:00' } })
  expect(dlg().getByLabelText('Fin')).toHaveValue('2026-12-10T16:00')
  await u.click(dlg().getByLabelText('Machine'))
  await u.click(await screen.findByRole('option', { name: /Tour/ }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ type: 'PRODUCTION', titre: 'OF-7 · Axe', priorite: 'NORMALE', of_id: 7, machine_id: 1, date_debut: '2026-12-10T08:00', date_fin: '2026-12-10T16:00', statut: 'PLANIFIE' })
})
test('an end before the start is refused locally; missing dates too', async () => {
  const u = user()
  const calls = mockApi(base)
  renderWithProviders(<PlanningPage />)
  await screen.findByRole('button', { name: /OF-7 · Axe/ })
  await u.click(screen.getByRole('button', { name: 'Nouveau créneau' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le début et la fin sont requis.')).toBeInTheDocument()
  fireEvent.change(dlg().getByLabelText('Début'), { target: { value: '2026-12-10T08:00' } })
  fireEvent.change(dlg().getByLabelText('Fin'), { target: { value: '2026-12-09T08:00' } })
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('La fin doit être après le début.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('a machine conflict from the server is shown in the form', async () => {
  const u = user()
  mockApi({ ...base, 'POST /api/planning': () => fail(409, 'Conflit: machine déjà occupée sur ce créneau') })
  renderWithProviders(<PlanningPage />)
  await screen.findByRole('button', { name: /OF-7 · Axe/ })
  await u.click(screen.getByRole('button', { name: 'Nouveau créneau' }))
  fireEvent.change(dlg().getByLabelText('Début'), { target: { value: '2026-12-02T08:00' } })
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Conflit: machine déjà occupée sur ce créneau')).toBeInTheDocument()
})
test('clicking a bar edits the slot: status and progress are saved', async () => {
  const u = user()
  const calls = mockApi({ ...base, 'PUT /api/planning/1': { message: 'ok' } })
  renderWithProviders(<PlanningPage />)
  await u.click(await screen.findByRole('button', { name: /OF-7 · Axe/ }))
  await u.click(dlg().getByLabelText('Statut'))
  await u.click(await screen.findByRole('option', { name: 'En cours' }))
  await u.clear(dlg().getByLabelText('Avancement (%)'))
  await u.type(dlg().getByLabelText('Avancement (%)'), '50')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ statut: 'EN_COURS', progression: 50, titre: 'OF-7 · Axe', machine_id: 1, date_debut: '2026-12-02T08:00' })
})
test('deleting a slot needs a confirmation', async () => {
  const u = user()
  const calls = mockApi({ ...base, 'DELETE /api/planning/1': { message: 'ok' } })
  renderWithProviders(<PlanningPage />)
  await u.click(await screen.findByRole('button', { name: /OF-7 · Axe/ }))
  await u.click(dlg().getByRole('button', { name: 'Supprimer le créneau' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await u.click(dlg().getByRole('button', { name: 'Confirmer la suppression' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
})
test('403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/planning': () => fail(403, 'Accès refusé') })
  renderWithProviders(<PlanningPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
test('clicking a free spot on a machine row starts a slot for that machine and day; unplanned orders are listed', async () => {
  const u = user()
  const calls = mockApi({ ...base, 'GET /api/of': [{ id: 7, numero: 'OF-7', produit_nom: 'Axe' }, { id: 9, numero: 'OF-9', produit_nom: 'Bride', statut: 'APPROVED' }], 'POST /api/planning': { id: 4 } })
  renderWithProviders(<PlanningPage />)
  await screen.findByRole('button', { name: /Graissage/ })
  const lane = screen.getByRole('button', { name: /Graissage/ }).parentElement!
  lane.getBoundingClientRect = () => ({ left: 0, width: 1400 }) as DOMRect
  fireEvent.click(lane, { clientX: 550 })          // 6th of 14 days
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ machine_id: 2, date_debut: '2026-12-06T08:00', date_fin: '2026-12-06T16:00' }))
  expect(screen.queryByRole('button', { name: 'Planifier OF-7' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Planifier OF-9' })).toBeInTheDocument()
})

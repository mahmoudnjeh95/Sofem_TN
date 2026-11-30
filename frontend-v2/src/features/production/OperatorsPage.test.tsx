import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { OperatorsPage } from './OperatorsPage'

const OPS = [
  { id: 1, nom: 'Trabelsi', prenom: 'Sami', specialite: 'Fraisage', role: 'OPERATEUR', telephone: '20111222', email: null, taux_horaire: 8, taux_piece: 0, type_taux: 'HORAIRE', statut: 'ACTIF', user_id: null, user_role: null },
  { id: 2, nom: 'Gharbi', prenom: 'Leila', specialite: 'Soudure', role: 'TECHNICIEN', taux_horaire: 6, taux_piece: 1.5, type_taux: 'BOTH', statut: 'CONGE', user_id: 9, user_role: 'OPERATOR' },
]
const base = { 'GET /api/operateurs': OPS, 'GET /api/operateurs/1': { ...OPS[0], operations_recentes: [{ operation_nom: 'Fraisage', statut: 'TERMINE', of_numero: 'OF-12', debut: '2026-11-01T08:00:00' }] } }
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))

test('lists operators with role, rate and status', async () => {
  mockApi(base)
  renderWithProviders(<OperatorsPage />)
  expect(await screen.findByText('Trabelsi')).toBeInTheDocument()
  expect(screen.getByText('Technicien')).toBeInTheDocument()
  expect(screen.getByText('En congé')).toBeInTheDocument()
  expect(screen.getByText('6 TND/h + 1,5 TND/pièce', { exact: false })).toBeInTheDocument()
})
test('a new operator posts the exact body; names and specialty are required', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/operateurs': { id: 3 } })
  renderWithProviders(<OperatorsPage />)
  await screen.findByText('Trabelsi')
  await u.click(screen.getByRole('button', { name: 'Nouvel opérateur' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le prénom, le nom et la spécialité sont requis.')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Prénom'), 'Ali')
  await u.type(dlg().getByLabelText('Nom'), 'Ben Salah')
  await u.click(dlg().getByLabelText('Spécialité'))
  await u.click(await screen.findByRole('option', { name: 'Soudure' }))
  await u.type(dlg().getByLabelText('Taux horaire (TND/h)'), '7.5')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ prenom: 'Ali', nom: 'Ben Salah', specialite: 'Soudure', role: 'OPERATEUR', type_taux: 'HORAIRE', taux_horaire: 7.5, taux_piece: 0, statut: 'ACTIF' })
})
test('the piece-rate field only shows for piece or mixed pay', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<OperatorsPage />)
  await u.click(await screen.findByText('Gharbi'))
  expect(await dlg().findByLabelText('Taux pièce (TND/pièce)')).toBeInTheDocument()
})
test('editing shows recent operations and saves status', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/operateurs/1': { message: 'ok' } })
  renderWithProviders(<OperatorsPage />)
  await u.click(await screen.findByText('Trabelsi'))
  expect(await dlg().findByText('OF-12')).toBeInTheDocument()
  await u.click(dlg().getByLabelText('Statut'))
  await u.click(await screen.findByRole('option', { name: 'En congé' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ nom: 'Trabelsi', statut: 'CONGE' })
})
test('creates a user account for an operator without one, and shows the linked one otherwise', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'T'); localStorage.setItem('role', 'ADMIN')
  const calls = mockApi({ ...base, 'POST /api/operateurs/1/create-user': { id: 5, username: 'strabelsi' } })
  renderWithProviders(<OperatorsPage />)
  await u.click(await screen.findByText('Trabelsi'))
  await u.click(await dlg().findByRole('button', { name: 'Créer un compte' }))
  expect(await dlg().findByText('Saisissez un code PIN.')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Code PIN du compte'), '4821')
  await u.click(dlg().getByRole('button', { name: 'Créer un compte' }))
  expect(await dlg().findByText('Compte créé : strabelsi')).toBeInTheDocument()
  expect(calls.find((c) => c.path.endsWith('/create-user'))!.body).toEqual({ pin: '4821', role: 'OPERATOR' })
})
test('a manager does not choose the PIN: the server generates it and it is shown once', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'T'); localStorage.setItem('role', 'MANAGER')
  const calls = mockApi({ ...base, 'POST /api/operateurs/1/create-user': { id: 5, username: 'strabelsi', pin: '3958' } })
  renderWithProviders(<OperatorsPage />)
  await u.click(await screen.findByText('Trabelsi'))
  expect(dlg().queryByLabelText('Code PIN du compte')).toBeNull()
  await u.click(await dlg().findByRole('button', { name: 'Créer un compte' }))
  expect(await dlg().findByText(/PIN attribué : 3958/)).toBeInTheDocument()
  expect(calls.find((c) => c.path.endsWith('/create-user'))!.body).toEqual({ role: 'OPERATOR' })
})
test('deactivation is confirmed first', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'DELETE /api/operateurs/1': { message: 'ok' } })
  renderWithProviders(<OperatorsPage />)
  await u.click(await screen.findByText('Trabelsi'))
  await u.click(await dlg().findByRole('button', { name: 'Désactiver' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await u.click(dlg().getByRole('button', { name: 'Confirmer la désactivation' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
})
test('403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/operateurs': () => fail(403, 'Accès refusé') })
  renderWithProviders(<OperatorsPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

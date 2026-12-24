import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from '../../../auth/AuthProvider'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { UsersPage } from './UsersPage'


const USERS = [
  { id: 1, nom: 'Ben Ali', prenom: 'Karim', role: 'ADMIN', operateur_id: null, actif: true, mfa_enabled: true, last_login: '2026-11-27T08:15:00' },
  { id: 2, nom: 'Trabelsi', prenom: 'Sami', role: 'OPERATOR', operateur_id: 1, actif: true, mfa_enabled: false, last_login: null },
  { id: 3, nom: 'Gharbi', prenom: 'Leila', role: 'SUPERVISOR', operateur_id: null, actif: false, mfa_enabled: false, last_login: null },
]
const ROLES = {
  ADMIN: { label: 'Administrator', level: 5 },
  MANAGER: { label: 'Responsable', level: 4 },
  SUPERVISOR: { label: 'Superviseur', level: 3 },
  OPERATOR: { label: 'Opérateur', level: 1 },
}
const OPERATEURS = [{ id: 1, nom: 'Mabrouk', prenom: 'Hedi', actif: true }]
const base = { 'GET /api/auth/users': USERS, 'GET /api/auth/roles': ROLES, 'GET /api/operateurs': OPERATEURS }
const dlg = () => within(screen.getByRole('dialog'))
type Call = { method: string; path: string; body: any }
const bodyOf = (calls: Call[], method: string, path: string) => calls.find((c) => c.method === method && c.path === path)?.body

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('token', 'test-token')
  localStorage.setItem('role', 'ADMIN')
})
afterEach(() => vi.unstubAllGlobals())

test('lists users with their role, linked operator and status', async () => {
  mockApi(base)
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  expect(await screen.findByText('Trabelsi')).toBeInTheDocument()
  expect(screen.getByText('Administrateur')).toBeInTheDocument()
  expect(screen.getByText('Hedi Mabrouk')).toBeInTheDocument()
  expect(screen.getByText('Inactif')).toBeInTheDocument()
  expect(screen.getAllByText('Actif', { exact: true })).toHaveLength(2)
})

test('creating a user needs names, role and a strong password; only filled fields are sent', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/auth/users': { id: 4, username: 'a.saidi2', message: 'Utilisateur créé' } })
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  await screen.findByText('Trabelsi')
  await u.click(screen.getByRole('button', { name: 'Nouvel utilisateur' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findAllByText('Ce champ est requis.')).toHaveLength(3)
  expect(calls.some((c) => c.method === 'POST')).toBe(false)

  await u.type(dlg().getByLabelText('Prénom'), 'Ahmed')
  await u.type(dlg().getByLabelText('Nom'), 'Saidi')
  await u.type(dlg().getByLabelText('Mot de passe'), 'weak')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le mot de passe ne respecte pas les règles ci-dessous.')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('PIN atelier (facultatif, 4 chiffres)'), '12')
  await u.clear(dlg().getByLabelText('Mot de passe'))
  await u.type(dlg().getByLabelText('Mot de passe'), 'Forge@3026')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le PIN doit comporter 4 chiffres.')).toBeInTheDocument()
  await u.clear(dlg().getByLabelText('PIN atelier (facultatif, 4 chiffres)'))
  await u.click(dlg().getByLabelText('Rôle'))
  await u.click(await screen.findByRole('option', { name: 'Superviseur' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(bodyOf(calls, 'POST', '/api/auth/users')).toEqual({ prenom: 'Ahmed', nom: 'Saidi', role: 'SUPERVISOR', password: 'Forge@3026', must_change_password: true })
  // The access to hand over, with the username the server chose
  expect(await screen.findByText(/Identifiant de connexion : a\.saidi2/)).toHaveTextContent('Forge@3026')
  await u.click(screen.getByRole('button', { name: 'Fermer' }))
  expect(screen.queryByText(/Forge@3026/)).not.toBeInTheDocument()
})

test('creating with a username, e-mail and linked operator sends them', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/auth/users': { id: 4 } })
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  await screen.findByText('Trabelsi')
  await u.click(screen.getByRole('button', { name: 'Nouvel utilisateur' }))
  await u.type(dlg().getByLabelText('Prénom'), 'Ahmed')
  await u.type(dlg().getByLabelText('Nom'), 'Saidi')
  await u.type(dlg().getByLabelText('Identifiant de connexion'), 'a.saidi')
  await u.type(dlg().getByLabelText('E-mail'), 'a.saidi@example.tn')
  await u.type(dlg().getByLabelText('Mot de passe'), 'Forge@3026')
  await u.click(dlg().getByLabelText('L’utilisateur devra le changer à sa prochaine connexion'))
  await u.type(dlg().getByLabelText('PIN atelier (facultatif, 4 chiffres)'), '4821')
  await u.click(dlg().getByLabelText('Opérateur lié'))
  await u.click(await screen.findByRole('option', { name: 'Hedi Mabrouk' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(bodyOf(calls, 'POST', '/api/auth/users')).toEqual({ prenom: 'Ahmed', nom: 'Saidi', role: 'OPERATOR', password: 'Forge@3026', must_change_password: false, pin: '4821', username: 'a.saidi', email: 'a.saidi@example.tn', operateur_id: 1 })
})

test('editing never prefills the password or PIN and sends them only when typed', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/auth/users/2': { message: 'ok' } })
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  await u.click(await screen.findByText('Trabelsi'))
  expect(await dlg().findByDisplayValue('Sami')).toBeInTheDocument()
  expect(dlg().getByLabelText('Nouveau PIN (facultatif)')).toHaveValue('')
  expect(dlg().getByLabelText('Nouveau mot de passe (facultatif)')).toHaveValue('')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(bodyOf(calls, 'PUT', '/api/auth/users/2')).toEqual({ nom: 'Trabelsi', prenom: 'Sami', role: 'OPERATOR', operateur_id: 1 })
})

test('an admin can reset a password with a generated temporary one', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/auth/users/2': { message: 'ok' } })
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  await u.click(await screen.findByText('Trabelsi'))
  await u.click(await dlg().findByRole('button', { name: 'Générer' }))
  const pw = (dlg().getByLabelText('Nouveau mot de passe (facultatif)') as HTMLInputElement).value
  expect(pw).toMatch(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{12,}$/)
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(bodyOf(calls, 'PUT', '/api/auth/users/2')).toMatchObject({ password: pw, must_change_password: true })
})

test('a new PIN is sent on edit', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/auth/users/2': { message: 'ok' } })
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  await u.click(await screen.findByText('Trabelsi'))
  await u.type(await dlg().findByLabelText('Nouveau PIN (facultatif)'), '9999')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(bodyOf(calls, 'PUT', '/api/auth/users/2')).toMatchObject({ pin: '9999' })
})

test('deactivating asks for an in-page confirmation (no window.confirm)', async () => {
  const u = userEvent.setup()
  const confirmSpy = vi.fn(() => true)
  vi.stubGlobal('confirm', confirmSpy)
  const calls = mockApi({ ...base, 'PUT /api/auth/users/2': { message: 'ok' } })
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  await u.click(await screen.findByText('Trabelsi'))
  await u.click(await dlg().findByRole('button', { name: 'Désactiver le compte' }))
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  await u.click(dlg().getByRole('button', { name: 'Confirmer la désactivation' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(bodyOf(calls, 'PUT', '/api/auth/users/2')).toEqual({ actif: false })
  expect(confirmSpy).not.toHaveBeenCalled()
})
test('deactivating the last active admin shows the server refusal and keeps the drawer open', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'PUT /api/auth/users/1': () => fail(400, 'Impossible de désactiver le dernier administrateur actif') })
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  await u.click(await screen.findByText('Ben Ali'))
  await u.click(await dlg().findByRole('button', { name: 'Désactiver le compte' }))
  await u.click(dlg().getByRole('button', { name: 'Confirmer la désactivation' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('Impossible de désactiver le dernier administrateur actif')
})

test('deleting needs a confirmation and shows the server refusal (own account)', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'DELETE /api/auth/users/1': () => fail(400, 'Vous ne pouvez pas supprimer votre propre compte') })
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  await u.click(await screen.findByText('Ben Ali'))
  await u.click(await dlg().findByRole('button', { name: 'Supprimer l’utilisateur' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await u.click(dlg().getByRole('button', { name: 'Confirmer la suppression' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('Vous ne pouvez pas supprimer votre propre compte')
  expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1)
})

test('MFA is self-service: no enable button, resetting calls the disable route', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/auth/users/1/mfa/disable': { ok: true } })
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  await u.click(await screen.findByText('Trabelsi'))
  expect(dlg().queryByRole('button', { name: 'Activer le MFA' })).toBeNull()
  expect(dlg().getByText(/depuis son profil/)).toBeInTheDocument()
  await u.keyboard('{Escape}')
  await u.click(await screen.findByText('Ben Ali'))
  await u.click(await dlg().findByRole('button', { name: 'Désactiver le MFA' }))
  await u.click(dlg().getByRole('button', { name: 'Confirmer la désactivation du MFA' }))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/auth/users/1/mfa/disable')).toBe(true))
})

test('a 403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/auth/users': () => fail(403, 'Accès réservé aux administrateurs') })
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

test('non-admin sessions see the access explanation and never call the endpoint', async () => {
  localStorage.setItem('role', 'OPERATOR')
  const calls = mockApi(base)
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
  expect(calls.some((c) => c.path === '/api/auth/users')).toBe(false)
})

test('warns about accounts still using a trivial or published PIN', async () => {
  mockApi({ ...base, 'GET /api/auth/weak-pins': { users: [{ id: 1, username: 'admin', nom: 'Ben Ali', prenom: 'Karim' }] } })
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('1 compte utilise un PIN trop simple')
  expect(alert).toHaveTextContent('Karim Ben Ali')
})

test('deactivating is optimistic: the list shows the new status before the server answers, and rolls back on refusal', async () => {
  const u = userEvent.setup()
  let release: (r: unknown) => void = () => {}
  mockApi({ ...base, 'PUT /api/auth/users/2': () => new Promise((r) => { release = r }) })
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  await u.click(await screen.findByText('Trabelsi'))
  const before = screen.getAllByText('Inactif').length
  await u.click(await dlg().findByRole('button', { name: 'Désactiver le compte' }))
  await u.click(dlg().getByRole('button', { name: 'Confirmer la désactivation' }))
  await waitFor(() => expect(screen.getAllByText('Inactif').length).toBe(before + 1))
  release({ message: 'ok' })
})
test('a refused deactivation rolls the optimistic status back', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'PUT /api/auth/users/1': () => fail(400, 'Impossible de désactiver le dernier administrateur actif') })
  renderWithProviders(<AuthProvider><UsersPage /></AuthProvider>)
  await u.click(await screen.findByText('Ben Ali'))
  const before = screen.getAllByText('Inactif').length
  await u.click(await dlg().findByRole('button', { name: 'Désactiver le compte' }))
  await u.click(dlg().getByRole('button', { name: 'Confirmer la désactivation' }))
  await dlg().findByRole('alert')
  await waitFor(() => expect(screen.getAllByText('Inactif').length).toBe(before))
})

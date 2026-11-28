import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { ActivityPage } from './ActivityPage'
import { hoursForRange } from './activityLogic'


const ROWS = [
  { id: 1, action: 'UPDATE', entity_type: 'MACHINE', entity_id: 3, document_numero: 'MCH-0003', user_id: 5, user_nom: 'Chef', user_prenom_db: 'Karim', user_nom_db: 'Chef', old_value: { statut: 'OPERATIONNELLE', atelier: 'Atelier A' }, new_value: { statut: 'EN_PANNE', atelier: 'Atelier A' }, changes_summary: 'Statut : OPERATIONNELLE → EN_PANNE', created_at: '2026-11-27T09:15:00' },
  { id: 2, action: 'DELETE', entity_type: 'USER', entity_id: 9, user_id: 6, user_nom: 'Boss', user_prenom_db: 'Ali', user_nom_db: 'Boss', old_value: { nom: 'Ben Ali' }, new_value: null, changes_summary: 'Utilisateur Ben Ali supprimé', created_at: '2026-11-20T11:02:00' },
  { id: 3, action: 'CREATE', entity_type: 'OF', entity_id: 12, document_numero: 'OF-2026-0012', user_id: null, user_nom: null, old_value: null, new_value: { quantite: 10 }, changes_summary: 'OF créé', created_at: '2026-11-26T16:40:00' },
]
const STATS = {
  by_action_type: [{ action: 'CREATE', entity_type: 'OF', count: 1 }, { action: 'UPDATE', entity_type: 'MACHINE', count: 1 }, { action: 'DELETE', entity_type: 'USER', count: 1 }],
  top_active_users: [],
}
const USERS = [{ id: 5, nom: 'Chef', prenom: 'Karim', role: 'CHEF_ATELIER', actif: true }, { id: 6, nom: 'Boss', prenom: 'Ali', role: 'ADMIN', actif: true }]

/** Mimics the API: slices by offset/limit and reports has_more. */
const paged = (rows: unknown[]) => (c: { url: string }) => {
  const p = new URL(c.url, 'http://api.test').searchParams
  const offset = Number(p.get('offset') ?? 0)
  const limit = Number(p.get('limit') ?? 100)
  return { total: rows.length, offset, limit, rows: rows.slice(offset, offset + limit), has_more: offset + limit < rows.length }
}
const routes = (rows: unknown[] = ROWS) => ({
  'GET /api/auth/activity-logs': paged(rows),
  'GET /api/auth/activity-logs/stats': STATS,
  'GET /api/auth/users': USERS,
})
const lastLogCall = (calls: { path: string; url: string }[]) => {
  const c = calls.filter((x) => x.path === '/api/auth/activity-logs').at(-1)!
  return new URL(c.url, 'http://api.test').searchParams
}

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('lists entries with user, action badge and summary; the first request is the last 24 hours, one page', async () => {
  const calls = mockApi(routes())
  renderWithProviders(<ActivityPage />)
  expect(await screen.findByText('Statut : OPERATIONNELLE → EN_PANNE')).toBeInTheDocument()
  expect(screen.getByText('Karim Chef')).toBeInTheDocument()
  expect(screen.getByText('Système')).toBeInTheDocument()
  expect(screen.getByText('Modification')).toBeInTheDocument()
  expect(screen.getByText('Suppression')).toBeInTheDocument()
  expect(screen.getByText('MCH-0003')).toBeInTheDocument()
  const p = lastLogCall(calls)
  expect(p.get('hours')).toBe('24')
  expect(p.get('limit')).toBe('200')
  expect(p.get('offset')).toBe('0')
  expect(p.has('action') || p.has('entity_type') || p.has('user_id')).toBe(false)
})

test('period and action filters are sent to the API and restart from offset 0', async () => {
  const u = userEvent.setup()
  const calls = mockApi(routes())
  renderWithProviders(<ActivityPage />)
  await screen.findByText('Karim Chef')
  await u.click(screen.getByLabelText('Période'))
  await u.click(await screen.findByRole('option', { name: '7 derniers jours' }))
  await waitFor(() => expect(lastLogCall(calls).get('hours')).toBe('168'))
  await u.click(screen.getByLabelText('Action'))
  await u.click(await screen.findByRole('option', { name: 'Suppression' }))
  await waitFor(() => expect(lastLogCall(calls).get('action')).toBe('DELETE'))
  expect(lastLogCall(calls).get('offset')).toBe('0')
  expect(lastLogCall(calls).get('hours')).toBe('168')
})

test('the user filter uses the admin user list and sends user_id', async () => {
  const u = userEvent.setup()
  const calls = mockApi(routes())
  renderWithProviders(<ActivityPage />)
  await screen.findByText('Karim Chef')
  await u.click(screen.getByLabelText('Utilisateur'))
  await u.click(await screen.findByRole('option', { name: 'Ali Boss' }))
  await waitFor(() => expect(lastLogCall(calls).get('user_id')).toBe('6'))
})

test('the entity type filter is sent as entity_type', async () => {
  const u = userEvent.setup()
  const calls = mockApi(routes())
  renderWithProviders(<ActivityPage />)
  await screen.findByText('Karim Chef')
  await u.click(screen.getByLabelText('Type d’entité'))
  await u.click(await screen.findByRole('option', { name: 'Machine' }))
  await waitFor(() => expect(lastLogCall(calls).get('entity_type')).toBe('MACHINE'))
})

test('load more fetches the next page and appends it to the table', async () => {
  const u = userEvent.setup()
  const many = Array.from({ length: 450 }, (_, i) => ({ id: i + 1, action: 'CREATE', entity_type: 'OF', entity_id: i + 1, document_numero: `OF-${i + 1}`, changes_summary: `Entrée ${i + 1}`, created_at: '2026-11-27T09:00:00' }))
  const calls = mockApi(routes(many))
  renderWithProviders(<ActivityPage />)
  expect(await screen.findByText('Affichage de 200 sur 450 entrées')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Charger plus d’entrées' }))
  expect(await screen.findByText('Affichage de 400 sur 450 entrées')).toBeInTheDocument()
  expect(calls.filter((c) => c.path === '/api/auth/activity-logs').map((c) => new URL(c.url, 'http://x').searchParams.get('offset'))).toEqual(['0', '200'])
})

test('clicking an entry opens a readable before/after view with changed fields marked', async () => {
  const u = userEvent.setup()
  mockApi(routes())
  renderWithProviders(<ActivityPage />)
  await u.click(await screen.findByText('Statut : OPERATIONNELLE → EN_PANNE'))
  const dlg = within(await screen.findByRole('dialog'))
  expect(dlg.getByText('Avant')).toBeInTheDocument()
  expect(dlg.getByText('Après')).toBeInTheDocument()
  const statusRow = dlg.getByText('statut').closest('tr')!
  expect(within(statusRow).getByText('OPERATIONNELLE')).toBeInTheDocument()
  expect(within(statusRow).getByText('EN_PANNE')).toBeInTheDocument()
  expect(within(statusRow).getByText('modifié')).toBeInTheDocument()
  expect(dlg.getByText('JSON brut')).toBeInTheDocument()
})

test('a creation shows only the after values', async () => {
  const u = userEvent.setup()
  mockApi(routes())
  renderWithProviders(<ActivityPage />)
  await u.click(await screen.findByText('OF créé'))
  const dlg = within(await screen.findByRole('dialog'))
  expect(dlg.getByText('Après')).toBeInTheDocument()
  expect(dlg.queryByText('Avant')).toBeNull()
  expect(dlg.getByText('quantite')).toBeInTheDocument()
})

test('a custom date range sends the window start as hours and hides entries outside it', async () => {
  const u = userEvent.setup()
  const calls = mockApi(routes())
  renderWithProviders(<ActivityPage />)
  await screen.findByText('Karim Chef')
  await u.click(screen.getByLabelText('Période'))
  await u.click(await screen.findByRole('option', { name: 'Plage de dates' }))
  fireEvent.change(screen.getByLabelText('Du'), { target: { value: '2026-11-26' } })
  fireEvent.change(screen.getByLabelText('Au'), { target: { value: '2026-11-26' } })
  const expected = hoursForRange('2026-11-26', Date.now())
  await waitFor(() => expect(Math.abs(Number(lastLogCall(calls).get('hours')) - expected)).toBeLessThanOrEqual(1))
  expect(await screen.findByText('OF créé')).toBeInTheDocument()
  expect(screen.queryByText('Statut : OPERATIONNELLE → EN_PANNE')).toBeNull()
  expect(screen.queryByText('Utilisateur Ben Ali supprimé')).toBeNull()
})

test('a non-admin gets the access explanation instead of a table', async () => {
  mockApi({ 'GET /api/auth/activity-logs': () => fail(403, 'Accès réservé aux administrateurs'), 'GET /api/auth/activity-logs/stats': STATS, 'GET /api/auth/users': fail(403, 'x') })
  renderWithProviders(<ActivityPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
  expect(screen.queryByRole('table')).toBeNull()
})

import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { nKey } from './useNotifRead'
import { MySpacePage } from './MySpacePage'

const ME = { id: 7, sub: '7', role: 'SUPERVISOR', nom: 'Trabelsi', prenom: 'Sami', operateur_id: 3, mfa_verified: true, auth_method: 'password' }
const NOTIFS = {
  total: 3, danger: 2, warning: 0, info: 1, refreshed_at: '10:00',
  items: [
    { type: 'retard', level: 'danger', doc_id: 12, title: 'OF en retard — OF-12', detail: 'Axe · +2 jours de retard' },
    { type: 'stock', level: 'danger', doc_id: 2, title: 'Stock critique — Tôle', detail: 'Stock: 1 / Min: 5' },
    { type: 'da', level: 'info', title: '2 demandes d’achat à approuver', detail: 'En attente' },
  ],
}
const base = {
  'GET /api/auth/me': ME,
  'GET /api/notifications': NOTIFS,
  'GET /api/notifications/lues': { keys: [] },
  'POST /api/notifications/lues': { ok: true },
  'GET /api/dashboard/operator/3': { mes_ofs_actifs: 2, ofs_termines: 5, etapes_en_cours: 1, performance: 62.5 },
  'GET /api/dashboard/operator/3/tasks-timeline': {
    urgent: [{ id: 12, numero: 'OF-12', product: 'Axe', due_at: '2026-11-28T09:00:00', priority: 'URGENT', progress: '1/3', progress_pct: 33, status: 'IN_PROGRESS' }],
    today: [], this_week: [{ id: 14, numero: 'OF-14', product: 'Bague', due_at: '2026-12-01T09:00:00', priority: 'NORMAL', progress: '0/2', progress_pct: 0, status: 'PENDING' }],
  },
  'GET /api/dashboard/operator/3/alerts': { alerts: [{ type: 'STOCK_WARNING', severity: 'CRITICAL', message: 'Stock insuffisant: Tôle (0.0/4.0 m²)', task_numero: 'OF-12' }], total: 1 },
  'GET /api/approvals': [
    { id: 1, document_type: 'FACTURE', document_id: 9, document_numero: 'FA-9', action: 'STATUT:ENVOYEE', amount: 5000, statut: 'PENDING', requested_by: 7, requested_by_nom: 'Sami Trabelsi', created_at: '2026-11-27T10:00:00' },
    { id: 2, document_type: 'BC', document_id: 4, document_numero: 'BC-4', action: 'VALIDATE', amount: 900, statut: 'PENDING', requested_by: 8, requested_by_nom: 'Autre', created_at: '2026-11-27T11:00:00' },
  ],
}
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('shows the profile without any secret', async () => {
  mockApi(base)
  renderWithProviders(<MySpacePage />)
  expect(await screen.findByText('Sami Trabelsi')).toBeInTheDocument()
  expect(screen.getAllByText('Superviseur').length).toBeGreaterThan(0)
  // the sign-in method is named, never a secret value
  expect(screen.getByText('Mot de passe', { selector: 'dd' })).toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/pin_hash|password_hash|\$2[aby]\$/)
})
test('a PIN sign-in says PIN, and roles use the Users page names', async () => {
  mockApi({ ...base, 'GET /api/auth/me': { ...(base['GET /api/auth/me'] as object), auth_method: 'pin', role: 'WAREHOUSE_MANAGER' } })
  renderWithProviders(<MySpacePage />)
  expect(await screen.findByText('Code PIN', { selector: 'dd' })).toBeInTheDocument()
  expect(screen.getAllByText('Chef magasin').length).toBeGreaterThan(0)
})
test('lists my tasks with links to the work order and the operator KPIs', async () => {
  mockApi(base)
  renderWithProviders(<MySpacePage />)
  const link = await screen.findByRole('link', { name: 'OF-12 — Axe' })
  expect(link).toHaveAttribute('href', '/production/work-orders/12')
  expect(await screen.findByRole('link', { name: 'OF-14 — Bague' })).toBeInTheDocument()
  expect(await screen.findByText('62,5 %')).toBeInTheDocument()
  expect(screen.getByText(/Stock insuffisant: Tôle/)).toBeInTheDocument()
})
test('notifications link to their module and can be marked read on the server', async () => {
  const u = userEvent.setup()
  let stored: string[] = []
  mockApi({ ...base,
    'GET /api/notifications/lues': () => ({ keys: stored }),
    'POST /api/notifications/lues': (c: { body: { keys: string[] } }) => { stored = [...stored, ...c.body.keys]; return { ok: true } } })
  renderWithProviders(<MySpacePage />)
  const sec = within(await screen.findByRole('region', { name: 'Notifications' }))
  expect(await sec.findByRole('link', { name: /OF en retard — OF-12/ })).toHaveAttribute('href', '/production/work-orders/12')
  expect(sec.getByRole('link', { name: /d’achat/ })).toHaveAttribute('href', '/purchasing/requests')
  expect(sec.getByText('3 non lues')).toBeInTheDocument()
  await u.click(sec.getByRole('button', { name: 'Tout marquer comme lu' }))
  expect(sec.getByText('0 non lue')).toBeInTheDocument()
})
test('marking read is optimistic, sent to the server and rolled back on failure', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/notifications/lues': () => fail(500, 'boom') })
  renderWithProviders(<MySpacePage />)
  const sec = within(await screen.findByRole('region', { name: 'Notifications' }))
  await sec.findByText('3 non lues')
  await u.click(sec.getByRole('button', { name: 'Tout marquer comme lu' }))
  const post = calls.find((c) => c.method === 'POST' && c.path === '/api/notifications/lues')!
  expect(post.body.keys).toHaveLength(3)
  await waitFor(() => expect(sec.getByText('3 non lues')).toBeInTheDocument())   // rolled back
})
test('read keys come from the server', async () => {
  mockApi({ ...base, 'GET /api/notifications/lues': { keys: ['retard:12:OF en retard — OF-12'] } })
  renderWithProviders(<MySpacePage />)
  const sec = within(await screen.findByRole('region', { name: 'Notifications' }))
  expect(await sec.findByText('2 non lues')).toBeInTheDocument()
})
test('one-time import of the browser read keys to the server, then cleared', async () => {
  localStorage.setItem('me.readNotifs', JSON.stringify(['da::2 demandes d’achat à approuver']))
  const calls = mockApi(base)
  renderWithProviders(<MySpacePage />)
  await waitFor(() => expect(localStorage.getItem('me.readNotifs')).toBeNull())
  const post = calls.filter((c) => c.method === 'POST' && c.path === '/api/notifications/lues')
  expect(post).toHaveLength(1)
  expect(post[0].body.keys).toEqual(['da::2 demandes d’achat à approuver'])
})
test('a failed import keeps the local keys for the next load', async () => {
  localStorage.setItem('me.readNotifs', JSON.stringify(['a:1:x']))
  mockApi({ ...base, 'POST /api/notifications/lues': () => fail(500, 'boom') })
  renderWithProviders(<MySpacePage />)
  await screen.findByRole('region', { name: 'Notifications' })
  await new Promise((r) => setTimeout(r, 50))
  expect(localStorage.getItem('me.readNotifs')).not.toBeNull()
})
test('approvals: own requests flagged, link to /approvals', async () => {
  mockApi(base)
  renderWithProviders(<MySpacePage />)
  const sec = within(await screen.findByRole('region', { name: 'Approbations en attente' }))
  expect(await sec.findByText('FA-9')).toBeInTheDocument()
  expect(sec.getByText('Ma demande')).toBeInTheDocument()
  expect(sec.getByRole('link', { name: 'Ouvrir les approbations' })).toHaveAttribute('href', '/approvals')
})
test('a user without operator link sees an explanation and no operator calls', async () => {
  const calls = mockApi({ ...base, 'GET /api/auth/me': { ...ME, role: 'COMPTABLE', operateur_id: null } })
  renderWithProviders(<MySpacePage />)
  expect((await screen.findAllByText('Aucun opérateur n’est lié à votre compte.')).length).toBeGreaterThan(0)
  expect(calls.some((c) => c.path.includes('/api/dashboard/operator'))).toBe(false)
})
test('a failing section shows a 403 explanation without breaking the others', async () => {
  mockApi({ ...base, 'GET /api/notifications': () => fail(403, 'no') })
  renderWithProviders(<MySpacePage />)
  expect(await screen.findByText('Sami Trabelsi')).toBeInTheDocument()
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(await screen.findByText('FA-9')).toBeInTheDocument()
})

// ── Each role sees only its own blocks, and never calls an endpoint it may not use ──────────────
const ROLE_ME = (role: string, operateur_id: number | null = null) => ({ ...base, 'GET /api/auth/me': { ...ME, role, operateur_id } })
const called = (calls: { path: string }[], part: string) => calls.some((c) => c.path.includes(part))

test('an operator sees his tasks and alerts, but no office notifications and no approvals', async () => {
  const calls = mockApi(ROLE_ME('OPERATOR', 3))
  renderWithProviders(<MySpacePage />)
  expect(await screen.findByRole('link', { name: 'OF-12 — Axe' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull()
  expect(screen.queryByRole('region', { name: 'Approbations en attente' })).toBeNull()
  expect(screen.queryByText('FA-9')).toBeNull()
  expect(called(calls, '/api/notifications')).toBe(false)
  expect(called(calls, '/api/approvals')).toBe(false)
})
test('finance sees notifications and approvals but sends no operator-screen request', async () => {
  const calls = mockApi(ROLE_ME('FINANCE'))
  renderWithProviders(<MySpacePage />)
  expect(await screen.findByRole('region', { name: 'Notifications' })).toBeInTheDocument()
  expect(await screen.findByText('FA-9')).toBeInTheDocument()
  expect(called(calls, '/api/dashboard/operator')).toBe(false)
})
test.each(['CHEF_ATELIER', 'WAREHOUSE_MANAGER', 'QUALITY_MANAGER'])('%s gets notifications but no approvals block', async (role) => {
  const calls = mockApi(ROLE_ME(role))
  renderWithProviders(<MySpacePage />)
  expect(await screen.findByRole('region', { name: 'Notifications' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Approbations en attente' })).toBeNull()
  expect(called(calls, '/api/approvals')).toBe(false)
})
test.each(['ADMIN', 'MANAGER', 'SUPERVISOR', 'FINANCE'])('%s, who decides approvals, gets the approvals block', async (role) => {
  mockApi(ROLE_ME(role))
  renderWithProviders(<MySpacePage />)
  expect(await screen.findByRole('region', { name: 'Approbations en attente' })).toBeInTheDocument()
})
test.each(['WAREHOUSE_MANAGER', 'QUALITY_MANAGER', 'FINANCE'])('%s linked to an operator still never calls operator screens', async (role) => {
  const calls = mockApi(ROLE_ME(role, 3))
  renderWithProviders(<MySpacePage />)
  expect(await screen.findByText('Sami Trabelsi')).toBeInTheDocument()
  expect(called(calls, '/api/dashboard/operator')).toBe(false)
})

test('a notification with its values is written in the screen language', async () => {
  mockApi({ 'GET /api/auth/me': { id: 1, nom: 'A', prenom: 'B', role: 'ADMIN' }, 'GET /api/notifications': { items: [{ type: 'retard', level: 'danger', doc_id: 3, title: 'server text', detail: 'x', params: { numero: 'OF-9', product: 'Vis', days: 4 } }] }, 'GET /api/notifications/lues': { keys: [] }, 'GET /api/approvals': [] })
  renderWithProviders(<MySpacePage />)
  expect(await screen.findByRole('link', { name: 'OF en retard — OF-9' })).toBeInTheDocument()
  expect(screen.getByText('Vis · 4 jours de retard')).toBeInTheDocument()
})

test('a count alert about other items is a new alert, even with the same count', () => {
  const n = { type: 'da', title: '3 demandes d’achat à approuver' }
  expect(nKey({ ...n, ref: 'aaa' })).not.toBe(nKey({ ...n, ref: 'bbb' }))
  expect(nKey(n)).toBe('da::3 demandes d’achat à approuver')
})

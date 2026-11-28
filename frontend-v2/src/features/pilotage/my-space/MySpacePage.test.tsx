import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { MySpacePage } from './MySpacePage'

const ME = { id: 7, sub: '7', role: 'OPERATOR', nom: 'Trabelsi', prenom: 'Sami', operateur_id: 3, mfa_verified: true, auth_method: 'password' }
const NOTIFS = {
  total: 3, danger: 2, warning: 0, info: 1, refreshed_at: '10:00',
  items: [
    { type: 'retard', level: 'danger', doc_id: 12, title: 'OF en retard — OF-12', detail: 'Axe · +2 jour(s) de retard' },
    { type: 'stock', level: 'danger', doc_id: 2, title: 'Stock critique — Tôle', detail: 'Stock: 1 / Min: 5' },
    { type: 'da', level: 'info', title: '2 demande(s) d’achat à approuver', detail: 'En attente' },
  ],
}
const base = {
  'GET /api/auth/me': ME,
  'GET /api/notifications': NOTIFS,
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
  expect(screen.getAllByText('Opérateur').length).toBeGreaterThan(0)
  expect(screen.queryByText(/mot de passe/i)).toBeNull()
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
test('notifications link to their module and can be marked read locally', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<MySpacePage />)
  const sec = within(await screen.findByRole('region', { name: 'Notifications' }))
  expect(await sec.findByRole('link', { name: /OF en retard — OF-12/ })).toHaveAttribute('href', '/production/work-orders/12')
  expect(sec.getByRole('link', { name: /d’achat/ })).toHaveAttribute('href', '/purchasing/requests')
  expect(sec.getByText('3 non lues')).toBeInTheDocument()
  await u.click(sec.getByRole('button', { name: 'Tout marquer comme lu' }))
  expect(sec.getByText('0 non lue')).toBeInTheDocument()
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

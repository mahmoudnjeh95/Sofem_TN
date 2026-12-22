import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, renderWithProviders } from '../test/mockApi'
import { NotificationBell } from './NotificationBell'

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('counts unread notifications and clears one that is opened', async () => {
  const u = userEvent.setup()
  let read: string[] = []
  mockApi({ 'GET /api/notifications/lues': () => ({ keys: read }), 'POST /api/notifications/lues': () => { read = ['retard:7:OF-7 en retard']; return { ok: true } }, 'GET /api/notifications': { total: 1, items: [{ type: 'retard', level: 'danger', doc_id: 7, title: 'OF-7 en retard' }] } })
  renderWithProviders(<NotificationBell role="ADMIN" />)
  await u.click(await screen.findByRole('button', { name: 'Notifications non lues : 1' }))
  const link = screen.getByRole('link', { name: /OF-7 en retard/ })
  expect(link).toHaveAttribute('href', '/production/work-orders/7')
  await u.click(link)
  expect(await screen.findByRole('button', { name: 'Notifications non lues : 0' })).toBeInTheDocument()
})
test('an operator has no bell', () => {
  mockApi({})
  renderWithProviders(<NotificationBell role="OPERATOR" />)
  expect(screen.queryByRole('button')).toBeNull()
})

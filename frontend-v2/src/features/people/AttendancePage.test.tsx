import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, renderWithProviders } from '../../test/mockApi'
import { AttendancePage } from './AttendancePage'

afterEach(() => vi.unstubAllGlobals())

test('shows who is absent and lets a manager fix an end of shift', async () => {
  const u = userEvent.setup()
  const calls = mockApi({
    'GET /api/shifts/attendance': [
      { id: 5, user_id: 1, prenom: 'Sami', nom: 'T', role: 'OPERATOR', start_time: '2026-12-01T07:00:00+01:00', end_time: null, hours_worked: 3 },
      { id: null, user_id: 2, prenom: 'Ali', nom: 'B', role: 'OPERATOR', start_time: null, end_time: null, hours_worked: null },
    ],
    'PUT /api/shifts/5/end': { ok: true },
  })
  renderWithProviders(<AttendancePage />)
  expect(await screen.findByText('Ali B')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Corriger le départ de Sami T' }))
  await u.type(screen.getByLabelText('Heure de départ de Sami T'), '16:30')
  await u.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ time: '16:30' }))
})

test('the month view totals each person and opens the day to fix', async () => {
  const u = userEvent.setup()
  const calls = mockApi({
    'GET /api/shifts/attendance': [],
    'GET /api/shifts/attendance-month': [{ user_id: 1, prenom: 'Sami', nom: 'T', jours: 20, heures: 160.5, non_clotures: ['2026-11-04'] }],
  })
  renderWithProviders(<AttendancePage />)
  await u.click(screen.getByRole('button', { name: 'Par mois' }))
  expect(await screen.findByText('Sami T')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: '04/11/2026' }))
  await waitFor(() => expect(calls.at(-1)!.url).toContain('target_date=2026-11-04'))
})

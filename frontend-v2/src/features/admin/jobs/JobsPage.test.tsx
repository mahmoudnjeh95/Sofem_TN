import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { JobsPage, type Job, type JobsAnswer } from './JobsPage'

const failed: Job = { id: 41, type: 'email', status: 'failed', attempts: 5, max_attempts: 5, last_error: 'OSError: connection refused', created_at: '2026-12-20T09:30:00', request_id: 'abcdef0123456789', payload: { to: 'client@example.com', subject: 'Devis 12', pdf_b64: '<1200 chars>' } }
const waiting: Job = { id: 42, type: 'email', status: 'queued', attempts: 1, max_attempts: 5, last_error: null, created_at: '2026-12-20T09:31:00', payload: { to: 'other@example.com' } }
const answer = (jobs: Job[], extra: Partial<JobsAnswer['stats']> = {}, services: JobsAnswer['services'] = []): JobsAnswer => ({
  stats: { counts: { queued: 1, running: 0, done: 7, failed: 1, cancelled: 0 }, oldest_waiting_seconds: null, ...extra },
  services, jobs,
})

test('lists failed jobs first, with the recipient and the last error', async () => {
  const calls = mockApi({ 'GET /api/admin/jobs': answer([failed]) })
  renderWithProviders(<JobsPage />)
  expect(await screen.findByText('client@example.com')).toBeInTheDocument()
  expect(screen.getByText('OSError: connection refused')).toBeInTheDocument()
  expect(screen.getByText('5/5')).toBeInTheDocument()
  expect(calls[0].url).toContain('status=failed')
  expect(screen.getByRole('tab', { name: /En échec/ })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tab', { name: /En attente \(1\)/ })).toBeInTheDocument()
  expect(screen.queryByText(/pdf_b64|1200 chars/)).toBeNull()                // attachments are never displayed
})

test('retrying a failed job queues it again and refreshes the list', async () => {
  let list = [failed]
  const calls = mockApi({
    'GET /api/admin/jobs': () => answer(list),
    'POST /api/admin/jobs/41/retry': () => { list = []; return { ok: true } },
  })
  renderWithProviders(<JobsPage />)
  await userEvent.click(await screen.findByRole('button', { name: 'Relancer la tâche 41' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Tâche 41 remise en file d\'attente.')
  expect(calls.some((c) => c.method === 'POST' && c.path === '/api/admin/jobs/41/retry')).toBe(true)
  await waitFor(() => expect(screen.queryByText('client@example.com')).toBeNull())
})

test('cancelling asks first, and does nothing when declined', async () => {
  const calls = mockApi({ 'GET /api/admin/jobs': answer([waiting]), 'POST /api/admin/jobs/42/cancel': { ok: true } })
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  renderWithProviders(<JobsPage />)
  await userEvent.click(await screen.findByRole('tab', { name: /En attente/ }))
  await userEvent.click(await screen.findByRole('button', { name: 'Annuler la tâche 42' }))
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Annuler la tâche 42'))
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  confirm.mockReturnValue(true)
  await userEvent.click(screen.getByRole('button', { name: 'Annuler la tâche 42' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Tâche 42 annulée.')
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1)
  confirm.mockRestore()
})

test('running or finished jobs offer no action', async () => {
  mockApi({ 'GET /api/admin/jobs': answer([{ ...waiting, id: 50, status: 'running' }, { ...waiting, id: 51, status: 'done' }]) })
  renderWithProviders(<JobsPage />)
  await screen.findByText('other@example.com', { selector: 'td, div, span' }).catch(() => undefined)
  await waitFor(() => expect(screen.getAllByText('other@example.com').length).toBe(2))
  expect(screen.queryByRole('button', { name: /Relancer|Annuler la tâche/ })).toBeNull()
})

test('a server refusal is shown, not swallowed', async () => {
  mockApi({ 'GET /api/admin/jobs': answer([failed]), 'POST /api/admin/jobs/41/retry': () => fail(409, 'Seule une tâche en échec ou annulée peut être relancée') })
  renderWithProviders(<JobsPage />)
  await userEvent.click(await screen.findByRole('button', { name: 'Relancer la tâche 41' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Seule une tâche en échec')
})

test('shows an open circuit with its countdown, and warns when the queue is stuck', async () => {
  mockApi({ 'GET /api/admin/jobs': answer([], { oldest_waiting_seconds: 900 }, [
    { name: 'smtp', state: 'open', failures: 3, retry_in: 87 },
    { name: 'ttn:elfatoura.tradenet.com.tn', state: 'closed', failures: 0, retry_in: 0 },
  ]) })
  renderWithProviders(<JobsPage />)
  await screen.findByText('smtp')
  const region = screen.getByRole('region', { name: /Services extérieurs/ })
  expect(within(region).getByText('smtp')).toBeInTheDocument()
  expect(within(region).getByText('Coupé')).toBeInTheDocument()
  expect(within(region).getByText('nouvel essai dans 87 s')).toBeInTheDocument()
  expect(within(region).getByText('OK')).toBeInTheDocument()
  expect(screen.getByText(/attend depuis 900 s/)).toBeInTheDocument()
  expect(screen.getByText('Aucune tâche en échec.')).toBeInTheDocument()
})

test('a failed load offers a retry', async () => {
  mockApi({ 'GET /api/admin/jobs': () => fail(500, 'Erreur interne du serveur') })
  renderWithProviders(<JobsPage />)
  expect(await screen.findByRole('button', { name: /Réessayer/ })).toBeInTheDocument()
})

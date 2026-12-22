import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, renderWithProviders } from '../../../test/mockApi'
import { ApprovalsPage } from './ApprovalsPage'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

test('two requests are approved with one confirmation', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN')
  const u = userEvent.setup()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  const req = (id: number) => ({ id, document_type: 'DEVIS', document_id: id, document_numero: `DEV-${id}`, amount: 100, statut: 'PENDING' })
  const calls = mockApi({ 'GET /api/approvals': [req(1), req(2)], 'POST /api/approvals/1/approve': { ok: true }, 'POST /api/approvals/2/approve': { ok: true } })
  renderWithProviders(<ApprovalsPage />)
  await u.click(await screen.findByRole('checkbox', { name: 'Tout sélectionner' }))
  await u.click(screen.getByRole('button', { name: 'Approuver la sélection (2)' }))
  await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2))
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(await screen.findByText(/approuvée/)).toBeInTheDocument()
})

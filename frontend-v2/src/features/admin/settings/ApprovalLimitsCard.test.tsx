import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, renderWithProviders } from '../../../test/mockApi'
import { ApprovalLimitsCard } from './ApprovalLimitsCard'

const DATA = { limits: [{ role: 'FINANCE', document_type: 'FACTURE', max_amount: '5000.000' }], enforced: { FACTURE: ['MANAGER', 'FINANCE'] } }
afterEach(() => vi.unstubAllGlobals())

test('the administrator sets and clears a limit; only what changed is sent', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/authz/approval-limits': DATA, 'PUT /api/authz/approval-limits': { ok: true } })
  renderWithProviders(<ApprovalLimitsCard admin />)
  const fin = await screen.findByLabelText(/^Finance/)
  expect(fin).toHaveValue('5000')
  const man = screen.getByLabelText(/^(Manager|Responsable|Directeur|Gérant)/)
  await u.type(man, '-3'); await u.click(screen.getByRole('button', { name: 'Enregistrer les plafonds' }))
  expect(await screen.findByText(/montant positif/)).toBeInTheDocument()
  await u.clear(man); await u.type(man, '20 000,5'); await u.clear(fin)
  await u.click(screen.getByRole('button', { name: 'Enregistrer les plafonds' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ limits: [{ role: 'MANAGER', document_type: 'FACTURE', max_amount: 20000.5 }, { role: 'FINANCE', document_type: 'FACTURE', max_amount: null }] }))
  expect(await screen.findByText('Plafonds enregistrés.')).toBeInTheDocument()
})
test('others only read them', async () => {
  mockApi({ 'GET /api/authz/approval-limits': DATA })
  renderWithProviders(<ApprovalLimitsCard admin={false} />)
  expect(await screen.findByLabelText(/^Finance/)).toBeDisabled()
  expect(screen.queryByRole('button')).toBeNull()
})

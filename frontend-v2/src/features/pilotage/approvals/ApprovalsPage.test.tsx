import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { ApprovalsPage } from './ApprovalsPage'

const ROWS = [
  { id: 1, document_type: 'FACTURE', document_id: 12, document_numero: 'FAC-0012', action: 'STATUT:ENVOYEE', amount: 15000, statut: 'PENDING', requested_by_nom: 'Sami Trabelsi', requested_role: 'FINANCE', created_at: '2026-11-20T09:30:00' },
  { id: 2, document_type: 'FACTURE', document_id: 9, document_numero: 'FAC-0009', action: 'STATUT:ENVOYEE', amount: 800, statut: 'APPROVED', requested_by_nom: 'Leila Gharbi', requested_role: 'FINANCE', decided_by_nom: 'Admin', created_at: '2026-11-10T09:30:00' },
  { id: 3, document_type: 'DEVIS', document_id: 4, document_numero: 'DEV-0004', action: 'VALIDATE', amount: 500, statut: 'REJECTED', requested_by_nom: 'Leila Gharbi', motif: 'Trop cher', created_at: '2026-11-05T09:30:00' },
]
const base = { 'GET /api/approvals': ROWS }
const dlg = () => within(screen.getByRole('dialog'))
beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN') })
afterEach(() => vi.unstubAllGlobals())

test('shows pending requests first and the history on its tab', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  renderWithProviders(<ApprovalsPage />)
  expect(await screen.findByText('FAC-0012')).toBeInTheDocument()
  expect(screen.queryByText('FAC-0009')).not.toBeInTheDocument()
  expect(calls[0].url).toContain('statut=ALL')
  await u.click(screen.getByRole('tab', { name: 'Historique' }))
  expect(await screen.findByText('FAC-0009')).toBeInTheDocument()
  expect(screen.getByText('DEV-0004')).toBeInTheDocument()
  expect(screen.queryByText('FAC-0012')).not.toBeInTheDocument()
})
test('drawer shows amount, document link and approves after confirmation', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/approvals/1/approve': { ok: true, statut: 'APPROVED' } })
  renderWithProviders(<ApprovalsPage />)
  await u.click(await screen.findByText('FAC-0012'))
  expect(dlg().getByText(/15\s?000[,.]000/)).toBeInTheDocument()
  expect(dlg().getByRole('link', { name: 'Ouvrir le document' })).toHaveAttribute('href', '/sales/invoices/12')
  expect(dlg().getByText('Passage au statut ENVOYEE')).toBeInTheDocument()
  await u.click(dlg().getByRole('button', { name: 'Approuver' }))
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’approbation' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({})
})
test('rejection sends the reason', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/approvals/1/reject': { ok: true } })
  renderWithProviders(<ApprovalsPage />)
  await u.click(await screen.findByText('FAC-0012'))
  await u.click(dlg().getByRole('button', { name: 'Refuser' }))
  await u.type(dlg().getByLabelText('Motif du refus (facultatif)'), 'Budget')
  await u.click(dlg().getByRole('button', { name: 'Confirmer le refus' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ motif: 'Budget' })
})
test('server refusal is shown in the drawer', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/approvals/1/approve': () => fail(403, 'Votre plafond ne couvre pas ce montant') })
  renderWithProviders(<ApprovalsPage />)
  await u.click(await screen.findByText('FAC-0012'))
  await u.click(dlg().getByRole('button', { name: 'Approuver' }))
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’approbation' }))
  expect(await dlg().findByText('Votre plafond ne couvre pas ce montant')).toBeInTheDocument()
})
test('non-managers see no decision buttons', async () => {
  localStorage.setItem('role', 'FINANCE')
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<ApprovalsPage />)
  await u.click(await screen.findByText('FAC-0012'))
  expect(dlg().queryByRole('button', { name: 'Approuver' })).not.toBeInTheDocument()
  expect(dlg().getByText('Seuls les managers peuvent approuver ou refuser.')).toBeInTheDocument()
})
test('decided items show who decided and the reason', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<ApprovalsPage />)
  await u.click(await screen.findByRole('tab', { name: 'Historique' }))
  await u.click(await screen.findByText('DEV-0004'))
  expect(dlg().getByText('Trop cher')).toBeInTheDocument()
  expect(dlg().queryByRole('button', { name: 'Approuver' })).not.toBeInTheDocument()
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/approvals': () => fail(403, 'Accès refusé') })
  renderWithProviders(<ApprovalsPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

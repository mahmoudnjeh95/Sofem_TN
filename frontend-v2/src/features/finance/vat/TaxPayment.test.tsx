import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, renderWithProviders } from '../../../test/mockApi'
import { TaxPayment } from './TaxPayment'

beforeEach(() => { localStorage.clear(); localStorage.setItem('role', 'ADMIN'); localStorage.setItem('token', 'x') })
afterEach(() => vi.unstubAllGlobals())

test('the amount due and the only bank account are proposed; the payment is sent once', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/tresorerie/comptes': { comptes: [{ id: 4, code: 'BQ', nom: 'BIAT', type: 'BANQUE', actif: true }] }, 'POST /api/tva/paiements': {} })
  renderWithProviders(<TaxPayment code="CNSS" periode="2026-T3" due={1250.5} />)
  await u.click(screen.getByRole('button', { name: 'Enregistrer le paiement' }))
  expect(await screen.findByLabelText('Montant payé')).toHaveValue('1250,500')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled())
  await u.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ code: 'CNSS', periode: '2026-T3', compte_id: 4, montant: 1250.5 })
})
test('once paid, the date and account are shown and nothing can be paid again', () => {
  mockApi({})
  renderWithProviders(<TaxPayment code="DECLARATION" periode="2026-11" due={10} paid={{ id: 1, date_mvt: '2026-12-20', montant: 10, compte: 'BIAT' }} />)
  expect(screen.getByText(/20\/12\/2026, depuis BIAT/)).toBeInTheDocument()
  expect(screen.queryByRole('button')).toBeNull()
})

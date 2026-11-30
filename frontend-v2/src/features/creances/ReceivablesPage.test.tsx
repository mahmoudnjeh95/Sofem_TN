import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { isoToday } from '../../lib/dates'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { CLIENT_DETAIL, SUMMARY } from './receivablesFixtures'
import { ReceivablesPage } from './ReceivablesPage'

const base = { 'GET /api/creances/summary': SUMMARY, 'GET /api/creances/client/5': CLIENT_DETAIL }
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))
async function openClient() {
  const u = userEvent.setup()
  renderWithProviders(<ReceivablesPage />)
  await u.click(await screen.findByText('Delta Mécanique'))
  await dlg().findByText('FAC-0021')
  return u
}

test('shows the aging totals and one row per customer with its reminder level', async () => {
  mockApi(base)
  renderWithProviders(<ReceivablesPage />)
  expect(await screen.findByText('Delta Mécanique')).toBeInTheDocument()
  const totals = screen.getByRole('region', { name: 'Total dû' })
  expect(totals).toHaveTextContent(/590/)
  expect(totals).toHaveTextContent('+90 j')
  expect(screen.getByText('Niveau 4')).toBeInTheDocument()
  expect(screen.getByText('Niveau 1')).toBeInTheDocument()
})
test('opening a customer lists its open invoices, lateness, payments and reminders', async () => {
  mockApi(base)
  await openClient()
  expect(dlg().getByText('26 j de retard')).toBeInTheDocument()
  expect(dlg().getByText('FAC-0022')).toBeInTheDocument()
  expect(dlg().getByText('ENC-2026-001')).toBeInTheDocument()
  expect(dlg().getByText('Premier rappel')).toBeInTheDocument()
})
test('collecting spreads the amount over the oldest invoices automatically', async () => {
  mockApi(base)
  const u = await openClient()
  await u.click(dlg().getByRole('button', { name: 'Encaisser' }))
  await u.type(dlg().getByLabelText('Montant reçu'), '350')
  const rows = dlg().getAllByRole('row')
  expect(within(rows[1]).getByLabelText('Affecté')).toHaveValue('300')
  expect(within(rows[2]).getByLabelText('Affecté')).toHaveValue('50')
})
test('an amount above every balance shows the advance', async () => {
  mockApi(base)
  const u = await openClient()
  await u.click(dlg().getByRole('button', { name: 'Encaisser' }))
  await u.type(dlg().getByLabelText('Montant reçu'), '600')
  expect(dlg().getByText(/Avance \(non affecté\)/)).toHaveTextContent(/100/)
})
test('records the payment with the exact body, then confirms and refreshes', async () => {
  const calls = mockApi({ ...base, 'POST /api/encaissements': { id: 9, numero: 'ENC-2026-002' } })
  const u = await openClient()
  await u.click(dlg().getByRole('button', { name: 'Encaisser' }))
  await u.click(dlg().getByLabelText('Mode de règlement'))
  await u.click(screen.getByRole('option', { name: 'Chèque' }))
  await u.type(dlg().getByLabelText('Montant reçu'), '350')
  await u.type(dlg().getByLabelText('Banque'), 'BIAT')
  await u.type(dlg().getByLabelText('Référence (n° chèque, virement…)'), 'CHQ-77')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Règlement enregistré')
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
    methode: 'CHEQUE', montant: 350, devise: 'TND', client_id: 5, date_paiement: isoToday(), banque: 'BIAT', reference: 'CHQ-77', notes: null,
    affectations: [{ facture_id: 21, montant_affecte: 300 }, { facture_id: 22, montant_affecte: 50 }],
  })
  await waitFor(() => expect(calls.filter((c) => c.path === '/api/creances/summary').length).toBeGreaterThanOrEqual(2))
})
test('an amount is required and nothing is posted without it', async () => {
  const calls = mockApi(base)
  const u = await openClient()
  await u.click(dlg().getByRole('button', { name: 'Encaisser' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await dlg().findByText('Saisissez le montant reçu.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('allocating more than received is refused with the excess named', async () => {
  const calls = mockApi(base)
  const u = await openClient()
  await u.click(dlg().getByRole('button', { name: 'Encaisser' }))
  await u.type(dlg().getByLabelText('Montant reçu'), '100')
  const first = within(dlg().getAllByRole('row')[1]).getByLabelText('Affecté')
  await u.clear(first)
  await u.type(first, '180')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await dlg().findByText(/dépasse le montant reçu de/)).toHaveTextContent(/80/)
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('allocating more than an invoice balance is refused', async () => {
  const calls = mockApi(base)
  const u = await openClient()
  await u.click(dlg().getByRole('button', { name: 'Encaisser' }))
  await u.type(dlg().getByLabelText('Montant reçu'), '1000')
  const second = within(dlg().getAllByRole('row')[2]).getByLabelText('Affecté')
  await u.clear(second)
  await u.type(second, '250')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await dlg().findByText(/dépasse le reste dû de la facture FAC-0022/)).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('a server error on the payment is shown', async () => {
  mockApi({ ...base, 'POST /api/encaissements': () => fail(409, 'Période clôturée') })
  const u = await openClient()
  await u.click(dlg().getByRole('button', { name: 'Encaisser' }))
  await u.type(dlg().getByLabelText('Montant reçu'), '50')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('Période clôturée')
})
test('a reminder defaults to the customer’s level and posts the exact body', async () => {
  const calls = mockApi({ ...base, 'POST /api/creances/relance': { id: 3 } })
  const u = await openClient()
  await u.click(dlg().getByRole('button', { name: 'Enregistrer une relance' }))
  expect(dlg().getByLabelText('Niveau de relance')).toHaveValue('Niveau 1')
  await u.click(dlg().getByLabelText('Canal'))
  await u.click(screen.getByRole('option', { name: 'Téléphone' }))
  await u.type(dlg().getByLabelText('Notes'), 'Appel direction')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer la relance' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Relance enregistrée')
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ client_id: 5, niveau: 1, canal: 'TELEPHONE', montant_du: 500, notes: 'Appel direction' })
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/creances/summary': () => fail(403, 'Accès refusé') })
  renderWithProviders(<ReceivablesPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

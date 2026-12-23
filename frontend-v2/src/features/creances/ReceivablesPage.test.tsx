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
  await dlg().findByRole('link', { name: 'FAC-0021' })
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
test('the customer drawer lists its withholdings and opens one to record the certificate', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'FINANCE')
  const retenues = [
    { id: 7, facture_id: 21, client_id: 5, taux: 1, base: 399, montant: 3.99, numero_certificat: null, date_certificat: null, statut: 'ATTENDU', facture_numero: 'FAC-0021', client_nom: 'Delta Mécanique' },
    { id: 8, facture_id: 22, client_id: 5, taux: 1, base: 199, montant: 1.99, numero_certificat: 'CR-9', date_certificat: '2026-11-15', statut: 'RECU', facture_numero: 'FAC-0022', client_nom: 'Delta Mécanique' },
    { id: 9, facture_id: 23, client_id: 5, taux: 1, base: 100, montant: 1, statut: 'ANNULE', facture_numero: 'FAC-0023', client_nom: 'Delta Mécanique' },
  ]
  const calls = mockApi({ ...base, 'GET /api/creances/client/5': { ...CLIENT_DETAIL, retenues }, 'PUT /api/retenues/7': { ok: true, statut: 'RECU' } })
  const u = await openClient()
  const sec = within(dlg().getByRole('heading', { name: 'Retenues à la source' }).closest('section')!)
  expect(sec.getByText('Certificat attendu')).toBeInTheDocument()
  expect(sec.getByText(/Certificat CR-9/)).toBeInTheDocument()
  expect(sec.queryByText('FAC-0023')).not.toBeInTheDocument()
  expect(sec.getByText(/1 certificat encore attendu/)).toBeInTheDocument()
  await u.click(sec.getByText('FAC-0021'))
  const d = within(await screen.findByRole('dialog', { name: 'Retenue sur FAC-0021' }))
  await u.type(d.getByLabelText('N° du certificat'), 'CR-10')
  await u.type(d.getByLabelText('Date du certificat'), '2026-12-01')
  await u.click(d.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toBeTruthy())
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ montant: 3.99, numero_certificat: 'CR-10', date_certificat: '2026-12-01' })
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
  expect(await dlg().findByRole('alert')).toHaveTextContent('Indiquez la date d’échéance du chèque ou de la traite.')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.type(dlg().getByLabelText('Échéance du chèque ou de la traite'), '15/01/2027')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await screen.findByText('Règlement enregistré')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
    methode: 'CHEQUE', montant: 350, devise: 'TND', client_id: 5, date_paiement: isoToday(), banque: 'BIAT', date_echeance: '2027-01-15', reference: 'CHQ-77', notes: null,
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
  expect(await screen.findByText('Relance enregistrée')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ client_id: 5, niveau: 1, canal: 'TELEPHONE', montant_du: 500, notes: 'Appel direction' })
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/creances/summary': () => fail(403, 'Accès refusé') })
  renderWithProviders(<ReceivablesPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

test('a link with ?client=<id> (from Studio) opens that customer’s drawer once the list is loaded, and closing it clears the link', async () => {
  mockApi(base)
  renderWithProviders(<ReceivablesPage />, '/sales/receivables?client=5')
  await screen.findByRole('dialog')
  await dlg().findByRole('link', { name: 'FAC-0021' })
  await userEvent.click(dlg().getByRole('button', { name: /fermer/i }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('the list shows the latest payment promise, flagged when its date has passed', async () => {
  const rows = SUMMARY.clients.map((c, i) => (i === 0 ? { ...c, promesse_date: '2099-01-15', promesse_note: 'Virement annoncé' } : { ...c, promesse_date: '2020-01-01', promesse_note: null }))
  mockApi({ ...base, 'GET /api/creances/summary': { ...SUMMARY, clients: rows } })
  renderWithProviders(<ReceivablesPage />)
  await screen.findByText('Delta Mécanique')
  expect(screen.getByTitle('Virement annoncé')).toHaveTextContent('15/01/2099')
  expect(screen.getByText(/non tenue/)).toBeInTheDocument()
})
test('a payment promise (date, amount, note) is recorded from the customer drawer', async () => {
  const calls = mockApi({ ...base, 'POST /api/creances/promesse': { id: 1 } })
  const u = await openClient()
  await u.click(dlg().getByRole('button', { name: 'Promesse de paiement' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer la promesse' }))
  expect(await dlg().findByText('Indiquez la date promise.')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Date promise'), '15/01/2027')
  await u.type(dlg().getByLabelText('Montant promis (facultatif)'), '250')
  await u.type(dlg().getByLabelText('Notes'), 'Après encaissement client')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer la promesse' }))
  expect(await dlg().findByText('Promesse de paiement enregistrée.')).toBeInTheDocument()
  const post = calls.find((c) => c.method === 'POST' && c.path === '/api/creances/promesse')!
  expect(post.body).toEqual({ client_id: 5, date_promesse: '2027-01-15', montant: 250, note: 'Après encaissement client' })
})

test('ticked customers get their reminder by e-mail after confirmation; formal notices are left out', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN')
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(true)
  const calls = mockApi({ ...base, 'GET /api/creances/client/5': { ...CLIENT_DETAIL, client: { ...CLIENT_DETAIL.client, email: 'compta@delta.tn' } }, 'POST /api/creances/relance/email': { id: 1 } })
  const u = userEvent.setup()
  renderWithProviders(<ReceivablesPage />)
  await screen.findByText('Delta Mécanique')
  await u.click(screen.getByRole('checkbox', { name: 'Tout sélectionner' }))
  await u.click(screen.getByRole('button', { name: 'Envoyer les relances (2)' }))
  expect(await screen.findByText('1 relance envoyée et notée.')).toBeInTheDocument()
  expect(screen.getByText(/Tunisie Câbles : mise en demeure/)).toBeInTheDocument()
  expect(ask.mock.calls[0][0]).toContain('Delta Mécanique (Niveau 1)')
  const sent = calls.filter((c) => c.method === 'POST')
  expect(sent).toHaveLength(1)
  expect(sent[0].body).toMatchObject({ client_id: 5, niveau: 1, to: 'compta@delta.tn' })
  ask.mockRestore()
})

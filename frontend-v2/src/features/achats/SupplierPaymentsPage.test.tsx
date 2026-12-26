import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { isoToday } from '../../lib/dates'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { FA } from './faFixtures'
import { SupplierPaymentsPage } from './SupplierPaymentsPage'

const FAS = [
  { ...FA, id: 50, fournisseur_id: 3, numero: 'FA-0050', fa_numero: 'FA-0050', date_echeance: '2027-01-21', montant_ttc: 2285.8, montant_paye: 0 },
  { ...FA, id: 52, fournisseur_id: 3, numero: 'FA-0052', fa_numero: 'FA-0052', date_echeance: '2026-12-01', montant_ttc: 500, montant_paye: 100, statut: 'PARTIELLE' },
  { ...FA, id: 53, fournisseur_id: 4, fournisseur: 'Bronze Import', numero: 'FA-0053', fa_numero: 'FA-0053', montant_ttc: 90, montant_paye: 0 },
  { ...FA, id: 51, fournisseur_id: 3, numero: 'FA-0051', fa_numero: 'FA-0051', statut: 'PAYEE', montant_paye: 2285.8 },
]
const PAYS = [{ id: 1, numero: 'PF-2026-001', fournisseur_nom: 'Aciers du Sahel', date_paiement: '2026-11-10', montant_total: 300, moyens: 'VIREMENT 300', factures: 'FA-0052', disponible: 0, statut: 'VALIDE' }]
const base = { 'GET /api/achats/paiements': PAYS, 'GET /api/achats/fa': FAS }
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))
async function openForm() {
  const u = userEvent.setup()
  renderWithProviders(<SupplierPaymentsPage />)
  await screen.findByText('PF-2026-001')
  await u.click(screen.getByRole('button', { name: 'Nouveau règlement' }))
  await u.click(dlg().getByLabelText('Fournisseur avec des factures ouvertes'))
  await u.click(await screen.findByRole('option', { name: /Aciers/ }))
  await dlg().findByText('FA-0052')
  return u
}
const lineRow = () => dlg().getAllByRole('row')[1]
const rowsOf = (table: number) => within(dlg().getAllByRole('table')[table]).getAllByRole('row')

test('lists payments with means, invoices settled and translated amounts', async () => {
  mockApi(base)
  renderWithProviders(<SupplierPaymentsPage />)
  expect(await screen.findByText('PF-2026-001')).toBeInTheDocument()
  expect(screen.getByText('Virement 300')).toBeInTheDocument()
  expect(screen.getByText('FA-0052')).toBeInTheDocument()
})
test('only suppliers with open invoices are offered and only their open invoices are listed, oldest due first', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<SupplierPaymentsPage />)
  await screen.findByText('PF-2026-001')
  await u.click(screen.getByRole('button', { name: 'Nouveau règlement' }))
  await u.click(dlg().getByLabelText('Fournisseur avec des factures ouvertes'))
  expect(await screen.findByRole('option', { name: /Aciers/ })).toBeInTheDocument()
  expect(screen.getByRole('option', { name: /Bronze/ })).toBeInTheDocument()
  await u.click(screen.getByRole('option', { name: /Aciers/ }))
  const inv = await dlg().findAllByRole('row')
  expect(inv.map((r) => r.textContent).join(' ')).toMatch(/FA-0052.*FA-0050/)
  expect(dlg().queryByText('FA-0051')).toBeNull()
})
test('the amount is spread over the oldest invoices automatically', async () => {
  mockApi(base)
  const u = await openForm()
  await u.type(within(lineRow()).getByLabelText('Montant'), '1000')
  const alloc = rowsOf(1)
  expect(within(alloc[1]).getByLabelText('Affecté')).toHaveValue('400')
  expect(within(alloc[2]).getByLabelText('Affecté')).toHaveValue('600')
})
test('an amount above all balances shows the advance', async () => {
  mockApi(base)
  const u = await openForm()
  await u.type(within(lineRow()).getByLabelText('Montant'), '3000')
  expect(dlg().getByText(/Avance \(non affecté\)/)).toHaveTextContent(/314/)
})
test('records the payment with the exact body (explicit allocation, no server auto)', async () => {
  const calls = mockApi({ ...base, 'POST /api/achats/paiements': { id: 9, numero: 'PF-2026-002' } })
  const u = await openForm()
  const m = within(lineRow()).getByLabelText('Montant')
  await u.type(m, '1000')
  await u.type(within(lineRow()).getByLabelText('Référence'), 'VIR-123')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await screen.findByText('Règlement enregistré')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
    fournisseur_id: 3, date_paiement: isoToday(), notes: null, auto: false,
    lignes: [{ methode: 'VIREMENT', montant: 1000, reference: 'VIR-123' }],
    affectations: [{ fa_id: 52, montant: 400 }, { fa_id: 50, montant: 600 }],
  })
})
test('a cheque needs its number before anything is sent', async () => {
  const calls = mockApi(base)
  const u = await openForm()
  await u.click(within(lineRow()).getByLabelText('Moyen'))
  await u.click(screen.getByRole('option', { name: 'Chèque' }))
  await u.type(within(lineRow()).getByLabelText('Montant'), '200')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('Le n° du chèque est obligatoire.')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('a supplier and an amount are required', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  renderWithProviders(<SupplierPaymentsPage />)
  await screen.findByText('PF-2026-001')
  await u.click(screen.getByRole('button', { name: 'Nouveau règlement' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('Choisissez un fournisseur.')
  await u.click(dlg().getByLabelText('Fournisseur avec des factures ouvertes'))
  await u.click(await screen.findByRole('option', { name: /Aciers/ }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('Saisissez au moins un moyen de paiement avec un montant.')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('allocating more than an invoice balance or than the payment is refused', async () => {
  const calls = mockApi(base)
  const u = await openForm()
  await u.type(within(lineRow()).getByLabelText('Montant'), '1000')
  const first = within(rowsOf(1)[1]).getByLabelText('Affecté')
  await u.clear(first)
  await u.type(first, '450')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('dépasse le reste dû de la facture FA-0052')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('a cash payment above the limit asks for confirmation, then goes through', async () => {
  let n = 0
  const calls = mockApi({ ...base, 'POST /api/achats/paiements': () => (++n === 1 ? fail(409, 'Paiement en espèces de 6000 TND ≥ 5000 TND : confirmez') : { id: 10, numero: 'PF-2026-003' }) })
  const u = await openForm()
  await u.click(within(lineRow()).getByLabelText('Moyen'))
  await u.click(screen.getByRole('option', { name: 'Espèces' }))
  await u.type(within(lineRow()).getByLabelText('Montant'), '6000')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('confirmez')
  await u.click(dlg().getByLabelText('Je confirme ce paiement en espèces'))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2))
  expect(calls.filter((c) => c.method === 'POST')[1].body).toMatchObject({ confirmer_especes: true })
})
test('another server error is shown as is', async () => {
  mockApi({ ...base, 'POST /api/achats/paiements': () => fail(409, 'Période clôturée') })
  const u = await openForm()
  await u.type(within(lineRow()).getByLabelText('Montant'), '100')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('Période clôturée')
})
test('opening a payment shows its means and settled invoices', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'GET /api/achats/paiements/1': { ...PAYS[0], lignes: [{ id: 1, methode: 'VIREMENT', montant: 300, reference: 'VIR-9', statut: 'DEBITE' }], affectations: [{ id: 1, fa_id: 52, fa_numero: 'FA-0052', montant: 300 }] } })
  renderWithProviders(<SupplierPaymentsPage />)
  await u.click(await screen.findByText('PF-2026-001'))
  expect(await dlg().findByText('VIR-9')).toBeInTheDocument()
  expect(dlg().getByText('FA-0052')).toBeInTheDocument()
})
test('403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/achats/paiements': () => fail(403, 'Accès refusé') })
  renderWithProviders(<SupplierPaymentsPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
test('with a withholding, the invoice is settled by the money plus the withholding (nothing left open)', async () => {
  const rsFas = FAS.map((f) => (f.id === 50 ? { ...f, retenue_suggeree: { montant: 22.858, coche: true } } : f))
  const calls = mockApi({ ...base, 'GET /api/achats/fa': rsFas, 'POST /api/achats/paiements': { id: 9, numero: 'PF-2026-002' } })
  const u = await openForm()
  // 400 on FA-0052, then the rest of FA-0050 less its withholding: 2285,8 - 22,858
  await u.type(within(lineRow()).getByLabelText('Montant'), '2662.942')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await screen.findByText('Règlement enregistré')).toBeInTheDocument()
  const body = calls.find((c) => c.method === 'POST')!.body as { lignes: unknown[]; affectations: unknown[] }
  expect(body.lignes).toContainEqual({ methode: 'RETENUE', fa_id: 50, montant: 22.858 })
  expect(body.affectations).toEqual([{ fa_id: 52, montant: 400 }, { fa_id: 50, montant: 2285.8 }])
})
test('paying one invoice withholds nothing on the supplier\'s other invoices', async () => {
  const rsFas = FAS.map((f) => (f.id === 50 || f.id === 52 ? { ...f, retenue_suggeree: { montant: 5, coche: true } } : f))
  const calls = mockApi({ ...base, 'GET /api/achats/fa': rsFas, 'POST /api/achats/paiements': { id: 9, numero: 'PF-2026-002' } })
  const u = await openForm()
  await u.type(within(lineRow()).getByLabelText('Montant'), '395')   // FA-0052: 400 less its withholding
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le règlement' }))
  expect(await screen.findByText('Règlement enregistré')).toBeInTheDocument()
  const body = calls.find((c) => c.method === 'POST')!.body as { lignes: { methode: string; fa_id?: number }[]; affectations: unknown[] }
  expect(body.lignes.filter((l) => l.methode === 'RETENUE')).toEqual([{ methode: 'RETENUE', fa_id: 52, montant: 5 }])
  expect(body.affectations).toEqual([{ fa_id: 52, montant: 400 }])
})

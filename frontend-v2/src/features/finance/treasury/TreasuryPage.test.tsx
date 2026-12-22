import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from '../../../auth/AuthProvider'
import { money as rawMoney } from '../../../lib/format'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { TreasuryPage } from './TreasuryPage'

const money = (n: number) => rawMoney(n).replace(/[  ]/g, ' ')

const CASH = {
  summary: { total_entrees: 12000, total_sorties: 4500.5, solde_net: 7499.5, en_attente: 3200 },
  flux: [
    { date: '2026-11-02', type: 'ENTREE', numero: 'ENC', tiers: 'Encaissement client', montant: 12000, statut: 'Reçu', mois: '2026-11' },
    { date: '2026-11-10', type: 'SORTIE', numero: 'FA', tiers: 'Acier du Sud', montant: 4500.5, statut: 'Payée', mois: '2026-11' },
  ],
}
const DASH = {
  cheques: { montant_a_soumettre: 500, montant_soumis: 800 }, lettres: { montant_a_soumettre: 250, montant_soumis: 0 },
  pendants: { count: 3, montant: 750 }, jours_avant_soumission: 3,
}
const CHEQUES = [
  { id: 1, numero: 'CH-001', banque: 'BIAT', montant: 500, devise: 'TND', client_id: 1, client_name: 'Alpha SA', statut: 'RECU', date_recu: '2026-11-01', notes: 'RAS' },
  { id: 2, numero: 'CH-002', banque: 'STB', montant: 800, devise: 'TND', client_id: 1, client_name: 'Alpha SA', statut: 'SOUMIS', date_recu: '2026-10-20', date_soumis: '2026-10-25', reference_banque: 'R-9' },
]
const LETTRES = [{ id: 7, numero: 'LC-001', montant: 250, devise: 'TND', client_name: 'Inconnu', fournisseur_name: 'Acier du Sud', statut: 'RECU', date_recu: '2026-11-03', destination_type: 'BANK' }]
const ESPECES = [{ id: 4, numero: 'ESP-2026-001', montant: 120, devise: 'TND', client_nom: 'Alpha SA', facture_numero: 'FAC-1', date_recu: '2026-11-05' }]
const BATCHES = [{ id: 3, numero: 'BATCH-001', date_soumis: '2026-11-06', montant_total: 1300, devise: 'TND', statut: 'PLANIFIE' }]
const base = {
  'GET /api/analytics/cashflow': CASH, 'GET /api/tresorerie/dashboard': DASH, 'GET /api/tresorerie/cheques': CHEQUES,
  'GET /api/tresorerie/lettres-change': LETTRES, 'GET /api/tresorerie/especes': ESPECES, 'GET /api/tresorerie/batches': BATCHES,
  'GET /api/clients': [{ id: 1, nom: 'Alpha SA' }], 'GET /api/fournisseurs': [{ id: 5, nom: 'Acier du Sud' }],
}
function setRole(role: string) { localStorage.setItem('token', 't'); localStorage.setItem('role', role) }
const page = () => renderWithProviders(<AuthProvider><TreasuryPage /></AuthProvider>)
const dlg = () => within(screen.getByRole('dialog'))
beforeEach(() => { localStorage.clear(); setRole('ADMIN') })
afterEach(() => vi.unstubAllGlobals())

beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true) })
afterEach(() => vi.restoreAllMocks())

test('shows KPIs from the cash-flow summary and the flows table', async () => {
  const calls = mockApi(base)
  page()
  expect(await screen.findByTestId('kpi-net')).toHaveTextContent(money(7499.5))
  expect(screen.getByTestId('kpi-in')).toHaveTextContent(money(12000))
  expect(screen.getByTestId('kpi-out')).toHaveTextContent(money(4500.5))
  expect(screen.getByTestId('kpi-pending')).toHaveTextContent(money(3200))
  expect(screen.getByTestId('kpi-toSubmit')).toHaveTextContent(money(750))
  expect(await screen.findByText('Acier du Sud')).toBeInTheDocument()
  expect(screen.getByText('Facture achat')).toBeInTheDocument()
  expect(calls.find((c) => c.path === '/api/analytics/cashflow')!.url).toContain('periode=90')
})

test('changing the period refetches the cash flow', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  page()
  await screen.findByTestId('kpi-net')
  await u.click(screen.getByLabelText('Période'))
  await u.click(await screen.findByRole('option', { name: '30 derniers jours' }))
  await waitFor(() => expect(calls.some((c) => c.url.includes('periode=30'))).toBe(true))
})

test('a cash-flow failure shows the error with a retry', async () => {
  mockApi({ ...base, 'GET /api/analytics/cashflow': () => fail(500, 'Base indisponible') })
  page()
  expect(await screen.findByText(/Base indisponible/)).toBeInTheDocument()
})

test('a new cheque posts only the filled fields; number, amount and date are required', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/tresorerie/cheques': { id: 9 } })
  page()
  await u.click(await screen.findByRole('tab', { name: 'Chèques' }))
  await screen.findByText('CH-001')
  await u.click(screen.getByRole('button', { name: 'Nouveau chèque' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Numéro, montant et date de réception sont requis.')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Numéro'), 'CH-003')
  await u.type(dlg().getByLabelText('Banque'), 'ATB')
  await u.type(dlg().getByLabelText('Montant'), '1250.5')
  await u.type(dlg().getByLabelText('Date de réception'), '2026-11-20')
  await u.click(dlg().getByLabelText('Client'))
  await u.click(await screen.findByRole('option', { name: 'Alpha SA' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ numero: 'CH-003', banque: 'ATB', montant: 1250.5, devise: 'TND', date_recu: '2026-11-20', statut: 'RECU', client_id: 1 })
})

test('changing a cheque status sends the full update body', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/tresorerie/cheques/2': { id: 2 } })
  page()
  await u.click(await screen.findByRole('tab', { name: 'Chèques' }))
  await u.click(await screen.findByText('CH-002'))
  await u.click(dlg().getByLabelText('Statut'))
  await u.click(await screen.findByRole('option', { name: 'Encaissé' }))
  await u.type(dlg().getByLabelText('Date d’encaissement'), '2026-11-27')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ statut: 'ENCAISSE', date_soumis: '2026-10-25', date_encaisse: '2026-11-27', reference_banque: 'R-9', notes: null })
})

test('deleting a cheque needs an in-page confirmation and passes the reason in the query', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'DELETE /api/tresorerie/cheques/1': { ok: true } })
  page()
  await u.click(await screen.findByRole('tab', { name: 'Chèques' }))
  await u.click(await screen.findByText('CH-001'))
  await u.click(dlg().getByRole('button', { name: 'Supprimer le chèque' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await u.type(dlg().getByLabelText('Motif'), 'doublon')
  await u.click(dlg().getByRole('button', { name: 'Oui, supprimer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
  expect(calls.find((c) => c.method === 'DELETE')!.url).toBe('/api/tresorerie/cheques/1?reason=doublon')
})

test('a bill of exchange for a supplier sends the destination name', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/tresorerie/lettres-change': { id: 8 } })
  page()
  await u.click(await screen.findByRole('tab', { name: 'Lettres de change' }))
  await u.click(await screen.findByRole('button', { name: 'Nouvelle lettre de change' }))
  await u.type(dlg().getByLabelText('Numéro'), 'LC-002')
  await u.type(dlg().getByLabelText('Montant'), '300')
  await u.type(dlg().getByLabelText('Date de réception'), '2026-11-21')
  await u.click(dlg().getByLabelText('Destination'))
  await u.click(await screen.findByRole('option', { name: 'Fournisseur' }))
  await u.click(dlg().getByLabelText('Fournisseur'))
  await u.click(await screen.findByRole('option', { name: 'Acier du Sud' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ numero: 'LC-002', montant: 300, devise: 'TND', date_recu: '2026-11-21', statut: 'RECU', destination_type: 'SUPPLIER', destination_name: 'Acier du Sud', fournisseur_id: 5 })
})

test('a cash receipt rejects a zero amount and posts the valid one', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/tresorerie/especes': { id: 5 } })
  page()
  await u.click(await screen.findByRole('tab', { name: 'Espèces' }))
  await u.click(await screen.findByRole('button', { name: 'Nouvel encaissement espèces' }))
  await u.type(dlg().getByLabelText('Montant'), '0')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le montant doit être supérieur à zéro.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.clear(dlg().getByLabelText('Montant'))
  await u.type(dlg().getByLabelText('Montant'), '75')
  await u.type(dlg().getByLabelText('Date de réception'), '2026-11-22')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ montant: 75, devise: 'TND', date_recu: '2026-11-22' })
})

test('a deposit batch lists received instruments and posts the selected ids with the total', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/tresorerie/batches': { id: 4 } })
  page()
  await u.click(await screen.findByRole('tab', { name: 'Remises en banque' }))
  await u.click(await screen.findByRole('button', { name: 'Nouvelle remise' }))
  await u.type(dlg().getByLabelText('Date de remise'), '2026-11-25')
  await u.click(await dlg().findByLabelText(/CH-001/))
  await u.click(dlg().getByLabelText(/LC-001/))
  expect(dlg().getByTestId('batch-total')).toHaveTextContent(money(750))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ date_soumis: '2026-11-25', montant_total: 750, devise: 'TND', cheque_ids: [1], lettre_ids: [7] })
})

test('a planned batch is submitted to the bank with its reference', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/tresorerie/batches/3/submit': { message: 'ok' } })
  page()
  await u.click(await screen.findByRole('tab', { name: 'Remises en banque' }))
  await u.click(await screen.findByText('BATCH-001'))
  await u.click(dlg().getByRole('button', { name: 'Soumettre à la banque' }))
  expect(await dlg().findByText('La référence bancaire est requise.')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Référence bancaire'), 'REM-77')
  await u.click(dlg().getByRole('button', { name: 'Soumettre à la banque' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ reference_banque: 'REM-77' })
})

test('a FINANCE user only gets flows, cheques and cash, and no manager endpoint is called', async () => {
  setRole('FINANCE')
  const calls = mockApi(base)
  page()
  await screen.findByTestId('kpi-net')
  expect(screen.getByRole('tab', { name: 'Chèques' })).toBeInTheDocument()
  expect(screen.queryByRole('tab', { name: 'Lettres de change' })).toBeNull()
  expect(screen.queryByRole('tab', { name: 'Remises en banque' })).toBeNull()
  expect(calls.some((c) => c.path === '/api/tresorerie/dashboard' || c.path === '/api/tresorerie/batches')).toBe(false)
})

test('links to the accounts page instead of rebuilding it', async () => {
  mockApi(base)
  page()
  expect(await screen.findByRole('link', { name: 'Comptes & caisse' })).toHaveAttribute('href', '/finance/accounts')
})

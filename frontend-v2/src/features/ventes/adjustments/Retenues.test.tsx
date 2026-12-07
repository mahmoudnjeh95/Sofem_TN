import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { RetenuesPage } from './RetenuesPage'

const RET = [
  { id: 1, facture_id: 11, client_id: 5, taux: 1, base: 1190, montant: 11.9, numero_certificat: null, date_certificat: null, statut: 'ATTENDU', notes: null, facture_numero: 'FAC-0011', date_facture: '2026-11-02', client_nom: 'Delta Mécanique' },
  { id: 2, facture_id: 12, client_id: 6, taux: 1.5, base: 2000, montant: 30, numero_certificat: 'CR-77', date_certificat: '2026-11-10', statut: 'RECU', notes: null, facture_numero: 'FAC-0012', date_facture: '2026-11-03', client_nom: 'Omega SA' },
  { id: 3, facture_id: 13, client_id: 6, taux: 1, base: 500, montant: 5, statut: 'ANNULE', facture_numero: 'FAC-0013', client_nom: 'Omega SA' },
]
const FACS = [
  { id: 21, numero: 'FAC-0021', client_id: 5, client_name: 'Delta Mécanique', statut: 'ENVOYEE', montant_ttc: 2380.5, montant_paye: 0, timbre: 1, reste_a_payer: 2380.5 },
  { id: 11, numero: 'FAC-0011', client_id: 5, client_name: 'Delta Mécanique', statut: 'ENVOYEE', montant_ttc: 1191, montant_paye: 0, timbre: 1, reste_a_payer: 1191 },
]
const base = { 'GET /api/retenues': RET, 'GET /api/factures': FACS, 'GET /api/settings/flat': { retenue_source_taux: 1 } }
beforeEach(() => { localStorage.clear(); { localStorage.setItem('token', 't'); localStorage.setItem('role', 'FINANCE') } })
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))

test('lists withholdings with status badges', async () => {
  mockApi(base)
  renderWithProviders(<RetenuesPage />)
  expect(await screen.findByText('FAC-0011')).toBeInTheDocument()
  expect(screen.getByText('Certificat attendu')).toBeInTheDocument()
  expect(screen.getByText('Certificat reçu')).toBeInTheDocument()
})

test('the summary totals certificates received per month and counts those still expected', async () => {
  mockApi(base)
  renderWithProviders(<RetenuesPage />)
  const sum = within(await screen.findByRole('region', { name: 'Certificats reçus par mois' }))
  expect(sum.getByText('novembre')).toBeInTheDocument()
  expect(sum.getByText('Total 2026')).toBeInTheDocument()
  expect(sum.getByText('Total 2026').closest('tr')).toHaveTextContent(/30,000/)
  expect(sum.getByText(/1 certificat encore attendu/)).toBeInTheDocument()
})

test('creating posts the exact body: rate and amount computed like the backend (stamp excluded)', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/retenues': { id: 9, statut: 'ATTENDU' } })
  renderWithProviders(<RetenuesPage />)
  await screen.findByText('FAC-0011')
  await u.click(screen.getByRole('button', { name: 'Nouvelle retenue à la source' }))
  await u.click(dlg().getByLabelText('Facture'))
  // FAC-0011 already has a withholding: only FAC-0021 is offered, with its balance
  expect(screen.queryByText(/FAC-0011 ·/)).not.toBeInTheDocument()
  await u.click(await screen.findByText(/FAC-0021 · Delta Mécanique/))
  await u.click(dlg().getByLabelText('Taux de retenue'))
  await u.click(await screen.findByRole('option', { name: '1.5 %' }))
  expect(dlg().getByLabelText('Montant')).toHaveValue('35.693') // 2379.5 * 1.5 %
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toBeTruthy())
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ facture_id: 21, taux: 1.5, montant: 35.693 })
})

test('an amount above the invoice balance is refused before sending', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/retenues': [] })
  renderWithProviders(<RetenuesPage />)
  await u.click(await screen.findByRole('button', { name: 'Nouvelle retenue à la source' }))
  await u.click(dlg().getByLabelText('Facture'))
  await u.click(await screen.findByText(/FAC-0011 · Delta Mécanique/))
  const m = dlg().getByLabelText('Montant')
  await u.clear(m); await u.type(m, '5000')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('Montant invalide')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})

test('recording the certificate sends PUT with the certificate fields', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/retenues/1': { ok: true, statut: 'RECU' } })
  renderWithProviders(<RetenuesPage />)
  await u.click(await screen.findByText('FAC-0011'))
  await u.type(dlg().getByLabelText('N° du certificat'), 'CR-100')
  await u.type(dlg().getByLabelText('Date du certificat'), '2026-11-20')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toBeTruthy())
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ montant: 11.9, numero_certificat: 'CR-100', date_certificat: '2026-11-20' })
})

test('cancelling needs an in-page confirmation with a reason and posts it', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/retenues/1/annuler': { ok: true } })
  renderWithProviders(<RetenuesPage />)
  await u.click(await screen.findByText('FAC-0011'))
  await u.click(dlg().getByRole('button', { name: 'Annuler la retenue' }))
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’annulation' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('3 caractères')
  await u.type(dlg().getByLabelText('Motif (obligatoire)'), 'Erreur de saisie')
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’annulation' }))
  await waitFor(() => expect(calls.find((c) => c.path === '/api/retenues/1/annuler')).toBeTruthy())
  expect(calls.find((c) => c.path === '/api/retenues/1/annuler')!.body).toEqual({ motif: 'Erreur de saisie' })
})

test('a 403 shows an explanation', async () => {
  mockApi({ 'GET /api/retenues': () => fail(403, 'Accès refusé') })
  renderWithProviders(<RetenuesPage />)
  expect(await screen.findByRole('alert')).toBeInTheDocument()
})

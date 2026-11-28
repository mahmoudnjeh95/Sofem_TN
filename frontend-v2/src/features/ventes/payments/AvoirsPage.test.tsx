import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { AvoirsPage } from './AvoirsPage'

const AV = [
  { id: 1, numero: 'AV-2026-001', facture_id: 5, facture_numero: 'FA-2026-005', client_id: 3, client_nom: 'Sotex', date_avoir: '2026-11-02', motif: 'Retour', montant_ht: 100, montant_ttc: 119, statut: 'VALIDE', montant_affecte: 19, montant_rembourse: 0, disponible: 100 },
  { id: 2, numero: 'AV-2026-002', facture_id: 6, facture_numero: 'FA-2026-006', client_id: 4, client_nom: 'Medis', date_avoir: '2026-11-03', motif: 'Erreur', montant_ttc: 50, statut: 'ANNULE', montant_affecte: 0, montant_rembourse: 0, disponible: 0, annule_motif: 'Doublon' },
]
const DETAIL = { ...AV[0], lignes: [{ id: 1, designation: 'Axe Ø120', quantite: 1, prix_unitaire_ht: 100, montant_ttc: 119 }], affectations: [{ id: 9, facture_id: 7, facture_numero: 'FA-2026-007', montant: 19 }], remboursements: [] }
const base = { 'GET /api/avoirs': AV, 'GET /api/avoirs/1': DETAIL, 'GET /api/avoirs/2': { ...AV[1], lignes: [], affectations: [], remboursements: [] } }
const dlg = () => within(screen.getByRole('dialog'))
beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 'x'); localStorage.setItem('role', 'ADMIN') })
afterEach(() => vi.unstubAllGlobals())

test('lists credit notes with status and opens the detail with allocations', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<AvoirsPage />)
  expect(await screen.findByText('AV-2026-001')).toBeInTheDocument()
  expect(screen.getByText('Annulé')).toBeInTheDocument()
  await u.click(screen.getByText('AV-2026-001'))
  expect(await dlg().findByText('FA-2026-007')).toBeInTheDocument()
  expect(dlg().getByText('Axe Ø120')).toBeInTheDocument()
})
test('cancelling needs the in-page confirmation and a reason, then posts the motif', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/avoirs/1/annuler': { ok: true } })
  renderWithProviders(<AvoirsPage />)
  await u.click(await screen.findByText('AV-2026-001'))
  await u.click(await dlg().findByRole('button', { name: 'Annuler cet avoir' }))
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’annulation' }))
  expect(await dlg().findByText('Le motif est obligatoire (3 caractères minimum).')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Motif de l’annulation (obligatoire)'), 'Erreur de saisie')
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’annulation' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ motif: 'Erreur de saisie' })
})
test('shows the server refusal when cancelling fails', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/avoirs/1/annuler': () => fail(409, 'Cet avoir a été remboursé') })
  renderWithProviders(<AvoirsPage />)
  await u.click(await screen.findByText('AV-2026-001'))
  await u.click(await dlg().findByRole('button', { name: 'Annuler cet avoir' }))
  await u.type(dlg().getByLabelText('Motif de l’annulation (obligatoire)'), 'Erreur')
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’annulation' }))
  expect(await dlg().findByText('Cet avoir a été remboursé')).toBeInTheDocument()
})
test('a cancelled credit note shows its reason and no cancel button', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<AvoirsPage />)
  await u.click(await screen.findByText('AV-2026-002'))
  expect(await dlg().findByText(/Doublon/)).toBeInTheDocument()
  expect(dlg().queryByRole('button', { name: 'Annuler cet avoir' })).toBeNull()
})
test('FINANCE role cannot cancel', async () => {
  localStorage.setItem('role', 'FINANCE')
  const u = userEvent.setup()
  mockApi({ ...base, 'GET /api/encaissements/open-invoices': [] })
  renderWithProviders(<AvoirsPage />)
  await u.click(await screen.findByText('AV-2026-001'))
  await dlg().findByText('FA-2026-007')
  expect(dlg().queryByRole('button', { name: 'Annuler cet avoir' })).toBeNull()
})
test('allocating the remainder posts facture_id and optional amount', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/encaissements/open-invoices': [{ id: 8, numero: 'FA-2026-008', montant_ttc: 300, montant_paye: 0, reste: 300 }], 'POST /api/avoirs/1/affecter': { ok: true } })
  renderWithProviders(<AvoirsPage />)
  await u.click(await screen.findByText('AV-2026-001'))
  await u.click(await dlg().findByLabelText('Facture à régler'))
  await u.click(await screen.findByRole('option', { name: /FA-2026-008/ }))
  await u.type(dlg().getByLabelText(/Montant \(facultatif/), '40,5')
  await u.click(dlg().getByRole('button', { name: 'Imputer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ facture_id: 8, montant: 40.5 })
})

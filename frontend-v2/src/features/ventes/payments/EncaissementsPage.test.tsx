import { render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { createQueryClient } from '../../../lib/queryClient'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { EncaissementsPage } from './EncaissementsPage'

const ENC = [
  { id: 1, numero: 'ENC-2026-001', methode: 'CHEQUE', montant: 500, client_id: 3, client_nom: 'Sotex', date_paiement: '2026-11-01', reference: 'CH-77', statut: 'EN_ATTENTE', rapproche: false, montant_affecte: 200, montant_avance: 300 },
  { id: 2, numero: 'ENC-2026-002', methode: 'VIREMENT', montant: 1000, client_id: 4, client_nom: 'Medis', date_paiement: '2026-11-05', statut: 'RECU', rapproche: true, date_rapprochement: '2026-11-06', montant_affecte: 1000, montant_avance: 0 },
]
const D1 = { ...ENC[0], montant_rembourse: 0, affectations: [{ id: 1, facture_id: 5, facture_numero: 'FA-2026-005', montant_affecte: 200 }] }
const OPEN = [{ id: 5, numero: 'FA-2026-005', date_echeance: '2026-12-01', montant_ttc: 400, montant_paye: 200, reste: 200 }, { id: 6, numero: 'FA-2026-006', date_echeance: '2026-12-15', montant_ttc: 150, montant_paye: 0, reste: 150 }]
const base = { 'GET /api/encaissements': ENC, 'GET /api/encaissements/1': D1, 'GET /api/encaissements/2': { ...ENC[1], montant_rembourse: 0, affectations: [] }, 'GET /api/encaissements/open-invoices': OPEN, 'GET /api/clients': [{ id: 3, nom: 'Sotex' }] }
const dlg = () => within(screen.getByRole('dialog'))
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('lists payments with status, method and reconciliation', async () => {
  mockApi(base)
  renderWithProviders(<EncaissementsPage />)
  expect(await screen.findByText('ENC-2026-001')).toBeInTheDocument()
  expect(screen.getByText('En attente')).toBeInTheDocument()
  expect(screen.getAllByText('Virement').length).toBeGreaterThan(0)
})
test('detail shows allocations and reconciling toggles rapproche', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/encaissements/1/rapprocher': { ok: true } })
  renderWithProviders(<EncaissementsPage />)
  await u.click(await screen.findByText('ENC-2026-001'))
  expect((await dlg().findAllByText('FA-2026-005')).length).toBeGreaterThan(0)
  await u.click(dlg().getByRole('button', { name: 'Marquer rapproché' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ rapproche: true })
})
test('refusing a payment needs a confirmation before the PUT', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/encaissements/1/statut': { ok: true } })
  renderWithProviders(<EncaissementsPage />)
  await u.click(await screen.findByText('ENC-2026-001'))
  await u.click(await dlg().findByLabelText('Statut'))
  await u.click(await screen.findByRole('option', { name: 'Refusé' }))
  await u.click(dlg().getByRole('button', { name: 'Appliquer' }))
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  await u.click(dlg().getByRole('button', { name: 'Confirmer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ statut: 'REFUSE' })
})
test('the advance is allocated to open invoices with exact amounts and is capped', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/encaissements/1/affecter': { ok: true } })
  renderWithProviders(<EncaissementsPage />)
  await u.click(await screen.findByText('ENC-2026-001'))
  const cell = await dlg().findAllByLabelText('Affecté')
  await u.type(cell[0], '400')
  await u.click(dlg().getByRole('button', { name: 'Affecter' }))
  expect(await dlg().findByText(/dépasse l’avance disponible/)).toBeInTheDocument()
  await u.clear(cell[0]); await u.type(cell[0], '120.5'); await u.type(cell[1], '100')
  await u.click(dlg().getByRole('button', { name: 'Affecter' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ affectations: [{ facture_id: 5, montant_affecte: 120.5 }, { facture_id: 6, montant_affecte: 100 }] })
})
test('deleting asks for confirmation and sends the reason as query param', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'DELETE /api/encaissements/2': { ok: true } })
  renderWithProviders(<EncaissementsPage />)
  await u.click(await screen.findByText('ENC-2026-002'))
  await u.click(await dlg().findByRole('button', { name: 'Supprimer cet encaissement' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await u.type(dlg().getByLabelText('Motif (facultatif)'), 'doublon')
  await u.click(dlg().getByRole('button', { name: 'Confirmer la suppression' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
  expect(calls.find((c) => c.method === 'DELETE')!.url).toBe('/api/encaissements/2?reason=doublon')
})
test('a new payment posts the exact body incl. allocations; over-allocation is blocked', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/encaissements': { id: 9 } })
  renderWithProviders(<EncaissementsPage />)
  await screen.findByText('ENC-2026-001')
  await u.click(screen.getByRole('button', { name: 'Nouvel encaissement' }))
  await u.click(dlg().getByLabelText('Client'))
  await u.click(await screen.findByRole('option', { name: 'Sotex' }))
  await u.type(dlg().getByLabelText('Montant'), '300')
  await u.type(dlg().getByLabelText('Référence'), 'VIR-1')
  const cell = await dlg().findAllByLabelText('Affecté')
  await u.type(cell[0], '350')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le total affecté dépasse le montant reçu.')).toBeInTheDocument()
  await u.clear(cell[0]); await u.type(cell[0], '200')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  const b = calls.find((c) => c.method === 'POST')!.body
  expect(b).toMatchObject({ methode: 'VIREMENT', montant: 300, client_id: 3, reference: 'VIR-1', affectations: [{ facture_id: 5, montant_affecte: 200 }, { facture_id: 6, montant_affecte: 100 }] })   // the rest goes on the next invoice
  expect(Object.keys(b).sort()).toEqual(['affectations', 'client_id', 'date_paiement', 'methode', 'montant', 'reference'])
})
test('server errors on status change are shown', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'PUT /api/encaissements/2/statut': () => fail(403, 'Accès refusé') })
  renderWithProviders(<EncaissementsPage />)
  await u.click(await screen.findByText('ENC-2026-002'))
  await u.click(await dlg().findByLabelText('Statut'))
  await u.click(await screen.findByRole('option', { name: 'Encaissé' }))
  await u.click(dlg().getByRole('button', { name: 'Appliquer' }))
  expect(await dlg().findByText('Accès refusé')).toBeInTheDocument()
})

/** Every screen showing this money is refetched: the open invoices offered by the forms, plans, treasury, accounts. */
const SEEN = [['encaissements'], ['factures', 5], ['factures-stats'], ['creances', 'summary'], ['commandes'], ['venc-open', '/api/encaissements', 99], ['echeanciers'], ['trs', 'cheques'], ['acct', 'comptes']]
function withCache(ui: React.ReactElement) {
  const qc = createQueryClient({ retry: false })
  for (const k of SEEN) qc.setQueryData(k, [], { updatedAt: 1 })
  render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>)
  return () => SEEN.filter((k) => { const s = qc.getQueryState(k); return s && !s.isInvalidated && s.dataUpdateCount < 2 }).map((k) => k[0])
}

test('a cheque asks for its due date and sends it; a transfer does not', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/encaissements': { id: 9 } })
  renderWithProviders(<EncaissementsPage />)
  await u.click(await screen.findByRole('button', { name: 'Nouvel encaissement' }))
  expect(dlg().queryByLabelText('Échéance du chèque ou de la traite')).toBeNull()
  await u.click(dlg().getByLabelText('Mode de règlement'))
  await u.click(await screen.findByRole('option', { name: 'Chèque' }))
  await u.type(dlg().getByLabelText('Montant'), '300')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('Indiquez la date d’échéance du chèque ou de la traite.')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.type(dlg().getByLabelText('Échéance du chèque ou de la traite'), '15/01/2027')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ methode: 'CHEQUE', montant: 300, date_echeance: '2027-01-15' }))
})
test('a new payment refreshes every screen that shows the money', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/encaissements': { id: 9 } })
  const stale = withCache(<EncaissementsPage />)
  await u.click(await screen.findByRole('button', { name: 'Nouvel encaissement' }))
  await u.type(dlg().getByLabelText('Montant'), '300')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  await waitFor(() => expect(stale()).toEqual([]))
})
test('changing a payment refreshes every screen that shows the money', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'PUT /api/encaissements/1/rapprocher': { ok: true } })
  const stale = withCache(<EncaissementsPage />)
  await u.click(await screen.findByText('ENC-2026-001'))
  await u.click(await dlg().findByRole('button', { name: 'Marquer rapproché' }))
  await waitFor(() => expect(stale()).toEqual([]))
})

import { render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { createQueryClient } from '../../../lib/queryClient'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { EcheanciersPage } from './EcheanciersPage'

const PLANS = [{ id: 1, numero: 'ECH-2026-001', client_id: 3, client_nom: 'Sotex', client_nom_live: 'Sotex', montant_total: 900, nb_echeances: 3, premiere_echeance: '2026-12-01', statut: 'EN_COURS', montant_encaisse: 300 }]
const DETAIL = { ...PLANS[0], montant_restant: 600, factures: [{ facture_id: 5, numero: 'FA-2026-005', montant_ttc: 900, montant_paye: 300, reste: 600 }],
  lignes: [
    { id: 11, rang: 1, date_echeance: '2026-12-01', montant: 300, instrument: 'VIREMENT', statut: 'ENCAISSE' },
    { id: 12, rang: 2, date_echeance: '2027-01-01', montant: 300, instrument: 'TRAITE', reference: 'TR-1', statut: 'PLANIFIE' },
    { id: 13, rang: 3, date_echeance: '2027-02-01', montant: 300, instrument: 'CHEQUE', reference: 'CH-3', statut: 'PLACE' },
  ] }
const PREVIEW = { lignes: [
  { rang: 1, date_echeance: '2026-12-01', montant: 500, instrument: 'VIREMENT', reference: '', banque: '', statut: 'PLANIFIE' },
  { rang: 2, date_echeance: '2027-01-01', montant: 500, instrument: 'VIREMENT', reference: '', banque: '', statut: 'PLANIFIE' },
] }
const base = { 'GET /api/echeanciers': PLANS, 'GET /api/echeanciers/1': DETAIL, 'GET /api/clients': [{ id: 3, nom: 'Sotex' }],
  'GET /api/echeanciers/open-invoices': { factures: [{ id: 5, numero: 'FA-2026-005', montant_ttc: 1000, montant_paye: 0, reste: 1000 }], total_du: 1000 } }
const dlg = () => within(screen.getByRole('dialog'))
beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true) })
afterEach(() => vi.restoreAllMocks())
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('lists plans and shows instalments with their status', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<EcheanciersPage />)
  await u.click(await screen.findByText('ECH-2026-001'))
  expect(await dlg().findByText('TR-1')).toBeInTheDocument()
  expect(dlg().getAllByText('Encaissé').length).toBeGreaterThan(0)
  expect(dlg().getByText('Planifié')).toBeInTheDocument()
  expect(dlg().getByText('FA-2026-005')).toBeInTheDocument()
})
test('collecting an instalment posts to encaisser', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/echeanciers/1/lignes/13/encaisser': DETAIL })
  renderWithProviders(<EcheanciersPage />)
  await u.click(await screen.findByText('ECH-2026-001'))
  await u.click(await dlg().findByRole('button', { name: 'Encaisser 3' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({})
})
test('editing a planned instalment sends the exact fields', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/echeanciers/1/lignes/12': DETAIL })
  renderWithProviders(<EcheanciersPage />)
  await u.click(await screen.findByText('ECH-2026-001'))
  await u.click(await dlg().findByRole('button', { name: 'Modifier' }))
  await u.clear(dlg().getByLabelText('Référence'))
  await u.type(dlg().getByLabelText('Référence'), 'TR-9')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ date_echeance: '2027-01-01', montant: 300, instrument: 'TRAITE', reference: 'TR-9', banque: '' })
})
test('server refusal on edit is displayed', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'PUT /api/echeanciers/1/lignes/12': () => fail(400, 'La somme des échéances ne correspond plus au total du plan') })
  renderWithProviders(<EcheanciersPage />)
  await u.click(await screen.findByText('ECH-2026-001'))
  await u.click(await dlg().findByRole('button', { name: 'Modifier' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('La somme des échéances ne correspond plus au total du plan')).toBeInTheDocument()
})
test('cancelling a plan needs confirmation', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'DELETE /api/echeanciers/1': { ok: true } })
  renderWithProviders(<EcheanciersPage />)
  await u.click(await screen.findByText('ECH-2026-001'))
  await u.click(await dlg().findByRole('button', { name: 'Annuler cet échéancier' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’annulation' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
})
test('creating: preview, a line edit that breaks the total is blocked, then fixed and saved', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/echeanciers/preview': PREVIEW, 'POST /api/echeanciers': DETAIL })
  renderWithProviders(<EcheanciersPage />)
  await screen.findByText('ECH-2026-001')
  await u.click(screen.getByRole('button', { name: 'Nouvel échéancier' }))
  await u.click(dlg().getByLabelText('Client'))
  await u.click(await screen.findByRole('option', { name: 'Sotex' }))
  await u.type(dlg().getByLabelText('Montant du plan'), '1000')
  await u.click(dlg().getByRole('button', { name: 'Générer les échéances' }))
  expect(calls.find((c) => c.path === '/api/echeanciers/preview')!.body).toMatchObject({ montant_total: 1000, acompte: 0, mode: 'NB', nb_echeances: 3, instrument_defaut: 'TRAITE' })
  const amounts = await dlg().findAllByLabelText('Montant')
  await u.clear(amounts[0]); await u.type(amounts[0], '400')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText(/doit être égale au montant du plan/)).toBeInTheDocument()
  await u.clear(amounts[0]); await u.type(amounts[0], '500')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/echeanciers')).toBe(true))
  expect(calls.find((c) => c.method === 'POST' && c.path === '/api/echeanciers')!.body).toEqual({
    client_id: 3, montant_total: 1000, acompte: 0, periode_mois: 1,
    lignes: [
      { rang: 1, date_echeance: '2026-12-01', montant: 500, instrument: 'VIREMENT', reference: '', banque: '' },
      { rang: 2, date_echeance: '2027-01-01', montant: 500, instrument: 'VIREMENT', reference: '', banque: '' },
    ],
  })
})

/** Every screen showing this money is refetched: the open invoices offered by the forms, plans, treasury, accounts. */
const SEEN = [['encaissements'], ['factures', 5], ['factures-stats'], ['creances', 'summary'], ['commandes'], ['venc-open', '/api/encaissements', 99], ['echeanciers'], ['trs', 'cheques'], ['acct', 'comptes']]
function withCache(ui: React.ReactElement) {
  const qc = createQueryClient({ retry: false })
  for (const k of SEEN) qc.setQueryData(k, [], { updatedAt: 1 })
  render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>)
  return () => SEEN.filter((k) => { const s = qc.getQueryState(k); return s && !s.isInvalidated && s.dataUpdateCount < 2 }).map((k) => k[0])
}

test('collecting an instalment refreshes every screen that shows the money', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/echeanciers/1/lignes/13/encaisser': DETAIL })
  const stale = withCache(<EcheanciersPage />)
  await u.click(await screen.findByText('ECH-2026-001'))
  await u.click(await dlg().findByRole('button', { name: 'Encaisser 3' }))
  await waitFor(() => expect(stale()).toEqual([]))
})

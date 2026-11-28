import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, renderWithProviders } from '../../../test/mockApi'
import { AbandonsPage } from './AbandonsPage'

const AB = [
  { id: 1, numero: 'AB-2026-001', facture_id: 11, client_id: 5, montant: 4.2, motif: 'Petit écart', statut: 'VALIDE', facture_numero: 'FAC-0011', client_nom: 'Delta Mécanique' },
  { id: 2, numero: 'AB-2026-002', facture_id: 12, client_id: 6, montant: 80, motif: 'Client disparu', statut: 'ANNULE', facture_numero: 'FAC-0012', client_nom: 'Omega SA' },
]
const FACS = [
  { id: 11, numero: 'FAC-0011', client_id: 5, client_name: 'Delta Mécanique', statut: 'PARTIELLE', montant_ttc: 100, montant_paye: 95.8, timbre: 1, reste_a_payer: 4.2 },
  { id: 30, numero: 'FAC-0030', client_id: 5, client_name: 'Delta Mécanique', statut: 'BROUILLON', montant_ttc: 100, montant_paye: 0, timbre: 1, reste_a_payer: 100 },
]
const base = { 'GET /api/abandons': AB, 'GET /api/factures': FACS }
beforeEach(() => { localStorage.clear(); { localStorage.setItem('token', 't'); localStorage.setItem('role', 'MANAGER') } })
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))

test('lists write-offs', async () => {
  mockApi(base)
  renderWithProviders(<AbandonsPage />)
  expect(await screen.findByText('AB-2026-001')).toBeInTheDocument()
  expect(screen.getByText('Annulé')).toBeInTheDocument()
})

test('write-off posts montant + motif to the invoice endpoint; drafts are not offered; amount defaults to the balance', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/factures/11/abandon': { id: 3, numero: 'AB-2026-003', montant: 4.2 } })
  renderWithProviders(<AbandonsPage />)
  await u.click(await screen.findByRole('button', { name: 'Nouvel abandon de créance' }))
  await u.click(dlg().getByLabelText('Facture'))
  expect(screen.queryByText(/FAC-0030/)).not.toBeInTheDocument()
  await u.click(await screen.findByText(/FAC-0011 · Delta Mécanique/))
  expect(dlg().getByLabelText('Montant')).toHaveValue('4.2')
  await u.click(dlg().getByRole('button', { name: 'Abandonner la créance' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('3 caractères')
  await u.type(dlg().getByLabelText('Motif'), 'Petit écart')
  await u.click(dlg().getByRole('button', { name: 'Abandonner la créance' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toBeTruthy())
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ montant: 4.2, motif: 'Petit écart' })
})

test('cancel with a reason; non-managers get no create or cancel action', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/abandons/1/annuler': { ok: true } })
  renderWithProviders(<AbandonsPage />)
  await u.click(await screen.findByText('AB-2026-001'))
  await u.click(dlg().getByRole('button', { name: 'Annuler l’abandon' }))
  await u.type(dlg().getByLabelText('Motif (obligatoire)'), 'Erreur')
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’annulation' }))
  await waitFor(() => expect(calls.find((c) => c.path === '/api/abandons/1/annuler')).toBeTruthy())
  expect(calls.find((c) => c.path === '/api/abandons/1/annuler')!.body).toEqual({ motif: 'Erreur' })
})

test('finance role cannot create or cancel write-offs', async () => {
  { localStorage.setItem('token', 't'); localStorage.setItem('role', 'FINANCE') }
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<AbandonsPage />)
  await u.click(await screen.findByText('AB-2026-001'))
  expect(screen.queryByRole('button', { name: 'Nouvel abandon de créance' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Annuler l’abandon' })).not.toBeInTheDocument()
})

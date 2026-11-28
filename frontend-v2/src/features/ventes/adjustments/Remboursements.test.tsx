import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, renderWithProviders } from '../../../test/mockApi'
import { RemboursementsPage } from './RemboursementsPage'

const RB = [
  { id: 1, numero: 'RB-2026-001', client_id: 5, avoir_id: 3, montant: 50, methode: 'VIREMENT', date_remboursement: '2026-11-10', reference: 'VIR-1', statut: 'VALIDE', client_nom: 'Delta Mécanique', avoir_numero: 'AV-2026-003' },
  { id: 2, numero: 'RB-2026-002', client_id: 6, encaissement_id: 8, montant: 20, methode: 'ESPECES', date_remboursement: '2026-11-11', statut: 'ANNULE', client_nom: 'Omega SA', encaissement_numero: 'ENC-8' },
]
const base = {
  'GET /api/remboursements': RB,
  'GET /api/clients': [{ id: 5, nom: 'Delta Mécanique' }, { id: 6, nom: 'Omega SA' }],
  'GET /api/tresorerie/comptes': { comptes: [{ id: 1, nom: 'Caisse principale', type: 'CAISSE', actif: true }, { id: 2, nom: 'Banque BIAT', type: 'BANQUE', actif: true }] },
  'GET /api/avoirs': [{ id: 3, numero: 'AV-2026-003', client_id: 5, statut: 'VALIDE', disponible: 120.5 }, { id: 4, numero: 'AV-2026-004', client_id: 5, statut: 'VALIDE', disponible: 0 }],
  'GET /api/encaissements': [{ id: 8, numero: 'ENC-8', client_id: 5, statut: 'CONFIRME', montant_avance: 75 }],
}
beforeEach(() => { localStorage.clear(); { localStorage.setItem('token', 't'); localStorage.setItem('role', 'FINANCE') } })
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))

test('lists refunds with source and method', async () => {
  mockApi(base)
  renderWithProviders(<RemboursementsPage />)
  expect(await screen.findByText('RB-2026-001')).toBeInTheDocument()
  expect(screen.getByText('Avoir AV-2026-003')).toBeInTheDocument()
  expect(screen.getByText('Avance ENC-8')).toBeInTheDocument()
})

test('refunding a credit note posts avoir_id (not encaissement_id), only credit with an available balance is offered', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/remboursements': { id: 9, numero: 'RB-2026-003', montant: 120.5 } })
  renderWithProviders(<RemboursementsPage />)
  await u.click(await screen.findByRole('button', { name: 'Nouveau remboursement' }))
  await u.click(dlg().getByLabelText('Client'))
  await u.click(await screen.findByRole('option', { name: 'Delta Mécanique' }))
  await u.click(dlg().getByLabelText('Source'))
  expect(screen.queryByText(/AV-2026-004/)).not.toBeInTheDocument()
  await u.click(await screen.findByText(/AV-2026-003 ·/))
  expect(dlg().getByLabelText('Montant')).toHaveValue('120.5')
  await u.click(dlg().getByRole('button', { name: 'Rembourser' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toBeTruthy())
  const b = calls.find((c) => c.method === 'POST')!.body
  expect(b.client_id).toBe(5); expect(b.avoir_id).toBe(3); expect(b.encaissement_id).toBeUndefined()
  expect(b).toMatchObject({ montant: 120.5, methode: 'VIREMENT' })
  expect(b.date_remboursement).toMatch(/^\d{4}-\d{2}-\d{2}$/)
})

test('refunding an advance posts encaissement_id; an amount above the available is refused', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/remboursements': { id: 9, numero: 'RB-2026-003', montant: 75 } })
  renderWithProviders(<RemboursementsPage />)
  await u.click(await screen.findByRole('button', { name: 'Nouveau remboursement' }))
  await u.click(dlg().getByLabelText('Client'))
  await u.click(await screen.findByRole('option', { name: 'Delta Mécanique' }))
  await u.click(dlg().getByLabelText('Rembourser depuis'))
  await u.click(await screen.findByRole('option', { name: 'Une avance' }))
  await u.click(dlg().getByLabelText('Source'))
  await u.click(await screen.findByText(/ENC-8 ·/))
  const m = dlg().getByLabelText('Montant')
  await u.clear(m); await u.type(m, '80')
  await u.click(dlg().getByRole('button', { name: 'Rembourser' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('Montant invalide')
  await u.clear(m); await u.type(m, '75')
  await u.click(dlg().getByRole('button', { name: 'Rembourser' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toBeTruthy())
  const b = calls.find((c) => c.method === 'POST')!.body
  expect(b.encaissement_id).toBe(8); expect(b.avoir_id).toBeUndefined(); expect(b.montant).toBe(75)
})

test('only managers can cancel a refund, with a reason', async () => {
  { localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN') }
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/remboursements/1/annuler': { ok: true } })
  renderWithProviders(<RemboursementsPage />)
  await u.click(await screen.findByText('RB-2026-001'))
  await u.click(dlg().getByRole('button', { name: 'Annuler le remboursement' }))
  await u.type(dlg().getByLabelText('Motif (obligatoire)'), 'Erreur de compte')
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’annulation' }))
  await waitFor(() => expect(calls.find((c) => c.path === '/api/remboursements/1/annuler')).toBeTruthy())
  expect(calls.find((c) => c.path === '/api/remboursements/1/annuler')!.body).toEqual({ motif: 'Erreur de compte' })
})

test('finance role sees no cancel button', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<RemboursementsPage />)
  await u.click(await screen.findByText('RB-2026-001'))
  expect(screen.queryByRole('button', { name: 'Annuler le remboursement' })).not.toBeInTheDocument()
})

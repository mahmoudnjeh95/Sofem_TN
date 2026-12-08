import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { AccountingPage } from './AccountingPage'

const L = (compte: string, debit: number, credit: number, extra: object = {}) => ({ compte, compte_libelle: '', libelle: 'x', debit, credit, ...extra })
const JOURNAUX = {
  du: '2026-12-01', au: '2026-12-31', nb: 2, tronque: false, total_debit: 1210, total_credit: 1210, desequilibres: 0,
  journaux: [{ code: 'VT', libelle: 'Ventes', nb: 1, debit: 1191, credit: 1191 }, { code: 'BQ', libelle: 'Banque', nb: 1, debit: 19, credit: 19 }],
  ecritures: [
    { journal: 'VT', date: '2026-12-02', piece: 'FAC-2026-0001', libelle: 'Facture FAC-2026-0001 Client A', debit: 1191, credit: 1191, equilibree: true,
      lignes: [L('411', 1191, 0, { auxiliaire: 'CLT-001', tiers: 'Client A' }), L('701', 0, 1000), L('4366', 0, 190), L('4371', 0, 1)] },
    { journal: 'BQ', date: '2026-12-05', piece: 'MVT-1', libelle: 'Frais bancaires', debit: 19, credit: 19, equilibree: true,
      lignes: [L('627', 19, 0), L('532', 0, 19)] },
  ],
}
const PLAN = [{ numero: '411', libelle: 'Clients', actif: true }, { numero: '471', libelle: "Compte d'attente", actif: true }, { numero: '658', libelle: 'Autres charges', actif: true }]
const BAL = {
  lignes: [
    { compte: '411', libelle: 'Clients', ouverture_debit: 0, ouverture_credit: 0, mouvement_debit: 1191, mouvement_credit: 0, solde_debit: 1191, solde_credit: 0 },
    { compte: '701', libelle: 'Ventes', ouverture_debit: 0, ouverture_credit: 0, mouvement_debit: 0, mouvement_credit: 1191, solde_debit: 0, solde_credit: 1191 },
  ],
  classes: [
    { classe: '4', ouverture_debit: 0, ouverture_credit: 0, mouvement_debit: 1191, mouvement_credit: 0, solde_debit: 1191, solde_credit: 0 },
    { classe: '7', ouverture_debit: 0, ouverture_credit: 0, mouvement_debit: 0, mouvement_credit: 1191, solde_debit: 0, solde_credit: 1191 },
  ],
  totaux: { ouverture_debit: 0, ouverture_credit: 0, mouvement_debit: 1191, mouvement_credit: 1191, solde_debit: 1191, solde_credit: 1191 },
  equilibree: true,
}
const GL = { compte: '411', libelle: 'Clients', solde_ouverture: 500, total_debit: 1191, total_credit: 0, solde_cloture: 1691,
  lignes: [{ date: '2026-12-02', journal: 'VT', piece: 'FAC-2026-0001', compte: '411', auxiliaire: 'CLT-001', tiers: 'Client A', libelle: 'Facture', debit: 1191, credit: 0, solde: 1691 }] }

function setup(role = 'ADMIN', routes: Record<string, unknown> = {}) {
  localStorage.setItem('token', 't'); localStorage.setItem('role', role)
  const calls = mockApi({
    'GET /api/comptabilite/journaux': JOURNAUX,
    'GET /api/comptabilite/plan': PLAN,
    'GET /api/comptabilite/balance': BAL,
    'GET /api/comptabilite/grand-livre': GL,
    'GET /api/comptabilite/od': [],
    'GET /api/comptabilite/parametres': { roles: [{ role: 'ventes', numero: '701', libelle: 'Ventes (HT)' }], tresorerie: [{ id: 1, code: 'BANQUE', nom: 'Banque principale', type: 'BANQUE', compte_comptable: null }] },
    ...routes,
  })
  renderWithProviders(<AccountingPage />)
  return calls
}
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('shows the generated entries by journal, balanced, and filters one journal', async () => {
  const u = userEvent.setup()
  setup()
  expect(await screen.findByText(/Facture FAC-2026-0001 Client A/)).toBeInTheDocument()
  expect(screen.getByTestId('gl-balanced')).toHaveTextContent('Toutes les écritures sont équilibrées')
  expect(within(screen.getByTestId('gl-entries')).getByText('4366')).toBeInTheDocument()
  await u.click(within(screen.getByTestId('gl-journals')).getByRole('button', { name: /^BQ/ }))
  expect(screen.queryByText(/Facture FAC-2026-0001 Client A/)).not.toBeInTheDocument()
  expect(screen.getByText(/Frais bancaires/)).toBeInTheDocument()
})

test('trial balance with class totals opens the ledger of an account', async () => {
  const u = userEvent.setup()
  const calls = setup()
  await u.click(await screen.findByRole('tab', { name: 'Balance' }))
  expect(await screen.findByTestId('gl-bal-ok')).toBeInTheDocument()
  expect(screen.getByText('Total classe 4')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: '411' }))
  expect(await screen.findByTestId('gl-closing')).toHaveTextContent(/1\s?691,000/)
  expect(screen.getByText("Solde d'ouverture")).toBeInTheDocument()
  expect(calls.some((c) => c.path === '/api/comptabilite/grand-livre' && c.url.includes('compte=411'))).toBe(true)
})

test('a manual entry is saved only when balanced, with its lines', async () => {
  const u = userEvent.setup()
  const calls = setup('ADMIN', { 'POST /api/comptabilite/od': { id: 1, numero: 'OD-2026-0001' } })
  await u.click(await screen.findByRole('tab', { name: 'Écritures manuelles (OD)' }))
  await u.click(await screen.findByRole('button', { name: 'Nouvelle écriture' }))
  await u.type(screen.getByLabelText('Libellé'), 'Provision litige')
  await u.type(screen.getByLabelText('Compte 1'), '658')
  await u.type(screen.getByLabelText('Débit 1'), '100')
  await u.type(screen.getByLabelText('Compte 2'), '471')
  await u.type(screen.getByLabelText('Crédit 2'), '90')
  expect(screen.getByTestId('od-gap')).toHaveTextContent(/10,000/)
  expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  await u.clear(screen.getByLabelText('Crédit 2'))
  await u.type(screen.getByLabelText('Crédit 2'), '100')
  await u.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  const body = calls.find((c) => c.method === 'POST')!.body as { libelle: string; lignes: unknown[] }
  expect(body.libelle).toBe('Provision litige')
  expect(body.lignes).toEqual([
    { compte: '658', auxiliaire: null, libelle: null, debit: 100, credit: 0 },
    { compte: '471', auxiliaire: null, libelle: null, debit: 0, credit: 100 },
  ])
})

test('posting accounts: a manager changes the sales account; a server refusal is shown', async () => {
  const u = userEvent.setup()
  const calls = setup('MANAGER', { 'PUT /api/comptabilite/parametres': () => fail(400, 'Numéro de compte invalide') })
  await u.click(await screen.findByRole('tab', { name: 'Plan comptable' }))
  const input = await screen.findByLabelText('Ventes (HT)')
  await u.clear(input)
  await u.type(input, '7011')
  await u.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(await screen.findByText('Numéro de compte invalide')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ roles: { ventes: '7011' }, tresorerie: {} })
})

test('finance staff read the chart but cannot add accounts', async () => {
  const u = userEvent.setup()
  setup('FINANCE')
  await u.click(await screen.findByRole('tab', { name: 'Plan comptable' }))
  expect(await within(await screen.findByTestId('gl-chart')).findByText("Compte d'attente")).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Ajouter' })).not.toBeInTheDocument()
})

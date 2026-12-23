import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from '../../../auth/AuthProvider'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { ClosingPage } from './ClosingPage'


const LIST = {
  periode_cloturee_au: '2025-10-31',
  clotures: [
    { id: 2, periode: '2025-10', statut: 'CLOTUREE', cloture_le: '2025-11-03T09:00:00', rouvert_le: null, motif_reouverture: null, resultat_gestion: 1234.5, chiffre_affaires_ht: 9000 },
    { id: 1, periode: '2025-09', statut: 'ROUVERTE', cloture_le: '2025-10-02T09:00:00', rouvert_le: '2025-10-20T09:00:00', motif_reouverture: 'Facture oubliée', resultat_gestion: 800, chiffre_affaires_ht: 7000 },
  ],
}
const result = { chiffre_affaires_ht: 9000, ventes_ht: 9500, avoirs_ht: 500, nb_factures: 12, achats_ht: 4000, factures_achat_ht: 3500, receptions_non_facturees_ht: 500, avoirs_fournisseurs_ht: 0, charges_ht: 1000, charges_par_categorie: [{ categorie: 'Loyer', ht: 1000 }], masse_salariale: 2765.5, salaires_bruts: 2400, cnss_patronale: 365.5, salaires_nets: 2000, nb_fiches: 3, resultat_gestion: 1234.5, ventes_stock_ht: 100, cout_ventes_stock: 60, marge_ventes_stock: 40 }
const preview = (periode: string, extra: object = {}, blockers: string[] = [], warns: string[] = []) => ({
  periode, du: `${periode}-01`, au: `${periode}-28`, resultat: result,
  tva: { collectee: 1710, deductible: 700, a_payer: 1010, credit: 0 },
  tresorerie: { comptes: [{ compte: 'Banque BIAT', type: 'BANQUE', solde: 5000 }], total: 5000 },
  encours: { creances_clients: 3000, dettes_fournisseurs: 2000 }, bloquants: blockers, alertes: warns, ...extra,
})
const closedExtra = { cloture: { periode: '2025-10', statut: 'CLOTUREE', cloture_le: '2025-11-03T09:00:00' }, chiffres_cloture: preview('2025-10') }

function setup(role: string, routes: Record<string, unknown> = {}) {
  localStorage.setItem('token', 't'); localStorage.setItem('role', role)
  const calls = mockApi({
    'GET /api/cloture': LIST,
    'GET /api/cloture/*': (c: { path: string }) => { const p = c.path.split('/').pop()!; return p === '2025-10' ? preview(p, closedExtra) : preview(p, {}, p === '2025-09' ? ['2 factures client en brouillon'] : [], p === '2025-09' ? ['1 BL non facturé'] : []) },
    ...routes,
  })
  renderWithProviders(<AuthProvider><ClosingPage /></AuthProvider>)
  return calls
}
const row = (p: string) => screen.getByRole('row', { name: new RegExp('^' + p) })
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('lists closings with status, lock banner, and shows blockers and warnings of a selected month', async () => {
  const u = userEvent.setup()
  setup('ADMIN')
  expect(await screen.findByText('Comptes clôturés jusqu’au 2025-10-31')).toBeInTheDocument()
  expect(within(row('2025-10')).getByText('Clôturé')).toBeInTheDocument()
  expect(within(row('2025-09')).getByText('Rouvert')).toBeInTheDocument()
  await u.click(row('2025-09'))
  expect(await screen.findByText('2 factures client en brouillon')).toBeInTheDocument()
  expect(screen.getByText('1 BL non facturé')).toBeInTheDocument()
  expect(screen.getByText(/1\s?710,000/)).toBeInTheDocument()
})

test('an administrator closes a month after an in-page confirmation naming it', async () => {
  const u = userEvent.setup()
  const calls = setup('ADMIN', { 'GET /api/cloture/2025-08': preview('2025-08'), 'POST /api/cloture/2025-08': { ok: true } })
  await screen.findByText('Comptes clôturés jusqu’au 2025-10-31')
  await u.click(screen.getByLabelText('Mois'))
  await u.click(await screen.findByRole('option', { name: /août 2025/i }))
  await u.click(await screen.findByRole('button', { name: 'Clôturer le mois' }))
  expect(await screen.findByText(/août 2025 \(2025-08\)/)).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.click(screen.getByRole('button', { name: 'Confirmer la clôture de 2025-08' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ forcer: false })
})

test('blocking issues disable closing for a manager', async () => {
  const u = userEvent.setup()
  setup('MANAGER')
  await u.click(await screen.findByRole('row', { name: /^2025-09/ }))
  expect(await screen.findByRole('button', { name: 'Clôturer le mois' })).toBeDisabled()
})

test('admin forcing sends forcer true; the server refusal is shown', async () => {
  const u = userEvent.setup()
  const calls = setup('ADMIN', { 'POST /api/cloture/2025-09': () => fail(409, 'Clôture impossible : 2 factures client en brouillon') })
  await u.click(await screen.findByRole('row', { name: /^2025-09/ }))
  await u.click(await screen.findByRole('button', { name: 'Clôturer le mois' }))
  await u.click(screen.getByLabelText(/Forcer la clôture/))
  await u.click(screen.getByRole('button', { name: 'Confirmer la clôture de 2025-09' }))
  expect(await screen.findByText(/Clôture impossible/)).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ forcer: true })
})

test('reopening the last closed month requires a reason', async () => {
  const u = userEvent.setup()
  const calls = setup('ADMIN', { 'POST /api/cloture/2025-10/rouvrir': { ok: true, cloturee_au: null } })
  await u.click(await screen.findByRole('row', { name: /^2025-10/ }))
  await u.click(await screen.findByRole('button', { name: 'Rouvrir le mois' }))
  await u.click(screen.getByRole('button', { name: 'Confirmer la réouverture' }))
  expect(await screen.findByText('Le motif est obligatoire (3 caractères minimum).')).toBeInTheDocument()
  await u.type(screen.getByLabelText('Motif de réouverture'), 'Erreur de saisie')
  await u.click(screen.getByRole('button', { name: 'Confirmer la réouverture' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ motif: 'Erreur de saisie' })
})

test('a finance user can read but has no close or reopen actions', async () => {
  const u = userEvent.setup()
  setup('FINANCE')
  await u.click(await screen.findByRole('row', { name: /^2025-10/ }))
  await screen.findAllByText('Trésorerie en fin de mois')
  expect(screen.queryByRole('button', { name: 'Rouvrir le mois' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Clôturer le mois' })).toBeNull()
})

test('shows the forbidden explanation on 403', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'SALES')
  mockApi({ 'GET /api/cloture': () => fail(403, 'Accès refusé'), 'GET /api/cloture/*': () => fail(403, 'Accès refusé') })
  renderWithProviders(<AuthProvider><ClosingPage /></AuthProvider>)
  expect((await screen.findAllByRole('alert'))[0]).toBeInTheDocument()
})

test('each check links to the page where it is fixed', async () => {
  const u = userEvent.setup()
  const checks = {
    '3 facture(s) client en brouillon dans les mois précédents': '/sales/invoices',
    '1 employé(s) actif(s) sans fiche de paie ce mois': '/finance/payroll',
    '2 mouvement(s) bancaire(s) du mois non rapproché(s)': '/finance/accounts',
    '1 caisse(s) sans arrêté ce mois': '/finance/accounts',
  }
  setup('MANAGER', { 'GET /api/cloture/2025-09': preview('2025-09', {}, Object.keys(checks).slice(0, 2), Object.keys(checks).slice(2)) })
  await u.click(await screen.findByRole('row', { name: /^2025-09/ }))
  await screen.findByText('1 caisse(s) sans arrêté ce mois')
  for (const [text, to] of Object.entries(checks)) expect(screen.getByRole('link', { name: `Voir : ${text}` })).toHaveAttribute('href', to)
})

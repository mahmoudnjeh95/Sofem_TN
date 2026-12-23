import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '../../../auth/AuthProvider'
import { createQueryClient } from '../../../lib/queryClient'
import { fail, mockApi } from '../../../test/mockApi'
import { DashboardPage } from './DashboardPage'

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const DASH = {
  ordres_actifs: 12, urgents: 2, taux_completion: 62.5, alertes_stock: 3, en_retard: 1, graphique: [{ mois: 'Oct 2026', total: 8 }, { mois: 'Nov 2026', total: 11 }],
  a_approuver: 1, a_surveiller: [
    { id: 7, numero: 'OF-0007', statut: 'IN_PROGRESS', priorite: 'NORMAL', produit_nom: 'Axe 120', client_nom: 'Delta', date_echeance: day(-3), retard: true, urgent: false },
    { id: 8, numero: 'OF-0008', statut: 'APPROVED', priorite: 'URGENT', produit_nom: 'Bague', client_nom: null, date_echeance: day(5), retard: false, urgent: true },
  ],
}
const MATS = [
  { id: 1, nom: 'Tôle S355', unite: 'm²', stock_actuel: 12, stock_minimum: 20, alerte: true },
  { id: 2, nom: 'Bronze', unite: 'kg', stock_actuel: 80, stock_minimum: 30, alerte: false },
]
const CRE = { clients: [{ client_id: 1, client_nom: 'Delta Mécanique', total_du: 5000 }], totals: { total_du: 5000, non_echu: 3000, j_1_30: 1500, j_31_60: 500, j_61_90: 0, j_90_plus: 0 } }
const FIN = { ca_mois: 12500, ca_mois_prec: 9800, ca_annee: 140000, encaisse_mois: 7300, tresorerie: 41250.5 }
const CAL = { echeances: [
  { date: '2026-11-28', code: 'DECLARATION_MENSUELLE', periode: '2026-10', libelle: 'Déclaration mensuelle 10/2026', statut: 'EN_RETARD', montant: 1234.5, lien: '/finance/vat' },
  { date: '2026-12-28', code: 'ACOMPTE_IS', libelle: '3e acompte provisionnel IS 2026', statut: 'A_VENIR' },
  { date: '2026-10-15', code: 'CNSS', libelle: 'CNSS — trimestre 07-09/2026', statut: 'PASSEE', montant: 900 },
] }
const base = { 'GET /api/tva/calendrier': CAL, 'GET /api/dashboard': DASH, 'GET /api/dashboard/finance': FIN, 'GET /api/materiaux': MATS, 'GET /api/creances/summary': CRE }

function setup(role: string) {
  localStorage.setItem('token', 't')
  localStorage.setItem('role', role)
  return render(
    <QueryClientProvider client={createQueryClient({ retry: false })}>
      <AuthProvider><MemoryRouter><DashboardPage /></MemoryRouter></AuthProvider>
    </QueryClientProvider>,
  )
}
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('shows KPIs, attention orders linking to the detail, low stock and receivables', async () => {
  const calls = mockApi(base)
  setup('ADMIN')
  expect(await screen.findByText('62.5 %')).toBeInTheDocument()
  expect(screen.getByText('Ordres actifs')).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: /OF-0007/ })).toHaveAttribute('href', '/production/work-orders/7')
  expect(screen.getByRole('link', { name: /OF-0008/ })).toBeInTheDocument()
  expect(calls.some((c) => c.path === '/api/of')).toBe(false)     // counted by the server, not on the 100 newest orders
  expect(await screen.findByText('Tôle S355')).toBeInTheDocument()
  expect(screen.queryByText('Bronze')).toBeNull()
  expect(await screen.findByText('Delta Mécanique')).toBeInTheDocument()
})
test('a failing widget does not blank the page', async () => {
  mockApi({ ...base, 'GET /api/materiaux': () => fail(500, 'boom') })
  setup('ADMIN')
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(await screen.findByText('62.5 %')).toBeInTheDocument()
  expect(await screen.findByText('Delta Mécanique')).toBeInTheDocument()
})
test('operators neither call nor see receivables and stock widgets', async () => {
  const calls = mockApi(base)
  setup('OPERATOR')
  expect(await screen.findByText('62.5 %')).toBeInTheDocument()
  await screen.findByText('OF-0007')
  expect(calls.some((c) => c.path.includes('creances') || c.path.includes('materiaux'))).toBe(false)
})
test('finance roles see the money figures: invoiced this month, last month, collected, cash', async () => {
  mockApi(base)
  setup('FINANCE')
  expect(await screen.findByText('CA net ce mois (HT)')).toBeInTheDocument()
  const money = screen.getByRole('region', { name: 'Chiffres clés' })
  expect(money).toHaveTextContent(/12\s500,000/)
  expect(money).toHaveTextContent(/41\s250,500/)
  // Month over month: 12 500 vs 9 800 → +27.6 %
  expect(money).toHaveTextContent('+27.6 %')
  expect(money).not.toHaveTextContent('d’avoirs')
})
test('the net revenue tile says how much was credited this month', async () => {
  mockApi({ ...base, 'GET /api/dashboard/finance': { ...FIN, avoirs_mois: 1200, nb_avoirs_mois: 2 } })
  setup('FINANCE')
  expect(await screen.findByText(/−1\s200,000 TND d’avoirs \(2\)/)).toBeInTheDocument()
})
test('the to-do list sends each pending item to its page, and says when nothing is pending', async () => {
  mockApi({ ...base, 'GET /api/approvals/pending-count': { count: 2 }, 'GET /api/factures/stats': { en_retard: 3, brouillon: 0 } })
  setup('ADMIN')
  const todo = await screen.findByRole('region', { name: 'À faire' })
  expect(await within(todo).findByRole('link', { name: /Factures en retard de paiement/ })).toHaveAttribute('href', '/sales/receivables?late=1')
  expect(within(todo).getByRole('link', { name: /Demandes en attente/ })).toHaveAttribute('href', '/approvals')
  expect(within(todo).queryByText(/brouillon/)).toBeNull()
})
test('an empty to-do list says everything is up to date', async () => {
  mockApi(base)
  setup('ADMIN')
  expect(await screen.findByText('Rien d’urgent : tout est à jour.')).toBeInTheDocument()
})

describe('the to-do list per role, when some counts are refused (403)', () => {
  // Every count has something pending; the refused ones must simply not show (no error, no empty line).
  const counts = {
    'GET /api/approvals/pending-count': () => fail(403, 'Accès refusé'),
    'GET /api/factures/stats': { en_retard: 3, brouillon: 1 },
    'GET /api/of/late-count': { count: 2 },
    'GET /api/inventory/low-stock-count': { count: 4 },
    'GET /api/qualite/nc/open-count': () => fail(403, 'Accès refusé'),
    'GET /api/devis': [{ id: 1, statut: 'ENVOYE', date_validite: day(3) }],
  }
  const cases: [string, RegExp[], RegExp[]][] = [
    ['ADMIN', [/en retard de paiement/, /fabrication en retard/, /stock minimum/, /brouillon/, /Devis expirant/], [/approbation/, /Non-conformit/]],
    ['FINANCE', [/en retard de paiement/, /brouillon/, /Devis expirant/], [/fabrication en retard/, /stock minimum/, /approbation/]],
    ['CHEF_ATELIER', [/fabrication en retard/, /stock minimum/], [/en retard de paiement/, /brouillon/, /Devis expirant/, /approbation/]],
    ['WAREHOUSE_MANAGER', [/stock minimum/], [/en retard de paiement/, /fabrication en retard/, /Devis expirant/]],
  ]
  test.each(cases)('%s sees only its own lines', async (role, shown, hidden) => {
    mockApi({ ...base, ...counts })
    setup(role)
    const todo = await screen.findByRole('region', { name: 'À faire' })
    for (const re of shown) expect(await within(todo).findByRole('link', { name: re })).toBeInTheDocument()
    for (const re of hidden) expect(within(todo).queryByRole('link', { name: re })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
  test('the expiring-quotes line asks for the sent quotes only, soonest expiry first, one bounded page', async () => {
    const calls = mockApi({ ...base, ...counts })
    setup('ADMIN')
    await within(await screen.findByRole('region', { name: 'À faire' })).findByRole('link', { name: /Devis expirant/ })
    const q = calls.find((c) => c.path === '/api/devis')!
    const p = new URL(q.url, 'http://x').searchParams
    expect(Object.fromEntries(p)).toEqual({ statut: 'ENVOYE', sort: 'validite', dir: 'asc', limit: '200' })   // never the whole table
  })
  test('an operator sees none of the office lines', async () => {
    mockApi({ ...base, ...counts })
    setup('OPERATOR')
    const todo = await screen.findByRole('region', { name: 'À faire' })
    await screen.findByText('OF-0007')
    for (const re of [/en retard de paiement/, /brouillon/, /Devis expirant/, /stock minimum/, /approbation/]) expect(within(todo).queryByRole('link', { name: re })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
test('finance roles see the tax deadlines: a late monthly return links to it; past ones are hidden', async () => {
  mockApi(base)
  setup('FINANCE')
  const list = await screen.findByTestId('tax-calendar')
  expect(within(list).getByRole('link', { name: 'Déclaration mensuelle 10/2026' })).toHaveAttribute('href', '/finance/vat')
  expect(within(list).getByText('En retard')).toBeInTheDocument()
  expect(within(list).getByText('3e acompte provisionnel IS 2026')).toBeInTheDocument()
  expect(within(list).queryByText(/CNSS/)).toBeNull()
})
test('the administrator sees what is left to set up, and draft work orders are in the to-do list', async () => {
  mockApi({ ...base, 'GET /api/settings/setup': { email: false, matricule: true }, 'GET /api/parametres-financiers': { a_confirmer: ['a', 'b'] } })
  setup('ADMIN')
  expect(await screen.findByRole('link', { name: /E-mail non configuré/ })).toHaveAttribute('href', '/admin/settings')
  expect(await screen.findByRole('link', { name: /2 paramètres de paie/ })).toHaveAttribute('href', '/finance/parameters')
  expect(screen.queryByRole('link', { name: /Matricule fiscal/ })).toBeNull()
  expect(await screen.findByRole('link', { name: /à approuver/ })).toHaveAttribute('href', '/production/work-orders?statut=DRAFT')
})
test('others do not see the setup card', async () => {
  const calls = mockApi(base)
  setup('MANAGER')
  expect(await screen.findByText('62.5 %')).toBeInTheDocument()
  expect(calls.some((c) => c.path === '/api/settings/setup')).toBe(false)
})

test.each([
  ['FINANCE', ['/production/work-orders', '/stock/inventory', '/stock/materials']],
  ['QUALITY_MANAGER', ['/stock/inventory', '/stock/materials']],
  ['WAREHOUSE_MANAGER', ['/production/work-orders']],
])('%s sees the figures without links to pages that role cannot open', async (role, closed) => {
  mockApi(base)
  setup(role)
  await screen.findByText('OF-0007'); await screen.findByText('Tôle S355'); await screen.findByText('62.5 %')
  const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href') ?? '')
  for (const c of closed) expect(hrefs.filter((h) => h.startsWith(c))).toEqual([])
})

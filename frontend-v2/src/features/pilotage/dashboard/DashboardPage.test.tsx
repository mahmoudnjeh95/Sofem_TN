import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '../../../auth/AuthProvider'
import { createQueryClient } from '../../../lib/queryClient'
import { fail, mockApi } from '../../../test/mockApi'
import { DashboardPage } from './DashboardPage'

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const DASH = { ordres_actifs: 12, urgents: 2, taux_completion: 62.5, alertes_stock: 3, en_retard: 1, graphique: [{ mois: 'Oct 2026', total: 8 }, { mois: 'Nov 2026', total: 11 }] }
const OFS = [
  { id: 7, numero: 'OF-0007', statut: 'IN_PROGRESS', priorite: 'NORMALE', produit_nom: 'Axe 120', client_nom: 'Delta', date_echeance: day(-3) },
  { id: 8, numero: 'OF-0008', statut: 'APPROVED', priorite: 'URGENT', produit_nom: 'Bague', date_echeance: day(5) },
  { id: 9, numero: 'OF-0009', statut: 'COMPLETED', priorite: 'URGENT', produit_nom: 'Fini', date_echeance: day(-9) },
  { id: 10, numero: 'OF-0010', statut: 'DRAFT', priorite: 'NORMALE', date_echeance: day(9) },
]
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
const base = { 'GET /api/tva/calendrier': CAL, 'GET /api/dashboard': DASH, 'GET /api/dashboard/finance': FIN, 'GET /api/of': OFS, 'GET /api/materiaux': MATS, 'GET /api/creances/summary': CRE }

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
  mockApi(base)
  setup('ADMIN')
  expect(await screen.findByText('62.5 %')).toBeInTheDocument()
  expect(screen.getByText('Ordres actifs')).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: /OF-0007/ })).toHaveAttribute('href', '/production/work-orders/7')
  expect(screen.getByRole('link', { name: /OF-0008/ })).toBeInTheDocument()
  expect(screen.queryByText('OF-0009')).toBeNull()
  expect(screen.queryByText('OF-0010')).toBeNull()
  expect(await screen.findByText('Tôle S355')).toBeInTheDocument()
  expect(screen.queryByText('Bronze')).toBeNull()
  expect(await screen.findByText('Delta Mécanique')).toBeInTheDocument()
})
test('a failing widget does not blank the page', async () => {
  mockApi({ ...base, 'GET /api/of': () => fail(500, 'boom') })
  setup('ADMIN')
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(await screen.findByText('62.5 %')).toBeInTheDocument()
  expect(await screen.findByText('Delta Mécanique')).toBeInTheDocument()
})
test('operators neither call nor see receivables and stock widgets', async () => {
  const calls = mockApi(base)
  setup('OPERATOR')
  expect(await screen.findByText('62.5 %')).toBeInTheDocument()
  await screen.findByRole('link', { name: /OF-0007/ })
  expect(calls.some((c) => c.path.includes('creances') || c.path.includes('materiaux'))).toBe(false)
})
test('finance roles see the money figures: invoiced this month, last month, collected, cash', async () => {
  mockApi(base)
  setup('FINANCE')
  expect(await screen.findByText('Facturé ce mois (HT)')).toBeInTheDocument()
  expect(screen.getByText(/12\s500,000/)).toBeInTheDocument()
  expect(screen.getByText(/41\s250,500/)).toBeInTheDocument()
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

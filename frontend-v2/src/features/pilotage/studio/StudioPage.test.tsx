import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { StudioPage } from './StudioPage'

// jsdom has no WebGL: the 3D scenes are replaced by a marker, their data table stays.
vi.mock('./WorkshopTwin', () => ({ default: ({ machines }: { machines: unknown[] }) => <div data-testid="twin">{machines.length} machines</div> }))

const PROFIT = {
  products: [{ nom: 'Axe', nb_ofs: 3, qte: 30, revenue: 1000, materials: 400, labour: 200, subcontracting: 50, overhead: 150, margin: 200, margin_pct: 20 }],
  clients: [{ id: 1, nom: 'Client A', revenue: 800, outstanding: 300, overdue: 100, margin: 160, margin_pct: 20, avg_delay_days: 35 }],
  totals: { revenue: 1000, materials: 400, labour: 200, subcontracting: 50, overhead: 150, margin: 200, margin_pct: 20 },
  pareto_clients: [{ nom: 'Client A', revenue: 800, cum_pct: 100 }], pareto_products: [{ nom: 'Axe', revenue: 1000, cum_pct: 100 }],
  actions: [{ kind: 'collect', severity: 'high', impact: 100, link: '/sales/receivables', params: { client: 'Client A', amount: 100 } }],
}
const OPS = {
  ageing: [{ bucket: 'current', amount: 200, nb: 1 }, { bucket: 'd30', amount: 100, nb: 1 }, { bucket: 'd60', amount: 0, nb: 0 }, { bucket: 'd90', amount: 0, nb: 0 }, { bucket: 'd90plus', amount: 0, nb: 0 }],
  delivery: { on_time_pct: 75, completed_90d: 8, late_open: 1, late_open_value: 500, late_list: [{ numero: 'OF-1', produit: 'Axe', client: 'Client A', days_late: 4, value: 500 }] },
  machines: [{ id: 1, code: 'M1', nom: 'Tour CNC', atelier: 'A', etat: 'OPERATIONNEL', ops_30d: 12, ops_running: 1, breakdowns_90d: 0 }],
}
const ECH = { solde_actuel: 1000, semaines: [{ semaine: 'EN_RETARD', entrees: 300, sorties: 0, solde_projete: 1300 }, { semaine: '2099-01-05', entrees: 0, sorties: 5000, solde_projete: -3700 }] }
const CAP = { week_start: '2026-12-14', weeks: 4, hours_per_week: 40, overloaded_cells: 1,
  machines: [{ id: 1, nom: 'Tour CNC', atelier: 'A', load: [125, 50, 0, 0], hours: [50, 20, 0, 0] }],
  at_risk: [{ numero: 'OF-7', produit: 'Axe', client: 'Client A', date_echeance: '2026-12-18', value: 900, machine: 'Tour CNC', load: 125 }] }
const SCRAP = { total_cost: 1200, scrap_rate_pct: 3.4, scrap_units: 12, by_product: [{ nom: 'Axe', units: 12, cost: 1200, rate_pct: 3.4 }], by_month: [{ mois: '2026-11', cost: 1200 }], by_defect: [{ defect: 'Rayure', n: 4 }] }
const api = { 'GET /api/analytics/studio/scrap': SCRAP, 'GET /api/analytics/studio/capacity': CAP, 'GET /api/analytics/studio/profit': PROFIT, 'GET /api/analytics/studio/operations': OPS, 'GET /api/tresorerie/echeancier': ECH }
beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN') })

test('shows the money KPIs, the ranked actions and the lazy 3D scenes', async () => {
  mockApi(api)
  renderWithProviders(<StudioPage />)
  expect(await screen.findByTestId('kpi-marginPct')).toHaveTextContent(/20/)
  expect(await screen.findByText(/Relancer Client A/)).toBeInTheDocument()
  expect(await screen.findByText('Choisir un client dans la liste')).toBeInTheDocument()
  expect(await screen.findByTestId('twin')).toHaveTextContent('1 machines')
  expect(await screen.findByTestId('kpi-otd')).toHaveTextContent(/75/)
  expect(screen.getByText(/OF-1/)).toBeInTheDocument()
})

test('clicking a client (list fallback for the 3D bubbles) says what it refers to and links to their receivables', async () => {
  mockApi(api)
  renderWithProviders(<StudioPage />)
  await userEvent.click(await screen.findByText('Choisir un client dans la liste'))
  await userEvent.click(screen.getByRole('button', { name: 'Client A' }))
  const panel = screen.getByRole('complementary')
  expect(within(panel).getByRole('heading', { name: 'Client A' })).toBeInTheDocument()
  expect(within(panel).getByText(/Cette bulle représente le client « Client A »/)).toBeInTheDocument()
  expect(within(panel).getByRole('link', { name: 'Ouvrir ses créances' })).toHaveAttribute('href', '/sales/receivables?client=1')
  await userEvent.click(within(panel).getByRole('button', { name: 'Fermer' }))
  expect(screen.queryByRole('complementary')).toBeNull()
})

test('cash forecast shows the balance and the money-flow chart', async () => {
  mockApi(api)
  renderWithProviders(<StudioPage />)
  expect(await screen.findByTestId('kpi-cashNow')).toHaveTextContent(/1[\s  ]000,000/)
  expect(screen.getByTestId('kpi-cashAlert')).toHaveTextContent('Aucun')   // the 5 000 due is far beyond 13 weeks
  expect(screen.getByRole('button', { name: 'Fiche mensuelle (image)' })).toBeInTheDocument()
  expect(screen.getByRole('img', { name: 'Flux de l’argent' })).toBeInTheDocument()
})

test('capacity heatmap shows load as text and lists work orders at risk', async () => {
  mockApi(api)
  renderWithProviders(<StudioPage />)
  expect(await screen.findByText('125% ▲')).toBeInTheDocument()
  expect(screen.getByText('50%')).toBeInTheDocument()
  expect(screen.getByText(/OF-7/)).toBeInTheDocument()
  expect(screen.getByText(/Tour CNC chargée à 125 %/)).toBeInTheDocument()
})

test('scrap section shows the cost, the rate and the frequent defects', async () => {
  mockApi(api)
  renderWithProviders(<StudioPage />)
  expect(await screen.findByTestId('kpi-scrapCost')).toHaveTextContent(/1[\s  ]200,000/)
  expect(screen.getByTestId('kpi-scrapRate')).toHaveTextContent(/3,4/)
  expect(screen.getByText('Rayure')).toBeInTheDocument()
})

test('the simulator moves margin and cash', async () => {
  mockApi(api)
  renderWithProviders(<StudioPage />)
  const sim = (await screen.findByText('Simulateur : et si… ?')).closest('section')!
  expect(within(sim).getByTestId('kpi-simDelta')).toHaveTextContent(/^\+?0/)
  const price = within(sim).getByLabelText(/Prix de vente/)
  fireEvent.change(price, { target: { value: '5' } })   // +5 %: 5 % of 1 000 goes straight to margin
  expect(within(sim).getByTestId('kpi-simDelta')).toHaveTextContent(/\+50/)
  await userEvent.click(within(sim).getByRole('button', { name: 'Réinitialiser' }))
  expect(within(sim).getByTestId('kpi-simDelta')).toHaveTextContent(/^\+?0/)
})

test('a 403 explains the missing access', async () => {
  mockApi({ ...api, 'GET /api/analytics/studio/profit': fail(403, 'Accès refusé') })
  renderWithProviders(<StudioPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

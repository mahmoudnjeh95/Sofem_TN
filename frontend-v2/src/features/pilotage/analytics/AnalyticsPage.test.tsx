import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import * as F from './anaFixtures'
import { AnalyticsPage } from './AnalyticsPage'

const base = { 'GET /api/analytics/business': F.BUSINESS, 'GET /api/analytics/mom': F.MOM }
const setRole = (role: string) => { localStorage.setItem('token', 't'); localStorage.setItem('role', role) }
beforeEach(() => { localStorage.clear(); setRole('ADMIN') })
afterEach(() => vi.unstubAllGlobals())
const tab = (name: string) => screen.getByRole('tab', { name })
const last = (calls: { url: string }[], part: string) => calls.filter((c) => c.url.includes(part)).at(-1)!.url

test('opens on the overview with money KPIs, month-over-month deltas and top products', async () => {
  mockApi(base)
  renderWithProviders(<AnalyticsPage />)
  expect(await screen.findByTestId('kpi-revenueYtd')).toHaveTextContent(/90[\s  ]000,500/)
  expect(screen.getByTestId('kpi-marginPct')).toHaveTextContent(/27,8/)
  // Revenue counts issued invoices; margin and cost are estimates from completed work orders.
  expect(screen.getByText('42 factures · 3 avoirs déduits')).toBeInTheDocument()
  expect(screen.getByText('7 factures émises')).toBeInTheDocument()
  expect(screen.getByTestId('kpi-projection').nextElementSibling).toHaveTextContent(/^Moyenne des 3 derniers mois complets · soit .+ par semaine, .+ par an$/)
  expect(screen.getByText('30 OF terminés')).toBeInTheDocument()
  expect(screen.getByText('Marge brute estimée (OF terminés)')).toBeInTheDocument()
  expect(await screen.findByText(/\+12,5/)).toBeInTheDocument()
  expect(screen.getAllByText('Axe transmission Ø120').length).toBeGreaterThan(0)
  expect(tab('Vue d’ensemble')).toHaveAttribute('aria-selected', 'true')
})

test('a 403 explains the missing access instead of crashing', async () => {
  mockApi({ ...base, 'GET /api/analytics/business': fail(403, 'Accès refusé') })
  renderWithProviders(<AnalyticsPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

test('tabs the role cannot open are hidden (the quality manager sees no money or purchasing analytics)', async () => {
  setRole('QUALITY_MANAGER')
  mockApi(base)
  renderWithProviders(<AnalyticsPage />)
  await screen.findByRole('tablist')
  expect(screen.queryByRole('tab', { name: 'Achats' })).toBeNull()
  expect(screen.queryByRole('tab', { name: 'Trésorerie' })).toBeNull()
  expect(screen.getByRole('tab', { name: 'Qualité' })).toBeInTheDocument()
})

test('operators see no company figures at all', () => {
  setRole('OPERATOR')
  mockApi(base)
  renderWithProviders(<AnalyticsPage />)
  expect(screen.queryByRole('tablist')).toBeNull()
  expect(screen.getByText(/pas accès/)).toBeInTheDocument()
})

test('the warehouse manager gets purchasing but not production', async () => {
  setRole('WAREHOUSE_MANAGER')
  mockApi(base)
  renderWithProviders(<AnalyticsPage />)
  await screen.findByRole('tablist')
  expect(screen.getByRole('tab', { name: 'Achats' })).toBeInTheDocument()
  expect(screen.queryByRole('tab', { name: 'Production' })).toBeNull()
})

test('production tab: late work orders, and picking a product loads its price points', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/analytics/production': F.PRODUCTION, 'GET /api/analytics/price-history': F.PRICE_POINTS })
  renderWithProviders(<AnalyticsPage />)
  await u.click(await screen.findByRole('tab', { name: 'Production' }))
  expect(await screen.findByText('OF-0007')).toBeInTheDocument()
  expect(screen.getByText('Sotrapil')).toBeInTheDocument()
  await u.click(screen.getByLabelText('Produit'))
  await u.click(await screen.findByRole('option', { name: /Axe transmission/ }))
  await waitFor(() => expect(last(calls, '/price-history')).toContain('produit_nom=' + encodeURIComponent('Axe transmission Ø120')))
  expect(await screen.findByText('2 prix relevés')).toBeInTheDocument()
})

test('purchasing tab shows stock value and the suppliers by spend', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'GET /api/analytics/achats': F.ACHATS })
  renderWithProviders(<AnalyticsPage />)
  await u.click(await screen.findByRole('tab', { name: 'Achats' }))
  expect(await screen.findByTestId('kpi-stockValue')).toHaveTextContent(/15[\s  ]250,500/)
  expect(screen.getByTestId('kpi-overdueBc')).toHaveTextContent('2')
  expect(screen.getAllByText('ACME SARL').length).toBeGreaterThan(0)
  expect(screen.getByText('BR-0004')).toBeInTheDocument()
})

test('stock movements: changing the scope sends period, year and month the API accepts', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/analytics/inventory': F.INVENTORY })
  renderWithProviders(<AnalyticsPage />)
  await u.click(await screen.findByRole('tab', { name: 'Mouvements de stock' }))
  expect(await screen.findByText('12 derniers mois')).toBeInTheDocument()
  expect(last(calls, '/inventory')).toMatch(/period=month$/)
  await u.click(screen.getByLabelText('Granularité'))
  await u.click(await screen.findByRole('option', { name: 'Semaine' }))
  await u.type(screen.getByLabelText('Année'), '2026')
  await waitFor(() => expect(last(calls, '/inventory')).toBe('/api/analytics/inventory?period=week&year=2026'))
})

test('suppliers: the period filter refetches and a row opens the order drill-down', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/analytics/fournisseurs': F.FOURNISSEURS, 'GET /api/analytics/fournisseurs/*': F.FOUR_BCS })
  renderWithProviders(<AnalyticsPage />)
  await u.click(await screen.findByRole('tab', { name: 'Fournisseurs' }))
  expect(await screen.findByText('Métal Sfax')).toBeInTheDocument()
  expect(last(calls, '/fournisseurs')).toContain('periode=365')
  await u.click(screen.getByLabelText('Période'))
  await u.click(await screen.findByRole('option', { name: '30 jours' }))
  await waitFor(() => expect(last(calls, '/fournisseurs')).toContain('periode=30'))
  await u.click(screen.getByText('ACME SARL'))
  const dlg = within(await screen.findByRole('dialog'))
  expect((await dlg.findAllByText('BC-0010')).length).toBeGreaterThan(0)
  expect(dlg.getByText('Tôle 3mm')).toBeInTheDocument()
  expect(calls.some((c) => c.path === '/api/analytics/fournisseurs/ACME%20SARL/bcs')).toBe(true)
})

test('quality: KPIs, open non-conformities with SLA overdue shown as text', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'GET /api/analytics/qualite': F.QUALITE })
  renderWithProviders(<AnalyticsPage />)
  await u.click(await screen.findByRole('tab', { name: 'Qualité' }))
  expect(await screen.findByTestId('kpi-rate')).toHaveTextContent('90')
  expect(screen.getByText('NC-2026-0001')).toBeInTheDocument()
  expect(screen.getByText('Hors délai')).toBeInTheDocument()
  expect(screen.getAllByText('Critique').length).toBeGreaterThan(0)
})

test('operators and cash flow tabs render their tables', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/analytics/operateurs': F.OPERATEURS, 'GET /api/analytics/cashflow': F.CASHFLOW })
  renderWithProviders(<AnalyticsPage />)
  await u.click(await screen.findByRole('tab', { name: 'Opérateurs' }))
  expect(await screen.findByText('Sami Trabelsi')).toBeInTheDocument()
  await u.click(screen.getByRole('tab', { name: 'Trésorerie' }))
  expect(await screen.findByTestId('kpi-net')).toHaveTextContent(/5[\s  ]000,500/)
  expect(last(calls, '/cashflow')).toContain('periode=90')
  expect(screen.getByText('Encaissement client')).toBeInTheDocument()
})

test('OEE tab lists machines with availability and sends the period', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/analytics/oee': F.OEE })
  renderWithProviders(<AnalyticsPage />)
  await u.click(await screen.findByRole('tab', { name: 'OEE' }))
  expect(await screen.findByText('Tour CNC')).toBeInTheDocument()
  expect(last(calls, '/oee')).toContain('periode=30')
  expect(screen.getAllByText(/92,5/).length).toBeGreaterThan(0)
})

test('materials tab: picking a material loads its CMUP history and stats', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/analytics/materiaux': F.MATERIAUX, 'GET /api/analytics/materiaux/2': F.MATERIAU_DETAIL })
  renderWithProviders(<AnalyticsPage />)
  await u.click(await screen.findByRole('tab', { name: 'Matériaux (CMUP)' }))
  await screen.findByText('Bronze CuSn8')
  await u.click(screen.getByText('Tôle acier S355'))
  expect(await screen.findByTestId('kpi-wac')).toHaveTextContent(/82,500/)
  expect(calls.some((c) => c.path === '/api/analytics/materiaux/2')).toBe(true)
  expect(screen.getByText(/BR-0001/)).toBeInTheDocument()
})

test('alerts tab: counts, level shown as text and the stock forecast', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'GET /api/analytics/alerts': F.ALERTS })
  renderWithProviders(<AnalyticsPage />)
  await u.click(await screen.findByRole('tab', { name: 'Alertes' }))
  expect(await screen.findByText('OF OF-0007 — 18j de retard')).toBeInTheDocument()
  expect(screen.getByTestId('kpi-critical')).toHaveTextContent('1')
  expect(screen.getAllByText('Critique').length).toBeGreaterThan(0)
  expect(screen.getAllByText('Attention').length).toBeGreaterThan(0)
})

test('the tab is kept in the URL and reopened from it', async () => {
  mockApi({ ...base, 'GET /api/analytics/oee': F.OEE })
  renderWithProviders(<AnalyticsPage />, '/analytics?tab=oee')
  expect(await screen.findByText('Tour CNC')).toBeInTheDocument()
  expect(tab('OEE')).toHaveAttribute('aria-selected', 'true')
})

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { createQueryClient } from '../lib/queryClient'
import { mockApi } from '../test/mockApi'
import { Sidebar } from './Sidebar'

const Q = ({ children }: { children: ReactNode }) => <QueryClientProvider client={createQueryClient({ retry: false })}>{children}</QueryClientProvider>
const mount = (role = 'admin', path = '/sales/quotes') => render(<Q><MemoryRouter initialEntries={[path]}><Sidebar role={role} /></MemoryRouter></Q>)
let pending = 0
let late = 0
let low = 0
let lateOf = 0
let openNc = 0
let calls: { path: string }[] = []
beforeEach(() => {
  localStorage.clear(); pending = 0; late = 0; low = 0; lateOf = 0; openNc = 0
  calls = mockApi({ 'GET /api/approvals/pending-count': () => ({ count: pending }), 'GET /api/factures/stats': () => ({ total: 9, en_retard: late }), 'GET /api/inventory/low-stock-count': () => ({ count: low }), 'GET /api/of/late-count': () => ({ count: lateOf }), 'GET /api/qualite/nc/open-count': () => ({ count: openNc }) })
})

test('overdue invoices show as a count on Comptes clients, for finance roles', async () => {
  late = 2
  mount('finance', '/sales/receivables')
  expect(await screen.findByTestId('badge-receivablesWs')).toHaveTextContent('2')
  expect(screen.getByRole('link', { name: 'Comptes clients (2 factures en retard)' })).toBeInTheDocument()
})
test('a folded group shows the counts of its rows on its header; opening it moves them to the rows', async () => {
  const u = userEvent.setup()
  late = 1
  mount('admin', '/sales/quotes')
  const header = await screen.findByRole('button', { name: 'Finance (1 facture en retard)' })
  expect(screen.getByTestId('badge-group-finance')).toHaveTextContent('1')
  await u.click(header)
  expect(screen.queryByTestId('badge-group-finance')).toBeNull()
  expect(screen.getByRole('link', { name: 'Comptes clients (1 facture en retard)' })).toBeInTheDocument()
})
test('roles that cannot read invoices never ask for the overdue count', async () => {
  late = 2
  mount('operator', '/sales/quotes')
  await new Promise((r) => setTimeout(r, 50))
  expect(calls.some((c) => c.path === '/api/factures/stats')).toBe(false)
  expect(screen.queryByTestId('badge-receivablesWs')).toBeNull()
})

test('renders workflow groups with items', () => {
  mount()
  expect(screen.getByRole('button', { name: 'Ventes' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Devis' })).toHaveAttribute('href', '/sales/quotes')
})
test('hides admin items for operators', () => {
  mount('operator')
  expect(screen.queryByRole('link', { name: 'Utilisateurs' })).toBeNull()
})
test('pinning adds a favorite that persists', async () => {
  const u = userEvent.setup()
  mount()
  const row = screen.getByRole('link', { name: 'Devis' }).closest('li')!
  await u.click(within(row).getByRole('button', { name: 'Épingler aux favoris' }))
  const fav = screen.getByRole('region', { name: 'Favoris' })
  expect(within(fav).getByRole('link', { name: 'Devis' })).toBeInTheDocument()
  expect(JSON.parse(localStorage.getItem('sofem-fav')!)).toEqual(['quotes'])
})
test('collapse to rail hides labels and persists', async () => {
  const u = userEvent.setup()
  mount()
  await u.click(screen.getByRole('button', { name: 'Réduire le menu' }))
  expect(screen.getByRole('navigation')).toHaveAttribute('data-collapsed', 'true')
  expect(localStorage.getItem('sofem-sidebar-collapsed')).toBe('1')
})
test('groups can be folded', async () => {
  const u = userEvent.setup()
  mount()
  await u.click(screen.getByRole('button', { name: 'Ventes' }))
  expect(screen.queryByRole('link', { name: 'Devis' })).toBeNull()
})

test('only the group of the current page starts open', () => {
  mount('admin', '/sales/quotes')
  expect(screen.getByRole('button', { name: 'Ventes' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'Production' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('link', { name: 'Machines & maintenance' })).toBeNull()
})
test('the home block has no header and is always shown', () => {
  mount('admin', '/sales/quotes')
  expect(screen.getByRole('link', { name: 'Tableau de bord' })).toHaveAttribute('href', '/')
  expect(screen.getByRole('link', { name: 'Ma journée' })).toHaveAttribute('href', '/my-space')
})
test('a workspace is one row that opens its first tab; its tabs are not listed', () => {
  mount('admin', '/sales/receivables')
  expect(screen.getByRole('link', { name: 'Comptes clients' })).toHaveAttribute('href', '/sales/receivables')
  expect(screen.queryByRole('link', { name: 'Encaissements' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'Abandons de créance' })).toBeNull()
})
test('the workspace row stays highlighted on any of its tabs', () => {
  mount('admin', '/sales/write-offs')
  expect(screen.getByRole('button', { name: 'Finance' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('link', { name: 'Comptes clients' })).toHaveAttribute('aria-current', 'page')
})
test('master data sits below a divider after the document flow', () => {
  mount('admin', '/sales/quotes')
  const items = screen.getByRole('link', { name: 'Devis' }).closest('ul')!.querySelectorAll('li')
  const labels = [...items].map((li) => (li.getAttribute('role') === 'separator' ? '|' : li.textContent))
  expect(labels).toEqual(['Devis', 'Commandes client', 'Bons de livraison', 'Factures & avoirs', '|', 'Clients', 'Tarification'])
})
test('opening a folded group folds the others (accordion)', async () => {
  const u = userEvent.setup()
  mount('admin', '/sales/quotes')
  await u.click(screen.getByRole('button', { name: 'Production' }))
  expect(screen.getByRole('button', { name: 'Production' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'Ventes' })).toHaveAttribute('aria-expanded', 'false')
})
test('a favourite saved for a page now inside a workspace still shows', () => {
  localStorage.setItem('sofem-fav', JSON.stringify(['collections']))
  mount('admin', '/sales/quotes')
  const fav = screen.getByRole('region', { name: 'Favoris' })
  expect(within(fav).getByRole('link', { name: 'Encaissements' })).toHaveAttribute('href', '/sales/collections')
})
test('a saved fold choice wins over the default', () => {
  localStorage.setItem('sofem-nav-folded', JSON.stringify(['sales']))
  mount('admin', '/sales/quotes')
  expect(screen.getByRole('button', { name: 'Ventes' })).toHaveAttribute('aria-expanded', 'false')
})

test('navigating to another group opens it and folds the previous one', async () => {
  const u = userEvent.setup()
  function Go() { const nav = useNavigate(); return <button onClick={() => nav('/production/machines')}>go</button> }
  render(<Q><MemoryRouter initialEntries={['/sales/quotes']}><Sidebar role="admin" /><Go /></MemoryRouter></Q>)
  expect(screen.queryByRole('link', { name: 'Machines & maintenance' })).toBeNull()
  await u.click(screen.getByText('go'))
  expect(screen.getByRole('link', { name: 'Machines & maintenance' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('button', { name: 'Ventes' })).toHaveAttribute('aria-expanded', 'false')
})

test('a nested route (quote detail) keeps its own group open', () => {
  mount('admin', '/sales/quotes/3')
  expect(screen.getByRole('button', { name: 'Ventes' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('link', { name: 'Devis' })).toHaveAttribute('aria-current', 'page')
})

test('pending approvals show as a count on Ma journée', async () => {
  pending = 3
  mount('admin', '/sales/quotes')
  expect(await screen.findByTestId('badge-myDay')).toHaveTextContent('3')
  expect(screen.getByRole('link', { name: 'Ma journée (3 en attente)' })).toBeInTheDocument()
})
test('no badge when nothing is pending, nor when the count fails', async () => {
  mockApi({})
  mount('admin', '/sales/quotes')
  await new Promise((r) => setTimeout(r, 50))
  expect(screen.queryByTestId('badge-myDay')).toBeNull()
  expect(screen.getByRole('link', { name: 'Ma journée' })).toBeInTheDocument()
})

test('materials below minimum show on État du stock, for every role that sees stock', async () => {
  low = 5
  mount('chef_atelier', '/stock/availability')
  expect(await screen.findByTestId('badge-stockLevels')).toHaveTextContent('5')
  expect(screen.getByRole('link', { name: 'État du stock (5 matières sous le minimum)' })).toBeInTheDocument()
})

test('late work orders show on Ordres de fabrication, and on the folded Production header', async () => {
  const u = userEvent.setup()
  lateOf = 2
  mount('admin', '/sales/quotes')
  const header = await screen.findByRole('button', { name: 'Production (2 ordres en retard)' })
  await u.click(header)
  expect(screen.getByTestId('badge-workOrders')).toHaveTextContent('2')
  expect(screen.getByRole('link', { name: 'Ordres de fabrication (2 ordres en retard)' })).toHaveAttribute('href', '/production/work-orders')
})
test('each folded group carries its own count, singular or plural', async () => {
  lateOf = 1; late = 2
  localStorage.setItem('sofem-nav-folded', JSON.stringify(['sales', 'production', 'purchasing', 'stock', 'finance', 'admin']))
  mount('admin', '/')
  expect(await screen.findByRole('button', { name: 'Finance (2 factures en retard)' })).toBeInTheDocument()
  expect(await screen.findByRole('button', { name: 'Production (1 ordre en retard)' })).toBeInTheDocument()
})

test('open non-conformities add to late orders on the folded Production header, each named', async () => {
  lateOf = 2; openNc = 1
  mount('quality_manager', '/sales/quotes')
  expect(await screen.findByRole('button', { name: 'Production (2 ordres en retard, 1 non-conformité ouverte)' })).toBeInTheDocument()
  expect(screen.getByTestId('badge-group-production')).toHaveTextContent('3')
})
test('open non-conformities show on the Qualité row; roles without access never ask', async () => {
  openNc = 4
  mount('admin', '/production/quality')
  expect(await screen.findByRole('link', { name: 'Qualité (4 non-conformités ouvertes)' })).toBeInTheDocument()
})
test('finance does not ask for non-conformities', async () => {
  openNc = 4
  mount('finance', '/production/quality')
  await new Promise((r) => setTimeout(r, 50))
  expect(calls.some((c) => c.path === '/api/qualite/nc/open-count')).toBe(false)
  expect(screen.queryByTestId('badge-qualityWs')).toBeNull()
})
test('on a first visit to the dashboard, the role\'s main group is open and the others folded', async () => {
  mount('chef_atelier', '/')
  expect(await screen.findByRole('link', { name: /Ordres de fabrication/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Production/ })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: /^Achats/ })).toHaveAttribute('aria-expanded', 'false')
})

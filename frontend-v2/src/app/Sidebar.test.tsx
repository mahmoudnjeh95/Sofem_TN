import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { Sidebar } from './Sidebar'

const mount = (role = 'admin', path = '/sales/quotes') => render(<MemoryRouter initialEntries={[path]}><Sidebar role={role} /></MemoryRouter>)
beforeEach(() => localStorage.clear())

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
  expect(screen.queryByRole('link', { name: 'Ressources' })).toBeNull()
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
  render(<MemoryRouter initialEntries={['/sales/quotes']}><Sidebar role="admin" /><Go /></MemoryRouter>)
  expect(screen.queryByRole('link', { name: 'Ressources' })).toBeNull()
  await u.click(screen.getByText('go'))
  expect(screen.getByRole('link', { name: 'Ressources' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('button', { name: 'Ventes' })).toHaveAttribute('aria-expanded', 'false')
})

test('a nested route (quote detail) keeps its own group open', () => {
  mount('admin', '/sales/quotes/3')
  expect(screen.getByRole('button', { name: 'Ventes' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('link', { name: 'Devis' })).toHaveAttribute('aria-current', 'page')
})

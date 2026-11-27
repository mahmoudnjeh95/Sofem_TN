import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { Sidebar } from './Sidebar'

const mount = (role = 'admin') => render(<MemoryRouter><Sidebar role={role} /></MemoryRouter>)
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

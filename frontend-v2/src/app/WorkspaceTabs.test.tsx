import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { setLang } from '../i18n'
import { WorkspaceTabs } from './WorkspaceTabs'

function Where() { return <p data-testid="where">{useLocation().pathname}</p> }
const mount = (path: string, role = 'admin') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <WorkspaceTabs role={role} />
      <Routes><Route path="*" element={<Where />} /></Routes>
    </MemoryRouter>,
  )
beforeEach(() => setLang('fr'))

test('a workspace page shows its sibling tabs with short labels, the current one marked', () => {
  mount('/sales/collections')
  const tabs = screen.getByRole('navigation', { name: 'Comptes clients' })
  expect(within(tabs).getAllByRole('link').map((l) => l.textContent))
    .toEqual(['Créances', 'Encaissements', 'Échéanciers', 'Retenues à la source', 'Abandons', 'Remboursements'])
  expect(within(tabs).getByRole('link', { name: 'Encaissements' })).toHaveAttribute('aria-current', 'page')
})
test('clicking a tab goes to its own URL', async () => {
  const u = userEvent.setup()
  mount('/sales/invoices')
  await u.click(screen.getByRole('link', { name: 'Avoirs' }))
  expect(screen.getByTestId('where')).toHaveTextContent('/sales/credit-notes')
  expect(screen.getByRole('link', { name: 'Avoirs' })).toHaveAttribute('aria-current', 'page')
})
test('no tabs on a page outside any workspace', () => {
  mount('/sales/quotes')
  expect(screen.queryByTestId('workspace-tabs')).toBeNull()
})
test('no tabs on a detail route under a tab', () => {
  mount('/sales/invoices/12')
  expect(screen.queryByTestId('workspace-tabs')).toBeNull()
})
test('admin-only tabs are hidden from other roles', () => {
  mount('/admin/settings', 'manager')
  expect(screen.queryByTestId('workspace-tabs')).toBeNull()
})

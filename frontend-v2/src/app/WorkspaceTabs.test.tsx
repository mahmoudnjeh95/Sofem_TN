import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { setLang } from '../i18n'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '../lib/queryClient'
import { mockApi } from '../test/mockApi'
import { WorkspaceTabs } from './WorkspaceTabs'

function Where() { return <p data-testid="where">{useLocation().pathname}</p> }
const mount = (path: string, role = 'admin') =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: false })}>
      <MemoryRouter initialEntries={[path]}>
        <WorkspaceTabs role={role} />
        <Routes><Route path="*" element={<Where />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
let pending = 0
beforeEach(() => {
  setLang('fr'); pending = 0
  mockApi({ 'GET /api/approvals/pending-count': () => ({ count: pending }), 'GET /api/factures/stats': { en_retard: 3 }, 'GET /api/inventory/low-stock-count': { count: 1 } })
})

test('the Créances tab shows the overdue invoice count', async () => {
  mount('/sales/collections')
  expect(await screen.findByRole('link', { name: 'Créances (3 factures en retard)' })).toHaveAttribute('href', '/sales/receivables')
})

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
test('the Approbations tab shows the pending count', async () => {
  pending = 2
  mount('/my-space')
  expect(await screen.findByRole('link', { name: 'Approbations (2 en attente)' })).toHaveAttribute('href', '/approvals')
})
test('the Inventaire tab shows materials below minimum, singular for one', async () => {
  mount('/stock/availability')
  expect(await screen.findByRole('link', { name: 'Inventaire (1 matière sous le minimum)' })).toHaveAttribute('href', '/stock/inventory')
})

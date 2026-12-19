import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CommandPalette } from './CommandPalette'

function Where() { return <span data-testid="loc">{useLocation().pathname}</span> }

test('typing and Enter navigates to the first match', async () => {
  const u = userEvent.setup()
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CommandPalette role="admin" open onOpenChange={() => {}} /><Where /></MemoryRouter></QueryClientProvider>)
  await u.type(screen.getByPlaceholderText('Aller à une page ou une action…'), 'devis')
  await u.keyboard('{Enter}')
  expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes')
})
test('does not offer admin pages to operators', async () => {
  const u = userEvent.setup()
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CommandPalette role="operator" open onOpenChange={() => {}} /></MemoryRouter></QueryClientProvider>)
  await u.type(screen.getByPlaceholderText('Aller à une page ou une action…'), 'utilisateurs')
  expect(screen.queryByText('Utilisateurs')).toBeNull()
})

test('searching records lists matching documents and opens the chosen one', async () => {
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } })
  vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(url.startsWith('/api/devis') ? json([{ id: 7, numero: 'DEV-2026-007', client_nom: 'Alpha' }]) : json([]))))
  const u = userEvent.setup()
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CommandPalette role="admin" open onOpenChange={() => {}} /><Where /></MemoryRouter></QueryClientProvider>)
  await u.type(screen.getByPlaceholderText('Aller à une page ou une action…'), 'DEV-2026')
  // the Records group must be visible (cmdk hides a group whose items are all force-mounted) and show the client
  expect(await screen.findByText('DEV-2026-007')).toBeVisible()
  expect(screen.getByText('Alpha')).toBeVisible()
  await u.click(screen.getByText('DEV-2026-007'))
  expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes/7')
  vi.unstubAllGlobals()
})

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { CommandPalette } from './CommandPalette'

function Where() { return <span data-testid="loc">{useLocation().pathname}</span> }

test('typing and Enter navigates to the first match', async () => {
  const u = userEvent.setup()
  render(<MemoryRouter><CommandPalette role="admin" open onOpenChange={() => {}} /><Where /></MemoryRouter>)
  await u.type(screen.getByPlaceholderText('Aller à une page ou une action…'), 'devis')
  await u.keyboard('{Enter}')
  expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes')
})
test('does not offer admin pages to operators', async () => {
  const u = userEvent.setup()
  render(<MemoryRouter><CommandPalette role="operator" open onOpenChange={() => {}} /></MemoryRouter>)
  await u.type(screen.getByPlaceholderText('Aller à une page ou une action…'), 'utilisateurs')
  expect(screen.queryByText('Utilisateurs')).toBeNull()
})

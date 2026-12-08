import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ThemeProvider } from '../lib/theme'
import { setLang } from '../i18n'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '../lib/queryClient'
import { mockApi } from '../test/mockApi'
import { Shell } from './Shell'

const mount = () =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: false })}>
      <ThemeProvider>
        <MemoryRouter initialEntries={['/sales/quotes']}>
          <Routes>
            <Route element={<Shell role="admin" userName="Sami" />}>
              <Route path="/sales/quotes" element={<p>page devis</p>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  )
beforeEach(() => { localStorage.clear(); setLang('fr'); mockApi({ 'GET /api/approvals/pending-count': { count: 0 } }) })

test('renders the routed page inside the shell', () => {
  mount()
  expect(screen.getByText('page devis')).toBeInTheDocument()
})
test('Ctrl+K opens the command palette', async () => {
  const u = userEvent.setup()
  mount()
  await u.keyboard('{Control>}k{/Control}')
  expect(screen.getByPlaceholderText('Aller à une page ou une action…')).toBeInTheDocument()
})
test('theme toggle flips data-theme', async () => {
  const u = userEvent.setup()
  mount()
  const before = document.documentElement.getAttribute('data-theme')
  await u.click(screen.getByRole('button', { name: 'Menu utilisateur' }))
  await u.click(await screen.findByRole('button', { name: /Sombre|Clair/ }))
  expect(document.documentElement.getAttribute('data-theme')).not.toBe(before)
})
test('language switch changes menu labels', async () => {
  const u = userEvent.setup()
  mount()
  await u.click(screen.getByRole('button', { name: 'Menu utilisateur' }))
  await u.click(await screen.findByRole('button', { name: 'EN' }))
  expect(await screen.findByRole('button', { name: 'Sales' })).toBeInTheDocument()
})
test('the user menu shows who is signed in', async () => {
  const u = userEvent.setup()
  mount()
  await u.click(screen.getByRole('button', { name: 'Menu utilisateur' }))
  expect(await screen.findByText('Administrateur')).toBeInTheDocument()
})

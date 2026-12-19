import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { mockApi } from './test/mockApi'

const signIn = (role = 'ADMIN') => { localStorage.setItem('token', 't'); localStorage.setItem('role', role); localStorage.setItem('prenom', 'Sami') }
beforeEach(() => { localStorage.clear(); sessionStorage.clear() })

test('anonymous visitors land on the login page', () => {
  window.history.pushState({}, '', '/app/sales/quotes')
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
})
test('signed-in users see the shell and the dashboard at /app/', async () => {
  signIn()
  window.history.pushState({}, '', '/app/')
  render(<App />)
  expect(screen.getByTestId('app-root')).toBeInTheDocument()
  expect(await screen.findByRole('heading', { level: 1 }, { timeout: 15000 })).toBeInTheDocument()
  expect(screen.getByText('Sami')).toBeInTheDocument()
}, 20000)
test('an unknown address shows "page not found" with a way home, not a blank screen', () => {
  signIn()
  window.history.pushState({}, '', '/app/not-a-module-yet')
  render(<App />)
  expect(screen.getByText('Page introuvable')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: "Retour à l'accueil" })).toHaveAttribute('href', '/app')
})
test('quote routes: list, new form, detail', async () => {
  signIn()
  mockApi({ 'GET /api/devis': [], 'GET /api/clients': [], 'GET /api/produits': [], 'GET /api/settings/flat': {}, 'GET /api/devis/9': { id: 9, numero: 'DEV-0009', statut: 'BROUILLON', date_devis: '2026-11-01', montant_ht: 0, montant_fodec: 0, taux_tva: 19, montant_tva: 0, timbre: 1, montant_ttc: 1, lignes: [] } })
  window.history.pushState({}, '', '/app/sales/quotes')
  const { unmount } = render(<App />)
  expect(await screen.findByRole('heading', { level: 1, name: 'Devis' }, { timeout: 15000 })).toBeInTheDocument()
  unmount()
  window.history.pushState({}, '', '/app/sales/quotes/new')
  const second = render(<App />)
  expect(await screen.findByRole('heading', { name: 'Nouveau devis' }, { timeout: 15000 })).toBeInTheDocument()
  second.unmount()
  window.history.pushState({}, '', '/app/sales/quotes/9')
  render(<App />)
  expect(await screen.findByRole('heading', { name: /DEV-0009/ }, { timeout: 15000 })).toBeInTheDocument()
}, 30000)
test('logout asks for confirmation, then returns to the login page', async () => {
  const u = userEvent.setup()
  signIn()
  window.history.pushState({}, '', '/app/')
  render(<App />)
  await u.click(await screen.findByRole('button', { name: 'Menu utilisateur' }))
  await u.click(await screen.findByRole('button', { name: 'Déconnexion' }))
  const dlg = await screen.findByRole('dialog', { name: 'Se déconnecter ?' })
  await u.click(within(dlg).getByRole('button', { name: 'Annuler' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(localStorage.getItem('token')).not.toBeNull()
  await u.click(screen.getByRole('button', { name: 'Menu utilisateur' }))
  await u.click(await screen.findByRole('button', { name: 'Déconnexion' }))
  await u.click(within(await screen.findByRole('dialog', { name: 'Se déconnecter ?' })).getByRole('button', { name: 'Se déconnecter' }))
  expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  expect(localStorage.getItem('token')).toBeNull()
})

test('customers route renders the real Clients page', async () => {
  signIn()
  mockApi({ 'GET /api/clients': [{ id: 1, code: 'C001', nom: 'Delta', actif: true }] })
  window.history.pushState({}, '', '/app/sales/customers')
  render(<App />)
  expect(await screen.findByRole('heading', { level: 1, name: 'Clients' }, { timeout: 15000 })).toBeInTheDocument()
  expect(await screen.findByText('Delta')).toBeInTheDocument()
}, 20000)

test('an anonymous visit to the app root opens the welcome page, which leads to sign-in', async () => {
  window.history.pushState({}, '', '/app/')
  render(<App />)
  expect(await screen.findByRole('heading', { level: 1, name: 'Bienvenue chez SOFEM' })).toBeInTheDocument()
  const links = screen.getAllByRole('link', { name: /Se connecter/ })
  expect(links[0]).toHaveAttribute('href', '/app/login')
})

test('an anonymous deep link goes straight to sign-in', async () => {
  window.history.pushState({}, '', '/app/sales/invoices')
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
})

test('expired local drafts are purged when the app starts, recent ones are kept', async () => {
  localStorage.setItem('sofem-draft:old', JSON.stringify({ v: 1, at: Date.now() - 30 * 24 * 3600 * 1000 }))
  localStorage.setItem('sofem-draft:fresh', JSON.stringify({ v: 1, at: Date.now() }))
  window.history.pushState({}, '', '/app/login')
  render(<App />)
  await screen.findByRole('heading', { name: 'Connexion' })
  expect(localStorage.getItem('sofem-draft:old')).toBeNull()
  expect(localStorage.getItem('sofem-draft:fresh')).not.toBeNull()
})

test('a dirty form blocks in-app navigation (sidebar links) until the user confirms', async () => {
  const u = userEvent.setup()
  signIn()
  mockApi({ 'GET /api/clients': [], 'GET /api/produits': [], 'GET /api/settings/flat': {}, 'GET /api/fournisseurs': [], 'GET /api/materiaux': [] })
  const confirm = vi.spyOn(window, 'confirm')
  window.history.pushState({}, '', '/app/purchasing/orders/new')
  render(<App />)
  const notes = await screen.findByLabelText('Notes', {}, { timeout: 15000 })
  await u.type(notes, 'important')
  await u.click(screen.getAllByRole('link', { name: /Tableau de bord/ })[0])
  // Styled dialog (not window.confirm): staying keeps the form, leaving goes to the dashboard.
  await u.click(await screen.findByRole('button', { name: 'Rester sur la page' }))
  expect(window.location.pathname).toBe('/app/purchasing/orders/new')
  await u.click(screen.getAllByRole('link', { name: /Tableau de bord/ })[0])
  await u.click(await screen.findByRole('button', { name: 'Quitter sans enregistrer' }))
  await waitFor(() => expect(window.location.pathname).not.toBe('/app/purchasing/orders/new'))
  expect(confirm).not.toHaveBeenCalled()
  confirm.mockRestore()
}, 30000)

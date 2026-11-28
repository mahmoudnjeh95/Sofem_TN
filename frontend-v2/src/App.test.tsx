import { render, screen } from '@testing-library/react'
import App from './App'
import { mockApi } from './test/mockApi'

const signIn = (role = 'ADMIN') => { localStorage.setItem('token', 't'); localStorage.setItem('role', role); localStorage.setItem('prenom', 'Sami') }
beforeEach(() => { localStorage.clear(); sessionStorage.clear() })

test('anonymous visitors land on the login page', () => {
  window.history.pushState({}, '', '/app/sales/quotes')
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
})
test('signed-in users see the shell and the dashboard at /app/', () => {
  signIn()
  window.history.pushState({}, '', '/app/')
  render(<App />)
  expect(screen.getByTestId('app-root')).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
  expect(screen.getByText('Sami')).toBeInTheDocument()
})
test('unbuilt modules show the coming-soon page, not a blank screen', () => {
  signIn()
  window.history.pushState({}, '', '/app/production/quality')
  render(<App />)
  expect(screen.getByText('Cette page arrive bientôt')).toBeInTheDocument()
})
test('quote routes: list, new form, detail', async () => {
  signIn()
  mockApi({ 'GET /api/devis': [], 'GET /api/clients': [], 'GET /api/produits': [], 'GET /api/settings/flat': {}, 'GET /api/devis/9': { id: 9, numero: 'DEV-0009', statut: 'BROUILLON', date_devis: '2026-11-01', montant_ht: 0, montant_fodec: 0, taux_tva: 19, montant_tva: 0, timbre: 1, montant_ttc: 1, lignes: [] } })
  window.history.pushState({}, '', '/app/sales/quotes')
  const { unmount } = render(<App />)
  expect(screen.getByRole('heading', { level: 1, name: 'Devis' })).toBeInTheDocument()
  unmount()
  window.history.pushState({}, '', '/app/sales/quotes/new')
  const second = render(<App />)
  expect(screen.getByRole('heading', { name: 'Nouveau devis' })).toBeInTheDocument()
  second.unmount()
  window.history.pushState({}, '', '/app/sales/quotes/9')
  render(<App />)
  expect(await screen.findByRole('heading', { name: /DEV-0009/ })).toBeInTheDocument()
})
test('logout returns to the login page', async () => {
  signIn()
  window.history.pushState({}, '', '/app/')
  render(<App />)
  screen.getByRole('button', { name: 'Déconnexion' }).click()
  expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  expect(localStorage.getItem('token')).toBeNull()
})

test('customers route renders the real Clients page', async () => {
  signIn()
  mockApi({ 'GET /api/clients': [{ id: 1, code: 'C001', nom: 'Delta', actif: true }] })
  window.history.pushState({}, '', '/app/sales/customers')
  render(<App />)
  expect(screen.getByRole('heading', { level: 1, name: 'Clients' })).toBeInTheDocument()
  expect(await screen.findByText('Delta')).toBeInTheDocument()
})

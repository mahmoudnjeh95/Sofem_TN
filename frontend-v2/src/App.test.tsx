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
  window.history.pushState({}, '', '/app/stock/inventory')
  render(<App />)
  expect(screen.getByText('Cette page arrive bientôt')).toBeInTheDocument()
})
test('quote form is routed', () => {
  signIn()
  window.history.pushState({}, '', '/app/sales/quotes')
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Nouveau devis' })).toBeInTheDocument()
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

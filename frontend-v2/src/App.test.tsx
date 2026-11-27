import { render, screen } from '@testing-library/react'
import App from './App'

test('App renders the shell and the dashboard at /app/', () => {
  window.history.pushState({}, '', '/app/')
  render(<App />)
  expect(screen.getByTestId('app-root')).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
})
test('unbuilt modules show the coming-soon page, not a blank screen', () => {
  window.history.pushState({}, '', '/app/stock/inventory')
  render(<App />)
  expect(screen.getByText('Cette page arrive bientôt')).toBeInTheDocument()
})
test('quote form is routed', () => {
  window.history.pushState({}, '', '/app/sales/quotes')
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Nouveau devis' })).toBeInTheDocument()
})

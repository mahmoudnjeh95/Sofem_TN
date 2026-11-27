import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DevisForm } from './DevisForm'

beforeEach(() => localStorage.clear())

async function pickClient(u: ReturnType<typeof userEvent.setup>, name: string) {
  await u.click(screen.getByLabelText('Client'))
  await u.keyboard(name)
  await u.click(screen.getByRole('option', { name: new RegExp(name) }))
}

test('choosing a client auto-fills terms, currency and address with auto marks', async () => {
  const u = userEvent.setup()
  render(<DevisForm />)
  await pickClient(u, 'Delta')
  expect(screen.getByLabelText('Conditions de paiement')).toHaveValue('30 jours')
  expect(screen.getByLabelText('Devise')).toHaveValue('TND')
  expect(screen.getByLabelText('Adresse de facturation')).toHaveValue('Route de Gabès km 4, 3000 Sfax')
  expect(screen.getAllByText('auto').length).toBeGreaterThanOrEqual(4)
})

test('a manually chosen payment term survives a client change', async () => {
  const u = userEvent.setup()
  render(<DevisForm />)
  await pickClient(u, 'Delta')
  await u.click(screen.getByLabelText('Conditions de paiement'))
  await u.click(screen.getByRole('option', { name: 'Comptant' }))
  await pickClient(u, 'Tunisie')
  expect(screen.getByLabelText('Conditions de paiement')).toHaveValue('Comptant')
  expect(screen.getByLabelText('Devise')).toHaveValue('TND')
})

test('payment terms chain into the deposit percentage', async () => {
  const u = userEvent.setup()
  render(<DevisForm />)
  await pickClient(u, 'Mediterranean')
  expect(screen.getByLabelText('Acompte (%)')).toHaveValue(50)
  expect(screen.getByLabelText('Devise')).toHaveValue('EUR')
})

test('picking an item fills unit, price and VAT, and totals follow quantity', async () => {
  const u = userEvent.setup()
  render(<DevisForm />)
  const row = screen.getAllByRole('row')[1]
  await u.click(within(row).getByLabelText('Article'))
  await u.keyboard('axe transmission Ø120')
  await u.click(screen.getByRole('option', { name: /Ø120/ }))
  expect(within(row).getByLabelText('Unité')).toHaveValue('pièce')
  expect(within(row).getByLabelText('Prix unitaire')).toHaveValue(125)
  await u.clear(within(row).getByLabelText('Quantité'))
  await u.type(within(row).getByLabelText('Quantité'), '2')
  expect(screen.getByTestId('total-ht').textContent).toMatch(/250[,.]000/)
  expect(screen.getByTestId('total-ttc').textContent).toMatch(/297[,.]500/)
})

test('lines can be added and removed', async () => {
  const u = userEvent.setup()
  render(<DevisForm />)
  await u.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
  expect(screen.getAllByRole('row').length).toBe(3)
  await u.click(screen.getAllByRole('button', { name: 'Supprimer la ligne' })[0])
  expect(screen.getAllByRole('row').length).toBe(2)
})

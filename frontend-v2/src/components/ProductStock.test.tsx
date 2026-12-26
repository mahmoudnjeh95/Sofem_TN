import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../test/mockApi'
import { ProductStock } from './ProductStock'

const as = (role: string) => { localStorage.setItem('token', 't'); localStorage.setItem('role', role) }
beforeEach(() => { localStorage.clear(); as('MANAGER') })
afterEach(() => vi.unstubAllGlobals())

test('a made-to-order product is put in stock from the sales line, without submitting the form around it', async () => {
  const u = userEvent.setup()
  let stock = 0
  const submitted = vi.fn((e: React.FormEvent) => e.preventDefault())
  const calls = mockApi({
    'GET /api/bl/stock/disponible': () => ({ stocke: stock > 0, disponible: stock, lots: [] }),
    'POST /api/produits/1/stock-direct': () => { stock = 5; return { id: 1, materiau_id: 9, stock_actuel: 5 } },
  })
  const onStocked = vi.fn()
  renderWithProviders(<form onSubmit={submitted}><ProductStock produitId={1} nom="Axe" asked={2} onStocked={onStocked} /></form>)
  expect(await screen.findByText('Sur commande (OF)')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: /Vendre sans OF/ }))
  const dlg = within(await screen.findByRole('dialog'))
  await u.click(dlg.getByRole('button', { name: 'Mettre en stock' }))
  expect(dlg.getByRole('alert')).toHaveTextContent('supérieure à 0')
  await u.type(dlg.getByLabelText('Quantité en stock'), '5')
  await u.type(dlg.getByLabelText(/Coût unitaire/), '12,5{Enter}')
  expect(await screen.findByText('5 disponibles')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ quantite: 5, cout_unitaire: 12.5 })
  expect(onStocked).toHaveBeenCalledWith(9)
  expect(submitted).not.toHaveBeenCalled()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('more than the stock is flagged; the server refusal is shown', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/bl/stock/disponible': { stocke: true, disponible: 3, lots: [] }, 'POST /api/produits/1/stock-direct': () => fail(400, 'Refusé') })
  renderWithProviders(<ProductStock produitId={1} nom="Axe" asked={4} />)
  expect(await screen.findByText('Stock insuffisant : 3 disponibles')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: /Ajouter du stock/ }))
  await u.type(screen.getByLabelText('Quantité en stock'), '1')
  await u.click(screen.getByRole('button', { name: 'Mettre en stock' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Refusé')
})

test('other roles see the stock but cannot change it', async () => {
  as('FINANCE')
  mockApi({ 'GET /api/bl/stock/disponible': { stocke: false, disponible: 0, lots: [] } })
  renderWithProviders(<ProductStock produitId={1} nom="Axe" />)
  expect(await screen.findByText('Sur commande (OF)')).toBeInTheDocument()
  expect(screen.queryByRole('button')).toBeNull()
})

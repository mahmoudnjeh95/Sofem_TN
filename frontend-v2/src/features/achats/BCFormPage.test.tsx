import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { FOURNISSEURS, MATERIAUX } from './bcFixtures'
import { BCFormPage } from './BCFormPage'

const base = { 'GET /api/fournisseurs': FOURNISSEURS, 'GET /api/materiaux': MATERIAUX }
const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/purchasing/orders/new" element={<BCFormPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/purchasing/orders/new')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const row = () => screen.getAllByRole('row')[1]
async function pickSupplier(u: ReturnType<typeof userEvent.setup>, name: string) {
  await u.click(screen.getByLabelText('Fournisseur'))
  await u.click(await screen.findByRole('option', { name: new RegExp('^' + name) }))
}
async function pickItem(u: ReturnType<typeof userEvent.setup>, name: string) {
  await u.click(within(row()).getByLabelText('Article'))
  await u.keyboard(name)
  await u.click(await screen.findByRole('option', { name: new RegExp(name, 'i') }))
}

test('after choosing a supplier, its own items are listed first in their own group', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByLabelText('Fournisseur')
  await pickSupplier(u, 'Bronze')
  await u.click(within(row()).getByLabelText('Article'))
  const options = await screen.findAllByRole('option')
  expect(options[0]).toHaveTextContent('Bronze CuSn8')
  expect(screen.getByText('Articles de ce fournisseur')).toBeInTheDocument()
  expect(screen.getByText('Autres articles')).toBeInTheDocument()
})
test('picking an item fills description and unit', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByLabelText('Fournisseur')
  await pickItem(u, 'Tôle')
  expect(within(row()).getByLabelText('Désignation')).toHaveValue('Tôle acier S355')
  expect(within(row()).getByText('m²')).toBeInTheDocument()
})
test('saves with the exact API body (supplier by name, no prices) and opens the order', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/achats/bc': { id: 20, bc_numero: 'BC-0020' } })
  mount()
  await screen.findByLabelText('Fournisseur')
  await pickSupplier(u, 'Aciers')
  await pickItem(u, 'Tôle')
  await u.clear(within(row()).getByLabelText('Quantité'))
  await u.type(within(row()).getByLabelText('Quantité'), '15')
  await u.type(screen.getByLabelText('Livraison prévue'), '2026-12-10')
  await u.type(screen.getByLabelText('Notes'), 'Livrer atelier 2')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le bon de commande' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/purchasing/orders/20'))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
    fournisseur: 'Aciers du Sahel', da_id: null, date_livraison_prevue: '2026-12-10', notes: 'Livrer atelier 2',
    lignes: [{ materiau_id: 2, description: 'Tôle acier S355', quantite: 15, unite: 'm²' }],
  })
})
test('a free-text line without a catalogue item is allowed', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/achats/bc': { id: 21 } })
  mount()
  await screen.findByLabelText('Fournisseur')
  await pickSupplier(u, 'Aciers')
  await u.type(within(row()).getByLabelText('Désignation'), 'Transport spécial')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le bon de commande' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body.lignes).toEqual([{ materiau_id: null, description: 'Transport spécial', quantite: 1, unite: 'pcs' }])
})
test('a supplier and a described line are required', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  mount()
  await screen.findByLabelText('Fournisseur')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le bon de commande' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez un fournisseur.')
  await pickSupplier(u, 'Aciers')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le bon de commande' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Ajoutez au moins une ligne')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('the server message is shown when saving fails', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/achats/bc': () => fail(400, "Fournisseur 'X' non trouvé") })
  mount()
  await screen.findByLabelText('Fournisseur')
  await pickSupplier(u, 'Aciers')
  await pickItem(u, 'Tôle')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le bon de commande' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('non trouvé')
})

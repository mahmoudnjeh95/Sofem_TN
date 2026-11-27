import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { isoToday } from '../../lib/dates'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { BLFormPage } from './BLFormPage'

const CLIENTS = [
  { id: 5, code: 'C001', nom: 'Delta Mécanique', ville: 'Sfax', adresse: 'Route de Gabès km 4', actif: true },
  { id: 6, code: 'C002', nom: 'Tunisie Câbles', ville: 'Tunis', actif: true },
]
const PRODUITS = [{ id: 1, code: 'AX-120', nom: 'Axe transmission Ø120', unite: 'pièce', prix_vente_ht: 125, famille: 'Arbres' }]
const COMMANDES = [
  { id: 40, numero: 'CMD-0040', client_id: 5, client_name: 'Delta Mécanique', statut: 'CONFIRMEE', statut_global: 'CONFIRMEE' },
  { id: 41, numero: 'CMD-0041', client_id: 6, client_name: 'Tunisie Câbles', statut: 'CONFIRMEE', statut_global: 'CONFIRMEE' },
  { id: 42, numero: 'CMD-0042', client_id: 5, client_name: 'Delta Mécanique', statut: 'ANNULEE', statut_global: 'ANNULEE' },
]
const base = { 'GET /api/clients': CLIENTS, 'GET /api/produits': PRODUITS, 'GET /api/commandes-client': COMMANDES, 'GET /api/settings/flat': {} }
const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/sales/delivery/new" element={<BLFormPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/delivery/new')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const row = () => screen.getAllByRole('row')[1]
async function pickClient(u: ReturnType<typeof userEvent.setup>, name: string) {
  await u.click(screen.getByLabelText('Client'))
  await u.keyboard(name)
  await u.click(screen.getByRole('option', { name: new RegExp('^' + name) }))
}
async function pickItem(u: ReturnType<typeof userEvent.setup>) {
  await u.click(within(row()).getByLabelText('Article'))
  await screen.findByRole('option', { name: /Axe transmission/ })
  await u.keyboard('axe')
  await u.click(screen.getByRole('option', { name: /Axe transmission/ }))
}

test('choosing a customer fills the delivery address and recipient', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await pickClient(u, 'Delta')
  await waitFor(() => expect(screen.getByLabelText('Adresse de livraison')).toHaveValue('Route de Gabès km 4, Sfax'))
  expect(screen.getByLabelText('Destinataire')).toHaveValue('Delta Mécanique')
})
test('the order list only offers open orders of the chosen customer', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await pickClient(u, 'Delta')
  await u.click(screen.getByLabelText('Commande'))
  expect(screen.getByRole('option', { name: /CMD-0040/ })).toBeInTheDocument()
  expect(screen.queryByRole('option', { name: /CMD-0041/ })).toBeNull()
  expect(screen.queryByRole('option', { name: /CMD-0042/ })).toBeNull()
})
test('picking an item fills description; the typed price is sent but the catalogue price is not', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/bl/stock': { id: 12 } })
  mount()
  await screen.findByLabelText('Client')
  await pickClient(u, 'Delta')
  await pickItem(u)
  expect(within(row()).getByLabelText('Désignation')).toHaveValue('Axe transmission Ø120')
  expect(within(row()).getByLabelText('Prix unitaire HT')).toHaveValue(125)
  await u.clear(within(row()).getByLabelText('Qté'))
  await u.type(within(row()).getByLabelText('Qté'), '3')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/delivery/12'))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
    client_id: 5, commande_id: null, date_livraison: isoToday(), destinataire: 'Delta Mécanique', adresse: 'Route de Gabès km 4, Sfax', notes: null,
    lignes: [{ produit_id: 1, designation: 'Axe transmission Ø120', quantite: 3, remise_pct: 0 }],
  })
})
test('a price edited by hand is sent to the server', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/bl/stock': { id: 12 } })
  mount()
  await screen.findByLabelText('Client')
  await pickClient(u, 'Delta')
  await pickItem(u)
  await u.clear(within(row()).getByLabelText('Prix unitaire HT'))
  await u.type(within(row()).getByLabelText('Prix unitaire HT'), '99')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body.lignes[0]).toMatchObject({ prix_unitaire_ht: 99 })
})
test('a customer is required', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez un client.')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('at least one line with an item is required', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await pickClient(u, 'Delta')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Ajoutez au moins une ligne avec un article et une quantité.')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('the server message is shown when saving fails', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/bl/stock': () => fail(400, 'Le client du BL n’est pas celui de la commande') })
  mount()
  await screen.findByLabelText('Client')
  await pickClient(u, 'Delta')
  await pickItem(u)
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('n’est pas celui de la commande')
})

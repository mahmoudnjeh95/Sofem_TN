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
  expect(within(row()).getByLabelText('Prix unitaire HT')).toHaveValue('125')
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

import { BL_STOCK } from './blFixtures'
const mountEdit = (id = 10) => renderWithProviders(<><Routes><Route path="/sales/delivery/:id/edit" element={<BLFormPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, `/sales/delivery/${id}/edit`)
const editBase = { ...base, 'GET /api/bl/10/detail': BL_STOCK }

test('edit mode loads the draft: customer is fixed, lines and address are prefilled', async () => {
  mockApi(editBase)
  mountEdit()
  expect(await screen.findByLabelText('Désignation')).toHaveValue('Axe transmission Ø120')
  expect(screen.getByRole('heading', { name: 'Modifier le bon de livraison' })).toBeInTheDocument()
  expect(screen.getByLabelText('Client')).toBeDisabled()
  expect(screen.getByLabelText('Adresse de livraison')).toHaveValue('Route de Gabès')
  expect(within(screen.getAllByRole('row')[1]).getByLabelText('Qté')).toHaveValue('2')
})
test('saving sends a PUT with the full replacement lines (prices kept) and opens the note', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...editBase, 'PUT /api/bl/10/lignes': { ok: true } })
  mountEdit()
  const qty = await screen.findByLabelText('Qté')
  await u.clear(qty)
  await u.type(qty, '5')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/delivery/10'))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({
    date_livraison: '2026-11-20', destinataire: 'Delta Mécanique', adresse: 'Route de Gabès', notes: null,
    lignes: [{ produit_id: 1, designation: 'Axe transmission Ø120', quantite: 5, remise_pct: 0, prix_unitaire_ht: 125 }],
  })
})
test('only a draft can be edited', async () => {
  const calls = mockApi({ ...base, 'GET /api/bl/10/detail': { ...BL_STOCK, statut: 'LIVRE' } })
  mountEdit()
  expect(await screen.findByText('Seul un BL brouillon peut être modifié.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Enregistrer le brouillon' })).toBeNull()
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
})
test('a server refusal on save is shown', async () => {
  const u = userEvent.setup()
  mockApi({ ...editBase, 'PUT /api/bl/10/lignes': () => fail(409, 'Seul un BL brouillon peut être modifié') })
  mountEdit()
  await screen.findByLabelText('Qté')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('brouillon')
})
test('editing a BL from an order keeps its service line (no stock article) and the order-line links', async () => {
  const u = userEvent.setup()
  const withService = {
    ...BL_STOCK,
    lignes: [
      { ...BL_STOCK.lignes[0], materiau_id: 3, commande_ligne_id: 41 },
      { id: 99, produit_id: null, materiau_id: null, commande_ligne_id: 42, designation: 'Transport', unite: null, quantite: 1, prix_unitaire_ht: 60, remise_pct: 0, montant_ht: 60 },
    ],
  }
  const calls = mockApi({ ...base, 'GET /api/bl/10/detail': withService, 'PUT /api/bl/10/lignes': { ok: true } })
  mountEdit()
  expect(await screen.findByDisplayValue('Transport')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  const sent = (calls.find((c) => c.method === 'PUT')!.body as { lignes: Record<string, unknown>[] }).lignes
  expect(sent).toHaveLength(2)
  expect(sent[0]).toMatchObject({ produit_id: 1, commande_ligne_id: 41 })
  expect(sent[1]).toMatchObject({ produit_id: null, designation: 'Transport', commande_ligne_id: 42, prix_unitaire_ht: 60 })
})
test('choosing an order fills what is still to deliver, at the order price', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'GET /api/produits': [{ ...PRODUITS[0], materiau_id: 7 }], 'GET /api/bl/commande/40/restes': [
    { id: 900, produit_id: 1, designation: 'Axe transmission Ø120', reste: 4, prix_unitaire_ht: 110 },
    { id: 901, produit_id: null, designation: 'Transport', reste: 0, prix_unitaire_ht: 50 },
  ] })
  mount()
  await screen.findByRole('heading', { level: 1 })
  await pickClient(u, 'Delta Mécanique')
  await u.click(screen.getByLabelText('Commande'))
  await u.click(screen.getByRole('option', { name: /CMD-0040/ }))
  expect(await screen.findByText(/restant à livrer/)).toBeInTheDocument()
  expect(within(row()).getByLabelText('Qté')).toHaveValue('4')
})
test('a product not in the catalogue is created from the sale with its stock and put on the line', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN')
  const u = userEvent.setup()
  let created = false
  const calls = mockApi({
    ...base, 'GET /api/materiaux': [], 'GET /api/bl/stock/disponible': { stocke: true, disponible: 6, lots: [] },
    'GET /api/produits': () => (created ? [...PRODUITS, { id: 99, code: 'S-99', nom: 'Carter', unite: 'pièce', prix_vente_ht: 80 }] : PRODUITS),
    'POST /api/produits': () => { created = true; return { id: 99, code: 'S-99' } },
  })
  mount()
  await screen.findByLabelText('Client')
  await u.click(within(row()).getByLabelText('Article'))
  await u.keyboard('Carter')
  await u.click(screen.getByRole('option', { name: /Créer « Carter »/ }))
  const dlg = within(await screen.findByRole('dialog', { name: 'Nouveau produit' }))
  await u.type(dlg.getByLabelText('Unité'), 'pièce')
  await u.click(await screen.findByRole('option', { name: 'pièce' }))
  await u.type(dlg.getByLabelText('Prix de vente HT'), '80')
  await u.type(dlg.getByLabelText(/Quantité en stock/), '6')
  await u.click(dlg.getByRole('button', { name: 'Créer le produit' }))
  await waitFor(() => expect(within(row()).getByLabelText('Désignation')).toHaveValue('Carter'))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ nom: 'Carter', unite: 'pièce', prix_vente_ht: 80, famille: null, materiau_id: null, stock_initial: 6 })
  expect(await screen.findByText('6 disponibles')).toBeInTheDocument()
})
test('another article on a saved line takes its own price and is no longer the order\'s line', async () => {
  const u = userEvent.setup()
  const saved = { ...BL_STOCK, lignes: [{ ...BL_STOCK.lignes[0], commande_ligne_id: 41 }] }
  const calls = mockApi({ ...base, 'GET /api/produits': [...PRODUITS, { id: 2, code: 'BG-1', nom: 'Bague', unite: 'pièce', prix_vente_ht: 900 }], 'GET /api/bl/10/detail': saved, 'PUT /api/bl/10/lignes': { ok: true } })
  mountEdit()
  await screen.findByLabelText('Désignation')
  await u.click(within(row()).getByLabelText('Article'))
  await u.keyboard('bague')
  await u.click(await screen.findByRole('option', { name: /Bague/ }))
  expect(within(row()).getByLabelText('Prix unitaire HT')).toHaveValue('900')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  // the server prices the new article itself (customer conditions)
  expect((calls.find((c) => c.method === 'PUT')!.body as { lignes: unknown[] }).lignes).toEqual([{ produit_id: 2, designation: 'Bague', quantite: 2, remise_pct: 0 }])
})

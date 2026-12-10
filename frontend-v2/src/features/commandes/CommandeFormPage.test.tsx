import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { isoToday } from '../../lib/dates'
import { mockApi, renderWithProviders } from '../../test/mockApi'
import { CommandeFormPage } from '../devis/DevisFormPage'

const CLIENTS = [{ id: 5, code: 'C001', nom: 'Delta Mécanique', ville: 'Sfax', actif: true }]
const PRODUITS = [{ id: 1, code: 'AX-120', nom: 'Axe transmission Ø120', unite: 'pièce', prix_vente_ht: 125, famille: 'Arbres' }]
const base = { 'GET /api/clients': CLIENTS, 'GET /api/produits': PRODUITS, 'GET /api/settings/flat': { tva_rate: '19', fodec_rate: '1', timbre_montant: '1' } }

const Where = () => {
  const l = useLocation()
  return <span data-testid="loc" data-state={JSON.stringify(l.state ?? null)}>{l.pathname}</span>
}
const mount = () =>
  renderWithProviders(<><Routes><Route path="/sales/orders/new" element={<CommandeFormPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/orders/new')
const row = () => screen.getAllByRole('row')[1]

beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 'T'); localStorage.setItem('role', 'MANAGER') })

async function pickClient(u: ReturnType<typeof userEvent.setup>) {
  await u.click(await screen.findByLabelText('Client'))
  await u.keyboard('Delta')
  await u.click(screen.getByRole('option', { name: /^Delta/ }))
}

test('a direct order: an article typed as new is sent as a new product, and the order opens with it', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/commandes-client': { id: 50, numero: 'CMD-0050', produits_crees: [{ id: 9, code: 'SOFEM-009', nom: 'Carter soudé CX-9', ligne_id: 1, a_completer: true }], produits_en_attente: 0 } })
  mount()
  expect(await screen.findByRole('heading', { name: 'Nouvelle commande' })).toBeInTheDocument()
  await pickClient(u)
  await u.click(within(row()).getByLabelText('Article'))
  await u.keyboard('Carter soudé CX-9')
  await u.click(screen.getByRole('option', { name: /Créer « Carter soudé CX-9 »/ }))
  // Allowed to create products: the popup opens; « later » keeps it as a new product line
  await u.click(within(await screen.findByRole('dialog', { name: 'Nouveau produit' })).getByRole('button', { name: /Plus tard/ }))
  expect(within(row()).getByLabelText('Désignation')).toHaveValue('Carter soudé CX-9')
  expect(within(row()).getByTestId('new-product-tag')).toBeInTheDocument()
  expect(screen.getByTestId('new-products-info')).toHaveTextContent('ajoutés automatiquement au catalogue à la confirmation de la commande')
  await u.type(within(row()).getByLabelText('Prix unitaire HT'), '350')
  await u.click(screen.getByRole('button', { name: 'Confirmer la commande' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/orders/50'))
  expect(calls.find((c) => c.method === 'POST' && c.path === '/api/commandes-client')!.body).toEqual({
    client_id: 5, date_commande: isoToday(), date_livraison_prevue: null, notes: '',
    lignes: [{ produit_id: null, designation: 'Carter soudé CX-9', quantite: 1, prix_unitaire_ht: 350, nouveau_produit: true }],
  })
  expect(JSON.parse(screen.getByTestId('loc').dataset.state!).produitsCrees[0].id).toBe(9)
})

test('choosing a catalogue item afterwards ends the "new product" line', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/commandes-client': { id: 51, numero: 'CMD-0051' } })
  mount()
  await pickClient(u)
  await u.click(within(row()).getByLabelText('Article'))
  await u.keyboard('Axe spécial')
  await u.click(screen.getByRole('option', { name: /Créer « Axe spécial »/ }))
  // Allowed to create products: the popup opens; « later » keeps it as a new product line
  await u.click(within(await screen.findByRole('dialog', { name: 'Nouveau produit' })).getByRole('button', { name: /Plus tard/ }))
  await u.click(within(row()).getByLabelText('Article'))
  await u.keyboard('Axe transmission')
  await u.click(screen.getAllByRole('option', { name: /Axe transmission/ }).filter((o) => !o.textContent?.startsWith('Créer'))[0])
  expect(within(row()).queryByTestId('new-product-tag')).toBeNull()
  await u.click(screen.getByRole('button', { name: 'Confirmer la commande' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect((calls.find((c) => c.method === 'POST')!.body as { lignes: unknown[] }).lignes).toEqual([{ produit_id: 1, designation: 'Axe transmission Ø120', quantite: 1, prix_unitaire_ht: 125 }])
})

test('an order needs a registered customer', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await u.click(within(row()).getByLabelText('Article'))
  await u.keyboard('Axe transmission')
  await u.click(screen.getAllByRole('option', { name: /Axe transmission/ }).filter((o) => !o.textContent?.startsWith('Créer'))[0])
  await u.click(screen.getByRole('button', { name: 'Confirmer la commande' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez un client enregistré')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
